import { useEffect, useRef, useState } from 'react';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Clock, Globe, MapPin, MessageSquare, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  db,
  handleFirestoreError,
  OperationType,
  SCHEMA_LIMITS,
} from '../lib/firebase';
import { formatClockDuration, formatDuration } from '../utils/audioRecorder';
import { MemberBadges } from './MemberBadges';

interface DirectoryProfileData {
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

interface MemberProfileModalProps {
  memberUid: string | null;
  onClose: () => void;
  onMessageMember?: (uid: string) => void;
}

export function MemberProfileModal({
  memberUid,
  onClose,
  onMessageMember,
}: MemberProfileModalProps) {
  const { user, profile } = useAuth();
  const [member, setMember] = useState<DirectoryProfileData | null>(null);
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [, setBoundaryError] = useState<unknown>(null);

  const visitIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const lastSavedDurationRef = useRef<number>(0);

  useEffect(() => {
    if (!memberUid || !user) {
      setMember(null);
      return;
    }

    setLoading(true);
    const dirRef = doc(db, 'directory', memberUid);
    const unsubscribe = onSnapshot(
      dirRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setMember({
            uid: String(data.uid ?? snap.id),
            username: String(data.username ?? ''),
            fullName: String(data.fullName ?? 'Member'),
            role: data.role === 'super_admin' ? 'super_admin' : 'user',
            isActive: Boolean(data.isActive),
            emailVerified: Boolean(data.emailVerified),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
            bio: typeof data.bio === 'string' ? data.bio : undefined,
            location: typeof data.location === 'string' ? data.location : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
          });
        } else {
          setMember(null);
        }
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        setBoundaryError(() => {
          handleFirestoreError(error, OperationType.GET, `directory/${memberUid}`);
        });
      }
    );

    return unsubscribe;
  }, [memberUid, user]);

  // Track profile visit + live dwell duration and notify visited user
  useEffect(() => {
    if (!memberUid || !user || !profile || memberUid === user.uid || !member?.isActive) {
      return;
    }

    const visitId = `${user.uid}_${memberUid}_${Date.now()}`;
    visitIdRef.current = visitId;
    startedAtRef.current = Date.now();
    lastSavedDurationRef.current = 0;
    setElapsedSec(0);

    const visitRef = doc(db, 'profileVisits', visitId);
    const notifRef = doc(db, 'notifications', visitId);

    const safePhoto =
      profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
        ? profile.photoURL
        : undefined;

    const visitPayload: Record<string, unknown> = {
      profileUid: memberUid,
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
      recipientUid: memberUid,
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

    const tickInterval = window.setInterval(() => {
      const secs = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
      setElapsedSec(secs);
    }, 1000);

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
      window.clearInterval(tickInterval);
      window.clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
      window.removeEventListener('pagehide', flushDuration);
      flushDuration();
      visitIdRef.current = null;
    };
  }, [memberUid, member?.isActive, user, profile]);

  if (!memberUid) return null;

  const isOwnProfile = memberUid === user?.uid;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-profile-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 shadow-xl max-h-[88vh] overflow-y-auto">
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-4 mb-5">
          <h2 id="member-profile-title" className="text-base font-semibold text-slate-900">
            Member Profile
          </h2>
          <div className="flex items-center gap-2">
            {!isOwnProfile && member?.isActive && (
              <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-slate-500">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatClockDuration(elapsedSec)}</span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4 py-4">
            <div className="w-20 h-20 rounded-full bg-slate-100 animate-pulse mx-auto" />
            <div className="h-4 w-40 bg-slate-100 rounded animate-pulse mx-auto" />
            <div className="h-3 w-56 bg-slate-100 rounded animate-pulse mx-auto" />
          </div>
        ) : !member ? (
          <div className="py-8 text-center text-sm text-slate-600">
            This member profile is not available.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center text-center">
              {member.photoURL ? (
                <img
                  src={member.photoURL}
                  alt={member.fullName}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-full object-cover border border-slate-200 mb-3"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-slate-900 text-white flex items-center justify-center text-xl font-semibold mb-3">
                  {member.fullName.charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                <h3 className="text-lg font-bold text-slate-900">{member.fullName}</h3>
                <MemberBadges
                  isActive={member.isActive}
                  emailVerified={member.emailVerified}
                  size="md"
                  showLabels
                />
              </div>
              <p className="text-xs font-mono text-slate-500 mt-1">
                @{member.username} · {member.role === 'super_admin' ? 'Super Admin' : 'Member'}
              </p>
            </div>

            {member.bio && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm text-slate-700 leading-relaxed">
                {member.bio}
              </div>
            )}

            {(member.location || member.website) && (
              <div className="space-y-2 text-xs text-slate-600 border-t border-slate-100 pt-4">
                {member.location && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>{member.location}</span>
                  </div>
                )}
                {member.website && (
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-slate-400 shrink-0" />
                    <a
                      href={
                        member.website.startsWith('http')
                          ? member.website
                          : `https://${member.website}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-indigo-600 hover:underline truncate"
                    >
                      {member.website}
                    </a>
                  </div>
                )}
              </div>
            )}

            {!isOwnProfile && onMessageMember && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onMessageMember(member.uid);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Send Message</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
