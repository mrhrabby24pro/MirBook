import { useEffect, useState } from 'react';
import {
  Database,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Plus,
  ShieldCheck,
  User,
} from 'lucide-react';
import { AccountView } from './components/AccountView';
import { AuthView } from './components/AuthView';
import { DatabaseView } from './components/DatabaseView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MemberBadges } from './components/MemberBadges';
import { MembersMessagesView } from './components/MembersMessagesView';
import { MirBookLogo } from './components/MirBookLogo';
import { OnlineGuardBanner } from './components/OnlineGuardBanner';
import { PendingApprovalView } from './components/PendingApprovalView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { type AppSection, WorkspaceView } from './components/WorkspaceView';
import { AuthProvider, useAuth } from './contexts/AuthContext';

function AppShell() {
  const { user, profile, authReady, profileReady, isSuperAdmin, signOut } = useAuth();
  const [activeSection, setActiveSection] = useState<AppSection>('workspace');
  const [createSignal, setCreateSignal] = useState(0);
  const [adminSelectedUid, setAdminSelectedUid] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (isSuperAdmin) {
      setActiveSection('admin');
      if (user) {
        setAdminSelectedUid((prev) => prev ?? user.uid);
      }
    } else {
      setActiveSection('workspace');
      setAdminSelectedUid(undefined);
    }
  }, [isSuperAdmin, user]);

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-500">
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

  const navItems: { id: AppSection; label: string; icon: typeof LayoutGrid }[] = isSuperAdmin
    ? [
        { id: 'admin', label: 'Super Admin', icon: ShieldCheck },
        { id: 'messages', label: 'Messages', icon: MessageSquare },
        { id: 'database', label: 'Database', icon: Database },
        { id: 'account', label: 'Profile', icon: User },
      ]
    : [
        { id: 'workspace', label: 'Dashboard', icon: LayoutGrid },
        { id: 'messages', label: 'Messages', icon: MessageSquare },
        { id: 'database', label: 'Database', icon: Database },
        { id: 'account', label: 'Profile', icon: User },
      ];

  const sectionTitle =
    navItems.find((item) => item.id === activeSection)?.label ?? 'Dashboard';

  const handleHeaderAction = () => {
    setActiveSection('database');
    setCreateSignal((prev) => prev + 1);
  };

  const handleOpenUserDatabase = (targetUid: string) => {
    setAdminSelectedUid(targetUid);
    setActiveSection('database');
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <OnlineGuardBanner />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <MirBookLogo size="sm" />
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            MirBook
          </span>
        </div>

        <nav aria-label="Primary" className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <div className="px-1">
            <PWAInstallButton variant="compact" />
          </div>
          <div className="px-3 py-2 flex items-center gap-2.5">
            {profile?.photoURL || user.photoURL ? (
              <img
                src={profile?.photoURL || user.photoURL || ''}
                alt={profile?.fullName || 'Avatar'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                {(profile?.fullName || user.displayName || 'M').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {profile?.fullName || user.displayName || 'User'}
                </p>
                <MemberBadges
                  isActive={profile?.status === 'active'}
                  emailVerified={Boolean(profile?.emailVerified)}
                />
              </div>
              <p className="text-xs text-slate-500 truncate">
                {isSuperAdmin ? 'Super Admin' : `@${profile?.username || 'member'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-h-screen">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 h-13 lg:h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden flex items-center gap-2 shrink-0">
              <MirBookLogo size="sm" />
              <span className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
                MirBook
              </span>
              <span aria-hidden="true" className="text-slate-300">
                /
              </span>
            </div>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {sectionTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleHeaderAction}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Record</span>
            </button>
          </div>
        </header>

        {/* Content Canvas */}
        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 lg:pb-10">
          {activeSection === 'admin' && isSuperAdmin && (
            <SuperAdminDashboard onOpenUserDatabase={handleOpenUserDatabase} />
          )}
          {activeSection === 'workspace' && !isSuperAdmin && (
            <WorkspaceView onNavigate={setActiveSection} />
          )}
          {activeSection === 'messages' && <MembersMessagesView />}
          {activeSection === 'database' && (
            <DatabaseView
              openCreateSignal={createSignal}
              selectedOwnerId={adminSelectedUid}
              onSelectOwnerId={setAdminSelectedUid}
            />
          )}
          {activeSection === 'account' && <AccountView />}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600 ${
                  isActive ? 'text-indigo-600' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2.25 : 1.75} />
                <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
