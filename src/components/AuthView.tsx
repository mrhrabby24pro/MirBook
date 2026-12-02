import { AlertCircle, ArrowRight, Database, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { OnlineGuardBanner } from './OnlineGuardBanner';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthView() {
  const { signInWithGoogle, signingIn, authError, clearAuthError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <OnlineGuardBanner />
      <header className="h-14 border-b border-slate-200 bg-white px-4 sm:px-8 flex items-center justify-between gap-8">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Baseplate
        </span>
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={signingIn}
          className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
        >
          {signingIn ? 'Connecting...' : 'Sign in with Google'}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-3">
                Firebase Auth · Cloud Firestore · Vercel Ready
              </p>
              <h1
                className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 mb-4"
                style={{ textWrap: 'balance' }}
              >
                An empty starter foundation wired for real user data.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mb-8">
                Sign in with your Google account to initialize your private workspace, test live
                Firestore reads and writes, and build out your application modules on top.
              </p>
            </div>

            <div className="space-y-4">
              {authError && (
                <div
                  role="alert"
                  className="flex items-start gap-3 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <div className="flex-1 min-w-0">
                    <p className="leading-snug">{authError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={clearAuthError}
                    className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  disabled={signingIn}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 min-h-[48px] px-6 py-3 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
                >
                  <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <PWAInstallButton variant="compact" />
              </div>
            </div>
          </section>

          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <h2 className="text-sm font-semibold text-slate-900">Included Foundation</h2>

            <div className="space-y-5 flex-1">
              <div className="flex items-start gap-3.5 pb-5 border-b border-slate-100">
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-900">Firebase Authentication</h3>
                  <p className="text-xs text-slate-600 leading-relaxed mt-1">
                    Verified Google sign-in with automatic profile synchronization and protected
                    routes.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 pb-5 border-b border-slate-100">
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-900">Firestore Database</h3>
                  <p className="text-xs text-slate-600 leading-relaxed mt-1">
                    Owner-isolated collections, real-time listeners, and hardened security rules.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-900">Desktop & Mobile Shell</h3>
                  <p className="text-xs text-slate-600 leading-relaxed mt-1">
                    Sidebar navigation on desktop, thumb-reachable bottom tabs on mobile, and Vercel
                    SPA routing.
                  </p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
