import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Database,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Plus,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { AudioCallOverlay } from './components/AudioCallOverlay';
import { AuthView } from './components/AuthView';
import { DatabaseView } from './components/DatabaseView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FacebookProfileView } from './components/FacebookProfileView';
import { FeedView } from './components/FeedView';
import { MemberBadges } from './components/MemberBadges';
import { MembersMessagesView } from './components/MembersMessagesView';
import { MirBookLogo } from './components/MirBookLogo';
import { type NotificationItem, NotificationsView } from './components/NotificationsView';
import { OnlineGuardBanner } from './components/OnlineGuardBanner';
import { PendingApprovalView } from './components/PendingApprovalView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { type AppSection } from './components/WorkspaceView';
import { AudioCallProvider, useAudioCall } from './contexts/AudioCallContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DirectoryProvider, useDirectory } from './contexts/DirectoryContext';
import { db, handleFirestoreError, OperationType } from './lib/firebase';

function parseNotificationType(raw: string): NotificationItem['type'] {
  if (
    raw === 'profile_visit' ||
    raw === 'post_like' ||
    raw === 'post_comment' ||
    raw === 'comment_reply' ||
    raw === 'friend_request' ||
    raw === 'friend_accept' ||
    raw === 'follow'
  ) {
    return raw;
  }
  return 'message';
}

function AppShell() {
  const { user, profile, authReady, profileReady, isSuperAdmin, signOut } = useAuth();
  const { startAudioCall } = useAudioCall();
  const { resolveMember } = useDirectory();
  const [activeSection, setActiveSection] = useState<AppSection>('feed');
  const [createSignal, setCreateSignal] = useState(0);
  const [adminSelectedUid, setAdminSelectedUid] = useState<string | undefined>(undefined);

  const [chatPeerUid, setChatPeerUid] = useState<string | null>(null);
  const [viewingProfileUid, setViewingProfileUid] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [toastNotification, setToastNotification] = useState<NotificationItem | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);

  const knownNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifsLoadedRef = useRef(false);

  useEffect(() => {
    if (isSuperAdmin) {
      setActiveSection('admin');
      if (user) {
        setAdminSelectedUid((prev) => prev ?? user.uid);
      }
    } else {
      setActiveSection('feed');
      setAdminSelectedUid(undefined);
    }
  }, [isSuperAdmin, user]);

  // Guard: never allow non-admin users onto database, admin, or members sections
  useEffect(() => {
    if (
      !isSuperAdmin &&
      (activeSection === 'database' || activeSection === 'admin' || activeSection === 'members')
    ) {
      setActiveSection('feed');
    }
  }, [isSuperAdmin, activeSection]);

  // Real-time notifications listener for active users & Super Admin
  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) {
      setNotifications([]);
      setNotificationsLoading(false);
      knownNotifIdsRef.current.clear();
      initialNotifsLoadedRef.current = false;
      return;
    }

    if (!isSuperAdmin && profile.status !== 'active') {
      return;
    }

    setNotificationsLoading(true);
    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      notifQuery,
      (snapshot) => {
        const list: NotificationItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          const type = parseNotificationType(String(data.type ?? 'message'));

          return {
            id: d.id,
            recipientUid: String(data.recipientUid ?? user.uid),
            senderUid: String(data.senderUid ?? ''),
            senderName: String(data.senderName ?? 'Member'),
            senderUsername: String(data.senderUsername ?? 'member'),
            senderPhotoURL:
              typeof data.senderPhotoURL === 'string' ? data.senderPhotoURL : undefined,
            type,
            text: String(data.text ?? ''),
            targetId: typeof data.targetId === 'string' ? data.targetId : undefined,
            visitDurationSec:
              typeof data.visitDurationSec === 'number' ? data.visitDurationSec : undefined,
            isRead: Boolean(data.isRead),
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });

        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())
        );

        if (!initialNotifsLoadedRef.current) {
          for (const item of list) {
            knownNotifIdsRef.current.add(item.id);
          }
          initialNotifsLoadedRef.current = true;
        } else {
          const newestUnread = list.find(
            (item) => !item.isRead && !knownNotifIdsRef.current.has(item.id)
          );
          for (const item of list) {
            knownNotifIdsRef.current.add(item.id);
          }
          if (newestUnread) {
            setToastNotification(newestUnread);
          }
        }

        setNotifications(list);
        setNotificationsLoading(false);
      },
      (error) => {
        setNotificationsLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'notifications');
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile, isSuperAdmin]);

  useEffect(() => {
    if (!toastNotification) return;
    const timer = window.setTimeout(() => {
      setToastNotification(null);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [toastNotification]);

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen bg-[#F0F2F5] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-semibold text-[#65676B]">
          <MirBookLogo size="sm" />
          <span>Loading MirBook...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  if (!isSuperAdmin && profile?.status !== 'active') {
    return <PendingApprovalView />;
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: { id: AppSection; label: string; shortLabel: string; icon: typeof LayoutGrid }[] =
    isSuperAdmin
      ? [
          { id: 'admin', label: 'Super Admin', shortLabel: 'Admin', icon: ShieldCheck },
          { id: 'members', label: 'Members', shortLabel: 'Members', icon: Users },
          { id: 'feed', label: 'Feed', shortLabel: 'Feed', icon: LayoutGrid },
          { id: 'messages', label: 'Messages', shortLabel: 'Chat', icon: MessageSquare },
          { id: 'database', label: 'Database', shortLabel: 'Data', icon: Database },
          { id: 'account', label: 'Profile', shortLabel: 'Profile', icon: User },
        ]
      : [
          { id: 'feed', label: 'Feed', shortLabel: 'Feed', icon: LayoutGrid },
          { id: 'messages', label: 'Messages', shortLabel: 'Messages', icon: MessageSquare },
          { id: 'notifications', label: 'Alerts', shortLabel: 'Alerts', icon: Bell },
          { id: 'account', label: 'Profile', shortLabel: 'Profile', icon: User },
        ];

  const sectionTitle = viewingProfileUid
    ? 'Member Profile'
    : activeSection === 'notifications'
      ? 'Notifications'
      : navItems.find((item) => item.id === activeSection)?.label ?? 'Feed';

  const handleSelectSection = (section: AppSection) => {
    setViewingProfileUid(null);
    setActiveSection(section);
  };

  const handleHeaderAction = () => {
    if (!isSuperAdmin) return;
    setViewingProfileUid(null);
    setActiveSection('database');
    setCreateSignal((prev) => prev + 1);
  };

  const handleOpenUserDatabase = (targetUid: string) => {
    if (!isSuperAdmin) return;
    setViewingProfileUid(null);
    setAdminSelectedUid(targetUid);
    setActiveSection('database');
  };

  const handleOpenChat = (peerUid: string) => {
    setViewingProfileUid(null);
    setChatPeerUid(peerUid);
    setActiveSection('messages');
  };

  const handleOpenMemberProfile = (uid: string) => {
    if (uid === user.uid) {
      handleSelectSection('account');
    } else {
      setViewingProfileUid(uid);
    }
  };

  const handleToastClick = (item: NotificationItem) => {
    setToastNotification(null);
    if (!item.isRead) {
      void updateDoc(doc(db, 'notifications', item.id), {
        isRead: true,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    if (item.type === 'message') {
      handleOpenChat(item.senderUid);
    } else if (
      item.type === 'profile_visit' ||
      item.type === 'friend_request' ||
      item.type === 'friend_accept' ||
      item.type === 'follow'
    ) {
      handleOpenMemberProfile(item.senderUid);
    } else {
      handleSelectSection('feed');
    }
  };

  const toastMember = toastNotification
    ? resolveMember(toastNotification.senderUid, {
        fullName: toastNotification.senderName,
        username: toastNotification.senderUsername,
        photoURL: toastNotification.senderPhotoURL,
      })
    : null;

  return (
    <div className="min-h-screen bg-[#F0F2F5] flex flex-col lg:flex-row">
      <OnlineGuardBanner />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-[#E4E6EB]">
        <div className="h-14 px-5 border-b border-[#E4E6EB] flex items-center gap-2.5">
          <MirBookLogo size="sm" />
          <span className="text-lg font-extrabold tracking-tight text-[#1877F2] whitespace-nowrap shrink-0">
            MirBook
          </span>
        </div>

        <nav aria-label="Primary" className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !viewingProfileUid && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between gap-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] ${
                  isActive
                    ? 'bg-[#E7F3FF] text-[#1877F2]'
                    : 'text-[#050505] hover:bg-[#F0F2F5]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#1877F2]' : 'text-[#65676B]'
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full bg-[#E41E3F] text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E4E6EB] space-y-2">
          <div className="px-1">
            <PWAInstallButton variant="compact" />
          </div>
          <div className="px-3 py-2 flex items-center gap-2.5">
            {profile?.photoURL || user.photoURL ? (
              <img
                src={profile?.photoURL || user.photoURL || ''}
                alt={profile?.fullName || 'Avatar'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-[#E4E6EB] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                {(profile?.fullName || user.displayName || 'M').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="text-xs font-semibold text-[#050505] truncate">
                  {profile?.fullName || user.displayName || 'User'}
                </p>
                <MemberBadges
                  isActive={profile?.status === 'active'}
                  emailVerified={Boolean(profile?.emailVerified)}
                />
              </div>
              <p className="text-xs text-[#65676B] truncate">
                {isSuperAdmin ? 'Super Admin' : `@${profile?.username || 'member'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-[#050505] bg-[#E4E6EB] hover:bg-[#D8DADF] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-h-screen">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.05)] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden flex items-center gap-2 shrink-0">
              <MirBookLogo size="sm" />
              <span className="text-base font-extrabold tracking-tight text-[#1877F2] whitespace-nowrap">
                MirBook
              </span>
              <span aria-hidden="true" className="text-[#DADDE1]">
                /
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-bold text-[#050505] truncate">
              {sectionTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectSection('notifications')}
              aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
              className={`relative min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full transition-colors ${
                !viewingProfileUid && activeSection === 'notifications'
                  ? 'bg-[#E7F3FF] text-[#1877F2]'
                  : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF]'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E41E3F] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleHeaderAction}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Record</span>
              </button>
            )}
          </div>
        </header>

        {/* Live Floating Notification Toast */}
        {toastNotification && toastMember && (
          <div className="fixed top-16 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm bg-white border border-[#E4E6EB] rounded-xl p-3.5 shadow-lg flex items-start gap-3">
            <button
              type="button"
              onClick={() => handleToastClick(toastNotification)}
              className="flex items-start gap-3 flex-1 min-w-0 text-left"
            >
              {toastMember.photoURL ? (
                <img
                  src={toastMember.photoURL}
                  alt={toastMember.fullName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {toastMember.fullName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#050505] truncate">
                  {toastMember.fullName}
                </p>
                <p className="text-xs text-[#65676B] mt-0.5 line-clamp-2">
                  {toastNotification.text}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setToastNotification(null)}
              aria-label="Dismiss notification"
              className="p-1 text-[#65676B] hover:text-[#050505] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Content Canvas */}
        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 lg:pb-10">
          {viewingProfileUid ? (
            <FacebookProfileView
              targetUid={viewingProfileUid}
              onBack={() => setViewingProfileUid(null)}
              onViewProfile={handleOpenMemberProfile}
              onMessageMember={handleOpenChat}
              onStartAudioCall={(peer) => void startAudioCall(peer)}
            />
          ) : (
            <>
              {(activeSection === 'admin' || activeSection === 'members') && isSuperAdmin && (
                <SuperAdminDashboard
                  initialView={activeSection === 'members' ? 'members' : 'approvals'}
                  onOpenUserDatabase={handleOpenUserDatabase}
                  onViewProfile={handleOpenMemberProfile}
                />
              )}
              {activeSection === 'feed' && (
                <FeedView onViewProfile={handleOpenMemberProfile} />
              )}
              {activeSection === 'messages' && (
                <MembersMessagesView
                  initialPeerUid={chatPeerUid}
                  onClearInitialPeer={() => setChatPeerUid(null)}
                  onViewProfile={handleOpenMemberProfile}
                />
              )}
              {activeSection === 'notifications' && (
                <NotificationsView
                  notifications={notifications}
                  loading={notificationsLoading}
                  onOpenChat={handleOpenChat}
                  onViewProfile={handleOpenMemberProfile}
                  onOpenFeed={() => handleSelectSection('feed')}
                />
              )}
              {activeSection === 'database' && isSuperAdmin && (
                <DatabaseView
                  openCreateSignal={createSignal}
                  selectedOwnerId={adminSelectedUid}
                  onSelectOwnerId={setAdminSelectedUid}
                />
              )}
              {activeSection === 'account' && (
                <FacebookProfileView
                  targetUid={user.uid}
                  onViewProfile={handleOpenMemberProfile}
                  onMessageMember={handleOpenChat}
                  onStartAudioCall={(peer) => void startAudioCall(peer)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E4E6EB] pb-safe"
      >
        <div
          className={`grid h-16 items-center ${
            navItems.length === 6
              ? 'grid-cols-6'
              : navItems.length === 5
                ? 'grid-cols-5'
                : 'grid-cols-4'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !viewingProfileUid && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`relative min-h-[44px] h-full flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1877F2] ${
                  isActive ? 'text-[#1877F2]' : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" strokeWidth={isActive ? 2.25 : 1.75} />
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-[#E41E3F] text-white text-[9px] font-mono font-bold flex items-center justify-center">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <AudioCallOverlay />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DirectoryProvider>
          <AudioCallProvider>
            <AppShell />
          </AudioCallProvider>
        </DirectoryProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
