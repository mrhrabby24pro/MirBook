import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SUPER_ADMIN_EMAIL } from '../lib/firebase';
import { MirBookLogo } from './MirBookLogo';
import { OnlineGuardBanner } from './OnlineGuardBanner';

export function PendingApprovalView() {
  const { profile, user, signOut } = useAuth();
  const status = profile?.status ?? 'pending';
  const isRejectedOrSuspended = status === 'rejected' || status === 'suspended';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <OnlineGuardBanner />

      <header className="h-14 border-b border-slate-200 bg-white px-4 sm:px-8 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <MirBookLogo size="sm" />
          <span className="text-base font-bold tracking-tight text-slate-900">MirBook</span>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-5 ${
              isRejectedOrSuspended
                ? 'bg-red-50 text-red-600'
                : 'bg-amber-50 text-amber-600'
            }`}
          >
            {isRejectedOrSuspended ? (
              <ShieldAlert className="w-6 h-6" />
            ) : (
              <Clock className="w-6 h-6" />
            )}
          </div>

          <h1 className="text-xl font-bold text-slate-900 mb-2">
            {isRejectedOrSuspended ? 'Account Access Restricted' : 'Waiting for Admin Approval'}
          </h1>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            {isRejectedOrSuspended ? (
              <>
                Your profile status is currently{' '}
                <span className="font-semibold text-slate-900 capitalize">{status}</span>. Please
                contact <span className="font-mono text-xs">{SUPER_ADMIN_EMAIL}</span> for details.
              </>
            ) : (
              <>
                Your profile <span className="font-semibold text-slate-900">@{profile?.username}</span>{' '}
                has been created. Once the Super Admin ({SUPER_ADMIN_EMAIL}) approves your signup,
                your dashboard will unlock automatically.
              </>
            )}
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-1.5 text-xs mb-6">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Full Name</span>
              <span className="font-medium text-slate-900 truncate">
                {profile?.fullName || user?.displayName || '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Email</span>
              <span className="font-mono text-slate-800 truncate">
                {profile?.email || user?.email}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Status</span>
              <span className="font-medium text-slate-900 capitalize">{status}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </main>
    </div>
  );
}
