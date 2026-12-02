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
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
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
export type UserStatus =
  | 'pending'
  | 'active'
  | 'rejected'
  | 'suspended'
  | 'temp_blocked'
  | 'blocked';

export interface UserProfile {
  uid: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  authProvider: 'password' | 'google';
  emailVerified: boolean;
  photoURL?: string;
  oldProfilePhotos?: string[];
  coverURL?: string;
  bio?: string;
  phone?: string;
  location?: string;
  website?: string;
  blockedUntil?: Timestamp | null;
  blockReason?: string;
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

export interface ProfileEditPayload {
  fullName: string;
  bio: string;
  phone: string;
  location: string;
  website: string;
  photoURL?: string | null;
  coverURL?: string | null;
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
  updateProfileDetails: (payload: ProfileEditPayload) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  tryUnlockExpiredTempBlock: () => Promise<boolean>;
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
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      return `Domain "${host}" is not authorized in Firebase Auth. Add "${host}" under Firebase Console > Authentication > Settings > Authorized domains.`;
    }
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
    const dirRef = doc(db, 'directory', user.uid);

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
        const dirSnapshot = await getDoc(dirRef);

        if (!snapshot.exists()) {
          const isGoogle = user.providerData.some((p) => p.providerId === 'google.com');
          const isAdminAccount =
            user.email.toLowerCase() === SUPER_ADMIN_EMAIL && user.emailVerified;
          const resolvedUsername = isAdminAccount
            ? 'superadmin'
            : sanitizeUsername(user.email.split('@')[0] || 'user');
          const resolvedFullName = sanitizeFullName(user.displayName, user.email);
          const resolvedRole: UserRole = isAdminAccount ? 'super_admin' : 'user';
          const resolvedStatus: UserStatus = isAdminAccount ? 'active' : 'pending';

          const userPayload: Record<string, unknown> = {
            uid: user.uid,
            username: resolvedUsername,
            fullName: resolvedFullName,
            email: user.email.slice(0, SCHEMA_LIMITS.EMAIL_MAX),
            role: resolvedRole,
            status: resolvedStatus,
            authProvider: isGoogle ? 'google' : 'password',
            emailVerified: user.emailVerified,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          const dirPayload: Record<string, unknown> = {
            uid: user.uid,
            username: resolvedUsername,
            fullName: resolvedFullName,
            role: resolvedRole,
            isActive: resolvedStatus === 'active',
            emailVerified: user.emailVerified,
            updatedAt: serverTimestamp(),
          };

          if (user.photoURL && user.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX) {
            userPayload.photoURL = user.photoURL;
            dirPayload.photoURL = user.photoURL;
          }

          try {
            const batch = writeBatch(db);
            batch.set(userRef, userPayload);
            batch.set(dirRef, dirPayload);
            await batch.commit();
          } catch (writeErr) {
            handleFirestoreError(writeErr, OperationType.CREATE, userDocPath);
          }
        } else {
          const existingData = snapshot.data();
          const needsVerifySync = existingData.emailVerified !== user.emailVerified;
          const needsDirectoryInit = !dirSnapshot.exists();

          if (needsVerifySync || needsDirectoryInit) {
            const batch = writeBatch(db);
            if (needsVerifySync) {
              batch.update(userRef, {
                emailVerified: user.emailVerified,
                updatedAt: serverTimestamp(),
              });
            }
            const dirPayload: Record<string, unknown> = {
              uid: user.uid,
              username: String(existingData.username || sanitizeUsername(user.email)),
              fullName: String(existingData.fullName || sanitizeFullName(user.displayName, user.email)),
              role: existingData.role === 'super_admin' ? 'super_admin' : 'user',
              isActive: existingData.status === 'active',
              emailVerified: user.emailVerified,
              updatedAt: serverTimestamp(),
            };
            if (typeof existingData.photoURL === 'string' && existingData.photoURL) {
              dirPayload.photoURL = existingData.photoURL.slice(0, SCHEMA_LIMITS.PHOTO_URL_MAX);
            }
            if (typeof existingData.coverURL === 'string' && existingData.coverURL) {
              dirPayload.coverURL = existingData.coverURL.slice(0, SCHEMA_LIMITS.COVER_URL_MAX);
            }
            if (typeof existingData.bio === 'string' && existingData.bio) {
              dirPayload.bio = existingData.bio.slice(0, SCHEMA_LIMITS.BIO_MAX);
            }
            if (typeof existingData.location === 'string' && existingData.location) {
              dirPayload.location = existingData.location.slice(0, SCHEMA_LIMITS.LOCATION_MAX);
            }
            if (typeof existingData.website === 'string' && existingData.website) {
              dirPayload.website = existingData.website.slice(0, SCHEMA_LIMITS.WEBSITE_MAX);
            }
            batch.set(dirRef, dirPayload);
            try {
              await batch.commit();
            } catch (syncErr) {
              handleFirestoreError(syncErr, OperationType.UPDATE, userDocPath);
            }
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
            const status: UserStatus =
              data.status === 'active' ||
              data.status === 'rejected' ||
              data.status === 'suspended' ||
              data.status === 'temp_blocked' ||
              data.status === 'blocked'
                ? data.status
                : 'pending';
            const blockedUntil =
              data.blockedUntil instanceof Timestamp ? data.blockedUntil : null;

            if (
              status === 'temp_blocked' &&
              blockedUntil &&
              blockedUntil.toMillis() <= Date.now()
            ) {
              const unlockBatch = writeBatch(db);
              unlockBatch.update(userRef, {
                status: 'active',
                blockedUntil: deleteField(),
                blockReason: deleteField(),
                updatedAt: serverTimestamp(),
              });
              unlockBatch.update(dirRef, {
                isActive: true,
                updatedAt: serverTimestamp(),
              });
              void unlockBatch.commit().catch(() => undefined);
            }

            setProfile({
              uid: String(data.uid ?? user.uid),
              username: String(data.username ?? ''),
              fullName: String(data.fullName ?? user.displayName ?? 'User'),
              email: String(data.email ?? user.email ?? ''),
              role: data.role === 'super_admin' ? 'super_admin' : 'user',
              status,
              authProvider: data.authProvider === 'google' ? 'google' : 'password',
              emailVerified: Boolean(data.emailVerified ?? user.emailVerified),
              photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
              oldProfilePhotos: Array.isArray(data.oldProfilePhotos)
                ? data.oldProfilePhotos.filter((v): v is string => typeof v === 'string')
                : undefined,
              coverURL: typeof data.coverURL === 'string' ? data.coverURL : undefined,
              bio: typeof data.bio === 'string' ? data.bio : undefined,
              phone: typeof data.phone === 'string' ? data.phone : undefined,
              location: typeof data.location === 'string' ? data.location : undefined,
              website: typeof data.website === 'string' ? data.website : undefined,
              blockedUntil,
              blockReason: typeof data.blockReason === 'string' ? data.blockReason : undefined,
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
      if (requireSuperAdmin && cred.user.email?.toLowerCase() !== SUPER_ADMIN_EMAIL) {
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
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          username: cleanUsername,
          fullName: cleanFullName,
          email: cred.user.email ?? cleanEmail,
          role: 'user',
          status: 'pending',
          authProvider: 'password',
          emailVerified: cred.user.emailVerified,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'directory', cred.user.uid), {
          uid: cred.user.uid,
          username: cleanUsername,
          fullName: cleanFullName,
          role: 'user',
          isActive: false,
          emailVerified: cred.user.emailVerified,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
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

  const updateProfileDetails = async (payload: ProfileEditPayload) => {
    if (!user || !profile) {
      throw new Error('You must be signed in to update your profile.');
    }

    const cleanFullName = payload.fullName.trim();
    const cleanBio = payload.bio.trim();
    const cleanPhone = payload.phone.trim();
    const cleanLocation = payload.location.trim();
    const cleanWebsite = payload.website.trim();

    if (
      cleanFullName.length < SCHEMA_LIMITS.FULL_NAME_MIN ||
      cleanFullName.length > SCHEMA_LIMITS.FULL_NAME_MAX
    ) {
      throw new Error(
        `Full name must be between ${SCHEMA_LIMITS.FULL_NAME_MIN} and ${SCHEMA_LIMITS.FULL_NAME_MAX} characters.`
      );
    }
    if (cleanBio.length > SCHEMA_LIMITS.BIO_MAX) {
      throw new Error(`Bio cannot exceed ${SCHEMA_LIMITS.BIO_MAX} characters.`);
    }
    if (cleanPhone.length > SCHEMA_LIMITS.PHONE_MAX) {
      throw new Error(`Phone cannot exceed ${SCHEMA_LIMITS.PHONE_MAX} characters.`);
    }
    if (cleanLocation.length > SCHEMA_LIMITS.LOCATION_MAX) {
      throw new Error(`Location cannot exceed ${SCHEMA_LIMITS.LOCATION_MAX} characters.`);
    }
    if (cleanWebsite.length > SCHEMA_LIMITS.WEBSITE_MAX) {
      throw new Error(`Website cannot exceed ${SCHEMA_LIMITS.WEBSITE_MAX} characters.`);
    }
    if (
      typeof payload.photoURL === 'string' &&
      payload.photoURL.length > SCHEMA_LIMITS.PHOTO_URL_MAX
    ) {
      throw new Error('Profile image is too large.');
    }
    if (
      typeof payload.coverURL === 'string' &&
      payload.coverURL.length > SCHEMA_LIMITS.COVER_URL_MAX
    ) {
      throw new Error('Cover image is too large.');
    }

    const userDocPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    const dirRef = doc(db, 'directory', user.uid);

    const userUpdate: Record<string, unknown> = {
      fullName: cleanFullName,
      bio: cleanBio || deleteField(),
      phone: cleanPhone || deleteField(),
      location: cleanLocation || deleteField(),
      website: cleanWebsite || deleteField(),
      emailVerified: user.emailVerified,
      updatedAt: serverTimestamp(),
    };

    const dirUpdate: Record<string, unknown> = {
      fullName: cleanFullName,
      bio: cleanBio || deleteField(),
      location: cleanLocation || deleteField(),
      website: cleanWebsite || deleteField(),
      emailVerified: user.emailVerified,
      isActive: profile.status === 'active',
      updatedAt: serverTimestamp(),
    };

    const isRemovingPhoto = payload.photoURL === null;
    const isReplacingPhoto =
      typeof payload.photoURL === 'string' && payload.photoURL !== profile.photoURL;

    if (isRemovingPhoto) {
      userUpdate.photoURL = deleteField();
      dirUpdate.photoURL = deleteField();
    } else if (typeof payload.photoURL === 'string') {
      userUpdate.photoURL = payload.photoURL;
      dirUpdate.photoURL = payload.photoURL;
    }

    if ((isRemovingPhoto || isReplacingPhoto) && profile.photoURL) {
      const existingHistory = Array.isArray(profile.oldProfilePhotos)
        ? profile.oldProfilePhotos
        : [];
      const nextHistory = [
        profile.photoURL,
        ...existingHistory.filter(
          (src) => src !== profile.photoURL && src !== payload.photoURL
        ),
      ].slice(0, SCHEMA_LIMITS.OLD_PROFILE_PHOTOS_MAX);
      userUpdate.oldProfilePhotos = nextHistory;
      dirUpdate.oldProfilePhotos = nextHistory;
    }

    if (payload.coverURL === null) {
      userUpdate.coverURL = deleteField();
      dirUpdate.coverURL = deleteField();
    } else if (typeof payload.coverURL === 'string') {
      userUpdate.coverURL = payload.coverURL;
      dirUpdate.coverURL = payload.coverURL;
    }

    try {
      const batch = writeBatch(db);
      batch.update(userRef, userUpdate);
      batch.update(dirRef, dirUpdate);
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }

    await updateProfile(user, { displayName: cleanFullName });

    // Also sync updated authorPhotoURL / authorName onto the user's existing public posts
    if (isRemovingPhoto || isReplacingPhoto || cleanFullName !== profile.fullName) {
      try {
        const myPostsSnap = await getDocs(
          query(collection(db, 'posts'), where('isPublic', '==', true))
        );
        const myPostDocs = myPostsSnap.docs.filter(
          (postDoc) => postDoc.data().authorUid === user.uid
        );
        if (myPostDocs.length > 0) {
          const postUpdates = myPostDocs.slice(0, 100);
          const syncBatch = writeBatch(db);
          const nextPhoto = isRemovingPhoto
            ? deleteField()
            : typeof payload.photoURL === 'string'
              ? payload.photoURL
              : undefined;

          for (const postDoc of postUpdates) {
            const pUpdate: Record<string, unknown> = {
              authorName: cleanFullName,
              authorVerified: user.emailVerified,
              updatedAt: serverTimestamp(),
            };
            if (nextPhoto !== undefined) {
              pUpdate.authorPhotoURL = nextPhoto;
            }
            syncBatch.update(postDoc.ref, pUpdate);
          }
          await syncBatch.commit();
        }
      } catch (syncErr) {
        console.error('Failed to sync author avatar onto existing posts:', syncErr);
      }
    }
  };

  const sendVerificationEmail = async () => {
    if (!user) throw new Error('You must be signed in.');
    await sendEmailVerification(user);
  };

  const refreshVerificationStatus = async (): Promise<boolean> => {
    if (!user || !profile) return false;
    await user.reload();
    await user.getIdToken(true);
    const refreshed = auth.currentUser;
    const isNowVerified = Boolean(refreshed?.emailVerified);
    if (isNowVerified !== profile.emailVerified) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', user.uid), {
        emailVerified: isNowVerified,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'directory', user.uid), {
        emailVerified: isNowVerified,
        isActive: profile.status === 'active',
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    }
    return isNowVerified;
  };

  const tryUnlockExpiredTempBlock = async (): Promise<boolean> => {
    if (
      !user ||
      !profile ||
      profile.status !== 'temp_blocked' ||
      !profile.blockedUntil ||
      profile.blockedUntil.toMillis() > Date.now()
    ) {
      return false;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', user.uid), {
        status: 'active',
        blockedUntil: deleteField(),
        blockReason: deleteField(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'directory', user.uid), {
        isActive: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return true;
    } catch {
      return false;
    }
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
        updateProfileDetails,
        sendVerificationEmail,
        refreshVerificationStatus,
        tryUnlockExpiredTempBlock,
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
