import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  ArchiveRestore,
  Ban,
  Check,
  Clock,
  Database,
  ExternalLink,
  History,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth, type UserProfile, type UserStatus } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
  SUPER_ADMIN_EMAIL,
} from '../lib/firebase';
import { MemberAvatar, MemberBadges } from './MemberBadges';
import { RecoveryVaultView } from './RecoveryVaultView';

type UserFilter = 'all' | 'pending' | 'active' | 'restricted';
type AdminPanelView = 'approvals' | 'members' | 'recovery';

interface SuperAdminDashboardProps {
  initialView?: AdminPanelView;
  onOpenUserDatabase: (uid: string) => void;
  onViewProfile: (uid: string) => void;
}

const TEMP_BLOCK_DURATIONS = [
  { label: '1 Hour', hours: 1 },
  { label: '6 Hours', hours: 6 },
  { label: '24 Hours', hours: 24 },
  { label: '3 Days', hours: 72 },
  { label: '7 Days', hours: 168 },
] as const;

function formatDate(ts: Timestamp | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(ts.toDate());
}

function formatDateTime(ts: Timestamp | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(ts.toDate());
}

function formatRemainingTime(ts: Timestamp | null | undefined): string {
  if (!ts) return '';
  const diffMs = ts.toMillis() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes < 60) return `${totalMinutes}m left`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}

function parseUserStatus(raw: unknown): UserStatus {
  if (
    raw === 'active' ||
    raw === 'rejected' ||
    raw === 'suspended' ||
    raw === 'temp_blocked' ||
    raw === 'blocked'
  ) {
    return raw;
  }
  return 'pending';
}

export function SuperAdminDashboard({
  initialView = 'approvals',
  onOpenUserDatabase,
  onViewProfile,
}: SuperAdminDashboardProps) {
  const { user, isSuperAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [panelView, setPanelView] = useState<AdminPanelView>(initialView);
  const [recoveryUid, setRecoveryUid] = useState<string>('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [tempBlockTarget, setTempBlockTarget] = useState<UserProfile | null>(null);
  const [tempBlockHours, setTempBlockHours] = useState<number>(24);
  const [tempBlockReason, setTempBlockReason] = useState('');
  const [permBlockTarget, setPermBlockTarget] = useState<UserProfile | null>(null);
  const [permBlockReason, setPermBlockReason] = useState('');
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'neutral';
    text: string;
  } | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);

  useEffect(() => {
    setPanelView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (!user || !isSuperAdmin) return;

    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const list: UserProfile[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            uid: String(data.uid ?? docSnap.id),
            username: String(data.username ?? ''),
            fullName: String(data.fullName ?? 'User'),
            email: String(data.email ?? ''),
            role: data.role === 'super_admin' ? 'super_admin' : 'user',
            status: parseUserStatus(data.status),
            authProvider: data.authProvider === 'google' ? 'google' : 'password',
            emailVerified: Boolean(data.emailVerified),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
            oldProfilePhotos: Array.isArray(data.oldProfilePhotos)
              ? data.oldProfilePhotos.filter((v): v is string => typeof v === 'string')
              : undefined,
            coverURL: typeof data.coverURL === 'string' ? data.coverURL : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            phone: typeof data.phone === 'string' ? data.phone : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
            blockedUntil: data.blockedUntil instanceof Timestamp ? data.blockedUntil : null,
            blockReason: typeof data.blockReason === 'string' ? data.blockReason : undefined,
            approvedAt: data.approvedAt instanceof Timestamp ? data.approvedAt : null,
            approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });

        list.sort((a, b) => {
          if (panelView === 'approvals') {
            if (a.status === 'pending' && b.status !== 'pending') return -1;
            if (a.status !== 'pending' && b.status === 'pending') return 1;
          } else {
            if (a.status === 'active' && b.status !== 'active') return -1;
            if (a.status !== 'active' && b.status === 'active') return 1;
          }
          const aTime = a.createdAt?.toMillis() ?? 0;
          const bTime = b.createdAt?.toMillis() ?? 0;
          return bTime - aTime;
        });

        setUsers(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'users');
        });
      }
    );

    return unsubscribe;
  }, [user, isSuperAdmin, panelView]);

  const counts = useMemo(() => {
    const pending = users.filter((u) => u.status === 'pending').length;
    const active = users.filter((u) => u.status === 'active').length;
    const restricted = users.filter(
      (u) =>
        u.status === 'rejected' ||
        u.status === 'suspended' ||
        u.status === 'temp_blocked' ||
        u.status === 'blocked'
    ).length;
    return { total: users.length, pending, active, restricted };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((item) => {
      if (filter === 'pending' && item.status !== 'pending') return false;
      if (filter === 'active' && item.status !== 'active') return false;
      if (
        filter === 'restricted' &&
        item.status !== 'rejected' &&
        item.status !== 'suspended' &&
        item.status !== 'temp_blocked' &&
        item.status !== 'blocked'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.username.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q)
      );
    });
  }, [users, filter, search]);

  async function updateUserStatus(
    target: UserProfile,
    nextStatus: UserStatus,
    options?: { hours?: number; reason?: string }
  ) {
    if (!user || !isSuperAdmin || target.role === 'super_admin') return;
    setBusyUid(target.uid);
    const docPath = `users/${target.uid}`;
    const cleanReason = (options?.reason ?? '').trim().slice(0, SCHEMA_LIMITS.BLOCK_REASON_MAX);

    try {
      const userPayload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };

      if (nextStatus === 'active') {
        userPayload.approvedAt = serverTimestamp();
        userPayload.approvedBy = SUPER_ADMIN_EMAIL;
        userPayload.blockedUntil = deleteField();
        userPayload.blockReason = deleteField();
      } else if (nextStatus === 'temp_blocked') {
        const hours = options?.hours ?? 24;
        userPayload.blockedUntil = Timestamp.fromMillis(Date.now() + hours * 3600_000);
        userPayload.blockReason = cleanReason || deleteField();
      } else if (nextStatus === 'blocked' || nextStatus === 'suspended' || nextStatus === 'rejected') {
        userPayload.blockedUntil = deleteField();
        userPayload.blockReason = cleanReason || deleteField();
      }

      const dirPayload: Record<string, unknown> = {
        uid: target.uid,
        username: target.username,
        fullName: target.fullName,
        role: target.role,
        isActive: nextStatus === 'active',
        emailVerified: target.emailVerified,
        updatedAt: serverTimestamp(),
      };
      if (target.photoURL) dirPayload.photoURL = target.photoURL;
      if (target.oldProfilePhotos?.length) dirPayload.oldProfilePhotos = target.oldProfilePhotos;
      if (target.coverURL) dirPayload.coverURL = target.coverURL;
      if (target.bio) dirPayload.bio = target.bio;
      if (target.location) dirPayload.location = target.location;
      if (target.website) dirPayload.website = target.website;

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', target.uid), userPayload);
        batch.set(doc(db, 'directory', target.uid), dirPayload);
        await batch.commit();

        const label =
          nextStatus === 'active'
            ? target.status === 'pending'
              ? 'approved'
              : 'activated & unblocked'
            : nextStatus === 'temp_blocked'
              ? `temporarily blocked for ${options?.hours ?? 24}h`
              : nextStatus === 'blocked'
                ? 'permanently blocked'
                : nextStatus === 'rejected'
                  ? 'rejected'
                  : 'suspended';

        setActionNotice({
          type: nextStatus === 'active' ? 'success' : 'neutral',
          text: `@${target.username} ${label} and saved to Firebase.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyUid(null);
    }
  }

  async function handleDeleteUser(targetUid: string) {
    if (!user || !isSuperAdmin || targetUid === user.uid) return;
    setBusyUid(targetUid);
    const docPath = `users/${targetUid}`;
    try {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'users', targetUid));
        batch.delete(doc(db, 'directory', targetUid));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      }
      setConfirmDeleteUid(null);
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyUid(null);
    }
  }

  const handleConfirmTempBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempBlockTarget) return;
    const target = tempBlockTarget;
    const hours = tempBlockHours;
    const reason = tempBlockReason;
    setTempBlockTarget(null);
    setTempBlockReason('');
    await updateUserStatus(target, 'temp_blocked', { hours, reason });
  };

  const handleConfirmPermBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permBlockTarget) return;
    const target = permBlockTarget;
    const reason = permBlockReason;
    setPermBlockTarget(null);
    setPermBlockReason('');
    await updateUserStatus(target, 'blocked', { reason });
  };

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher + Silent Admin Notice */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#F0F2F5] rounded-xl self-start">
          <button
            type="button"
            onClick={() => setPanelView('approvals')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors ${
              panelView === 'approvals'
                ? 'bg-white text-[#1877F2] shadow-sm'
                : 'text-[#65676B] hover:text-[#050505]'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Approvals & Moderation</span>
            {counts.pending > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#E41E3F] text-white text-[10px] font-mono">
                {counts.pending}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPanelView('members')}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors ${
              panelView === 'members'
                ? 'bg-white text-[#1877F2] shadow-sm'
                : 'text-[#65676B] hover:text-[#050505]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Members ({counts.total})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRecoveryUid('');
              setPanelView('recovery');
            }}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors ${
              panelView === 'recovery'
                ? 'bg-white text-[#1877F2] shadow-sm'
                : 'text-[#65676B] hover:text-[#050505]'
            }`}
          >
            <ArchiveRestore className="w-4 h-4" />
            <span>Backup & Recovery</span>
          </button>
        </div>

        <p className="text-xs text-[#65676B]">
          Admin profile inspections are private — no visitor alerts or view logs are sent.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-medium text-[#65676B]">Pending</p>
          <p className="text-2xl font-bold text-[#050505] font-mono tabular-nums mt-1">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-medium text-[#65676B]">Active Members</p>
          <p className="text-2xl font-bold text-[#31A24C] font-mono tabular-nums mt-1">
            {counts.active}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-medium text-[#65676B]">Blocked / Restricted</p>
          <p className="text-2xl font-bold text-[#E41E3F] font-mono tabular-nums mt-1">
            {counts.restricted}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-medium text-[#65676B]">Total Profiles</p>
          <p className="text-2xl font-bold text-[#1877F2] font-mono tabular-nums mt-1">
            {counts.total}
          </p>
        </div>
      </div>

      {panelView === 'recovery' ? (
        <RecoveryVaultView users={users} initialFilterUid={recoveryUid} />
      ) : (
        <>
          {/* Search & Status Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search members by name, username, or email"
            aria-label="Search users"
            className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-white border border-[#DADDE1] rounded-full text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
          />
        </div>

        <div
          role="group"
          aria-label="Filter users"
          className="inline-flex items-center gap-1 p-1 bg-[#E4E6EB] rounded-xl overflow-x-auto"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'active', label: 'Active' },
              { id: 'restricted', label: `Blocked (${counts.restricted})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] ${
                filter === tab.id
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {actionNotice && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 border ${
            actionNotice.type === 'success'
              ? 'bg-[#E7F3FF] border-[#1877F2]/25 text-[#1877F2]'
              : 'bg-white border-[#E4E6EB] text-[#050505]'
          }`}
        >
          <span>{actionNotice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            aria-label="Dismiss notice"
            className="text-current opacity-70 hover:opacity-100 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Users / Members List */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#050505]">
            {panelView === 'members' ? (
              <Users className="w-4 h-4 text-[#1877F2]" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#1877F2]" />
            )}
            <span>
              {panelView === 'members'
                ? 'MirBook Members Directory'
                : 'MirBook User Approvals & Moderation'}
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#65676B]">
            {filteredUsers.length} shown
          </span>
        </div>

        {loading ? (
          <div className="divide-y divide-[#E4E6EB]/70">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 bg-[#E4E6EB] rounded animate-pulse" />
                  <div className="h-3 w-64 max-w-full bg-[#F0F2F5] rounded animate-pulse" />
                </div>
                <div className="h-8 w-24 bg-[#F0F2F5] rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-[#050505]">No matching members</p>
            <p className="text-xs text-[#65676B] mt-1">
              Registered members will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4E6EB]/70">
            {filteredUsers.map((item) => {
              const isBusy = busyUid === item.uid;
              const isSelfAdmin = item.role === 'super_admin';
              const isConfirmingDelete = confirmDeleteUid === item.uid;
              const isBlockedStatus =
                item.status === 'rejected' ||
                item.status === 'suspended' ||
                item.status === 'temp_blocked' ||
                item.status === 'blocked';

              return (
                <li
                  key={item.uid}
                  className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F0F2F5]/60 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onViewProfile(item.uid)}
                      className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
                      title={`Open ${item.fullName}'s profile silently`}
                    >
                      <MemberAvatar
                        name={item.fullName}
                        photoURL={item.photoURL}
                        isActive={item.status === 'active'}
                        size="xl"
                      />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onViewProfile(item.uid)}
                          className="text-sm font-semibold text-[#050505] hover:text-[#1877F2] hover:underline truncate text-left"
                        >
                          {item.fullName}
                        </button>
                        <MemberBadges
                          isActive={item.status === 'active'}
                          emailVerified={item.emailVerified}
                        />
                        <span className="text-xs font-mono text-[#65676B]">
                          @{item.username}
                        </span>
                        <span aria-hidden="true" className="text-[#DADDE1]">
                          ·
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            item.status === 'active'
                              ? 'text-[#31A24C]'
                              : item.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-[#E41E3F]'
                          }`}
                        >
                          {item.status === 'temp_blocked'
                            ? `Temp Blocked (${formatRemainingTime(item.blockedUntil)})`
                            : item.status === 'blocked'
                              ? 'Blocked'
                              : item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-[#65676B] mt-1 flex-wrap">
                        <span className="font-mono text-[#050505] break-all">{item.email}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.authProvider === 'google' ? 'Google Auth' : 'Password Signup'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Joined {formatDate(item.createdAt)}
                        </span>
                      </div>

                      {(item.status === 'temp_blocked' || item.status === 'blocked') && (
                        <div className="mt-1.5 text-xs text-[#E41E3F] flex items-center gap-2 flex-wrap">
                          {item.status === 'temp_blocked' && item.blockedUntil && (
                            <span>Until {formatDateTime(item.blockedUntil)}</span>
                          )}
                          {item.blockReason && (
                            <span className="text-[#65676B]">Reason: {item.blockReason}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onViewProfile(item.uid)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#1877F2] bg-[#E7F3FF] rounded-lg hover:bg-[#DBEAFE] transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open ID</span>
                    </button>

                    {!isSelfAdmin && item.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void updateUserStatus(item, 'active')}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#42B72A] rounded-lg hover:bg-[#36A420] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void updateUserStatus(item, 'rejected')}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </>
                    )}

                    {!isSelfAdmin && item.status === 'active' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setTempBlockTarget(item);
                            setTempBlockHours(24);
                            setTempBlockReason('');
                          }}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Temp Block</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setPermBlockTarget(item);
                            setPermBlockReason('');
                          }}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E41E3F] bg-[#FFECEF] border border-[#E41E3F]/20 rounded-lg hover:bg-[#FFD9E0] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Block</span>
                        </button>
                      </>
                    )}

                    {!isSelfAdmin && item.status === 'temp_blocked' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setPermBlockTarget(item);
                          setPermBlockReason(item.blockReason ?? '');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E41E3F] bg-[#FFECEF] border border-[#E41E3F]/20 rounded-lg hover:bg-[#FFD9E0] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </button>
                    )}

                    {!isSelfAdmin && isBlockedStatus && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void updateUserStatus(item, 'active')}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>
                          {item.status === 'temp_blocked' || item.status === 'blocked'
                            ? 'Unblock'
                            : 'Activate'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryUid(item.uid);
                        setPanelView('recovery');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
                      title={`Inspect & recover @${item.username}'s chats, audio, and posts`}
                    >
                      <History className="w-3.5 h-3.5 text-[#1877F2]" />
                      <span>Backup</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenUserDatabase(item.uid)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
                    >
                      <Database className="w-3.5 h-3.5 text-[#1877F2]" />
                      <span>Data</span>
                    </button>

                    {!isSelfAdmin &&
                      (isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteUser(item.uid)}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#E41E3F] rounded-lg hover:bg-[#C81835] inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteUid(null)}
                            aria-label="Cancel delete"
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteUid(item.uid)}
                          aria-label={`Delete ${item.username}`}
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
        </>
      )}

      {/* Temporary Block Modal */}
      {tempBlockTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="temp-block-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmTempBlock}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E4E6EB] shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="temp-block-title" className="text-base font-bold text-[#050505]">
                    Temporary Block
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    @{tempBlockTarget.username} · {tempBlockTarget.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTempBlockTarget(null)}
                className="p-1.5 rounded-full text-[#65676B] hover:bg-[#F0F2F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#050505] mb-2">Block duration</p>
              <div className="grid grid-cols-3 gap-2">
                {TEMP_BLOCK_DURATIONS.map((opt) => (
                  <button
                    key={opt.hours}
                    type="button"
                    onClick={() => setTempBlockHours(opt.hours)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      tempBlockHours === opt.hours
                        ? 'bg-[#1877F2] text-white border-[#1877F2]'
                        : 'bg-[#F0F2F5] text-[#050505] border-[#E4E6EB] hover:bg-[#E4E6EB]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="temp-block-reason"
                className="block text-xs font-semibold text-[#050505] mb-1.5"
              >
                Reason (optional)
              </label>
              <input
                id="temp-block-reason"
                type="text"
                value={tempBlockReason}
                maxLength={SCHEMA_LIMITS.BLOCK_REASON_MAX}
                onChange={(e) => setTempBlockReason(e.target.value)}
                placeholder="Reason shown on member restriction screen"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#F0F2F5] border border-[#DADDE1] rounded-lg text-[#050505] focus:outline-none focus:border-[#1877F2] focus:bg-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTempBlockTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-[#050505] bg-[#E4E6EB] hover:bg-[#D8DADF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700"
              >
                Apply Temp Block
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Permanent Block Modal */}
      {permBlockTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="perm-block-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmPermBlock}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E4E6EB] shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#FFECEF] text-[#E41E3F] flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="perm-block-title" className="text-base font-bold text-[#050505]">
                    Block Member
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    @{permBlockTarget.username} · {permBlockTarget.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPermBlockTarget(null)}
                className="p-1.5 rounded-full text-[#65676B] hover:bg-[#F0F2F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#65676B]">
              This immediately blocks @{permBlockTarget.username} from accessing MirBook until you
              unblock their account.
            </p>

            <div>
              <label
                htmlFor="perm-block-reason"
                className="block text-xs font-semibold text-[#050505] mb-1.5"
              >
                Reason (optional)
              </label>
              <input
                id="perm-block-reason"
                type="text"
                value={permBlockReason}
                maxLength={SCHEMA_LIMITS.BLOCK_REASON_MAX}
                onChange={(e) => setPermBlockReason(e.target.value)}
                placeholder="Reason shown on member restriction screen"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#F0F2F5] border border-[#DADDE1] rounded-lg text-[#050505] focus:outline-none focus:border-[#1877F2] focus:bg-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPermBlockTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-[#050505] bg-[#E4E6EB] hover:bg-[#D8DADF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#E41E3F] hover:bg-[#C81835]"
              >
                Block Member
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
