import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  Database,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth, type UserProfile, type UserStatus } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType, SUPER_ADMIN_EMAIL } from '../lib/firebase';
import { MemberBadges } from './MemberBadges';

type UserFilter = 'all' | 'pending' | 'active' | 'restricted';

interface SuperAdminDashboardProps {
  onOpenUserDatabase: (uid: string) => void;
}

function formatDate(ts: Timestamp | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(ts.toDate());
}

export function SuperAdminDashboard({ onOpenUserDatabase }: SuperAdminDashboardProps) {
  const { user, isSuperAdmin } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<UserFilter>('all');
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'neutral'; text: string } | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);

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
            status:
              data.status === 'active' ||
              data.status === 'rejected' ||
              data.status === 'suspended'
                ? data.status
                : 'pending',
            authProvider: data.authProvider === 'google' ? 'google' : 'password',
            emailVerified: Boolean(data.emailVerified),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
            coverURL: typeof data.coverURL === 'string' ? data.coverURL : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
            approvedAt: data.approvedAt instanceof Timestamp ? data.approvedAt : null,
            approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });

        list.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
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
  }, [user, isSuperAdmin]);

  const counts = useMemo(() => {
    const pending = users.filter((u) => u.status === 'pending').length;
    const active = users.filter((u) => u.status === 'active').length;
    return { total: users.length, pending, active };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((item) => {
      if (filter === 'pending' && item.status !== 'pending') return false;
      if (filter === 'active' && item.status !== 'active') return false;
      if (
        filter === 'restricted' &&
        item.status !== 'rejected' &&
        item.status !== 'suspended'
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

  async function updateUserStatus(target: UserProfile, nextStatus: UserStatus) {
    if (!user || !isSuperAdmin) return;
    setBusyUid(target.uid);
    const docPath = `users/${target.uid}`;
    try {
      const userPayload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'active') {
        userPayload.approvedAt = serverTimestamp();
        userPayload.approvedBy = SUPER_ADMIN_EMAIL;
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
            ? 'approved'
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

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5">
          <p className="text-xs font-medium text-[#65676B]">Pending Approvals</p>
          <p className="text-2xl font-bold text-[#050505] font-mono tabular-nums mt-1">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5">
          <p className="text-xs font-medium text-[#65676B]">Active Members</p>
          <p className="text-2xl font-bold text-[#31A24C] font-mono tabular-nums mt-1">
            {counts.active}
          </p>
        </div>
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5">
          <p className="text-xs font-medium text-[#65676B]">Total Registered Profiles</p>
          <p className="text-2xl font-bold text-[#1877F2] font-mono tabular-nums mt-1">
            {counts.total}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by username, name, or email"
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
              { id: 'restricted', label: 'Restricted' },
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

      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#050505]">
            <ShieldCheck className="w-4 h-4 text-[#1877F2]" />
            <span>MirBook User Approvals & Accounts</span>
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
            <p className="text-sm font-semibold text-[#050505]">No matching users</p>
            <p className="text-xs text-[#65676B] mt-1">
              New profile signups will appear here for your approval.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4E6EB]/70">
            {filteredUsers.map((item) => {
              const isBusy = busyUid === item.uid;
              const isSelfAdmin = item.role === 'super_admin';
              const isConfirmingDelete = confirmDeleteUid === item.uid;

              return (
                <li
                  key={item.uid}
                  className="px-4 sm:px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#F0F2F5]/60 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {item.photoURL ? (
                      <img
                        src={item.photoURL}
                        alt={item.fullName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        {item.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#050505] truncate">
                          {item.fullName}
                        </span>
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
                          className={`text-xs font-semibold capitalize ${
                            item.status === 'active'
                              ? 'text-[#31A24C]'
                              : item.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-[#E41E3F]'
                          }`}
                        >
                          {item.status}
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
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap gap-2 shrink-0">
                    {!isSelfAdmin && item.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void updateUserStatus(item, 'active')}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#42B72A] rounded-lg hover:bg-[#36A420] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void updateUserStatus(item, 'rejected')}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </>
                    )}

                    {!isSelfAdmin && item.status === 'active' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void updateUserStatus(item, 'suspended')}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Suspend</span>
                      </button>
                    )}

                    {!isSelfAdmin &&
                      (item.status === 'rejected' || item.status === 'suspended') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void updateUserStatus(item, 'active')}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Activate</span>
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => onOpenUserDatabase(item.uid)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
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
                            className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-white bg-[#E41E3F] rounded-lg hover:bg-[#C81835] inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteUid(null)}
                            aria-label="Cancel delete"
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5]"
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
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors"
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
    </div>
  );
}
