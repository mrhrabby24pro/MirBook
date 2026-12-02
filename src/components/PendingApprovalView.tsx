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
    <div className="min-h-screen bg-[#F0F2F5] flex flex-col">
      <OnlineGuardBanner />

      <header className="h-14 border-b border-[#E4E6EB] bg-white px-4 sm:px-8 flex items-center justify-between gap-8 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <MirBookLogo size="sm" />
          <span className="text-lg font-bold tracking-tight text-[#1877F2]">MirBook</span>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-[#DADDE1] rounded-xl p-6 sm:p-8 text-center shadow-[0_1px_4px_rgba(0,0,0,0.08)]">
          <div
            className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-5 ${
              isRejectedOrSuspended
                ? 'bg-red-50 text-red-600'
                : 'bg-[#E7F3FF] text-[#1877F2]'
            }`}
          >
            {isRejectedOrSuspended ? (
              <ShieldAlert className="w-6 h-6" />
            ) : (
              <Clock className="w-6 h-6" />
            )}
          </div>

          <h1 className="text-xl font-bold text-[#050505] mb-2">
            {isRejectedOrSuspended ? 'Account Access Restricted' : 'Waiting for Admin Approval'}
          </h1>

          <p className="text-sm text-[#65676B] leading-relaxed mb-6">
            {isRejectedOrSuspended ? (
              <>
                Your profile status is currently{' '}
                <span className="font-semibold text-[#050505] capitalize">{status}</span>. Please
                contact <span className="font-mono text-xs">{SUPER_ADMIN_EMAIL}</span> for details.
              </>
            ) : (
              <>
                Your profile <span className="font-semibold text-[#050505]">@{profile?.username}</span>{' '}
                has been created. Once the Super Admin ({SUPER_ADMIN_EMAIL}) approves your signup,
                your account will unlock automatically.
              </>
            )}
          </p>

          <div className="bg-[#F0F2F5] border border-[#E4E6EB] rounded-xl p-4 text-left space-y-1.5 text-xs mb-6">
            <div className="flex justify-between gap-2">
              <span className="text-[#65676B]">Full Name</span>
              <span className="font-semibold text-[#050505] truncate">
                {profile?.fullName || user?.displayName || '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#65676B]">Email</span>
              <span className="font-mono text-[#050505] truncate">
                {profile?.email || user?.email}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#65676B]">Status</span>
              <span className="font-semibold text-[#1877F2] capitalize">{status}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full min-h-[44px] px-4 py-2 text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors"
          >
            Sign Out
          </button>
        </div>
      </main>
    </div>
  );
}
