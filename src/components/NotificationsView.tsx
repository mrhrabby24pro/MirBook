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
  Eye,
  Heart,
  MessageCircle,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatDuration } from '../utils/audioRecorder';

export interface NotificationItem {
  id: string;
  recipientUid: string;
  senderUid: string;
  senderName: string;
  senderUsername: string;
  senderPhotoURL?: string;
  type: 'message' | 'profile_visit' | 'post_like' | 'post_comment';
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
      return <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />;
    case 'profile_visit':
      return <Eye className="w-3.5 h-3.5 text-amber-600" />;
    case 'post_like':
      return <Heart className="w-3.5 h-3.5 text-rose-600" />;
    case 'post_comment':
      return <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />;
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
    } else if (item.type === 'profile_visit') {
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
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              ({unreadItems.length} unread)
            </span>
          </div>

          {unreadItems.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleMarkAllRead()}
              className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
              <Bell className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900">No notifications yet</p>
            <p className="text-xs text-slate-500 mt-1">
              You will be notified here when someone messages you, visits your profile, or likes and
              comments on your posts.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {notifications.map((item) => (
              <li
                key={item.id}
                className={`px-4 sm:px-5 py-3.5 flex items-start gap-3 transition-colors ${
                  item.isRead ? 'bg-white' : 'bg-indigo-50/45'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleOpenNotification(item)}
                  className="flex items-start gap-3 min-w-0 flex-1 text-left"
                >
                  {item.senderPhotoURL ? (
                    <img
                      src={item.senderPhotoURL}
                      alt={item.senderName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                      {item.senderName.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <NotificationTypeIcon type={item.type} />
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {item.senderName}
                      </span>
                      <span className="text-xs font-mono text-slate-500">
                        @{item.senderUsername}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 mt-0.5 break-words">
                      {item.text}
                    </p>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                      <span>{formatNotifTime(item.createdAt)}</span>
                      {item.type === 'profile_visit' &&
                        typeof item.visitDurationSec === 'number' &&
                        item.visitDurationSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-700">
                              <Clock className="w-3 h-3" />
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
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
