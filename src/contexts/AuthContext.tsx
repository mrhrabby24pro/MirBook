import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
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
} from '../lib/firebase';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileReady: boolean;
  signingIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function sanitizeDisplayName(rawName: string | null | undefined, email: string): string {
  const fallback = email.split('@')[0] || 'User';
  const trimmed = (rawName ?? '').trim();
  const value = trimmed.length > 0 ? trimmed : fallback;
  return value.slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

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
      if (!user.email) {
        setAuthError('Your account does not have a verified email address.');
        setProfileReady(true);
        return;
      }

      try {
        const snapshot = await getDoc(userRef);
        if (!snapshot.exists()) {
          const payload: Record<string, unknown> = {
            uid: user.uid,
            email: user.email.slice(0, SCHEMA_LIMITS.EMAIL_MAX),
            displayName: sanitizeDisplayName(user.displayName, user.email),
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
              email: String(data.email ?? user.email ?? ''),
              displayName: String(data.displayName ?? user.displayName ?? 'User'),
              photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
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

  const signInWithGoogle = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Allow popups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not authorized in Firebase Auth yet. Add it under Firebase Console > Authentication > Settings > Authorized domains.'
        );
      } else {
        setAuthError(error instanceof Error ? error.message : 'Failed to sign in with Google.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
  };

  const updateDisplayName = async (name: string) => {
    if (!user || !user.email) {
      throw new Error('You must be signed in to update your profile.');
    }
    const trimmed = name.trim();
    if (
      trimmed.length < SCHEMA_LIMITS.DISPLAY_NAME_MIN ||
      trimmed.length > SCHEMA_LIMITS.DISPLAY_NAME_MAX
    ) {
      throw new Error(
        `Display name must be between ${SCHEMA_LIMITS.DISPLAY_NAME_MIN} and ${SCHEMA_LIMITS.DISPLAY_NAME_MAX} characters.`
      );
    }

    const userDocPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(userRef, {
        displayName: trimmed,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }

    await updateProfile(user, { displayName: trimmed });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileReady,
        signingIn,
        authError,
        clearAuthError: () => setAuthError(null),
        signInWithGoogle,
        signOut,
        updateDisplayName,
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
