import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  UserPlus,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useAuth } from '../contexts/AuthContext';
import { SCHEMA_LIMITS, SUPER_ADMIN_EMAIL } from '../lib/firebase';
import { MirBookLogo } from './MirBookLogo';
import { OnlineGuardBanner } from './OnlineGuardBanner';
import { PWAInstallButton } from './PWAInstallButton';

type AuthMode = 'login' | 'signup' | 'forgot';

export function AuthView() {
  const {
    signInWithGoogle,
    signInWithPassword,
    signUpWithProfile,
    resetPassword,
    submittingAuth,
    authError,
    clearAuthError,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');

  // Login state
  const [userIdInput, setUserIdInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup state
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSent, setResetSent] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const isSuperAdminInput = userIdInput.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  const activeError = localError || authError;
  const isDomainError = Boolean(activeError?.includes('Authorized domains'));

  function handleCopyDomain() {
    if (typeof window === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(window.location.hostname).then(() => {
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    });
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setLocalError(null);
    setResetSent(null);
    clearAuthError();
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (isSuperAdminInput) {
      await signInWithGoogle(true);
      return;
    }

    await signInWithPassword(userIdInput, passwordInput);
  }

  async function handleSignupSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    await signUpWithProfile({
      username,
      fullName,
      email: signupEmail,
      password: signupPassword,
    });
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setResetSent(null);
    clearAuthError();
    setResetBusy(true);

    try {
      await resetPassword(resetEmail);
      setResetSent(`Password reset link sent to ${resetEmail.trim()}. Check your inbox.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <OnlineGuardBanner />

      <header className="h-14 border-b border-slate-200 bg-white px-4 sm:px-8 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <MirBookLogo size="sm" />
          <span className="text-base font-bold tracking-tight text-slate-900">MirBook</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton variant="compact" />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-3 mb-6">
            <MirBookLogo size="lg" />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                {mode === 'login'
                  ? 'Sign in to MirBook'
                  : mode === 'signup'
                    ? 'Create a new Profile'
                    : 'Reset Password'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {mode === 'login'
                  ? 'Enter your User ID to continue'
                  : mode === 'signup'
                    ? 'New accounts require Super Admin approval'
                    : 'Receive a reset link via email'}
              </p>
            </div>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <p className="flex-1 leading-snug break-words">{activeError}</p>
              </div>
              {isDomainError && typeof window !== 'undefined' && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={handleCopyDomain}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-red-200 rounded-lg text-red-800 hover:bg-red-100 transition-colors"
                  >
                    {copiedDomain ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied domain</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy {window.location.hostname}</span>
                      </>
                    )}
                  </button>
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center px-2.5 py-1.5 text-xs font-medium text-red-800 underline hover:text-red-950"
                  >
                    Open Firebase Console
                  </a>
                </div>
              )}
            </div>
          )}

          {resetSent && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <p className="flex-1 leading-snug">{resetSent}</p>
            </div>
          )}

          {mode === 'login' && (
            <>
              <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-userid"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    User ID
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-userid"
                      type="email"
                      autoComplete="username"
                      required
                      value={userIdInput}
                      onChange={(e) => {
                        setUserIdInput(e.target.value);
                        if (activeError) {
                          setLocalError(null);
                          clearAuthError();
                        }
                      }}
                      placeholder="name@example.com"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                    />
                  </div>
                </div>

                {!isSuperAdminInput ? (
                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="min-h-[44px] min-w-[44px] absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-400 hover:text-slate-700"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-3.5 py-2.5">
                    Super Admin ID recognized. Password is not required—click Log in to verify via
                    Google.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingAuth || (!isSuperAdminInput && (!userIdInput.trim() || !passwordInput))}
                  className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  {submittingAuth ? 'Logging in...' : 'Log in'}
                </button>
              </form>

              <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(isSuperAdminInput ? '' : userIdInput);
                    switchMode('forgot');
                  }}
                  className="min-h-[40px] px-1 font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap"
                >
                  Forget password?
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="min-h-[40px] px-1 inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-700 hover:underline whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Create a new Profile</span>
                </button>
              </div>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => void signInWithGoogle(false)}
                disabled={submittingAuth}
                className="w-full min-h-[46px] px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            </>
          )}

          {mode === 'signup' && (
            <>
              <form onSubmit={(e) => void handleSignupSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="signup-username"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="signup-username"
                      type="text"
                      required
                      minLength={SCHEMA_LIMITS.USERNAME_MIN}
                      maxLength={SCHEMA_LIMITS.USERNAME_MAX}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. mir_user24"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="signup-fullname"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Full name
                  </label>
                  <input
                    id="signup-fullname"
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.FULL_NAME_MAX}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="signup-email"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    maxLength={SCHEMA_LIMITS.EMAIL_MAX}
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="signup-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showSignupPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignupPassword((prev) => !prev)}
                      aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                      className="min-h-[44px] min-w-[44px] absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {showSignupPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  {submittingAuth ? 'Creating profile...' : 'Sign up'}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => void signInWithGoogle(false)}
                disabled={submittingAuth}
                className="w-full min-h-[46px] px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2.5"
              >
                <span>Continue with Google</span>
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mt-4 w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Login</span>
              </button>
            </>
          )}

          {mode === 'forgot' && (
            <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="reset-email"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Registered Email
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
                />
              </div>

              <button
                type="submit"
                disabled={resetBusy}
                className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                {resetBusy ? 'Sending link...' : 'Send Reset Link'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Login</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
