import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  collection,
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
  Check,
  Globe,
  MapPin,
  MessageSquare,
  Mic,
  Pause,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Play,
  Search,
  Send,
  Square,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useDirectory, type LiveDirectoryMember } from '../contexts/DirectoryContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import {
  blobToVoiceDataUrl,
  formatClockDuration,
  pickSupportedAudioMimeType,
} from '../utils/audioRecorder';
import { MemberAvatar, MemberBadges } from './MemberBadges';

export interface DirectoryMember {
  uid: string;
  username: string;
  fullName: string;
  role: 'user' | 'super_admin';
  isActive: boolean;
  emailVerified: boolean;
  photoURL?: string;
  bio?: string;
  location?: string;
  website?: string;
}

interface ConversationSummary {
  id: string;
  participantIds: string[];
  lastMessageText: string;
  lastSenderId: string;
  lastReadBy0At: Timestamp | null;
  lastReadBy1At: Timestamp | null;
  hiddenFor0: boolean;
  hiddenFor1: boolean;
  clearedBeforeBy0: Timestamp | null;
  clearedBeforeBy1: Timestamp | null;
  updatedAt: Timestamp | null;
}

interface ChatMessageItem {
  id: string;
  senderId: string;
  messageType: 'text' | 'voice';
  text: string;
  audioData?: string;
  audioDurationSec?: number;
  isDeleted: boolean;
  createdAt: Timestamp | null;
}

interface AudioCallLogItem {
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
  createdAt: Timestamp | null;
}

interface MembersMessagesViewProps {
  initialPeerUid?: string | null;
  onClearInitialPeer?: () => void;
  onViewProfile: (uid: string) => void;
}

function getConversationId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

function getSortedPair(uidA: string, uidB: string): [string, string] {
  return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

function formatMessageTime(ts: Timestamp | null): string {
  if (!ts) return 'Sending...';
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts.toDate());
}

function formatCallLogTime(ts: Timestamp | null): string {
  if (!ts) return 'Just now';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts.toDate());
}

export function VoiceMessagePlayer({
  audioData,
  durationSec,
  isMine,
}: {
  audioData: string;
  durationSec: number;
  isMine: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const audio = new Audio(audioData);
    audioRef.current = audio;

    const onTime = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setProgress(Math.min(100, (audio.currentTime / audio.duration) * 100));
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
    };
    const onPause = () => setPlaying(false);

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('pause', onPause);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnd);
      audio.removeEventListener('pause', onPause);
    };
  }, [audioData]);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[180px] sm:min-w-[210px]">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          isMine
            ? 'bg-white/25 text-white hover:bg-white/35'
            : 'bg-[#1877F2] text-white hover:bg-[#166FE5]'
        }`}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 space-y-1">
        <div
          className={`h-1.5 rounded-full overflow-hidden ${
            isMine ? 'bg-white/30' : 'bg-[#D8DADF]'
          }`}
        >
          <div
            className={`h-full transition-all ${isMine ? 'bg-white' : 'bg-[#1877F2]'}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-85">
          <span>Voice</span>
          <span>{formatClockDuration(durationSec)}</span>
        </div>
      </div>
    </div>
  );
}

export function MembersMessagesView({
  initialPeerUid,
  onClearInitialPeer,
  onViewProfile,
}: MembersMessagesViewProps) {
  const { user, profile, authReady, profileReady } = useAuth();
  const { members, memberMap, resolveMember, loading: directoryLoading } = useDirectory();
  const { startAudioCall } = useAudioCall();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [callLogs, setCallLogs] = useState<AudioCallLogItem[]>([]);
  const [callsLoading, setCallsLoading] = useState(false);

  const [leftTab, setLeftTab] = useState<'people' | 'chats' | 'calls'>('people');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPeerUid, setSelectedPeerUid] = useState<string | null>(initialPeerUid ?? null);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Soft-delete confirmations
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const cancelRecordingRef = useRef(false);

  const [, setBoundaryError] = useState<unknown>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialPeerUid) {
      setSelectedPeerUid(initialPeerUid);
      setLeftTab('chats');
      onClearInitialPeer?.();
    }
  }, [initialPeerUid, onClearInitialPeer]);

  useEffect(() => {
    setConfirmDeleteChat(false);
    setConfirmDeleteMsgId(null);
  }, [selectedPeerUid]);

  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) return;

    const convQuery = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', user.uid)
    );

    const unsubscribe = onSnapshot(
      convQuery,
      (snapshot) => {
        const list: ConversationSummary[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.map(String)
              : [],
            lastMessageText: String(data.lastMessageText ?? ''),
            lastSenderId: String(data.lastSenderId ?? ''),
            lastReadBy0At: data.lastReadBy0At instanceof Timestamp ? data.lastReadBy0At : null,
            lastReadBy1At: data.lastReadBy1At instanceof Timestamp ? data.lastReadBy1At : null,
            hiddenFor0: Boolean(data.hiddenFor0),
            hiddenFor1: Boolean(data.hiddenFor1),
            clearedBeforeBy0:
              data.clearedBeforeBy0 instanceof Timestamp ? data.clearedBeforeBy0 : null,
            clearedBeforeBy1:
              data.clearedBeforeBy1 instanceof Timestamp ? data.clearedBeforeBy1 : null,
            updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
          };
        });
        list.sort(
          (a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0)
        );
        setConversations(list);
      },
      (error) => {
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'conversations');
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile]);

  // Real-time Audio Call history listener
  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) return;

    setCallsLoading(true);
    const callsQ = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', user.uid)
    );
    const unsubscribe = onSnapshot(
      callsQ,
      (snapshot) => {
        const list: AudioCallLogItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          const rawStatus = String(data.status ?? 'ended');
          const status: AudioCallLogItem['status'] =
            rawStatus === 'ringing' ||
            rawStatus === 'active' ||
            rawStatus === 'declined' ||
            rawStatus === 'missed'
              ? rawStatus
              : 'ended';
          return {
            id: d.id,
            callerUid: String(data.callerUid ?? ''),
            callerName: String(data.callerName ?? 'Member'),
            callerUsername: String(data.callerUsername ?? 'member'),
            callerPhotoURL:
              typeof data.callerPhotoURL === 'string' ? data.callerPhotoURL : undefined,
            calleeUid: String(data.calleeUid ?? ''),
            calleeName: String(data.calleeName ?? 'Member'),
            calleeUsername: String(data.calleeUsername ?? 'member'),
            calleePhotoURL:
              typeof data.calleePhotoURL === 'string' ? data.calleePhotoURL : undefined,
            participantIds: Array.isArray(data.participantIds)
              ? data.participantIds.map(String)
              : [],
            status,
            hiddenFor0: Boolean(data.hiddenFor0),
            hiddenFor1: Boolean(data.hiddenFor1),
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
        );
        setCallLogs(list);
        setCallsLoading(false);
      },
      () => {
        setCallsLoading(false);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile]);

  const activeConversationId =
    user && selectedPeerUid ? getConversationId(user.uid, selectedPeerUid) : null;

  useEffect(() => {
    if (!user || !activeConversationId) {
      setMessages([]);
      return;
    }

    setMessagesLoading(true);
    const messagesPath = `conversations/${activeConversationId}/messages`;
    const msgQuery = query(
      collection(db, 'conversations', activeConversationId, 'messages'),
      where('participantIds', 'array-contains', user.uid)
    );

    const unsubscribe = onSnapshot(
      msgQuery,
      (snapshot) => {
        const list: ChatMessageItem[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            senderId: String(data.senderId ?? ''),
            messageType: data.messageType === 'voice' ? 'voice' : 'text',
            text: String(data.text ?? ''),
            audioData: typeof data.audioData === 'string' ? data.audioData : undefined,
            audioDurationSec:
              typeof data.audioDurationSec === 'number' ? data.audioDurationSec : undefined,
            isDeleted: Boolean(data.isDeleted),
            createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
          };
        });
        list.sort(
          (a, b) => (a.createdAt?.toMillis() ?? Date.now()) - (b.createdAt?.toMillis() ?? Date.now())
        );
        setMessages(list);
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, messagesPath);
        });
      }
    );

    return unsubscribe;
  }, [user, activeConversationId]);

  const visibleConversations = useMemo(() => {
    if (!user) return [];
    return conversations.filter((conv) => {
      const myIndex = conv.participantIds[0] === user.uid ? 0 : 1;
      const isHidden = myIndex === 0 ? conv.hiddenFor0 : conv.hiddenFor1;
      const clearedAt = myIndex === 0 ? conv.clearedBeforeBy0 : conv.clearedBeforeBy1;
      if (!isHidden) return true;
      // Re-surface if a newer message arrived after the user cleared/deleted the chat
      if (conv.updatedAt && clearedAt && conv.updatedAt.toMillis() > clearedAt.toMillis()) {
        return true;
      }
      return false;
    });
  }, [conversations, user]);

  const visibleCallLogs = useMemo(() => {
    if (!user) return [];
    return callLogs.filter((c) => {
      const myIndex = c.participantIds[0] === user.uid ? 0 : 1;
      return !(myIndex === 0 ? c.hiddenFor0 : c.hiddenFor1);
    });
  }, [callLogs, user]);

  const searchableMembers = useMemo<LiveDirectoryMember[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (!m.isActive || m.uid === user?.uid) return false;
      if (!q) return true;
      return (
        m.username.toLowerCase().includes(q) ||
        m.fullName.toLowerCase().includes(q) ||
        m.uid.toLowerCase().includes(q) ||
        (m.bio ?? '').toLowerCase().includes(q) ||
        (m.location ?? '').toLowerCase().includes(q)
      );
    });
  }, [members, user?.uid, searchQuery]);

  const selectedPeer = selectedPeerUid ? memberMap.get(selectedPeerUid) ?? null : null;
  const existingConv = activeConversationId
    ? conversations.find((c) => c.id === activeConversationId) ?? null
    : null;

  const visibleMessages = useMemo(() => {
    if (!user) return [];
    const myIndex = existingConv?.participantIds[0] === user.uid ? 0 : 1;
    const clearedBefore = existingConv
      ? myIndex === 0
        ? existingConv.clearedBeforeBy0
        : existingConv.clearedBeforeBy1
      : null;

    return messages.filter((msg) => {
      if (msg.isDeleted) return false;
      if (clearedBefore && msg.createdAt && msg.createdAt.toMillis() <= clearedBefore.toMillis()) {
        return false;
      }
      return true;
    });
  }, [messages, existingConv, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, selectedPeerUid]);

  // Automatically mark thread as seen when current user is viewing it
  useEffect(() => {
    if (!user || !existingConv || !selectedPeerUid) return;

    const myIndex = existingConv.participantIds[0] === user.uid ? 0 : 1;
    const myReadAt = myIndex === 0 ? existingConv.lastReadBy0At : existingConv.lastReadBy1At;
    const convUpdatedMs = existingConv.updatedAt?.toMillis() ?? 0;
    const myReadMs = myReadAt?.toMillis() ?? 0;

    if (existingConv.lastSenderId !== user.uid && (!myReadAt || myReadMs < convUpdatedMs)) {
      const readField = myIndex === 0 ? 'lastReadBy0At' : 'lastReadBy1At';
      void updateDoc(doc(db, 'conversations', existingConv.id), {
        [readField]: serverTimestamp(),
      }).catch((err) => {
        console.error('Failed to update read receipt:', err);
      });
    }
  }, [user, existingConv, selectedPeerUid, visibleMessages.length]);

  // Determine which outgoing message is the latest one seen by the peer
  const lastSeenOutgoingId = useMemo(() => {
    if (!user || !selectedPeer || !existingConv) return null;
    const peerIndex = existingConv.participantIds[0] === selectedPeer.uid ? 0 : 1;
    const peerReadAt = peerIndex === 0 ? existingConv.lastReadBy0At : existingConv.lastReadBy1At;
    if (!peerReadAt) return null;

    const peerReadMs = peerReadAt.toMillis();
    let candidateId: string | null = null;
    for (const msg of visibleMessages) {
      if (msg.senderId === user.uid && msg.createdAt && msg.createdAt.toMillis() <= peerReadMs) {
        candidateId = msg.id;
      }
    }
    return candidateId;
  }, [user, selectedPeer, existingConv, visibleMessages]);

  async function sendChatPayload(opts: {
    messageType: 'text' | 'voice';
    text: string;
    audioData?: string;
    audioDurationSec?: number;
  }) {
    if (!user || !profile || !selectedPeerUid || !activeConversationId) return;

    const pair = getSortedPair(user.uid, selectedPeerUid);
    const myIndex = pair[0] === user.uid ? 0 : 1;
    const myReadField = myIndex === 0 ? 'lastReadBy0At' : 'lastReadBy1At';
    const myHiddenField = myIndex === 0 ? 'hiddenFor0' : 'hiddenFor1';
    const preview = opts.text.slice(0, SCHEMA_LIMITS.CONVERSATION_PREVIEW_MAX);
    const convRef = doc(db, 'conversations', activeConversationId);
    const msgRef = doc(collection(db, 'conversations', activeConversationId, 'messages'));
    const notifRef = doc(collection(db, 'notifications'));

    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;

    const batch = writeBatch(db);
    if (existingConv) {
      const convUpdate: Record<string, unknown> = {
        lastMessageText: preview,
        lastSenderId: user.uid,
        [myReadField]: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (myIndex === 0 ? existingConv.hiddenFor0 : existingConv.hiddenFor1) {
        convUpdate[myHiddenField] = false;
      }
      batch.update(convRef, convUpdate);
    } else {
      batch.set(convRef, {
        participantIds: pair,
        lastMessageText: preview,
        lastSenderId: user.uid,
        [myReadField]: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const msgPayload: Record<string, unknown> = {
      senderId: user.uid,
      participantIds: pair,
      messageType: opts.messageType,
      text: opts.text,
      createdAt: serverTimestamp(),
    };
    if (opts.audioData) msgPayload.audioData = opts.audioData;
    if (typeof opts.audioDurationSec === 'number') {
      msgPayload.audioDurationSec = opts.audioDurationSec;
    }
    batch.set(msgRef, msgPayload);

    const notifText =
      opts.messageType === 'voice'
        ? `sent you a voice message (${formatClockDuration(opts.audioDurationSec ?? 0)})`
        : `sent a message: "${preview.slice(0, 140)}"`;

    const notifPayload: Record<string, unknown> = {
      recipientUid: selectedPeerUid,
      senderUid: user.uid,
      senderName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
      senderUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
      type: 'message',
      text: notifText.slice(0, SCHEMA_LIMITS.NOTIFICATION_TEXT_MAX),
      targetId: user.uid,
      isRead: false,
      createdAt: serverTimestamp(),
    };
    if (safePhoto) notifPayload.senderPhotoURL = safePhoto;
    batch.set(notifRef, notifPayload);

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `conversations/${activeConversationId}`
      );
    }
  }

  async function handleSoftDeleteMessage(msgId: string) {
    if (!user || !activeConversationId || deletingBusy) return;
    setDeletingBusy(true);
    const msgPath = `conversations/${activeConversationId}/messages/${msgId}`;
    try {
      try {
        await updateDoc(doc(db, 'conversations', activeConversationId, 'messages', msgId), {
          isDeleted: true,
          deletedBy: user.uid,
          deletedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, msgPath);
      }
      setConfirmDeleteMsgId(null);
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handleSoftDeleteConversation() {
    if (!user || !existingConv || deletingBusy) return;
    setDeletingBusy(true);
    const myIndex = existingConv.participantIds[0] === user.uid ? 0 : 1;
    const payload =
      myIndex === 0
        ? { hiddenFor0: true, clearedBeforeBy0: serverTimestamp() }
        : { hiddenFor1: true, clearedBeforeBy1: serverTimestamp() };
    try {
      try {
        await updateDoc(doc(db, 'conversations', existingConv.id), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `conversations/${existingConv.id}`);
      }
      setConfirmDeleteChat(false);
      setSelectedPeerUid(null);
    } catch (err) {
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handleHideCallLog(call: AudioCallLogItem) {
    if (!user) return;
    const myIndex = call.participantIds[0] === user.uid ? 0 : 1;
    const payload = myIndex === 0 ? { hiddenFor0: true } : { hiddenFor1: true };
    try {
      await updateDoc(doc(db, 'calls', call.id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `calls/${call.id}`);
    }
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!user || !selectedPeerUid || !activeConversationId || sending) return;

    const cleanText = messageInput.trim();
    if (!cleanText || cleanText.length > SCHEMA_LIMITS.MESSAGE_MAX) return;

    setVoiceError(null);
    setSending(true);
    setMessageInput('');

    try {
      await sendChatPayload({ messageType: 'text', text: cleanText });
    } catch (err) {
      setMessageInput(cleanText);
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setSending(false);
    }
  }

  // Recording timer effect
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      const secs = Math.floor((Date.now() - recordStartRef.current) / 1000);
      setRecordSeconds(secs);
      if (secs >= 45) {
        mediaRecorderRef.current?.stop();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Stop active recording when leaving thread/unmounting
  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function startVoiceRecording() {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

      const mimeType = pickSupportedAudioMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 16000,
      });

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setRecording(false);

        if (cancelRecordingRef.current) {
          chunksRef.current = [];
          return;
        }

        const durationSec = Math.max(
          1,
          Math.min(SCHEMA_LIMITS.VOICE_DURATION_MAX, Math.round((Date.now() - recordStartRef.current) / 1000))
        );
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        chunksRef.current = [];
        if (blob.size < 100) return;

        void (async () => {
          setSending(true);
          try {
            const audioData = await blobToVoiceDataUrl(blob);
            await sendChatPayload({
              messageType: 'voice',
              text: `Voice message (${formatClockDuration(durationSec)})`,
              audioData,
              audioDurationSec: durationSec,
            });
          } catch (err) {
            setVoiceError(
              err instanceof Error ? err.message : 'Unable to send voice message.'
            );
          } finally {
            setSending(false);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      recorder.start(250);
    } catch {
      setVoiceError('Microphone access was denied. Allow microphone permission to send voice messages.');
    }
  }

  function stopAndSendVoice() {
    cancelRecordingRef.current = false;
    mediaRecorderRef.current?.stop();
  }

  function cancelVoiceRecording() {
    cancelRecordingRef.current = true;
    mediaRecorderRef.current?.stop();
  }

  return (
    <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
      {/* Left Pane: Search Active Members, Chats, & Call History */}
      <div
        className={`lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#E4E6EB] flex flex-col ${
          selectedPeerUid ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#E4E6EB] space-y-3">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F0F2F5] rounded-xl">
            <button
              type="button"
              onClick={() => setLeftTab('people')}
              className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                leftTab === 'people'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>People</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('chats')}
              className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                leftTab === 'chats'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chats ({visibleConversations.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('calls')}
              className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                leftTab === 'calls'
                  ? 'bg-white text-[#1877F2] shadow-sm'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>Calls ({visibleCallLogs.length})</span>
            </button>
          </div>

          {leftTab === 'people' && (
            <div className="relative">
              <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by @username, name, or ID"
                aria-label="Search active members"
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-[#F0F2F5] border border-transparent rounded-full text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
              />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E4E6EB]/60">
          {leftTab === 'people' ? (
            directoryLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-[#F0F2F5] animate-pulse" />
                ))}
              </div>
            ) : searchableMembers.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-semibold text-[#050505]">No active members found</p>
                <p className="text-xs text-[#65676B] mt-1">
                  Try another username or name, or wait for more members to be approved.
                </p>
              </div>
            ) : (
              searchableMembers.map((member) => {
                const isSelected = selectedPeerUid === member.uid;
                return (
                  <div
                    key={member.uid}
                    className={`px-4 py-3.5 flex items-start gap-3 transition-colors ${
                      isSelected ? 'bg-[#E7F3FF]' : 'hover:bg-[#F0F2F5]/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPeerUid(member.uid)}
                      className="flex items-start gap-3 min-w-0 flex-1 text-left"
                    >
                      <MemberAvatar
                        name={member.fullName}
                        photoURL={member.photoURL}
                        isActive={member.isActive}
                        size="lg"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-[#050505] truncate">
                            {member.fullName}
                          </span>
                          <MemberBadges
                            isActive={member.isActive}
                            emailVerified={member.emailVerified}
                          />
                        </div>
                        <p className="text-xs font-mono text-[#65676B] truncate">
                          @{member.username}
                        </p>
                        {member.bio && (
                          <p className="text-xs text-[#65676B] mt-1 line-clamp-1">{member.bio}</p>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void startAudioCall({
                            uid: member.uid,
                            fullName: member.fullName,
                            username: member.username,
                            photoURL: member.photoURL,
                          })
                        }
                        aria-label={`Audio call ${member.fullName}`}
                        title="Audio call"
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#1877F2] hover:bg-[#E7F3FF] transition-colors"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewProfile(member.uid)}
                        aria-label={`View ${member.fullName}'s profile`}
                        title="View profile"
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#050505] hover:bg-[#E4E6EB] transition-colors"
                      >
                        <User className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : leftTab === 'chats' ? (
            visibleConversations.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-semibold text-[#050505]">No conversations yet</p>
                <p className="text-xs text-[#65676B] mt-1">
                  Search for an active member to start messaging.
                </p>
              </div>
            ) : (
              visibleConversations.map((conv) => {
                const peerId = conv.participantIds.find((id) => id !== user?.uid);
                if (!peerId) return null;
                const peer = memberMap.get(peerId);
                const isSelected = selectedPeerUid === peerId;

                const myIndex = conv.participantIds[0] === user?.uid ? 0 : 1;
                const myReadAt = myIndex === 0 ? conv.lastReadBy0At : conv.lastReadBy1At;
                const isUnread =
                  conv.lastSenderId !== user?.uid &&
                  (!myReadAt ||
                    (conv.updatedAt != null && myReadAt.toMillis() < conv.updatedAt.toMillis()));

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedPeerUid(peerId)}
                    className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors ${
                      isSelected ? 'bg-[#E7F3FF]' : 'hover:bg-[#F0F2F5]/70'
                    }`}
                  >
                    <MemberAvatar
                      name={peer?.fullName || `@${peerId.slice(0, 8)}`}
                      photoURL={peer?.photoURL}
                      isActive={peer?.isActive}
                      size="lg"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-sm truncate ${
                              isUnread ? 'font-bold text-[#050505]' : 'font-semibold text-[#050505]'
                            }`}
                          >
                            {peer?.fullName || `@${peerId.slice(0, 8)}`}
                          </span>
                          {peer && (
                            <MemberBadges
                              isActive={peer.isActive}
                              emailVerified={peer.emailVerified}
                            />
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            isUnread ? 'text-[#1877F2] font-semibold' : 'text-[#65676B]'
                          }`}
                        >
                          {formatMessageTime(conv.updatedAt)}
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-1 truncate ${
                          isUnread ? 'font-semibold text-[#050505]' : 'text-[#65676B]'
                        }`}
                      >
                        {conv.lastSenderId === user?.uid ? 'You: ' : ''}
                        {conv.lastMessageText}
                      </p>
                    </div>
                  </button>
                );
              })
            )
          ) : callsLoading ? (
            <div className="p-4 space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-[#F0F2F5] animate-pulse" />
              ))}
            </div>
          ) : visibleCallLogs.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#050505]">No audio calls yet</p>
              <p className="text-xs text-[#65676B] mt-1">
                Your audio call history is saved in Firebase.
              </p>
            </div>
          ) : (
            visibleCallLogs.map((call) => {
              const isOutgoing = call.callerUid === user?.uid;
              const otherUid = isOutgoing ? call.calleeUid : call.callerUid;
              const peerInfo = resolveMember(otherUid, {
                fullName: isOutgoing ? call.calleeName : call.callerName,
                username: isOutgoing ? call.calleeUsername : call.callerUsername,
                photoURL: isOutgoing ? call.calleePhotoURL : call.callerPhotoURL,
              });
              const isMissedOrDeclined = call.status === 'missed' || call.status === 'declined';

              return (
                <div
                  key={call.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F0F2F5]/70 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPeerUid(otherUid)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <MemberAvatar
                      name={peerInfo.fullName}
                      photoURL={peerInfo.photoURL}
                      isActive={peerInfo.isActive}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#050505] truncate">
                          {peerInfo.fullName}
                        </span>
                        <MemberBadges
                          isActive={peerInfo.isActive}
                          emailVerified={peerInfo.emailVerified}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 text-xs mt-0.5">
                        {isMissedOrDeclined ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-[#E41E3F] shrink-0" />
                        ) : isOutgoing ? (
                          <PhoneOutgoing className="w-3.5 h-3.5 text-[#31A24C] shrink-0" />
                        ) : (
                          <PhoneIncoming className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                        )}
                        <span className={isMissedOrDeclined ? 'text-[#E41E3F]' : 'text-[#65676B]'}>
                          {isOutgoing ? 'Outgoing' : 'Incoming'} · {call.status}
                        </span>
                        <span aria-hidden="true" className="text-[#DADDE1]">
                          ·
                        </span>
                        <span className="text-[#65676B] font-mono text-[11px]">
                          {formatCallLogTime(call.createdAt)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void startAudioCall({
                          uid: otherUid,
                          fullName: peerInfo.fullName,
                          username: peerInfo.username,
                          photoURL: peerInfo.photoURL,
                        })
                      }
                      aria-label={`Call ${peerInfo.fullName} again`}
                      title="Call again"
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#1877F2] hover:bg-[#E7F3FF]"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleHideCallLog(call)}
                      aria-label="Remove call from history"
                      title="Remove call log"
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Selected Conversation & Member Profile Summary */}
      <div
        className={`lg:col-span-7 flex flex-col min-h-[500px] ${
          selectedPeerUid ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!selectedPeer ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center mb-3">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#050505]">
              Select a member to message
            </h2>
            <p className="text-sm text-[#65676B] max-w-xs mt-1 leading-relaxed">
              Search active MirBook profiles by username or name to send text or voice messages in
              real time.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="p-4 border-b border-[#E4E6EB] flex items-start justify-between gap-3 bg-white">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSelectedPeerUid(null)}
                  aria-label="Back to member list"
                  className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-full text-[#1877F2] hover:bg-[#F0F2F5] shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => onViewProfile(selectedPeer.uid)}
                  className="shrink-0"
                  aria-label={`View ${selectedPeer.fullName}'s profile`}
                >
                  <MemberAvatar
                    name={selectedPeer.fullName}
                    photoURL={selectedPeer.photoURL}
                    isActive={selectedPeer.isActive}
                    size="lg"
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onViewProfile(selectedPeer.uid)}
                      className="text-sm font-semibold text-[#050505] hover:underline truncate"
                    >
                      {selectedPeer.fullName}
                    </button>
                    <MemberBadges
                      isActive={selectedPeer.isActive}
                      emailVerified={selectedPeer.emailVerified}
                      size="md"
                      showLabels
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#65676B] mt-0.5 flex-wrap">
                    <span className="font-mono">@{selectedPeer.username}</span>
                    {selectedPeer.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          <span>{selectedPeer.location}</span>
                        </span>
                      </>
                    )}
                    {selectedPeer.website && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={
                            selectedPeer.website.startsWith('http')
                              ? selectedPeer.website
                              : `https://${selectedPeer.website}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#1877F2] hover:underline truncate max-w-[180px]"
                        >
                          <Globe className="w-3 h-3 shrink-0" />
                          <span className="truncate">{selectedPeer.website}</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void startAudioCall({
                      uid: selectedPeer.uid,
                      fullName: selectedPeer.fullName,
                      username: selectedPeer.username,
                      photoURL: selectedPeer.photoURL,
                    })
                  }
                  aria-label={`Audio call ${selectedPeer.fullName}`}
                  title="Audio call"
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#1877F2] bg-[#E7F3FF] rounded-lg hover:bg-[#D8EAFF] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewProfile(selectedPeer.uid)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] transition-colors whitespace-nowrap shrink-0"
                >
                  Profile
                </button>
                {existingConv &&
                  (confirmDeleteChat ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={deletingBusy}
                        onClick={() => void handleSoftDeleteConversation()}
                        className="min-h-[38px] px-2.5 py-1 text-xs font-semibold text-white bg-[#E41E3F] rounded-lg hover:bg-[#C81835] inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Delete Chat</span>
                      </button>
                      <button
                        type="button"
                        disabled={deletingBusy}
                        onClick={() => setConfirmDeleteChat(false)}
                        aria-label="Cancel delete chat"
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteChat(true)}
                      aria-label="Delete chat history"
                      title="Delete chat history"
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ))}
              </div>
            </div>

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white max-h-[380px] lg:max-h-[420px]">
              {messagesLoading ? (
                <div className="text-xs text-[#65676B] text-center py-8">
                  Loading messages...
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="text-xs text-[#65676B] text-center py-10">
                  No messages yet. Say hello or send a voice message to {selectedPeer.fullName}.
                </div>
              ) : (
                visibleMessages.map((msg) => {
                  const isMine = msg.senderId === user?.uid;
                  const showSeenAvatar = isMine && lastSeenOutgoingId === msg.id;
                  const isConfirmingMsg = confirmDeleteMsgId === msg.id;

                  return (
                    <div key={msg.id} className="space-y-1 group">
                      <div
                        className={`flex items-center gap-1.5 ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {isMine &&
                          (isConfirmingMsg ? (
                            <div className="inline-flex items-center gap-1 bg-[#F0F2F5] rounded-full px-1.5 py-0.5">
                              <button
                                type="button"
                                disabled={deletingBusy}
                                onClick={() => void handleSoftDeleteMessage(msg.id)}
                                aria-label="Confirm delete message"
                                className="w-6 h-6 rounded-full bg-[#E41E3F] text-white inline-flex items-center justify-center hover:bg-[#C81835]"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingBusy}
                                onClick={() => setConfirmDeleteMsgId(null)}
                                aria-label="Cancel delete message"
                                className="w-6 h-6 rounded-full text-[#65676B] hover:bg-[#E4E6EB] inline-flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMsgId(msg.id)}
                              aria-label="Delete message"
                              title="Delete message"
                              className="opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] inline-flex items-center justify-center transition-opacity"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}

                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm ${
                            isMine
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-[#F0F2F5] text-[#050505]'
                          }`}
                        >
                          {msg.messageType === 'voice' && msg.audioData ? (
                            <VoiceMessagePlayer
                              audioData={msg.audioData}
                              durationSec={msg.audioDurationSec ?? 0}
                              isMine={isMine}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {msg.text}
                            </p>
                          )}
                          <p
                            className={`text-[10px] font-mono tabular-nums mt-1 ${
                              isMine ? 'text-white/80' : 'text-[#65676B]'
                            }`}
                          >
                            {formatMessageTime(msg.createdAt)}
                          </p>
                        </div>
                      </div>

                      {showSeenAvatar && (
                        <div
                          className="flex items-center justify-end gap-1.5 pr-1"
                          title={`Seen by ${selectedPeer.fullName}`}
                        >
                          <span className="text-[10px] text-[#65676B]">Seen</span>
                          {selectedPeer.photoURL ? (
                            <img
                              src={selectedPeer.photoURL}
                              alt={`Seen by ${selectedPeer.fullName}`}
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover border border-[#E4E6EB]"
                            />
                          ) : (
                            <div className="w-4 h-4 rounded-full bg-[#1877F2] text-white text-[9px] font-bold flex items-center justify-center">
                              {selectedPeer.fullName.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {voiceError && (
              <p role="alert" className="px-4 py-2 text-xs text-[#E41E3F] bg-red-50 border-t border-red-100">
                {voiceError}
              </p>
            )}

            {/* Message Input / Voice Recorder Bar */}
            {recording ? (
              <div className="p-3 sm:p-4 border-t border-[#E4E6EB] bg-[#E7F3FF] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-[#1877F2]">
                  <Mic className="w-4 h-4" />
                  <span>Recording voice</span>
                  <span className="font-mono tabular-nums text-xs">
                    {formatClockDuration(recordSeconds)} / 0:45
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    aria-label="Cancel voice recording"
                    className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopAndSendVoice}
                    className="min-h-[40px] px-4 py-1.5 text-xs font-semibold text-white bg-[#1877F2] rounded-lg hover:bg-[#166FE5] inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Send Voice</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleSendMessage(e)}
                className="p-3 sm:p-4 border-t border-[#E4E6EB] bg-white flex items-center gap-2"
              >
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void startVoiceRecording()}
                  aria-label="Record voice message"
                  title="Record voice message"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#1877F2] bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-50 transition-colors shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.MESSAGE_MAX}
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder={`Message @${selectedPeer.username}...`}
                  aria-label="Message text"
                  className="flex-1 min-h-[44px] px-4 py-2 text-sm bg-[#F0F2F5] border border-transparent rounded-full text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20"
                />
                <button
                  type="submit"
                  disabled={sending || !messageInput.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] min-w-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#1877F2] rounded-full hover:bg-[#166FE5] disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
