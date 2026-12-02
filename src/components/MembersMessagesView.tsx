import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Globe,
  MapPin,
  MessageSquare,
  Search,
  Send,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import { MemberBadges } from './MemberBadges';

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
  updatedAt: Timestamp | null;
}

interface ChatMessageItem {
  id: string;
  senderId: string;
  text: string;
  createdAt: Timestamp | null;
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

export function MembersMessagesView() {
  const { user, profile, authReady, profileReady } = useAuth();
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [leftTab, setLeftTab] = useState<'people' | 'chats'>('people');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPeerUid, setSelectedPeerUid] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [, setBoundaryError] = useState<unknown>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile) return;

    const dirQuery = query(
      collection(db, 'directory'),
      where('isActive', '==', true)
    );

    const unsubscribe = onSnapshot(
      dirQuery,
      (snapshot) => {
        const list: DirectoryMember[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            uid: String(data.uid ?? docSnap.id),
            username: String(data.username ?? ''),
            fullName: String(data.fullName ?? 'Member'),
            role: data.role === 'super_admin' ? 'super_admin' : 'user',
            isActive: Boolean(data.isActive),
            emailVerified: Boolean(data.emailVerified),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
          };
        });
        list.sort((a, b) => a.fullName.localeCompare(b.fullName));
        setMembers(list);
        setDirectoryLoading(false);
      },
      (error) => {
        setDirectoryLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.LIST, 'directory');
        });
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile]);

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
            text: String(data.text ?? ''),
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedPeerUid]);

  const memberMap = useMemo(() => {
    const map = new Map<string, DirectoryMember>();
    for (const m of members) {
      map.set(m.uid, m);
    }
    return map;
  }, [members]);

  const searchableMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (m.uid === user?.uid) return false;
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

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!user || !selectedPeerUid || !activeConversationId || sending) return;

    const cleanText = messageInput.trim();
    if (!cleanText || cleanText.length > SCHEMA_LIMITS.MESSAGE_MAX) return;

    const pair = getSortedPair(user.uid, selectedPeerUid);
    const preview = cleanText.slice(0, SCHEMA_LIMITS.CONVERSATION_PREVIEW_MAX);
    const convRef = doc(db, 'conversations', activeConversationId);
    const msgRef = doc(collection(db, 'conversations', activeConversationId, 'messages'));

    setSending(true);
    setMessageInput('');

    try {
      const batch = writeBatch(db);
      if (existingConv) {
        batch.update(convRef, {
          lastMessageText: preview,
          lastSenderId: user.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(convRef, {
          participantIds: pair,
          lastMessageText: preview,
          lastSenderId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(msgRef, {
        senderId: user.uid,
        participantIds: pair,
        text: cleanText,
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `conversations/${activeConversationId}`
        );
      }
    } catch (err) {
      setMessageInput(cleanText);
      setBoundaryError(() => {
        throw err;
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
      {/* Left Pane: Search Active Members & Recent Chats */}
      <div
        className={`lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col ${
          selectedPeerUid ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setLeftTab('people')}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                leftTab === 'people'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Find Members</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('chats')}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                leftTab === 'chats'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chats ({conversations.length})</span>
            </button>
          </div>

          {leftTab === 'people' && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by @username, name, or ID"
                aria-label="Search active members"
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {leftTab === 'people' ? (
            directoryLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : searchableMembers.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-900">No active members found</p>
                <p className="text-xs text-slate-500 mt-1">
                  Try another username or name, or wait for more members to be approved.
                </p>
              </div>
            ) : (
              searchableMembers.map((member) => {
                const isSelected = selectedPeerUid === member.uid;
                return (
                  <button
                    key={member.uid}
                    type="button"
                    onClick={() => setSelectedPeerUid(member.uid)}
                    className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors hover:bg-slate-50 ${
                      isSelected ? 'bg-slate-100/80' : ''
                    }`}
                  >
                    {member.photoURL ? (
                      <img
                        src={member.photoURL}
                        alt={member.fullName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                        {member.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {member.fullName}
                        </span>
                        <MemberBadges
                          isActive={member.isActive}
                          emailVerified={member.emailVerified}
                        />
                      </div>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        @{member.username}
                      </p>
                      {member.bio && (
                        <p className="text-xs text-slate-600 mt-1 line-clamp-1">{member.bio}</p>
                      )}
                    </div>
                  </button>
                );
              })
            )
          ) : conversations.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-900">No conversations yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Search for an active member to start messaging.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const peerId = conv.participantIds.find((id) => id !== user?.uid);
              if (!peerId) return null;
              const peer = memberMap.get(peerId);
              const isSelected = selectedPeerUid === peerId;

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedPeerUid(peerId)}
                  className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors hover:bg-slate-50 ${
                    isSelected ? 'bg-slate-100/80' : ''
                  }`}
                >
                  {peer?.photoURL ? (
                    <img
                      src={peer.photoURL}
                      alt={peer.fullName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                      {(peer?.fullName || 'M').charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {peer?.fullName || `@${peerId.slice(0, 8)}`}
                        </span>
                        {peer && (
                          <MemberBadges
                            isActive={peer.isActive}
                            emailVerified={peer.emailVerified}
                          />
                        )}
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {formatMessageTime(conv.updatedAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 truncate">
                      {conv.lastSenderId === user?.uid ? 'You: ' : ''}
                      {conv.lastMessageText}
                    </p>
                  </div>
                </button>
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
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mb-3">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Select a member to message
            </h2>
            <p className="text-sm text-slate-500 max-w-xs mt-1 leading-relaxed">
              Search active MirBook profiles by username or name to view their profile and chat in
              real time.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="p-4 border-b border-slate-200 flex items-start gap-3">
              <button
                type="button"
                onClick={() => setSelectedPeerUid(null)}
                aria-label="Back to member list"
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              {selectedPeer.photoURL ? (
                <img
                  src={selectedPeer.photoURL}
                  alt={selectedPeer.fullName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                  {selectedPeer.fullName.charAt(0).toUpperCase()}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm font-semibold text-slate-900 truncate">
                    {selectedPeer.fullName}
                  </h2>
                  <MemberBadges
                    isActive={selectedPeer.isActive}
                    emailVerified={selectedPeer.emailVerified}
                    size="md"
                    showLabels
                  />
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 flex-wrap">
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
                        className="inline-flex items-center gap-1 text-indigo-600 hover:underline truncate max-w-[180px]"
                      >
                        <Globe className="w-3 h-3 shrink-0" />
                        <span className="truncate">{selectedPeer.website}</span>
                      </a>
                    </>
                  )}
                </div>
                {selectedPeer.bio && (
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {selectedPeer.bio}
                  </p>
                )}
              </div>
            </div>

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 max-h-[380px] lg:max-h-[420px]">
              {messagesLoading ? (
                <div className="text-xs text-slate-500 text-center py-8">
                  Loading messages...
                </div>
              ) : messages.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-10">
                  No messages yet. Say hello to {selectedPeer.fullName}.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === user?.uid;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm ${
                          isMine
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-900'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.text}
                        </p>
                        <p
                          className={`text-[10px] font-mono tabular-nums mt-1 ${
                            isMine ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {formatMessageTime(msg.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Input */}
            <form
              onSubmit={(e) => void handleSendMessage(e)}
              className="p-3 sm:p-4 border-t border-slate-200 bg-white flex items-center gap-2.5"
            >
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MESSAGE_MAX}
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder={`Message @${selectedPeer.username}...`}
                aria-label="Message text"
                className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-600 focus:border-transparent"
              />
              <button
                type="submit"
                disabled={sending || !messageInput.trim()}
                aria-label="Send message"
                className="min-h-[44px] min-w-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
