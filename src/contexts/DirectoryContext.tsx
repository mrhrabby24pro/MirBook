import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';

export interface LiveDirectoryMember {
  uid: string;
  username: string;
  fullName: string;
  role: 'user' | 'super_admin';
  isActive: boolean;
  emailVerified: boolean;
  photoURL?: string;
  oldProfilePhotos?: string[];
  coverURL?: string;
  bio?: string;
  location?: string;
  website?: string;
}

interface DirectoryContextValue {
  members: LiveDirectoryMember[];
  memberMap: Map<string, LiveDirectoryMember>;
  loading: boolean;
  resolveMember: (
    uid: string,
    fallback?: {
      fullName?: string;
      username?: string;
      photoURL?: string;
      emailVerified?: boolean;
      isActive?: boolean;
    }
  ) => {
    fullName: string;
    username: string;
    photoURL?: string;
    emailVerified: boolean;
    isActive: boolean;
  };
}

const DirectoryContext = createContext<DirectoryContextValue | null>(null);

export function DirectoryProvider({ children }: { children: ReactNode }) {
  const { user, profile, authReady, profileReady, isSuperAdmin } = useAuth();
  const [members, setMembers] = useState<LiveDirectoryMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) {
      setMembers([]);
      setLoading(false);
      return;
    }

    if (!isSuperAdmin && profile.status !== 'active') {
      setMembers([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const dirQuery = isSuperAdmin
      ? collection(db, 'directory')
      : query(collection(db, 'directory'), where('isActive', '==', true));

    const unsubscribe = onSnapshot(
      dirQuery,
      (snapshot) => {
        const list: LiveDirectoryMember[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            uid: String(data.uid ?? docSnap.id),
            username: String(data.username ?? ''),
            fullName: String(data.fullName ?? 'Member'),
            role: data.role === 'super_admin' ? 'super_admin' : 'user',
            isActive: Boolean(data.isActive),
            emailVerified: Boolean(data.emailVerified),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
            oldProfilePhotos: Array.isArray(data.oldProfilePhotos)
              ? data.oldProfilePhotos.filter((v): v is string => typeof v === 'string')
              : undefined,
            coverURL: typeof data.coverURL === 'string' ? data.coverURL : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
          };
        });
        list.sort((a, b) => a.fullName.localeCompare(b.fullName));
        setMembers(list);
        setLoading(false);
      },
      (error) => {
        console.error('Directory listener error:', error);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile, isSuperAdmin]);

  const memberMap = useMemo(() => {
    const map = new Map<string, LiveDirectoryMember>();
    for (const m of members) {
      map.set(m.uid, m);
    }
    return map;
  }, [members]);

  const value = useMemo<DirectoryContextValue>(
    () => ({
      members,
      memberMap,
      loading,
      resolveMember: (uid, fallback) => {
        const live = memberMap.get(uid);
        if (live) {
          // Strictly use live.photoURL (never fall back to stale old snapshot photos)
          return {
            fullName: live.fullName,
            username: live.username,
            photoURL: live.photoURL,
            emailVerified: live.emailVerified,
            isActive: live.isActive,
          };
        }
        return {
          fullName: fallback?.fullName ?? 'Member',
          username: fallback?.username ?? 'member',
          photoURL: fallback?.photoURL,
          emailVerified: Boolean(fallback?.emailVerified),
          isActive: fallback?.isActive ?? true,
        };
      },
    }),
    [members, memberMap, loading]
  );

  return <DirectoryContext.Provider value={value}>{children}</DirectoryContext.Provider>;
}

export function useDirectory(): DirectoryContextValue {
  const ctx = useContext(DirectoryContext);
  if (!ctx) {
    throw new Error('useDirectory must be used inside DirectoryProvider.');
  }
  return ctx;
}
