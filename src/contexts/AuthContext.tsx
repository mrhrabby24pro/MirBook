import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
  SUPER_ADMIN_EMAIL,
} from '../lib/firebase';

export type UserRole = 'user' | 'super_admin';
export type UserStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export interface UserProfile {
  uid: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  authProvider: 'password' | 'google';
  photoURL?: string;
  approvedAt?: Timestamp | null;
  approvedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SignUpPayload {
  username: string;
  fullName: string;
  email: string;
  password: string;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileReady: boolean;
  isSuperAdmin: boolean;
  submittingAuth: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: (requireSuperAdmin?: boolean) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithProfile: (payload: SignUpPayload) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateFullName: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function sanitizeFullName(rawName: string | null | undefined, email: string): string {
  const fallback = email.split('@')[0] || 'User';
  const trimmed = (rawName ?? '').trim();
  const value = trimmed.length > 0 ? trimmed : fallback;
  return value.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX);
}

function sanitizeUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, SCHEMA_LIMITS.USERNAME_MAX);
  if (cleaned.length >= SCHEMA_LIMITS.USERNAME_MIN) {
    return cleaned;
  }
  return `user_${Math.random().toString(36).slice(2, 8)}`;
}

function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Auth. Add it under Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is disabled in Firebase Console. Enable Email/Password under Authentication > Sign-in method, or use Continue with Google.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid User ID (email) or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed.';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const signupPromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setProfileReady(true);
      } else {
        setProfileReady(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      return;
    }

    let cancelled = false;
    let unsubscribeSnapshot: (() => void) | undefined;
    const userDocPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);

    async function syncAndSubscribe() {
      if (!user) return;
      if (signupPromiseRef.current) {
        await signupPromiseRef.current.catch(() => undefined);
      }
      if (cancelled) return;

      if (!user.email) {
        setAuthError('Your account does not have an email address.');
        setProfileReady(true);
        return;
      }

      try {
        const snapshot = await getDoc(userRef);
        if (!snapshot.exists()) {
          const isGoogle = user.providerData.some((p) => p.providerId === 'google.com');
          const isAdminAccount =
            user.email.toLowerCase() === SUPER_ADMIN_EMAIL && user.emailVerified;

          const payload: Record<string, unknown> = {
            uid: user.uid,
            username: isAdminAccount
              ? 'superadmin'
              : sanitizeUsername(user.email.split('@')[0] || 'user'),
            fullName: sanitizeFullName(user.displayName, user.email),
            email: user.email.slice(0, SCHEMA_LIMITS.EMAIL_MAX),
            role: isAdminAccount ? 'super_admin' : 'user',
            status: isAdminAccount || (isGoogle && user.emailVerified) ? 'active' : 'pending',
            authProvider: isGoogle ? 'google' : 'password',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (user.photoURL) {
            payload.photoURL = user.photoURL.slice(0, SCHEMA_LIMITS.PHOTO_URL_MAX);
          }

          try {
            await setDoc(userRef, payload);
          } catch (writeErr) {
            handleFirestoreError(writeErr, OperationType.CREATE, userDocPath);
          }
        }
      } catch (readErr) {
        handleFirestoreError(readErr, OperationType.GET, userDocPath);
      }

      if (cancelled) return;

      unsubscribeSnapshot = onSnapshot(
        userRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            setProfile({
              uid: String(data.uid ?? user.uid),
              username: String(data.username ?? ''),
              fullName: String(data.fullName ?? user.displayName ?? 'User'),
              email: String(data.email ?? user.email ?? ''),
              role: data.role === 'super_admin' ? 'super_admin' : 'user',
              status:
                data.status === 'active' ||
                data.status === 'rejected' ||
                data.status === 'suspended'
                  ? data.status
                  : 'pending',
              authProvider: data.authProvider === 'google' ? 'google' : 'password',
              photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
              approvedAt: data.approvedAt instanceof Timestamp ? data.approvedAt : null,
              approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : undefined,
              createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
              updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
            });
          } else {
            setProfile(null);
          }
          setProfileReady(true);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, userDocPath);
        }
      );
    }

    void syncAndSubscribe().catch((err) => {
      if (!cancelled) {
        setAuthError(err instanceof Error ? err.message : 'Unable to load user profile.');
        setProfileReady(true);
      }
    });

    return () => {
      cancelled = true;
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
      }
    };
  }, [authReady, user]);

  const signInWithGoogle = async (requireSuperAdmin = false) => {
    setAuthError(null);
    setSubmittingAuth(true);
    try {
      googleProvider.setCustomParameters(
        requireSuperAdmin
          ? { login_hint: SUPER_ADMIN_EMAIL, prompt: 'select_account' }
          : { prompt: 'select_account' }
      );
      const cred = await signInWithPopup(auth, googleProvider);
      if (
        requireSuperAdmin &&
        cred.user.email?.toLowerCase() !== SUPER_ADMIN_EMAIL
      ) {
        await firebaseSignOut(auth);
        setAuthError(
          `Super Admin login requires ${SUPER_ADMIN_EMAIL}. Signed out of ${cred.user.email ?? 'other account'}.`
        );
      }
    } catch (error) {
      setAuthError(formatFirebaseAuthError(error));
    } finally {
      setSubmittingAuth(false);
    }
  };

  const signInWithPassword = async (email: string, password: string) => {
    setAuthError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail.includes('@')) {
      setAuthError('Enter the email address you registered with in the User ID field.');
      return;
    }
    if (trimmedEmail.toLowerCase() === SUPER_ADMIN_EMAIL) {
      await signInWithGoogle(true);
      return;
    }
    if (!password) {
      setAuthError('Please enter your password.');
      return;
    }

    setSubmittingAuth(true);
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (error) {
      setAuthError(formatFirebaseAuthError(error));
    } finally {
      setSubmittingAuth(false);
    }
  };

  const signUpWithProfile = async ({
    username,
    fullName,
    email,
    password,
  }: SignUpPayload) => {
    setAuthError(null);
    const cleanUsername = username.trim().toLowerCase();
    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim();

    if (
      cleanUsername.length < SCHEMA_LIMITS.USERNAME_MIN ||
      cleanUsername.length > SCHEMA_LIMITS.USERNAME_MAX ||
      !SCHEMA_LIMITS.USERNAME_PATTERN.test(cleanUsername)
    ) {
      setAuthError(
        `Username must be ${SCHEMA_LIMITS.USERNAME_MIN}-${SCHEMA_LIMITS.USERNAME_MAX} characters using letters, numbers, "_", ".", or "-".`
      );
      return;
    }

    if (
      cleanFullName.length < SCHEMA_LIMITS.FULL_NAME_MIN ||
      cleanFullName.length > SCHEMA_LIMITS.FULL_NAME_MAX
    ) {
      setAuthError('Please enter your full name.');
      return;
    }

    if (!cleanEmail.includes('@') || cleanEmail.length > SCHEMA_LIMITS.EMAIL_MAX) {
      setAuthError('Please enter a valid email address.');
      return;
    }

    if (cleanEmail.toLowerCase() === SUPER_ADMIN_EMAIL) {
      setAuthError('This email is reserved for Super Admin. Use the login box directly.');
      return;
    }

    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setSubmittingAuth(true);

    const runSignup = async () => {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: cleanFullName });
      const userDocPath = `users/${cred.user.uid}`;
      try {
        await setDoc(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          username: cleanUsername,
          fullName: cleanFullName,
          email: cred.user.email ?? cleanEmail,
          role: 'user',
          status: 'pending',
          authProvider: 'password',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (writeErr) {
        handleFirestoreError(writeErr, OperationType.CREATE, userDocPath);
      }
    };

    const promise = runSignup();
    signupPromiseRef.current = promise;
    try {
      await promise;
    } catch (error) {
      setAuthError(formatFirebaseAuthError(error));
    } finally {
      signupPromiseRef.current = null;
      setSubmittingAuth(false);
    }
  };

  const resetPassword = async (email: string) => {
    setAuthError(null);
    const trimmed = email.trim();
    if (!trimmed.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (trimmed.toLowerCase() === SUPER_ADMIN_EMAIL) {
      throw new Error('Super Admin signs in directly with Google—no password reset is required.');
    }
    try {
      await sendPasswordResetEmail(auth, trimmed);
    } catch (error) {
      throw new Error(formatFirebaseAuthError(error));
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
  };

  const updateFullName = async (name: string) => {
    if (!user || !user.email) {
      throw new Error('You must be signed in to update your profile.');
    }
    const trimmed = name.trim();
    if (
      trimmed.length < SCHEMA_LIMITS.FULL_NAME_MIN ||
      trimmed.length > SCHEMA_LIMITS.FULL_NAME_MAX
    ) {
      throw new Error(
        `Full name must be between ${SCHEMA_LIMITS.FULL_NAME_MIN} and ${SCHEMA_LIMITS.FULL_NAME_MAX} characters.`
      );
    }

    const userDocPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(userRef, {
        fullName: trimmed,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }

    await updateProfile(user, { displayName: trimmed });
  };

  const isSuperAdmin = Boolean(
    user?.emailVerified &&
      user.email?.toLowerCase() === SUPER_ADMIN_EMAIL &&
      profile?.role === 'super_admin'
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileReady,
        isSuperAdmin,
        submittingAuth,
        authError,
        clearAuthError: () => setAuthError(null),
        signInWithGoogle,
        signInWithPassword,
        signUpWithProfile,
        resetPassword,
        signOut,
        updateFullName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
