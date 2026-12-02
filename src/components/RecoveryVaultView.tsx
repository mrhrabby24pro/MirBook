import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArchiveRestore,
  Check,
  FileImage,
  Filter,
  History,
  MessageSquare,
  Mic,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth, type UserProfile } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
} from '../lib/firebase';
import { MemberAvatar, MemberBadges } from './MemberBadges';
import { VoiceMessagePlayer } from './MembersMessagesView';

type VaultTab = 'chats' | 'posts' | 'calls';
type PostFilterMode = 'deleted' | 'all';

interface VaultConversation {
  id: string;
  participantIds: string[];
  lastMessageText: string;
  lastSenderId: string;
  hiddenFor0: boolean;
  hiddenFor1: boolean;
  clearedBeforeBy0: Timestamp | null;
  clearedBeforeBy1: Timestamp | null;
  recoveredAt: Timestamp | null;
  recoveredBy?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

interface VaultChatMessage {
  id: string;
  senderId: string;
  participantIds: string[];
  messageType: 'text' | 'voice';
  text: string;
  audioData?: string;
  audioDurationSec?: number;
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt: Timestamp | null;
  recoveredAt: Timestamp | null;
  recoveredBy?: string;
  createdAt: Timestamp | null;
}

interface VaultPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorPhotoURL?: string;
  authorVerified: boolean;
  caption: string;
  imageURL?: string;
  likeCount: number;
  commentCount: number;
  isPublic: boolean;
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt: Timestamp | null;
  recoveredAt: Timestamp | null;
  recoveredBy?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

interface VaultCallLog {
  id: string;
  callerUid: string;
  callerName: string;
  callerUsername: string;
  callerPhotoURL?: string;
  calleeUid: string;
  calleeName: string;
  calleeUsername: string;
  calleePhotoURL?: string;
  participantIds: string[];
  status: 'ringing' | 'active' | 'ended' | 'declined' | 'missed';
  hiddenFor0: boolean;
  hiddenFor1: boolean;
  recoveredAt: Timestamp | null;
  recoveredBy?: string;
  createdAt: Timestamp | null;
}

interface RecoveryVaultViewProps {
  users: UserProfile[];
  initialFilterUid?: string;
}

function formatDateTime(ts: Timestamp | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(ts.toDate());
}

export function RecoveryVaultView({
  users,
  initialFilterUid = '',
}: RecoveryVaultViewProps) {
  const { user, isSuperAdmin } = useAuth();
  const [vaultTab, setVaultTab] = useState<VaultTab>('chats');
  const [selectedUserUid, setSelectedUserUid] = useState<string>(initialFilterUid);
  const [searchQuery, setSearchQuery] = useState('');
  const [postFilterMode, setPostFilterMode] = useState<PostFilterMode>('deleted');

  const [conversations, setConversations] = useState<VaultConversation[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [messages, setMessages] = useState<VaultChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [posts, setPosts] = useState<VaultPost[]>([]);
  const [calls, setCalls] = useState<VaultCallLog[]>([]);
  const [loadingVault, setLoadingVault] = useState(true);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmPurgeKey, setConfirmPurgeKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setBoundaryError] = useState<unknown>(null);

  useEffect(() => {
    setSelectedUserUid(initialFilterUid);
  }, [initialFilterUid]);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of users) {
      map.set(u.uid, u);
    }
    return map;
  }, [users]);

  const resolveUser = (uid: string) => {
    const found = userMap.get(uid);
    if (found) return found;
    return {
      uid,
      fullName: 'Member',
      username: uid.slice(0, 8),
      email: '',
      role: 'user' as const,
      status: 'active' as const,
      authProvider: 'password' as const,
      emailVerified: false,
      photoURL: undefined,
      createdAt: null,
      updatedAt: null,
    };
  };

  useEffect(() => {
    if (!user || !isSuperAdmin) return;
    setLoadingVault(true);

    const unsubConvs = onSnapshot(
      collection(db, 'conversations'),
      (snap) => {
        const list: VaultConversation[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.filter((v): v is string => typeof v === 'string')
              : [],
            lastMessageText: String(data.lastMessageText ?? ''),
            lastSenderId: String(data.lastSenderId ?? ''),
            hiddenFor0: data.hiddenFor0 === true,
            hiddenFor1: data.hiddenFor1 === true,
            clearedBeforeBy0:
              data.clearedBeforeBy0 instanceof Timestamp ? data.clearedBeforeBy0 : null,
            clearedBeforeBy1:
              data.clearedBeforeBy1 instanceof Timestamp ? data.clearedBeforeBy1 : null,
            recoveredAt: data.recoveredAt instanceof Timestamp ? data.recoveredAt : null,
            recoveredBy: typeof data.recoveredBy === 'string' ? data.recoveredBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setConversations(list);
        setLoadingVault(false);
      },
      (err) => {
        setLoadingVault(false);
        setBoundaryError(() => {
          handleFirestoreError(err, OperationType.LIST, 'conversations');
        });
      }
    );

    const unsubPosts = onSnapshot(
      collection(db, 'posts'),
      (snap) => {
        const list: VaultPost[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorUid: String(data.authorUid ?? ''),
            authorName: String(data.authorName ?? 'Member'),
            authorUsername: String(data.authorUsername ?? 'user'),
            authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : undefined,
            authorVerified: Boolean(data.authorVerified),
            caption: String(data.caption ?? ''),
            imageURL: typeof data.imageURL === 'string' ? data.imageURL : undefined,
            likeCount: typeof data.likeCount === 'number' ? data.likeCount : 0,
            commentCount: typeof data.commentCount === 'number' ? data.commentCount : 0,
            isPublic: data.isPublic !== false,
            isDeleted: data.isDeleted === true,
            deletedBy: typeof data.deletedBy === 'string' ? data.deletedBy : undefined,
            deletedAt: data.deletedAt instanceof Timestamp ? data.deletedAt : null,
            recoveredAt: data.recoveredAt instanceof Timestamp ? data.recoveredAt : null,
            recoveredBy: typeof data.recoveredBy === 'string' ? data.recoveredBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setPosts(list);
      },
      (err) => {
        setBoundaryError(() => {
          handleFirestoreError(err, OperationType.LIST, 'posts');
        });
      }
    );

    const unsubCalls = onSnapshot(
      collection(db, 'calls'),
      (snap) => {
        const list: VaultCallLog[] = snap.docs.map((d) => {
          const data = d.data();
          const rawStatus = data.status;
          const status =
            rawStatus === 'ringing' ||
            rawStatus === 'active' ||
            rawStatus === 'ended' ||
            rawStatus === 'declined' ||
            rawStatus === 'missed'
              ? rawStatus
              : 'ended';
          return {
            id: d.id,
            callerUid: String(data.callerUid ?? ''),
            callerName: String(data.callerName ?? 'Member'),
            callerUsername: String(data.callerUsername ?? 'user'),
            callerPhotoURL: typeof data.callerPhotoURL === 'string' ? data.callerPhotoURL : undefined,
            calleeUid: String(data.calleeUid ?? ''),
            calleeName: String(data.calleeName ?? 'Member'),
            calleeUsername: String(data.calleeUsername ?? 'user'),
            calleePhotoURL: typeof data.calleePhotoURL === 'string' ? data.calleePhotoURL : undefined,
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.filter((v): v is string => typeof v === 'string')
              : [],
            status,
            hiddenFor0: data.hiddenFor0 === true,
            hiddenFor1: data.hiddenFor1 === true,
            recoveredAt: data.recoveredAt instanceof Timestamp ? data.recoveredAt : null,
            recoveredBy: typeof data.recoveredBy === 'string' ? data.recoveredBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setCalls(list);
      },
      (err) => {
        setBoundaryError(() => {
          handleFirestoreError(err, OperationType.LIST, 'calls');
        });
      }
    );

    return () => {
      unsubConvs();
      unsubPosts();
      unsubCalls();
    };
  }, [user, isSuperAdmin]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (selectedUserUid && !conv.participantIds.includes(selectedUserUid)) {
        return false;
      }
      if (!q) return true;
      const p0 = resolveUser(conv.participantIds[0] ?? '');
      const p1 = resolveUser(conv.participantIds[1] ?? '');
      return (
        p0.fullName.toLowerCase().includes(q) ||
        p0.username.toLowerCase().includes(q) ||
        p1.fullName.toLowerCase().includes(q) ||
        p1.username.toLowerCase().includes(q) ||
        conv.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [conversations, selectedUserUid, searchQuery, userMap]);

  useEffect(() => {
    if (filteredConversations.length === 0) {
      setSelectedConvId('');
      return;
    }
    const stillVisible = filteredConversations.some((c) => c.id === selectedConvId);
    if (!stillVisible) {
      setSelectedConvId(filteredConversations[0].id);
    }
  }, [filteredConversations, selectedConvId]);

  useEffect(() => {
    if (!user || !isSuperAdmin || !selectedConvId) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }

    setMessagesLoading(true);
    const path = `conversations/${selectedConvId}/messages`;
    const unsubscribe = onSnapshot(
      collection(db, 'conversations', selectedConvId, 'messages'),
      (snap) => {
        const list: VaultChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            senderId: String(data.senderId ?? ''),
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.filter((v): v is string => typeof v === 'string')
              : [],
            messageType: data.messageType === 'voice' ? 'voice' : 'text',
            text: String(data.text ?? ''),
            audioData: typeof data.audioData === 'string' ? data.audioData : undefined,
            audioDurationSec:
              typeof data.audioDurationSec === 'number' ? data.audioDurationSec : undefined,
            isDeleted: data.isDeleted === true,
            deletedBy: typeof data.deletedBy === 'string' ? data.deletedBy : undefined,
            deletedAt: data.deletedAt instanceof Timestamp ? data.deletedAt : null,
            recoveredAt: data.recoveredAt instanceof Timestamp ? data.recoveredAt : null,
            recoveredBy: typeof data.recoveredBy === 'string' ? data.recoveredBy : undefined,
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
        setMessages(list);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(err, OperationType.LIST, path);
        });
      }
    );

    return unsubscribe;
  }, [user, isSuperAdmin, selectedConvId]);

  const activeConversation = useMemo(
    () => filteredConversations.find((c) => c.id === selectedConvId) ?? null,
    [filteredConversations, selectedConvId]
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (postFilterMode === 'deleted' && !p.isDeleted && p.isPublic) return false;
      if (selectedUserUid && p.authorUid !== selectedUserUid) return false;
      if (!q) return true;
      return (
        p.authorName.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q) ||
        p.caption.toLowerCase().includes(q)
      );
    });
  }, [posts, postFilterMode, selectedUserUid, searchQuery]);

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return calls.filter((c) => {
      if (selectedUserUid && !c.participantIds.includes(selectedUserUid)) return false;
      if (!q) return true;
      return (
        c.callerName.toLowerCase().includes(q) ||
        c.callerUsername.toLowerCase().includes(q) ||
        c.calleeName.toLowerCase().includes(q) ||
        c.calleeUsername.toLowerCase().includes(q)
      );
    });
  }, [calls, selectedUserUid, searchQuery]);

  const deletedPostCount = useMemo(
    () =>
      posts.filter(
        (p) => (p.isDeleted || !p.isPublic) && (!selectedUserUid || p.authorUid === selectedUserUid)
      ).length,
    [posts, selectedUserUid]
  );

  const hiddenConvCount = useMemo(
    () =>
      filteredConversations.filter(
        (c) => c.hiddenFor0 || c.hiddenFor1 || Boolean(c.clearedBeforeBy0) || Boolean(c.clearedBeforeBy1)
      ).length,
    [filteredConversations]
  );

  const deletedMessagesInThreadCount = useMemo(
    () => messages.filter((m) => m.isDeleted).length,
    [messages]
  );

  const hiddenCallCount = useMemo(
    () => filteredCalls.filter((c) => c.hiddenFor0 || c.hiddenFor1).length,
    [filteredCalls]
  );

  async function handleRecoverConversation(conv: VaultConversation) {
    if (!isSuperAdmin) return;
    const key = `conv:${conv.id}`;
    setBusyKey(key);
    try {
      try {
        await updateDoc(doc(db, 'conversations', conv.id), {
          hiddenFor0: false,
          hiddenFor1: false,
          clearedBeforeBy0: deleteField(),
          clearedBeforeBy1: deleteField(),
          recoveredAt: serverTimestamp(),
          recoveredBy: SUPER_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        setNotice('Conversation thread & history visibility restored for both members.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `conversations/${conv.id}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecoverMessage(conv: VaultConversation, msg: VaultChatMessage) {
    if (!isSuperAdmin) return;
    const key = `msg:${msg.id}`;
    setBusyKey(key);
    try {
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'conversations', conv.id, 'messages', msg.id), {
          isDeleted: false,
          deletedBy: deleteField(),
          deletedAt: deleteField(),
          recoveredAt: serverTimestamp(),
          recoveredBy: SUPER_ADMIN_EMAIL,
        });
        if (conv.hiddenFor0 || conv.hiddenFor1 || conv.clearedBeforeBy0 || conv.clearedBeforeBy1) {
          batch.update(doc(db, 'conversations', conv.id), {
            hiddenFor0: false,
            hiddenFor1: false,
            clearedBeforeBy0: deleteField(),
            clearedBeforeBy1: deleteField(),
            recoveredAt: serverTimestamp(),
            recoveredBy: SUPER_ADMIN_EMAIL,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        setNotice(
          msg.messageType === 'voice'
            ? 'Voice message recovered back into the chat thread.'
            : 'Deleted chat message recovered back into the chat thread.'
        );
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `conversations/${conv.id}/messages/${msg.id}`
        );
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecoverAllInConversation(conv: VaultConversation) {
    if (!isSuperAdmin) return;
    const deletedMsgs = messages.filter((m) => m.isDeleted);
    if (
      deletedMsgs.length === 0 &&
      !conv.hiddenFor0 &&
      !conv.hiddenFor1 &&
      !conv.clearedBeforeBy0 &&
      !conv.clearedBeforeBy1
    ) {
      return;
    }

    const key = `recover-all:${conv.id}`;
    setBusyKey(key);
    try {
      try {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < Math.max(1, deletedMsgs.length); i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          const slice = deletedMsgs.slice(i, i + CHUNK_SIZE);
          for (const msg of slice) {
            batch.update(doc(db, 'conversations', conv.id, 'messages', msg.id), {
              isDeleted: false,
              deletedBy: deleteField(),
              deletedAt: deleteField(),
              recoveredAt: serverTimestamp(),
              recoveredBy: SUPER_ADMIN_EMAIL,
            });
          }
          if (
            i === 0 &&
            (conv.hiddenFor0 || conv.hiddenFor1 || conv.clearedBeforeBy0 || conv.clearedBeforeBy1)
          ) {
            batch.update(doc(db, 'conversations', conv.id), {
              hiddenFor0: false,
              hiddenFor1: false,
              clearedBeforeBy0: deleteField(),
              clearedBeforeBy1: deleteField(),
              recoveredAt: serverTimestamp(),
              recoveredBy: SUPER_ADMIN_EMAIL,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        setNotice(
          `Recovered ${deletedMsgs.length} deleted message${deletedMsgs.length === 1 ? '' : 's'} & restored full thread visibility.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `conversations/${conv.id}/messages`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePurgeMessage(convId: string, msgId: string) {
    if (!isSuperAdmin) return;
    const key = `purge-msg:${msgId}`;
    setBusyKey(key);
    try {
      try {
        await deleteDoc(doc(db, 'conversations', convId, 'messages', msgId));
        setConfirmPurgeKey(null);
        setNotice('Message permanently removed from Firebase backup.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `conversations/${convId}/messages/${msgId}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecoverPost(post: VaultPost) {
    if (!isSuperAdmin) return;
    const key = `post:${post.id}`;
    setBusyKey(key);
    try {
      try {
        await updateDoc(doc(db, 'posts', post.id), {
          isDeleted: false,
          isPublic: true,
          deletedBy: deleteField(),
          deletedAt: deleteField(),
          recoveredAt: serverTimestamp(),
          recoveredBy: SUPER_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Post by @${post.authorUsername} recovered to public feed & profile.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePurgePost(postId: string) {
    if (!isSuperAdmin) return;
    const key = `purge-post:${postId}`;
    setBusyKey(key);
    try {
      try {
        await deleteDoc(doc(db, 'posts', postId));
        setConfirmPurgeKey(null);
        setNotice('Post permanently removed from Firebase backup.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecoverCall(callLog: VaultCallLog) {
    if (!isSuperAdmin) return;
    const key = `call:${callLog.id}`;
    setBusyKey(key);
    try {
      try {
        await updateDoc(doc(db, 'calls', callLog.id), {
          hiddenFor0: false,
          hiddenFor1: false,
          recoveredAt: serverTimestamp(),
          recoveredBy: SUPER_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        setNotice('Audio call log restored to both participants.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `calls/${callLog.id}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePurgeCall(callId: string) {
    if (!isSuperAdmin) return;
    const key = `purge-call:${callId}`;
    setBusyKey(key);
    try {
      try {
        await deleteDoc(doc(db, 'calls', callId));
        setConfirmPurgeKey(null);
        setNotice('Call log permanently deleted from Firebase.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `calls/${callId}`);
      }
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Summary & Filter Controls */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
              <ArchiveRestore className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#050505]">
                Firebase Backup & Member Recovery Vault
              </h2>
              <p className="text-xs text-[#65676B] mt-0.5">
                All user chats, voice messages, audio call logs, and deleted posts remain preserved
                in Firebase so you can restore anything a member asks to recover.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[#F0F2F5] rounded-xl self-start sm:self-center overflow-x-auto">
            <button
              type="button"
              onClick={() => setVaultTab('chats')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                vaultTab === 'chats'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chats & Voice ({filteredConversations.length})</span>
              {hiddenConvCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#E41E3F] text-white text-[10px] font-mono">
                  {hiddenConvCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setVaultTab('posts')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                vaultTab === 'posts'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>Posts ({deletedPostCount} deleted)</span>
            </button>
            <button
              type="button"
              onClick={() => setVaultTab('calls')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                vaultTab === 'calls'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Audio Calls ({filteredCalls.length})</span>
              {hiddenCallCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-mono">
                  {hiddenCallCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="relative">
            <Filter className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={selectedUserUid}
              onChange={(e) => setSelectedUserUid(e.target.value)}
              aria-label="Filter backup by member"
              className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-[#F0F2F5] border border-[#DADDE1] rounded-lg text-[#050505] focus:outline-none focus:border-[#1877F2] focus:bg-white"
            >
              <option value="">All MirBook Members ({users.length})</option>
              {users.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.fullName} (@{u.username})
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search backup by name, @username, text, or caption"
              className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-[#F0F2F5] border border-[#DADDE1] rounded-lg text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:border-[#1877F2] focus:bg-white"
            />
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl px-4 py-3 text-xs sm:text-sm font-medium bg-[#E7F3FF] border border-[#1877F2]/25 text-[#1877F2] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="p-1 opacity-75 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* CHATS & VOICE MESSAGES TAB */}
      {vaultTab === 'chats' && (
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
          {/* Thread List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#E4E6EB] flex flex-col max-h-[560px]">
            <div className="px-4 py-3 border-b border-[#E4E6EB] bg-[#F8F9FA] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#050505]">
                Stored Chat Threads ({filteredConversations.length})
              </span>
              <span className="text-[11px] text-[#65676B]">Click thread to inspect</span>
            </div>

            {loadingVault ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-[#F0F2F5] animate-pulse" />
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#65676B]">
                No stored conversations match this filter.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4E6EB]/70 overflow-y-auto flex-1">
                {filteredConversations.map((conv) => {
                  const p0 = resolveUser(conv.participantIds[0] ?? '');
                  const p1 = resolveUser(conv.participantIds[1] ?? '');
                  const isSelected = conv.id === selectedConvId;
                  const deletedByList: string[] = [];
                  if (conv.hiddenFor0 || conv.clearedBeforeBy0) {
                    deletedByList.push(`@${p0.username}`);
                  }
                  if (conv.hiddenFor1 || conv.clearedBeforeBy1) {
                    deletedByList.push(`@${p1.username}`);
                  }

                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                          isSelected ? 'bg-[#E7F3FF]/70' : 'hover:bg-[#F0F2F5]/70'
                        }`}
                      >
                        <div className="flex -space-x-2 shrink-0 pt-0.5">
                          <MemberAvatar
                            name={p0.fullName}
                            photoURL={p0.photoURL}
                            isActive={p0.status === 'active'}
                            size="sm"
                          />
                          <MemberAvatar
                            name={p1.fullName}
                            photoURL={p1.photoURL}
                            isActive={p1.status === 'active'}
                            size="sm"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#050505] truncate">
                              {p0.fullName} ↔ {p1.fullName}
                            </p>
                            <span className="text-[10px] font-mono text-[#65676B] shrink-0">
                              {formatDateTime(conv.updatedAt)}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-[#65676B] truncate">
                            @{p0.username} · @{p1.username}
                          </p>
                          <p className="text-xs text-[#050505]/80 truncate mt-1">
                            {conv.lastMessageText}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            {deletedByList.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFECEF] text-[#E41E3F] text-[10px] font-semibold">
                                Deleted by {deletedByList.join(', ')}
                              </span>
                            )}
                            {conv.recoveredAt && deletedByList.length === 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-semibold">
                                Recovered
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Thread Messages Detail */}
          <div className="lg:col-span-7 flex flex-col max-h-[560px]">
            {!activeConversation ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#65676B]">
                <History className="w-8 h-8 mb-2 opacity-60" />
                <p className="text-sm font-semibold text-[#050505]">Select a chat thread</p>
                <p className="text-xs mt-1">
                  Inspect stored text & voice messages and recover deleted items with one click.
                </p>
              </div>
            ) : (
              <>
                {(() => {
                  const p0 = resolveUser(activeConversation.participantIds[0] ?? '');
                  const p1 = resolveUser(activeConversation.participantIds[1] ?? '');
                  const isHiddenOrCleared =
                    activeConversation.hiddenFor0 ||
                    activeConversation.hiddenFor1 ||
                    Boolean(activeConversation.clearedBeforeBy0) ||
                    Boolean(activeConversation.clearedBeforeBy1);

                  return (
                    <div className="px-4 py-3 border-b border-[#E4E6EB] bg-[#F8F9FA] flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-[#050505] truncate">
                          {p0.fullName} (@{p0.username}) ↔ {p1.fullName} (@{p1.username})
                        </p>
                        <p className="text-[11px] text-[#65676B]">
                          {messages.length} total messages · {deletedMessagesInThreadCount} soft-deleted
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {isHiddenOrCleared && (
                          <button
                            type="button"
                            disabled={busyKey === `conv:${activeConversation.id}`}
                            onClick={() => void handleRecoverConversation(activeConversation)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Recover Chat Thread</span>
                          </button>
                        )}
                        {deletedMessagesInThreadCount > 0 && (
                          <button
                            type="button"
                            disabled={busyKey === `recover-all:${activeConversation.id}`}
                            onClick={() => void handleRecoverAllInConversation(activeConversation)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#42B72A] hover:bg-[#36A420] disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            <span>Recover All ({deletedMessagesInThreadCount})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F0F2F5]/60">
                  {messagesLoading ? (
                    <div className="space-y-2.5">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-14 rounded-xl bg-white animate-pulse" />
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#65676B]">
                      No stored message documents in this conversation.
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const sender = resolveUser(msg.senderId);
                      const purgeKey = `purge-msg:${msg.id}`;
                      const isConfirmingPurge = confirmPurgeKey === purgeKey;

                      return (
                        <div
                          key={msg.id}
                          className={`rounded-xl border p-3 transition-colors ${
                            msg.isDeleted
                              ? 'bg-[#FFF5F6] border-[#E41E3F]/30'
                              : 'bg-white border-[#E4E6EB]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <MemberAvatar
                                name={sender.fullName}
                                photoURL={sender.photoURL}
                                isActive={sender.status === 'active'}
                                size="xs"
                              />
                              <span className="text-xs font-bold text-[#050505] truncate">
                                {sender.fullName}
                              </span>
                              <span className="text-[11px] font-mono text-[#65676B]">
                                @{sender.username}
                              </span>
                              <span className="text-[10px] font-mono text-[#65676B]">
                                · {formatDateTime(msg.createdAt)}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {msg.messageType === 'voice' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-semibold">
                                  <Mic className="w-3 h-3" />
                                  Voice
                                </span>
                              )}
                              {msg.isDeleted && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E41E3F] text-white text-[10px] font-semibold">
                                  Deleted {msg.deletedAt ? `· ${formatDateTime(msg.deletedAt)}` : ''}
                                </span>
                              )}
                              {!msg.isDeleted && msg.recoveredAt && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E8F5E9] text-[#2E7D32] text-[10px] font-semibold">
                                  Recovered
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="mt-2">
                            {msg.messageType === 'voice' && msg.audioData ? (
                              <div className="max-w-xs bg-[#F0F2F5] rounded-xl p-2 border border-[#E4E6EB]">
                                <VoiceMessagePlayer
                                  audioData={msg.audioData}
                                  durationSec={msg.audioDurationSec ?? 0}
                                  isMine={false}
                                />
                              </div>
                            ) : (
                              <p className="text-xs sm:text-sm text-[#050505] whitespace-pre-wrap break-words">
                                {msg.text}
                              </p>
                            )}
                          </div>

                          <div className="mt-2.5 pt-2 border-t border-[#E4E6EB]/70 flex items-center justify-end gap-2">
                            {msg.isDeleted && activeConversation && (
                              <button
                                type="button"
                                disabled={busyKey === `msg:${msg.id}`}
                                onClick={() => void handleRecoverMessage(activeConversation, msg)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-white bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Recover</span>
                              </button>
                            )}

                            {isConfirmingPurge ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyKey === purgeKey}
                                  onClick={() =>
                                    void handlePurgeMessage(activeConversation.id, msg.id)
                                  }
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-white bg-[#E41E3F] hover:bg-[#C81835] inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Delete Forever</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmPurgeKey(null)}
                                  className="min-h-[32px] px-2 py-1 rounded-lg text-xs font-semibold text-[#65676B] hover:bg-[#F0F2F5]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmPurgeKey(purgeKey)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Purge</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* POSTS TAB */}
      {vaultTab === 'posts' && (
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E4E6EB] bg-[#F8F9FA] flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-[#E4E6EB] rounded-lg">
              <button
                type="button"
                onClick={() => setPostFilterMode('deleted')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  postFilterMode === 'deleted'
                    ? 'bg-white text-[#E41E3F] shadow-sm'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                Deleted Posts ({deletedPostCount})
              </button>
              <button
                type="button"
                onClick={() => setPostFilterMode('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  postFilterMode === 'all'
                    ? 'bg-white text-[#1877F2] shadow-sm'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                All Stored Posts ({posts.length})
              </button>
            </div>
            <span className="text-xs font-mono text-[#65676B]">
              {filteredPosts.length} shown
            </span>
          </div>

          {filteredPosts.length === 0 ? (
            <div className="p-12 text-center">
              <FileImage className="w-8 h-8 text-[#65676B] mx-auto mb-2 opacity-60" />
              <p className="text-sm font-semibold text-[#050505]">
                {postFilterMode === 'deleted'
                  ? 'No deleted posts in backup'
                  : 'No stored posts match this filter'}
              </p>
              <p className="text-xs text-[#65676B] mt-1">
                When users delete posts with text or photos, they stay archived here for recovery.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E4E6EB]">
              {filteredPosts.map((post) => {
                const author = resolveUser(post.authorUid);
                const purgeKey = `purge-post:${post.id}`;
                const isConfirmingPurge = confirmPurgeKey === purgeKey;
                const isRecoverable = post.isDeleted || !post.isPublic;

                return (
                  <li
                    key={post.id}
                    className={`p-4 sm:p-5 flex flex-col sm:flex-row gap-4 ${
                      isRecoverable ? 'bg-[#FFF5F6]/50' : ''
                    }`}
                  >
                    {post.imageURL && (
                      <img
                        src={post.imageURL}
                        alt="Archived post media"
                        className="w-full sm:w-36 h-36 rounded-xl object-cover border border-[#E4E6EB] shrink-0 bg-[#F0F2F5]"
                      />
                    )}

                    <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            <MemberAvatar
                              name={author.fullName}
                              photoURL={author.photoURL ?? post.authorPhotoURL}
                              isActive={author.status === 'active'}
                              size="sm"
                            />
                            <span className="text-sm font-bold text-[#050505] truncate">
                              {author.fullName}
                            </span>
                            <MemberBadges
                              isActive={author.status === 'active'}
                              emailVerified={author.emailVerified}
                            />
                            <span className="text-xs font-mono text-[#65676B]">
                              @{post.authorUsername}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isRecoverable ? (
                              <span className="px-2 py-0.5 rounded bg-[#E41E3F] text-white text-[10px] font-semibold">
                                Deleted {post.deletedAt ? `· ${formatDateTime(post.deletedAt)}` : ''}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-[#E8F5E9] text-[#2E7D32] text-[10px] font-semibold">
                                Live on Feed
                              </span>
                            )}
                            {!isRecoverable && post.recoveredAt && (
                              <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-semibold">
                                Recovered
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-xs sm:text-sm text-[#050505] mt-2 whitespace-pre-wrap break-words">
                          {post.caption || '(Photo post without caption)'}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-[#E4E6EB]/70">
                        <div className="text-xs font-mono text-[#65676B]">
                          Posted {formatDateTime(post.createdAt)} · {post.likeCount} reacts ·{' '}
                          {post.commentCount} comments
                        </div>

                        <div className="flex items-center gap-2">
                          {isRecoverable && (
                            <button
                              type="button"
                              disabled={busyKey === `post:${post.id}`}
                              onClick={() => void handleRecoverPost(post)}
                              className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 inline-flex items-center gap-1.5"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Recover Post</span>
                            </button>
                          )}

                          {isConfirmingPurge ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyKey === purgeKey}
                                onClick={() => void handlePurgePost(post.id)}
                                className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E41E3F] hover:bg-[#C81835] inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Delete Forever</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmPurgeKey(null)}
                                className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#65676B] hover:bg-[#F0F2F5]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmPurgeKey(purgeKey)}
                              className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Purge</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* AUDIO CALL LOGS TAB */}
      {vaultTab === 'calls' && (
        <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E4E6EB] bg-[#F8F9FA] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#050505]">
              Stored Firebase Audio Call Logs ({filteredCalls.length})
            </span>
            <span className="text-xs font-mono text-[#65676B]">
              {hiddenCallCount} hidden by users
            </span>
          </div>

          {filteredCalls.length === 0 ? (
            <div className="p-12 text-center">
              <Phone className="w-8 h-8 text-[#65676B] mx-auto mb-2 opacity-60" />
              <p className="text-sm font-semibold text-[#050505]">No stored audio calls</p>
              <p className="text-xs text-[#65676B] mt-1">
                Audio calls placed between members are archived here in Firebase.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E4E6EB]">
              {filteredCalls.map((callLog) => {
                const caller = resolveUser(callLog.callerUid);
                const callee = resolveUser(callLog.calleeUid);
                const p0 = resolveUser(callLog.participantIds[0] ?? callLog.callerUid);
                const p1 = resolveUser(callLog.participantIds[1] ?? callLog.calleeUid);
                const hiddenBy: string[] = [];
                if (callLog.hiddenFor0) hiddenBy.push(`@${p0.username}`);
                if (callLog.hiddenFor1) hiddenBy.push(`@${p1.username}`);
                const purgeKey = `purge-call:${callLog.id}`;
                const isConfirmingPurge = confirmPurgeKey === purgeKey;

                return (
                  <li
                    key={callLog.id}
                    className={`p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      hiddenBy.length > 0 ? 'bg-[#FFF5F6]/50' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                        {callLog.status === 'missed' || callLog.status === 'declined' ? (
                          <PhoneMissed className="w-4 h-4 text-[#E41E3F]" />
                        ) : callLog.status === 'ringing' ? (
                          <PhoneIncoming className="w-4 h-4" />
                        ) : (
                          <PhoneOutgoing className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-[#050505]">
                            {caller.fullName} (@{caller.username}) → {callee.fullName} (@
                            {callee.username})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              callLog.status === 'missed' || callLog.status === 'declined'
                                ? 'bg-[#FFECEF] text-[#E41E3F]'
                                : callLog.status === 'active'
                                  ? 'bg-[#E8F5E9] text-[#2E7D32]'
                                  : 'bg-[#F0F2F5] text-[#65676B]'
                            }`}
                          >
                            {callLog.status}
                          </span>
                          {hiddenBy.length > 0 && (
                            <span className="px-2 py-0.5 rounded bg-[#E41E3F] text-white text-[10px] font-semibold">
                              Hidden by {hiddenBy.join(', ')}
                            </span>
                          )}
                          {hiddenBy.length === 0 && callLog.recoveredAt && (
                            <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-semibold">
                              Recovered
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-[#65676B] mt-1">
                          {formatDateTime(callLog.createdAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {hiddenBy.length > 0 && (
                        <button
                          type="button"
                          disabled={busyKey === `call:${callLog.id}`}
                          onClick={() => void handleRecoverCall(callLog)}
                          className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Recover Log</span>
                        </button>
                      )}

                      {isConfirmingPurge ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyKey === purgeKey}
                            onClick={() => void handlePurgeCall(callLog.id)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E41E3F] hover:bg-[#C81835] inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Delete Forever</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmPurgeKey(null)}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#65676B] hover:bg-[#F0F2F5]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmPurgeKey(purgeKey)}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Purge</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
