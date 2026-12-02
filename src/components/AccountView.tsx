import { useEffect, useState, type FormEvent } from 'react';
import { Check, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SCHEMA_LIMITS } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

export function AccountView() {
  const { user, profile, isSuperAdmin, updateFullName, signOut } = useAuth();
  const [nameInput, setNameInput] = useState(profile?.fullName ?? user?.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.fullName) {
      setNameInput(profile.fullName);
    }
  }, [profile?.fullName]);

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSavedNotice(false);
    setSaving(true);

    try {
      await updateFullName(nameInput);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update full name.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-4 min-w-0">
            {profile?.photoURL || user?.photoURL ? (
              <img
                src={profile?.photoURL || user?.photoURL || ''}
                alt={profile?.fullName || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center text-base font-semibold shrink-0">
                {(profile?.fullName || user?.email || 'M').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  {profile?.fullName || user?.displayName || 'MirBook User'}
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  @{profile?.username || 'user'}
                </span>
              </div>
              <p className="text-sm text-slate-600 truncate">
                {profile?.email || user?.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleProfileSave(e)} className="pt-6 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="full-name-input" className="text-sm font-medium text-slate-700">
                Full Name
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {nameInput.trim().length}/{SCHEMA_LIMITS.FULL_NAME_MAX}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                id="full-name-input"
                type="text"
                required
                maxLength={SCHEMA_LIMITS.FULL_NAME_MAX}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>{saving ? 'Saving...' : 'Save Name'}</span>
                )}
              </button>
            </div>
            {errorMessage && (
              <p role="alert" className="text-xs text-red-600 mt-2">
                {errorMessage}
              </p>
            )}
          </div>
        </form>

        <dl className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Role</dt>
            <dd className="mt-1 font-medium text-slate-900">
              {isSuperAdmin ? 'Super Admin' : 'Member'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Status</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 capitalize">
              <ShieldCheck className="w-4 h-4" />
              <span>{profile?.status ?? 'active'}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">User ID</dt>
            <dd className="font-mono text-xs text-slate-700 mt-1 truncate">{user?.uid}</dd>
          </div>
        </dl>
      </section>

      <PWAInstallButton variant="card" />

      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h3 className="text-sm font-semibold text-slate-900 mb-2">
          Firebase & Vercel Setup Notes
        </h3>
        <ol className="space-y-2 text-sm text-slate-600 list-decimal list-inside leading-relaxed">
          <li>
            In <span className="font-medium text-slate-800">Firebase Console &gt; Authentication &gt; Sign-in method</span>,
            ensure both <span className="font-medium text-slate-800">Google</span> and{' '}
            <span className="font-medium text-slate-800">Email/Password</span> providers are enabled
            so new profiles can sign up with email and password.
          </li>
          <li>
            Under <span className="font-medium text-slate-800">Authentication &gt; Settings &gt; Authorized domains</span>,
            add your deployed <span className="font-mono text-slate-800">.vercel.app</span> domain.
          </li>
        </ol>
      </section>
    </div>
  );
}
