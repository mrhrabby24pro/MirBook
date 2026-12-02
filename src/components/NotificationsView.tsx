import { useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Bell,
  CheckCheck,
  Clock,
  CornerDownRight,
  Eye,
  Heart,
  MessageCircle,
  MessageSquare,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useDirectory } from '../contexts/DirectoryContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatDuration } from '../utils/audioRecorder';

export interface NotificationItem {
  id: string;
  recipientUid: string;
  senderUid: string;
  senderName: string;
  senderUsername: string;
  senderPhotoURL?: string;
  type:
    | 'message'
    | 'profile_visit'
    | 'post_like'
    | 'post_comment'
    | 'comment_reply'
    | 'friend_request'
    | 'friend_accept'
    | 'follow';
  text: string;
  targetId?: string;
  visitDurationSec?: number;
  isRead: boolean;
  createdAt: Timestamp | null;
}

interface NotificationsViewProps {
  notifications: NotificationItem[];
  loading: boolean;
  onOpenChat: (peerUid: string) => void;
  onViewProfile: (memberUid: string) => void;
  onOpenFeed: () => void;
}

function formatNotifTime(ts: Timestamp | null): string {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.round((Date.now() - ts.toMillis()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(
    ts.toDate()
  );
}

function NotificationTypeIcon({ type }: { type: NotificationItem['type'] }) {
  switch (type) {
    case 'message':
      return <MessageSquare className="w-3.5 h-3.5 text-[#1877F2]" />;
    case 'profile_visit':
      return <Eye className="w-3.5 h-3.5 text-[#1877F2]" />;
    case 'post_like':
      return <Heart className="w-3.5 h-3.5 text-[#E41E3F]" />;
    case 'post_comment':
      return <MessageCircle className="w-3.5 h-3.5 text-[#31A24C]" />;
    case 'comment_reply':
      return <CornerDownRight className="w-3.5 h-3.5 text-[#1877F2]" />;
    case 'friend_request':
      return <UserPlus className="w-3.5 h-3.5 text-[#1877F2]" />;
    case 'friend_accept':
      return <UserCheck className="w-3.5 h-3.5 text-[#42B72A]" />;
    case 'follow':
      return <UserPlus className="w-3.5 h-3.5 text-[#1877F2]" />;
  }
}

export function NotificationsView({
  notifications,
  loading,
  onOpenChat,
  onViewProfile,
  onOpenFeed,
}: NotificationsViewProps) {
  const { user } = useAuth();
  const { resolveMember } = useDirectory();
  const [busy, setBusy] = useState(false);

  const unreadItems = notifications.filter((n) => !n.isRead);

  async function markOneRead(item: NotificationItem) {
    if (!item.isRead) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), {
          isRead: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notifications/${item.id}`);
      }
    }
  }

  async function handleOpenNotification(item: NotificationItem) {
    await markOneRead(item);
    if (item.type === 'message') {
      onOpenChat(item.senderUid);
    } else if (
      item.type === 'profile_visit' ||
      item.type === 'friend_request' ||
      item.type === 'friend_accept' ||
      item.type === 'follow'
    ) {
      onViewProfile(item.senderUid);
    } else {
      onOpenFeed();
    }
  }

  async function handleMarkAllRead() {
    if (!user || unreadItems.length === 0 || busy) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      for (const item of unreadItems.slice(0, 100)) {
        batch.update(doc(collection(db, 'notifications'), item.id), {
          isRead: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteDoc(doc(db, 'notifications', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white border border-[#E4E6EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-[#1877F2]" />
            <h2 className="text-base font-bold text-[#050505]">Notifications</h2>
            <span className="text-xs font-mono tabular-nums text-[#65676B]">
              ({unreadItems.length} unread)
            </span>
          </div>

          {unreadItems.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleMarkAllRead()}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#050505] bg-[#E4E6EB] rounded-lg hover:bg-[#D8DADF] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5 text-[#1877F2]" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-[#F0F2F5] animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center mx-auto mb-3">
              <Bell className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#050505]">No notifications yet</p>
            <p className="text-xs text-[#65676B] mt-1">
              You will be notified here when someone messages you, visits your profile, or likes and
              comments on your posts.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4E6EB]/70">
            {notifications.map((item) => {
              const sender = resolveMember(item.senderUid, {
                fullName: item.senderName,
                username: item.senderUsername,
                photoURL: item.senderPhotoURL,
              });
              return (
                <li
                  key={item.id}
                  className={`px-4 sm:px-5 py-3.5 flex items-start gap-3 transition-colors ${
                    item.isRead ? 'bg-white hover:bg-[#F0F2F5]/60' : 'bg-[#E7F3FF]/65 hover:bg-[#E7F3FF]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenNotification(item)}
                    className="flex items-start gap-3 min-w-0 flex-1 text-left"
                  >
                    {sender.photoURL ? (
                      <img
                        src={sender.photoURL}
                        alt={sender.fullName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-sm font-bold shrink-0">
                        {sender.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <NotificationTypeIcon type={item.type} />
                        <span className="text-sm font-semibold text-[#050505] truncate">
                          {sender.fullName}
                        </span>
                        <span className="text-xs font-mono text-[#65676B]">
                          @{sender.username}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-[#050505] mt-0.5 break-words">
                        {item.text}
                      </p>

                      <div className="flex items-center gap-2 text-[11px] text-[#65676B] mt-1">
                        <span className={!item.isRead ? 'text-[#1877F2] font-semibold' : ''}>
                          {formatNotifTime(item.createdAt)}
                        </span>
                        {item.type === 'profile_visit' &&
                          typeof item.visitDurationSec === 'number' &&
                          item.visitDurationSec > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#050505]">
                                <Clock className="w-3 h-3 text-[#1877F2]" />
                                <span>Stayed {formatDuration(item.visitDurationSec)}</span>
                              </span>
                            </>
                          )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Remove notification"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-full text-[#65676B] hover:text-[#E41E3F] hover:bg-[#F0F2F5] transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
