import { ArrowRight, MessageSquare, Newspaper, UserCog } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { MemberBadges } from './MemberBadges';
import { PWAInstallButton } from './PWAInstallButton';

export type AppSection =
  | 'admin'
  | 'members'
  | 'feed'
  | 'messages'
  | 'notifications'
  | 'database'
  | 'account';

interface WorkspaceViewProps {
  onNavigate: (section: AppSection) => void;
}

export function WorkspaceView({ onNavigate }: WorkspaceViewProps) {
  const { profile, user } = useAuth();
  const displayName = profile?.fullName || user?.displayName || 'there';
  const firstName = displayName.split(' ')[0];

  return (
    <div className="space-y-8">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
          {profile?.photoURL || user?.photoURL ? (
            <img
              src={profile?.photoURL || user?.photoURL || ''}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-slate-900 text-white flex items-center justify-center text-lg font-semibold shrink-0">
              {displayName.charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-slate-900">{displayName}</span>
              <MemberBadges
                isActive={profile?.status === 'active'}
                emailVerified={Boolean(profile?.emailVerified)}
                size="md"
                showLabels
              />
            </div>
            <p className="text-xs font-mono text-slate-500 mt-0.5">
              @{profile?.username || 'member'}
            </p>
          </div>
        </div>

        <div className="max-w-2xl">
          <h2
            className="text-xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-3"
            style={{ textWrap: 'balance' }}
          >
            Welcome, {firstName}. Your MirBook account is active.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-8">
            Share posts and photos on the community feed, send text or voice messages to active
            members, and customize your profile details.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('feed')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <Newspaper className="w-4 h-4" />
              <span>Open Community Feed</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('messages')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Messages</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <UserCog className="w-4 h-4" />
              <span>Edit Profile</span>
            </button>
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </div>
    </div>
  );
}
