import { useEffect, useState, type FormEvent } from 'react';
import { Check, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SCHEMA_LIMITS } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

export function AccountView() {
  const { user, profile, updateDisplayName, signOut } = useAuth();
  const [nameInput, setNameInput] = useState(profile?.displayName ?? user?.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.displayName) {
      setNameInput(profile.displayName);
    }
  }, [profile?.displayName]);

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSavedNotice(false);
    setSaving(true);

    try {
      await updateDisplayName(nameInput);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update display name.');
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
                alt={profile?.displayName || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center text-base font-semibold shrink-0">
                {(profile?.displayName || user?.email || 'U').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 truncate">
                {profile?.displayName || user?.displayName || 'Authenticated User'}
              </h2>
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
              <label htmlFor="display-name-input" className="text-sm font-medium text-slate-700">
                Display Name
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {nameInput.trim().length}/{SCHEMA_LIMITS.DISPLAY_NAME_MAX}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                id="display-name-input"
                type="text"
                required
                maxLength={SCHEMA_LIMITS.DISPLAY_NAME_MAX}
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

        <dl className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">User ID</dt>
            <dd className="font-mono text-xs text-slate-800 mt-1 break-all">
              {user?.uid}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Email Verification</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <ShieldCheck className="w-4 h-4" />
              <span>{user?.emailVerified ? 'Verified via Google' : 'Unverified'}</span>
            </dd>
          </div>
        </dl>
      </section>

      <PWAInstallButton variant="card" />

      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h3 className="text-sm font-semibold text-slate-900 mb-2">
          Vercel & GitHub Deployment Notes
        </h3>
        <p className="text-sm text-slate-600 leading-relaxed mb-4">
          This repository includes <span className="font-mono text-slate-800">vercel.json</span>{' '}
          for client-side SPA routing and builds with{' '}
          <span className="font-mono text-slate-800">npm run build</span> into{' '}
          <span className="font-mono text-slate-800">dist</span>.
        </p>
        <ol className="space-y-2 text-sm text-slate-600 list-decimal list-inside">
          <li>Push this repository to GitHub and import it as a Vite project in Vercel.</li>
          <li>
            After Vercel assigns your <span className="font-mono text-slate-800">.vercel.app</span>{' '}
            URL, add that domain in Firebase Console under Authentication &gt; Settings &gt;
            Authorized domains so Google Sign-In works on your live deployment.
          </li>
        </ol>
      </section>
    </div>
  );
}
