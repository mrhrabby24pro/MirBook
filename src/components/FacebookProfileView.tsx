import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  Check,
  Clock,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Info,
  LogOut,
  MailCheck,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  RefreshCw,
  Rss,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useDirectory } from '../contexts/DirectoryContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import { formatDuration } from '../utils/audioRecorder';
import { compressAvatarImage, compressCoverImage } from '../utils/imageUpload';
import { PostCard, type PostItem } from './FeedView';
import { MemberBadges } from './MemberBadges';
import { PWAInstallButton } from './PWAInstallButton';

export interface CallPeerInfo {
  uid: string;
  fullName: string;
  username: string;
  photoURL?: string;
}

type ProfileTab = 'posts' | 'photos' | 'friends' | 'about' | 'visitors';

interface DirectoryProfileData {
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

interface FriendshipDoc {
  id: string;
  userIds: string[];
  requesterUid: string;
  recipientUid: string;
  status: 'pending' | 'accepted';
}

interface ProfileVisitItem {
  id: string;
  visitorUid: string;
  visitorName: string;
  visitorUsername: string;
  visitorPhotoURL?: string;
  visitorVerified: boolean;
  durationSeconds: number;
  createdAt: Timestamp | null;
}

interface GalleryPhotoItem {
  id: string;
  src: string;
  label: string;
  caption?: string;
  createdAtMs: number;
}

interface FacebookProfileViewProps {
  targetUid: string;
  onBack?: () => void;
  onViewProfile: (uid: string) => void;
  onMessageMember: (uid: string) => void;
  onStartAudioCall?: (peer: CallPeerInfo) => void;
}

function formatVisitTime(ts: Timestamp | null): string {
  if (!ts) return 'Just now';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts.toDate());
}

export function FacebookProfileView({
  targetUid,
  onBack,
  onViewProfile,
  onMessageMember,
  onStartAudioCall,
}: FacebookProfileViewProps) {
  const {
    user,
    profile,
    isSuperAdmin,
    updateProfileDetails,
    sendVerificationEmail,
    refreshVerificationStatus,
    signOut,
  } = useAuth();
  const { resolveMember } = useDirectory();

  const isOwnProfile = Boolean(user && targetUid === user.uid);

  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [directoryMember, setDirectoryMember] = useState<DirectoryProfileData | null>(null);
  const [memberLoading, setMemberLoading] = useState(!isOwnProfile);

  const [userPosts, setUserPosts] = useState<PostItem[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);

  const [visitors, setVisitors] = useState<ProfileVisitItem[]>([]);
  const [visitorsLoading, setVisitorsLoading] = useState(true);

  // Social graph state (Friendships & Follows)
  const [pairFriendship, setPairFriendship] = useState<FriendshipDoc | null>(null);
  const [myFriendships, setMyFriendships] = useState<FriendshipDoc[]>([]);
  const [iFollowTarget, setIFollowTarget] = useState(false);
  const [targetFollowsMe, setTargetFollowsMe] = useState(false);
  const [followerUids, setFollowerUids] = useState<string[]>([]);
  const [followingUids, setFollowingUids] = useState<string[]>([]);
  const [socialBusy, setSocialBusy] = useState<'friend' | 'follow' | null>(null);

  const [lightboxPhoto, setLightboxPhoto] = useState<GalleryPhotoItem | null>(null);

  // Own profile editable state
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [location, setLocation] = useState(profile?.location ?? '');
  const [website, setWebsite] = useState(profile?.website ?? '');

  const [savingMedia, setSavingMedia] = useState<'avatar' | 'cover' | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const [, setBoundaryError] = useState<unknown>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const editNameInputRef = useRef<HTMLInputElement | null>(null);

  const visitIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const lastSavedDurationRef = useRef<number>(0);

  // Reset tab when switching profile
  useEffect(() => {
    setActiveTab('posts');
    setErrorMessage(null);
    setLightboxPhoto(null);
  }, [targetUid]);

  // Sync own profile form fields
  useEffect(() => {
    if (!isOwnProfile || !profile) return;
    setFullName(profile.fullName ?? '');
    setBio(profile.bio ?? '');
    setPhone(profile.phone ?? '');
    setLocation(profile.location ?? '');
    setWebsite(profile.website ?? '');
  }, [isOwnProfile, profile]);

  // Subscribe to directory entry when viewing another member's profile
  useEffect(() => {
    if (!user || isOwnProfile) {
      setDirectoryMember(null);
      setMemberLoading(false);
      return;
    }

    setMemberLoading(true);
    const dirRef = doc(db, 'directory', targetUid);
    const unsubscribe = onSnapshot(
      dirRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setDirectoryMember({
            uid: String(data.uid ?? snap.id),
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
          });
        } else {
          setDirectoryMember(null);
        }
        setMemberLoading(false);
      },
      (error) => {
        setMemberLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.GET, `directory/${targetUid}`);
        });
      }
    );

    return unsubscribe;
  }, [targetUid, user, isOwnProfile]);

  // Subscribe to target user's follower & following counts
  useEffect(() => {
    if (!user || !targetUid) return;

    const followersQ = query(collection(db, 'follows'), where('followingUid', '==', targetUid));
    const followingQ = query(collection(db, 'follows'), where('followerUid', '==', targetUid));

    const unsubFollowers = onSnapshot(
      followersQ,
      (snap) => {
        setFollowerUids(snap.docs.map((d) => String(d.data().followerUid ?? '')));
      },
      () => undefined
    );
    const unsubFollowing = onSnapshot(
      followingQ,
      (snap) => {
        setFollowingUids(snap.docs.map((d) => String(d.data().followingUid ?? '')));
      },
      () => undefined
    );

    return () => {
      unsubFollowers();
      unsubFollowing();
    };
  }, [user, targetUid]);

  // Subscribe to viewer <-> target friendship and directional follow state
  useEffect(() => {
    if (!user || !targetUid || isOwnProfile) {
      setPairFriendship(null);
      setIFollowTarget(false);
      setTargetFollowsMe(false);
      return;
    }

    const pairId = user.uid < targetUid ? `${user.uid}__${targetUid}` : `${targetUid}__${user.uid}`;
    const unsubFriend = onSnapshot(
      doc(db, 'friendships', pairId),
      (snap) => {
        if (!snap.exists()) {
          setPairFriendship(null);
        } else {
          const data = snap.data();
          setPairFriendship({
            id: snap.id,
            userIds: Array.isArray(data.userIds) ? data.userIds.map(String) : [],
            requesterUid: String(data.requesterUid ?? ''),
            recipientUid: String(data.recipientUid ?? ''),
            status: data.status === 'accepted' ? 'accepted' : 'pending',
          });
        }
      },
      () => undefined
    );

    const unsubIFollow = onSnapshot(
      doc(db, 'follows', `${user.uid}__${targetUid}`),
      (snap) => setIFollowTarget(snap.exists()),
      () => undefined
    );

    const unsubFollowsMe = onSnapshot(
      doc(db, 'follows', `${targetUid}__${user.uid}`),
      (snap) => setTargetFollowsMe(snap.exists()),
      () => undefined
    );

    return () => {
      unsubFriend();
      unsubIFollow();
      unsubFollowsMe();
    };
  }, [user, targetUid, isOwnProfile]);

  // Subscribe to own friendships & pending friend requests
  useEffect(() => {
    if (!user || !isOwnProfile) {
      setMyFriendships([]);
      return;
    }

    const myFriendsQ = query(
      collection(db, 'friendships'),
      where('userIds', 'array-contains', user.uid)
    );
    const unsubscribe = onSnapshot(
      myFriendsQ,
      (snap) => {
        const list: FriendshipDoc[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userIds: Array.isArray(data.userIds) ? data.userIds.map(String) : [],
            requesterUid: String(data.requesterUid ?? ''),
            recipientUid: String(data.recipientUid ?? ''),
            status: data.status === 'accepted' ? 'accepted' : 'pending',
          };
        });
        setMyFriendships(list);
      },
      () => undefined
    );
    return unsubscribe;
  }, [user, isOwnProfile]);

  // Subscribe to public posts and filter for targetUid (no custom composite index needed)
  useEffect(() => {
    if (!user) return;
    setPostsLoading(true);
    const postsQuery = query(collection(db, 'posts'), where('isPublic', '==', true));
    const unsubscribe = onSnapshot(
      postsQuery,
      (snapshot) => {
        const list: PostItem[] = [];
        for (const d of snapshot.docs) {
          const data = d.data();
          if (String(data.authorUid ?? '') !== targetUid) continue;
          list.push({
            id: d.id,
            authorUid: String(data.authorUid ?? ''),
            authorName: String(data.authorName ?? 'Member'),
            authorUsername: String(data.authorUsername ?? 'member'),
            authorPhotoURL:
              typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : undefined,
            authorVerified: Boolean(data.authorVerified),
            caption: String(data.caption ?? ''),
            imageURL: typeof data.imageURL === 'string' ? data.imageURL : undefined,
            likeCount: typeof data.likeCount === 'number' ? data.likeCount : 0,
            commentCount: typeof data.commentCount === 'number' ? data.commentCount : 0,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          });
        }
        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())
        );
        setUserPosts(list);
        setPostsLoading(false);
      },
      (error) => {
        setPostsLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'posts');
        });
      }
    );
    return unsubscribe;
  }, [user, targetUid]);

  // Real-time Profile Visitors list (own profile only)
  useEffect(() => {
    if (!user || !isOwnProfile) {
      setVisitors([]);
      setVisitorsLoading(false);
      return;
    }

    setVisitorsLoading(true);
    const visitsQuery = query(
      collection(db, 'profileVisits'),
      where('profileUid', '==', user.uid)
    );
    const unsubscribe = onSnapshot(
      visitsQuery,
      (snapshot) => {
        const list: ProfileVisitItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            visitorUid: String(data.visitorUid ?? ''),
            visitorName: String(data.visitorName ?? 'Member'),
            visitorUsername: String(data.visitorUsername ?? 'member'),
            visitorPhotoURL:
              typeof data.visitorPhotoURL === 'string' ? data.visitorPhotoURL : undefined,
            visitorVerified: Boolean(data.visitorVerified),
            durationSeconds:
              typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())
        );
        setVisitors(list);
        setVisitorsLoading(false);
      },
      (error) => {
        setVisitorsLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'profileVisits');
        });
      }
    );
    return unsubscribe;
  }, [user, isOwnProfile]);

  // Track profile visit + silent dwell duration + notification when a non-admin member visits another active member
  useEffect(() => {
    if (
      !targetUid ||
      !user ||
      !profile ||
      isOwnProfile ||
      isSuperAdmin ||
      !directoryMember?.isActive
    ) {
      return;
    }

    const visitId = `${user.uid}_${targetUid}_${Date.now()}`;
    visitIdRef.current = visitId;
    startedAtRef.current = Date.now();
    lastSavedDurationRef.current = 0;

    const visitRef = doc(db, 'profileVisits', visitId);
    const notifRef = doc(db, 'notifications', visitId);

    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;

    const visitPayload: Record<string, unknown> = {
      profileUid: targetUid,
      visitorUid: user.uid,
      visitorName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
      visitorUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
      visitorVerified: profile.emailVerified,
      durationSeconds: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safePhoto) visitPayload.visitorPhotoURL = safePhoto;

    const notifPayload: Record<string, unknown> = {
      recipientUid: targetUid,
      senderUid: user.uid,
      senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
      senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
      type: 'profile_visit',
      text: 'viewed your profile',
      targetId: user.uid,
      visitDurationSec: 0,
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safePhoto) notifPayload.senderPhotoURL = safePhoto;

    let created = false;
    const batch = writeBatch(db);
    batch.set(visitRef, visitPayload);
    batch.set(notifRef, notifPayload);
    void batch
      .commit()
      .then(() => {
        created = true;
      })
      .catch((err) => {
        console.error('Failed to record profile visit:', err);
      });

    const flushDuration = () => {
      if (!created || !visitIdRef.current) return;
      const secs = Math.max(
        lastSavedDurationRef.current,
        Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
      );
      if (secs <= lastSavedDurationRef.current) return;
      lastSavedDurationRef.current = secs;

      const text = `viewed your profile for ${formatDuration(secs)}`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_TEXT_MAX
      );

      void updateDoc(visitRef, {
        durationSeconds: secs,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);

      void updateDoc(notifRef, {
        visitDurationSec: secs,
        text,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    };

    const syncInterval = window.setInterval(() => {
      flushDuration();
    }, 5000);

    const handleVisibilityOrUnload = () => {
      if (document.visibilityState === 'hidden') {
        flushDuration();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrUnload);
    window.addEventListener('pagehide', flushDuration);

    return () => {
      window.clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
      window.removeEventListener('pagehide', flushDuration);
      flushDuration();
      visitIdRef.current = null;
    };
  }, [targetUid, directoryMember?.isActive, user, profile, isOwnProfile, isSuperAdmin]);

  const viewedProfile: DirectoryProfileData | null = useMemo(() => {
    if (isOwnProfile && profile) {
      return {
        uid: profile.uid,
        username: profile.username,
        fullName: profile.fullName,
        role: profile.role,
        isActive: profile.status === 'active',
        emailVerified: profile.emailVerified,
        photoURL: profile.photoURL || undefined,
        oldProfilePhotos: profile.oldProfilePhotos,
        coverURL: profile.coverURL,
        bio: profile.bio,
        location: profile.location,
        website: profile.website,
      };
    }
    return directoryMember;
  }, [isOwnProfile, profile, directoryMember]);

  const galleryPhotos = useMemo<GalleryPhotoItem[]>(() => {
    const items: GalleryPhotoItem[] = [];
    for (const p of userPosts) {
      if (p.imageURL) {
        items.push({
          id: `post_${p.id}`,
          src: p.imageURL,
          label: 'Post Photo',
          caption: p.caption || undefined,
          createdAtMs: p.createdAt?.toMillis() ?? 0,
        });
      }
    }
    if (viewedProfile?.coverURL) {
      items.push({
        id: `cover_${viewedProfile.uid}`,
        src: viewedProfile.coverURL,
        label: 'Cover Photo',
        createdAtMs: 0,
      });
    }
    if (viewedProfile?.photoURL) {
      items.push({
        id: `avatar_${viewedProfile.uid}`,
        src: viewedProfile.photoURL,
        label: 'Profile Photo',
        createdAtMs: 0,
      });
    }
    // Archived old profile photos appear ONLY inside this user's own Profile -> Photos section
    if (viewedProfile?.oldProfilePhotos?.length) {
      viewedProfile.oldProfilePhotos.forEach((src, idx) => {
        if (src && src !== viewedProfile.photoURL) {
          items.push({
            id: `old_avatar_${viewedProfile.uid}_${idx}`,
            src,
            label: 'Previous Profile Photo',
            createdAtMs: 0,
          });
        }
      });
    }
    return items;
  }, [userPosts, viewedProfile]);

  async function handleSendFriendRequest() {
    if (!user || !profile || !viewedProfile?.isActive || isOwnProfile || socialBusy) return;
    setSocialBusy('friend');
    const pair = user.uid < targetUid ? [user.uid, targetUid] : [targetUid, user.uid];
    const pairId = `${pair[0]}__${pair[1]}`;
    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'friendships', pairId), {
        userIds: pair,
        requesterUid: user.uid,
        recipientUid: targetUid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const notifPayload: Record<string, unknown> = {
        recipientUid: targetUid,
        senderUid: user.uid,
        senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
        senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
        type: 'friend_request',
        text: 'sent you a friend request',
        targetId: user.uid,
        isRead: false,
        createdAt: serverTimestamp(),
      };
      if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
      batch.set(doc(collection(db, 'notifications')), notifPayload);
      await batch.commit();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to send friend request.');
    } finally {
      setSocialBusy(null);
    }
  }

  async function handleAcceptFriendRequest(friendshipId: string, requesterUid: string) {
    if (!user || !profile || socialBusy) return;
    setSocialBusy('friend');
    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'friendships', friendshipId), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      const notifPayload: Record<string, unknown> = {
        recipientUid: requesterUid,
        senderUid: user.uid,
        senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
        senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
        type: 'friend_accept',
        text: 'accepted your friend request',
        targetId: user.uid,
        isRead: false,
        createdAt: serverTimestamp(),
      };
      if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
      batch.set(doc(collection(db, 'notifications')), notifPayload);
      await batch.commit();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to accept friend request.');
    } finally {
      setSocialBusy(null);
    }
  }

  async function handleRemoveFriendship(friendshipId: string) {
    if (!user || socialBusy) return;
    setSocialBusy('friend');
    try {
      await deleteDoc(doc(db, 'friendships', friendshipId));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update friend status.');
    } finally {
      setSocialBusy(null);
    }
  }

  async function handleToggleFollow() {
    if (!user || !profile || !viewedProfile?.isActive || isOwnProfile || socialBusy) return;
    setSocialBusy('follow');
    const followId = `${user.uid}__${targetUid}`;
    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;
    try {
      if (iFollowTarget) {
        await deleteDoc(doc(db, 'follows', followId));
      } else {
        const batch = writeBatch(db);
        batch.set(doc(db, 'follows', followId), {
          followerUid: user.uid,
          followingUid: targetUid,
          isPublic: true,
          createdAt: serverTimestamp(),
        });
        const notifPayload: Record<string, unknown> = {
          recipientUid: targetUid,
          senderUid: user.uid,
          senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
          senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
          type: 'follow',
          text: targetFollowsMe ? 'followed you back' : 'started following you',
          targetId: user.uid,
          isRead: false,
          createdAt: serverTimestamp(),
        };
        if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
        batch.set(doc(collection(db, 'notifications')), notifPayload);
        await batch.commit();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update follow status.');
    } finally {
      setSocialBusy(null);
    }
  }

  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;

    setErrorMessage(null);
    setSavingMedia('avatar');
    try {
      const compressed = await compressAvatarImage(file);
      await updateProfileDetails({
        fullName: profile.fullName,
        bio: profile.bio ?? '',
        phone: profile.phone ?? '',
        location: profile.location ?? '',
        website: profile.website ?? '',
        photoURL: compressed,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update profile photo.');
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleRemoveAvatar() {
    if (!profile) return;
    setErrorMessage(null);
    setSavingMedia('avatar');
    try {
      await updateProfileDetails({
        fullName: profile.fullName,
        bio: profile.bio ?? '',
        phone: profile.phone ?? '',
        location: profile.location ?? '',
        website: profile.website ?? '',
        photoURL: null,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove profile photo.');
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;

    setErrorMessage(null);
    setSavingMedia('cover');
    try {
      const compressed = await compressCoverImage(file);
      await updateProfileDetails({
        fullName: profile.fullName,
        bio: profile.bio ?? '',
        phone: profile.phone ?? '',
        location: profile.location ?? '',
        website: profile.website ?? '',
        coverURL: compressed,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update cover photo.');
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleRemoveCover() {
    if (!profile) return;
    setErrorMessage(null);
    setSavingMedia('cover');
    try {
      await updateProfileDetails({
        fullName: profile.fullName,
        bio: profile.bio ?? '',
        phone: profile.phone ?? '',
        location: profile.location ?? '',
        website: profile.website ?? '',
        coverURL: null,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove cover photo.');
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSavedNotice(false);
    setSavingForm(true);

    try {
      await updateProfileDetails({
        fullName,
        bio,
        phone,
        location,
        website,
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingForm(false);
    }
  }

  async function handleSendVerification() {
    setVerifyMessage(null);
    setVerifyBusy(true);
    try {
      await sendVerificationEmail();
      setVerifyMessage('Verification email sent. Check your inbox, then click Check Status.');
    } catch (err) {
      setVerifyMessage(err instanceof Error ? err.message : 'Unable to send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setVerifyMessage(null);
    setVerifyBusy(true);
    try {
      const verified = await refreshVerificationStatus();
      setVerifyMessage(
        verified
          ? 'Email verified! Your verified badge is now active.'
          : 'Email is not verified yet. Open the link in your inbox and try again.'
      );
    } catch (err) {
      setVerifyMessage(err instanceof Error ? err.message : 'Unable to check verification status.');
    } finally {
      setVerifyBusy(false);
    }
  }

  function jumpToEdit() {
    setActiveTab('about');
    window.setTimeout(() => {
      editNameInputRef.current?.focus();
    }, 60);
  }

  if (memberLoading) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="h-44 sm:h-56 bg-[#E4E6EB] animate-pulse" />
          <div className="p-6 space-y-3">
            <div className="w-24 h-24 rounded-full bg-[#E4E6EB] -mt-16 border-4 border-white animate-pulse" />
            <div className="h-5 w-48 bg-[#F0F2F5] rounded animate-pulse" />
            <div className="h-3.5 w-32 bg-[#F0F2F5] rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!viewedProfile) {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-4">
        <p className="text-sm font-semibold text-[#050505]">Member profile unavailable</p>
        <p className="text-xs text-[#65676B]">
          This account may no longer be active on MirBook.
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        )}
      </div>
    );
  }

  const acceptedFriends = myFriendships.filter((f) => f.status === 'accepted');
  const incomingRequests = myFriendships.filter(
    (f) => f.status === 'pending' && f.recipientUid === user?.uid
  );

  const tabs: { id: ProfileTab; label: string; count?: number; icon: typeof FileText }[] = [
    { id: 'posts', label: 'Posts', count: userPosts.length, icon: FileText },
    { id: 'photos', label: 'Photos', count: galleryPhotos.length, icon: ImageIcon },
    {
      id: 'friends',
      label: isOwnProfile ? 'Friends & Follows' : 'Followers',
      count: isOwnProfile
        ? acceptedFriends.length + incomingRequests.length
        : followerUids.length,
      icon: Users,
    },
    { id: 'about', label: 'About', icon: Info },
    ...(isOwnProfile
      ? [{ id: 'visitors' as const, label: 'Visitors', count: visitors.length, icon: Eye }]
      : []),
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Optional Back Button (no visitor dwell timer shown to visitors) */}
      {onBack && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 text-xs font-semibold text-[#050505] bg-white border border-[#E4E6EB] rounded-lg shadow-[0_1px_2px_rgba(0,0,0,0.05)] hover:bg-[#F0F2F5] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        </div>
      )}

      {/* Facebook-style Cover & Header Card */}
      <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        {/* Hidden File Inputs for Cover & Avatar */}
        {isOwnProfile && (
          <>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleCoverUpload(e)}
              className="hidden"
            />
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleAvatarUpload(e)}
              className="hidden"
            />
          </>
        )}

        {/* Cover Photo Area */}
        <div className="relative h-44 sm:h-60 bg-gradient-to-br from-[#DCE7F7] via-[#E4E6EB] to-[#CFD6E0] overflow-hidden">
          {viewedProfile.coverURL ? (
            <img
              src={viewedProfile.coverURL}
              alt={`${viewedProfile.fullName}'s cover`}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-end justify-start p-5 sm:p-6">
              <span className="text-xs font-semibold tracking-wide text-[#65676B] uppercase">
                MirBook Profile
              </span>
            </div>
          )}

          {isOwnProfile && (
            <div className="absolute bottom-3 right-3 flex items-center gap-2">
              {viewedProfile.coverURL && (
                <button
                  type="button"
                  disabled={savingMedia === 'cover'}
                  onClick={() => void handleRemoveCover()}
                  aria-label="Remove cover photo"
                  className="min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-lg bg-[#050505]/70 hover:bg-[#050505] text-white text-xs font-medium backdrop-blur-sm inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                disabled={savingMedia === 'cover'}
                onClick={() => coverInputRef.current?.click()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-[#F0F2F5] text-[#050505] text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {savingMedia === 'cover'
                    ? 'Saving...'
                    : viewedProfile.coverURL
                      ? 'Edit Cover Photo'
                      : 'Add Cover Photo'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Overlapping Avatar + Identity + Action Buttons */}
        <div className="px-5 sm:px-7 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-14 sm:-mt-16 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0">
              <div className="relative w-28 h-28 sm:w-32 sm:h-32 shrink-0">
                {viewedProfile.photoURL ? (
                  <img
                    src={viewedProfile.photoURL}
                    alt={viewedProfile.fullName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover border-4 border-white shadow-md bg-white"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-[#1877F2] text-white flex items-center justify-center text-3xl font-bold border-4 border-white shadow-md">
                    {viewedProfile.fullName.charAt(0).toUpperCase()}
                  </div>
                )}

                {isOwnProfile && (
                  <button
                    type="button"
                    disabled={savingMedia === 'avatar'}
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Update profile photo"
                    title="Update profile photo"
                    className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-[#E4E6EB] border-2 border-white text-[#050505] shadow-sm hover:bg-[#D8DADF] flex items-center justify-center disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="min-w-0 pt-1 sm:pb-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl sm:text-2xl font-bold text-[#050505] truncate">
                    {viewedProfile.fullName}
                  </h2>
                  <MemberBadges
                    isActive={viewedProfile.isActive}
                    emailVerified={viewedProfile.emailVerified}
                    size="md"
                    showLabels
                  />
                </div>
                <p className="text-xs font-mono text-[#65676B] mt-0.5">
                  @{viewedProfile.username} ·{' '}
                  {viewedProfile.role === 'super_admin' ? 'Super Admin' : 'Member'}
                </p>
                <div className="flex items-center gap-3 text-xs text-[#65676B] mt-1 flex-wrap">
                  <span>
                    <strong className="font-semibold text-[#050505] font-mono tabular-nums">
                      {followerUids.length}
                    </strong>{' '}
                    {followerUids.length === 1 ? 'Follower' : 'Followers'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="font-semibold text-[#050505] font-mono tabular-nums">
                      {followingUids.length}
                    </strong>{' '}
                    Following
                  </span>
                  {isOwnProfile && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="font-semibold text-[#050505] font-mono tabular-nums">
                          {acceptedFriends.length}
                        </strong>{' '}
                        {acceptedFriends.length === 1 ? 'Friend' : 'Friends'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center flex-wrap gap-2 sm:pb-1 shrink-0">
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={jumpToEdit}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] transition-colors whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <>
                  {/* Friend Request / Accept / Friends controls */}
                  {viewedProfile.isActive && !pairFriendship && (
                    <button
                      type="button"
                      disabled={socialBusy === 'friend'}
                      onClick={() => void handleSendFriendRequest()}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add Friend</span>
                    </button>
                  )}

                  {viewedProfile.isActive &&
                    pairFriendship?.status === 'pending' &&
                    pairFriendship.requesterUid === user?.uid && (
                      <button
                        type="button"
                        disabled={socialBusy === 'friend'}
                        onClick={() => void handleRemoveFriendship(pairFriendship.id)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] disabled:opacity-60 transition-colors whitespace-nowrap"
                      >
                        <X className="w-4 h-4" />
                        <span>Cancel Request</span>
                      </button>
                    )}

                  {viewedProfile.isActive &&
                    pairFriendship?.status === 'pending' &&
                    pairFriendship.recipientUid === user?.uid && (
                      <>
                        <button
                          type="button"
                          disabled={socialBusy === 'friend'}
                          onClick={() =>
                            void handleAcceptFriendRequest(
                              pairFriendship.id,
                              pairFriendship.requesterUid
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#42B72A] rounded-lg hover:bg-[#36A420] disabled:opacity-60 transition-colors whitespace-nowrap"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Accept Request</span>
                        </button>
                        <button
                          type="button"
                          disabled={socialBusy === 'friend'}
                          onClick={() => void handleRemoveFriendship(pairFriendship.id)}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs sm:text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] disabled:opacity-60 transition-colors whitespace-nowrap"
                        >
                          <X className="w-4 h-4" />
                          <span>Decline</span>
                        </button>
                      </>
                    )}

                  {viewedProfile.isActive && pairFriendship?.status === 'accepted' && (
                    <button
                      type="button"
                      disabled={socialBusy === 'friend'}
                      onClick={() => void handleRemoveFriendship(pairFriendship.id)}
                      title="Click to unfriend"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#1877F2] bg-[#E7F3FF] rounded-lg hover:bg-[#D8EAFF] disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Friends</span>
                    </button>
                  )}

                  {/* Follow / Follow Back / Following */}
                  {viewedProfile.isActive && (
                    <button
                      type="button"
                      disabled={socialBusy === 'follow'}
                      onClick={() => void handleToggleFollow()}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap ${
                        iFollowTarget
                          ? 'text-[#050505] bg-[#E4E6EB] hover:bg-[#D8DADF]'
                          : targetFollowsMe
                            ? 'text-white bg-[#42B72A] hover:bg-[#36A420]'
                            : 'text-[#1877F2] bg-[#E7F3FF] hover:bg-[#D8EAFF]'
                      }`}
                    >
                      {iFollowTarget ? (
                        <>
                          <UserMinus className="w-4 h-4" />
                          <span>Following</span>
                        </>
                      ) : (
                        <>
                          <Rss className="w-4 h-4" />
                          <span>{targetFollowsMe ? 'Follow Back' : 'Follow'}</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onMessageMember(viewedProfile.uid)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap"
                  >
                    <MessageSquare className="w-4 h-4 text-[#1877F2]" />
                    <span>Message</span>
                  </button>
                  {onStartAudioCall && viewedProfile.isActive && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartAudioCall({
                          uid: viewedProfile.uid,
                          fullName: viewedProfile.fullName,
                          username: viewedProfile.username,
                          photoURL: viewedProfile.photoURL,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap"
                    >
                      <Phone className="w-4 h-4 text-[#1877F2]" />
                      <span>Audio Call</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Bio & Quick Meta */}
          {(viewedProfile.bio || viewedProfile.location || viewedProfile.website) && (
            <div className="mt-4 pt-4 border-t border-[#E4E6EB] space-y-2">
              {viewedProfile.bio && (
                <p className="text-sm text-[#050505] leading-relaxed whitespace-pre-wrap break-words">
                  {viewedProfile.bio}
                </p>
              )}
              {(viewedProfile.location || viewedProfile.website) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#65676B]">
                  {viewedProfile.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#65676B]" />
                      <span>{viewedProfile.location}</span>
                    </span>
                  )}
                  {viewedProfile.website && (
                    <a
                      href={
                        viewedProfile.website.startsWith('http')
                          ? viewedProfile.website
                          : `https://${viewedProfile.website}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1877F2] hover:underline truncate max-w-xs"
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{viewedProfile.website}</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <p role="alert" className="mt-3 text-xs text-[#E41E3F] bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              {errorMessage}
            </p>
          )}
        </div>

        {/* Facebook Section-by-Section Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Profile sections"
          className="border-t border-[#E4E6EB] px-3 sm:px-6 flex items-center gap-1 overflow-x-auto bg-white"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[48px] px-4 py-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-[3px] ${
                  isSelected
                    ? 'border-[#1877F2] text-[#1877F2]'
                    : 'border-transparent text-[#65676B] hover:text-[#050505] hover:bg-[#F0F2F5] rounded-t-lg'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                      isSelected ? 'bg-[#E7F3FF] text-[#1877F2]' : 'bg-[#F0F2F5] text-[#65676B]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 1: POSTS */}
      {activeTab === 'posts' && (
        <div className="space-y-4">
          {postsLoading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="bg-white border border-[#E4E6EB] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
                  <div className="h-4 w-36 bg-[#E4E6EB] rounded animate-pulse" />
                  <div className="h-24 w-full bg-[#F0F2F5] rounded-xl animate-pulse" />
                </div>
              ))}
            </div>
          ) : userPosts.length === 0 ? (
            <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#050505]">No posts uploaded yet</p>
              <p className="text-xs text-[#65676B] mt-1">
                {isOwnProfile
                  ? 'Posts and photos you share on the MirBook Feed will appear here.'
                  : `${viewedProfile.fullName} has not shared any posts yet.`}
              </p>
            </div>
          ) : (
            userPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUid={user?.uid ?? ''}
                isSuperAdmin={isSuperAdmin}
                onViewProfile={onViewProfile}
              />
            ))
          )}
        </div>
      )}

      {/* SECTION 2: PHOTOS */}
      {activeTab === 'photos' && (
        <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h3 className="text-base font-bold text-[#050505]">
              Uploaded Photos ({galleryPhotos.length})
            </h3>
            <span className="text-xs text-[#65676B]">Click any photo to view</span>
          </div>

          {galleryPhotos.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-semibold text-[#050505]">No photos uploaded yet</p>
              <p className="text-xs text-[#65676B] mt-1">
                Uploaded profile photos, cover banners, and feed photos appear in this section.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {galleryPhotos.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLightboxPhoto(item)}
                  className="group relative aspect-square rounded-xl overflow-hidden border border-[#E4E6EB] bg-[#F0F2F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]"
                >
                  <img
                    src={item.src}
                    alt={item.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent p-2.5 text-left">
                    <span className="text-[11px] font-medium text-white block truncate">
                      {item.label}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2B: FRIENDS & FOLLOWERS */}
      {activeTab === 'friends' && (
        <div className="space-y-4">
          {isOwnProfile && incomingRequests.length > 0 && (
            <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#050505]">
                  Friend Requests ({incomingRequests.length})
                </h3>
              </div>
              <ul className="divide-y divide-[#E4E6EB]/70">
                {incomingRequests.map((req) => {
                  const sender = resolveMember(req.requesterUid);
                  return (
                    <li
                      key={req.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <button
                        type="button"
                        onClick={() => onViewProfile(req.requesterUid)}
                        className="flex items-center gap-3 min-w-0 text-left"
                      >
                        {sender.photoURL ? (
                          <img
                            src={sender.photoURL}
                            alt={sender.fullName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {sender.fullName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#050505] truncate">
                              {sender.fullName}
                            </span>
                            <MemberBadges
                              isActive={sender.isActive}
                              emailVerified={sender.emailVerified}
                            />
                          </div>
                          <p className="text-xs font-mono text-[#65676B] truncate">
                            @{sender.username}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={socialBusy === 'friend'}
                          onClick={() =>
                            void handleAcceptFriendRequest(req.id, req.requesterUid)
                          }
                          className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5]"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          disabled={socialBusy === 'friend'}
                          onClick={() => void handleRemoveFriendship(req.id)}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF]"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {isOwnProfile && (
            <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#050505]">
                  Friends ({acceptedFriends.length})
                </h3>
              </div>
              {acceptedFriends.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-[#65676B]">
                  No friends added yet. Visit member profiles to send friend requests.
                </div>
              ) : (
                <ul className="divide-y divide-[#E4E6EB]/70">
                  {acceptedFriends.map((fr) => {
                    const peerUid =
                      fr.userIds.find((id) => id !== user?.uid) ?? fr.requesterUid;
                    const friend = resolveMember(peerUid);
                    return (
                      <li
                        key={fr.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => onViewProfile(peerUid)}
                          className="flex items-center gap-3 min-w-0 text-left"
                        >
                          {friend.photoURL ? (
                            <img
                              src={friend.photoURL}
                              alt={friend.fullName}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                              {friend.fullName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-[#050505] truncate">
                                {friend.fullName}
                              </span>
                              <MemberBadges
                                isActive={friend.isActive}
                                emailVerified={friend.emailVerified}
                              />
                            </div>
                            <p className="text-xs font-mono text-[#65676B] truncate">
                              @{friend.username}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onMessageMember(peerUid)}
                            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#1877F2] bg-[#E7F3FF] rounded-lg hover:bg-[#D8EAFF]"
                          >
                            Message
                          </button>
                          <button
                            type="button"
                            disabled={socialBusy === 'friend'}
                            onClick={() => void handleRemoveFriendship(fr.id)}
                            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF]"
                          >
                            Unfriend
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#050505]">
                Followers ({followerUids.length}) · Following ({followingUids.length})
              </h3>
            </div>
            {followerUids.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-[#65676B]">
                No followers yet.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4E6EB]/70">
                {followerUids.map((uid) => {
                  const follower = resolveMember(uid);
                  return (
                    <li key={uid} className="px-5 py-3 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onViewProfile(uid)}
                        className="flex items-center gap-3 min-w-0 text-left"
                      >
                        {follower.photoURL ? (
                          <img
                            src={follower.photoURL}
                            alt={follower.fullName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {follower.fullName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#050505] truncate">
                              {follower.fullName}
                            </span>
                            <MemberBadges
                              isActive={follower.isActive}
                              emailVerified={follower.emailVerified}
                            />
                          </div>
                          <p className="text-xs font-mono text-[#65676B] truncate">
                            @{follower.username}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewProfile(uid)}
                        className="min-h-[34px] px-3 py-1 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF]"
                      >
                        View
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* SECTION 3: ABOUT (& Edit Profile for Own Profile) */}
      {activeTab === 'about' && (
        <div className="space-y-4">
          {/* Structured About Summary Card */}
          <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-bold text-[#050505]">About {viewedProfile.fullName}</h3>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
              <div className="p-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]">
                <dt className="text-xs font-medium text-[#65676B] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1877F2]" />
                  <span>Role & Status</span>
                </dt>
                <dd className="mt-1 font-semibold text-[#050505]">
                  {viewedProfile.role === 'super_admin' ? 'Super Admin' : 'MirBook Member'} ·{' '}
                  <span className={viewedProfile.isActive ? 'text-[#31A24C]' : 'text-amber-700'}>
                    {viewedProfile.isActive ? 'Active' : 'Inactive'}
                  </span>
                </dd>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]">
                <dt className="text-xs font-medium text-[#65676B] flex items-center gap-1.5">
                  <BadgeCheck className="w-3.5 h-3.5 text-[#1877F2]" />
                  <span>Verification</span>
                </dt>
                <dd className="mt-1 font-semibold text-[#050505]">
                  {viewedProfile.emailVerified ? 'Verified Email Badge' : 'Email Not Verified'}
                </dd>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]">
                <dt className="text-xs font-medium text-[#65676B] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#65676B]" />
                  <span>Location</span>
                </dt>
                <dd className="mt-1 text-[#050505]">
                  {viewedProfile.location || 'Not added'}
                </dd>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]">
                <dt className="text-xs font-medium text-[#65676B] flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#65676B]" />
                  <span>Website</span>
                </dt>
                <dd className="mt-1 truncate">
                  {viewedProfile.website ? (
                    <a
                      href={
                        viewedProfile.website.startsWith('http')
                          ? viewedProfile.website
                          : `https://${viewedProfile.website}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1877F2] hover:underline"
                    >
                      {viewedProfile.website}
                    </a>
                  ) : (
                    <span className="text-[#65676B]">Not added</span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="p-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]">
              <p className="text-xs font-medium text-[#65676B] mb-1">Bio</p>
              <p className="text-sm text-[#050505] whitespace-pre-wrap break-words leading-relaxed">
                {viewedProfile.bio || 'No bio added yet.'}
              </p>
            </div>
          </section>

          {/* Editable Settings & Verification (Own Profile Only) */}
          {isOwnProfile && (
            <>
              <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E6EB]">
                  <div>
                    <h3 className="text-base font-bold text-[#050505]">Edit Profile Details</h3>
                    <p className="text-xs text-[#65676B] mt-0.5">
                      Update your profile & cover photos, bio, and contact details (username & password cannot be changed).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingMedia === 'avatar'}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF]"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </button>
                    {profile?.photoURL && (
                      <button
                        type="button"
                        disabled={savingMedia === 'avatar'}
                        onClick={() => void handleRemoveAvatar()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E41E3F] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Photo</span>
                      </button>
                    )}
                  </div>
                </div>

                <form onSubmit={(e) => void handleProfileSave(e)} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="fb-locked-username" className="block text-sm font-medium text-[#050505] mb-1.5">
                        Username (Locked)
                      </label>
                      <input
                        id="fb-locked-username"
                        type="text"
                        readOnly
                        disabled
                        value={`@${profile?.username ?? ''}`}
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono bg-[#F0F2F5] border border-[#DADDE1] rounded-lg text-[#65676B] cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="fb-full-name" className="text-sm font-medium text-[#050505]">
                          Full Name
                        </label>
                        <span className="text-xs font-mono tabular-nums text-[#65676B]">
                          {fullName.trim().length}/{SCHEMA_LIMITS.FULL_NAME_MAX}
                        </span>
                      </div>
                      <input
                        ref={editNameInputRef}
                        id="fb-full-name"
                        type="text"
                        required
                        maxLength={SCHEMA_LIMITS.FULL_NAME_MAX}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="fb-bio" className="text-sm font-medium text-[#050505]">
                        Bio
                      </label>
                      <span className="text-xs font-mono tabular-nums text-[#65676B]">
                        {bio.trim().length}/{SCHEMA_LIMITS.BIO_MAX}
                      </span>
                    </div>
                    <textarea
                      id="fb-bio"
                      rows={3}
                      maxLength={SCHEMA_LIMITS.BIO_MAX}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Write a short bio visible on your profile"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 resize-y"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="fb-phone" className="block text-sm font-medium text-[#050505] mb-1.5">
                        Phone (Private)
                      </label>
                      <input
                        id="fb-phone"
                        type="tel"
                        maxLength={SCHEMA_LIMITS.PHONE_MAX}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+880..."
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                      />
                    </div>

                    <div>
                      <label htmlFor="fb-location" className="block text-sm font-medium text-[#050505] mb-1.5">
                        Location
                      </label>
                      <input
                        id="fb-location"
                        type="text"
                        maxLength={SCHEMA_LIMITS.LOCATION_MAX}
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="City, Country"
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                      />
                    </div>

                    <div>
                      <label htmlFor="fb-website" className="block text-sm font-medium text-[#050505] mb-1.5">
                        Website
                      </label>
                      <input
                        id="fb-website"
                        type="text"
                        maxLength={SCHEMA_LIMITS.WEBSITE_MAX}
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        placeholder="https://..."
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={savingForm}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-60 transition-colors"
                    >
                      {savedNotice ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Profile Saved</span>
                        </>
                      ) : (
                        <span>{savingForm ? 'Saving...' : 'Save Profile'}</span>
                      )}
                    </button>
                  </div>
                </form>
              </section>

              {!profile?.emailVerified && (
                <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 sm:p-6 space-y-3">
                  <h3 className="text-sm font-bold text-[#050505]">
                    Verify Email for Verified Badge
                  </h3>
                  <p className="text-sm text-[#65676B] leading-relaxed">
                    Verify{' '}
                    <span className="font-mono text-[#050505]">{profile?.email || user?.email}</span>{' '}
                    to display a blue Verified Badge next to your name across MirBook.
                  </p>

                  {verifyMessage && (
                    <p className="text-xs font-medium text-[#1877F2] bg-[#E7F3FF] border border-[#1877F2]/20 rounded-xl px-3.5 py-2.5">
                      {verifyMessage}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={() => void handleSendVerification()}
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] disabled:opacity-50"
                    >
                      <MailCheck className="w-4 h-4" />
                      <span>Send Verification Email</span>
                    </button>
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={() => void handleRefreshVerification()}
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] disabled:opacity-50"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Check Status</span>
                    </button>
                  </div>
                </section>
              )}

              <PWAInstallButton variant="card" />
            </>
          )}
        </div>
      )}

      {/* SECTION 4: PROFILE VISITORS (Own Profile Only) */}
      {activeTab === 'visitors' && isOwnProfile && (
        <section className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#1877F2]" />
              <h3 className="text-sm font-bold text-[#050505]">Profile Visitors</h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#65676B]">
              {visitors.length} {visitors.length === 1 ? 'visit' : 'visits'}
            </span>
          </div>

          {visitorsLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-12 bg-[#F0F2F5] rounded-xl animate-pulse" />
              ))}
            </div>
          ) : visitors.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-[#65676B]">
              No one has visited your profile yet. When another member opens your profile, their
              name and exact visit duration will appear here.
            </div>
          ) : (
            <ul className="divide-y divide-[#E4E6EB]/70">
              {visitors.map((visit) => {
                const visitor = resolveMember(visit.visitorUid, {
                  fullName: visit.visitorName,
                  username: visit.visitorUsername,
                  photoURL: visit.visitorPhotoURL,
                  emailVerified: visit.visitorVerified,
                });
                return (
                  <li key={visit.id}>
                    <button
                      type="button"
                      onClick={() => onViewProfile(visit.visitorUid)}
                      className="w-full text-left px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F0F2F5]/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {visitor.photoURL ? (
                          <img
                            src={visitor.photoURL}
                            alt={visitor.fullName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {visitor.fullName.charAt(0).toUpperCase()}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#050505] truncate">
                              {visitor.fullName}
                            </span>
                            <MemberBadges isActive emailVerified={visitor.emailVerified} />
                          </div>
                          <p className="text-xs font-mono text-[#65676B] truncate">
                            @{visitor.username} · {formatVisitTime(visit.createdAt)}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#050505] whitespace-nowrap shrink-0">
                        <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
                        <span>{formatDuration(visit.durationSeconds)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Photo Lightbox Modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxPhoto(null);
          }}
        >
          <div className="relative max-w-2xl w-full bg-white rounded-xl overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-[#050505]">{lightboxPhoto.label}</span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Close photo preview"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#050505] hover:bg-[#F0F2F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh]">
              <img
                src={lightboxPhoto.src}
                alt={lightboxPhoto.label}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
            {lightboxPhoto.caption && (
              <p className="p-4 text-sm text-[#050505] border-t border-[#E4E6EB] whitespace-pre-wrap break-words">
                {lightboxPhoto.caption}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
