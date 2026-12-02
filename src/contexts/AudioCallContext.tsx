import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, SCHEMA_LIMITS } from '../lib/firebase';
import { useAuth } from './AuthContext';

export interface AudioCallPeer {
  uid: string;
  fullName: string;
  username: string;
  photoURL?: string;
}

export type AudioCallPhase = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active';

interface CallRecord {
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
  offer: { type: 'offer'; sdp: string };
  answer?: { type: 'answer'; sdp: string };
  createdAt: Timestamp | null;
}

interface AudioCallContextValue {
  phase: AudioCallPhase;
  peer: AudioCallPeer | null;
  isMuted: boolean;
  durationSec: number;
  callError: string | null;
  clearCallError: () => void;
  startAudioCall: (target: AudioCallPeer) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ],
  iceCandidatePoolSize: 8,
};

const AudioCallContext = createContext<AudioCallContextValue | null>(null);

function sortedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function AudioCallProvider({ children }: { children: ReactNode }) {
  const { user, profile, authReady, profileReady } = useAuth();

  const [phase, setPhase] = useState<AudioCallPhase>('idle');
  const [peer, setPeer] = useState<AudioCallPeer | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [callError, setCallError] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const incomingCallRef = useRef<CallRecord | null>(null);
  const callRoleRef = useRef<'caller' | 'callee' | null>(null);
  const callDocUnsubRef = useRef<(() => void) | null>(null);
  const candidatesUnsubRef = useRef<(() => void) | null>(null);
  const addedCandidateIdsRef = useRef<Set<string>>(new Set());
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);
  const answerAppliedRef = useRef(false);
  const ringTimeoutRef = useRef<number | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupMediaAndRtc = useCallback(() => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }

    callDocUnsubRef.current?.();
    callDocUnsubRef.current = null;

    candidatesUnsubRef.current?.();
    candidatesUnsubRef.current = null;

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      try {
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    setRemoteStream(null);
    activeCallIdRef.current = null;
    incomingCallRef.current = null;
    callRoleRef.current = null;
    addedCandidateIdsRef.current.clear();
    pendingRemoteIceRef.current = [];
    remoteDescSetRef.current = false;
    answerAppliedRef.current = false;
    setIsMuted(false);
    setDurationSec(0);
    setPeer(null);
    setPhase('idle');
  }, []);

  // Attach remote stream to hidden <audio> element
  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el) return;
    if (remoteStream) {
      el.srcObject = remoteStream;
      void el.play().catch(() => undefined);
    } else {
      el.srcObject = null;
    }
  }, [remoteStream]);

  // Active call duration clock
  useEffect(() => {
    if (phase !== 'active') {
      setDurationSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setDurationSec(Math.max(0, Math.round((Date.now() - started) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      cleanupMediaAndRtc();
    };
  }, [cleanupMediaAndRtc]);

  // Listen globally for incoming ringing calls for the signed-in user
  useEffect(() => {
    if (!authReady || !profileReady || !user || !profile || profile.status !== 'active') {
      return;
    }

    const callsQuery = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', user.uid)
    );

    const unsubscribe = onSnapshot(
      callsQuery,
      (snapshot) => {
        const now = Date.now();
        let ringingRecord: CallRecord | null = null;

        for (const d of snapshot.docs) {
          const data = d.data();
          const status = String(data.status ?? '');
          const calleeUid = String(data.calleeUid ?? '');
          const createdAt = data.createdAt instanceof Timestamp ? data.createdAt : null;

          if (
            calleeUid === user.uid &&
            status === 'ringing' &&
            data.offer &&
            typeof data.offer.sdp === 'string'
          ) {
            const ageMs = createdAt ? now - createdAt.toMillis() : 0;
            if (ageMs <= 120_000) {
              ringingRecord = {
                id: d.id,
                callerUid: String(data.callerUid ?? ''),
                callerName: String(data.callerName ?? 'Member'),
                callerUsername: String(data.callerUsername ?? 'member'),
                callerPhotoURL:
                  typeof data.callerPhotoURL === 'string' ? data.callerPhotoURL : undefined,
                calleeUid,
                calleeName: String(data.calleeName ?? ''),
                calleeUsername: String(data.calleeUsername ?? ''),
                calleePhotoURL:
                  typeof data.calleePhotoURL === 'string' ? data.calleePhotoURL : undefined,
                participantIds: Array.isArray(data.participantIds)
                  ? data.participantIds.map(String)
                  : [],
                status: 'ringing',
                offer: { type: 'offer', sdp: String(data.offer.sdp) },
                createdAt,
              };
              break;
            }
          }
        }

        // Only surface incoming ring if user isn't already in another call
        if (ringingRecord && !activeCallIdRef.current) {
          incomingCallRef.current = ringingRecord;
          setPeer({
            uid: ringingRecord.callerUid,
            fullName: ringingRecord.callerName,
            username: ringingRecord.callerUsername,
            photoURL: ringingRecord.callerPhotoURL,
          });
          setPhase('ringing');
        } else if (
          !ringingRecord &&
          incomingCallRef.current &&
          !activeCallIdRef.current
        ) {
          incomingCallRef.current = null;
          setPeer(null);
          setPhase('idle');
        }
      },
      (err) => {
        console.error('Audio call listener error:', err);
      }
    );

    return unsubscribe;
  }, [authReady, profileReady, user, profile]);

  const flushRemoteCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queue = pendingRemoteIceRef.current;
    pendingRemoteIceRef.current = [];
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate
      }
    }
  }, []);

  const endActiveCall = useCallback(async () => {
    const callId = activeCallIdRef.current;
    const wasActive = phase === 'active';
    const role = callRoleRef.current;
    cleanupMediaAndRtc();

    if (callId) {
      const nextStatus = role === 'caller' && !wasActive ? 'missed' : 'ended';
      await updateDoc(doc(db, 'calls', callId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }, [cleanupMediaAndRtc, phase]);

  const startAudioCall = useCallback(
    async (target: AudioCallPeer) => {
      setCallError(null);
      if (!user || !profile) {
        setCallError('Sign in to place an audio call.');
        return;
      }
      if (target.uid === user.uid) {
        return;
      }
      if (activeCallIdRef.current || incomingCallRef.current) {
        setCallError('Finish your current call before starting another.');
        return;
      }
      if (
        typeof RTCPeerConnection === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCallError('Audio calling is not supported in this browser.');
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch {
        setCallError('Microphone permission is required to make an audio call.');
        return;
      }

      const callId = `${user.uid}_${target.uid}_${Date.now()}`;
      const pair = sortedPair(user.uid, target.uid);

      localStreamRef.current = stream;
      activeCallIdRef.current = callId;
      callRoleRef.current = 'caller';
      addedCandidateIdsRef.current.clear();
      pendingRemoteIceRef.current = [];
      remoteDescSetRef.current = false;
      answerAppliedRef.current = false;

      setPeer(target);
      setPhase('calling');
      setIsMuted(false);

      const pc = new RTCPeerConnection(ICE_CONFIG);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      const remote = new MediaStream();
      setRemoteStream(remote);
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remote.addTrack(track);
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setPhase('active');
        } else if (pc.connectionState === 'failed') {
          setCallError('Audio connection dropped.');
          void endActiveCall();
        }
      };

      const queuedLocalCandidates: {
        candidate: string;
        sdpMid?: string;
        sdpMLineIndex?: number;
      }[] = [];
      let callDocCreated = false;

      const writeLocalCandidate = (cand: {
        candidate: string;
        sdpMid?: string;
        sdpMLineIndex?: number;
      }) => {
        const payload: Record<string, unknown> = {
          senderUid: user.uid,
          participantIds: pair,
          candidate: cand.candidate.slice(0, 2000),
          createdAt: serverTimestamp(),
        };
        if (cand.sdpMid) payload.sdpMid = cand.sdpMid.slice(0, 64);
        if (typeof cand.sdpMLineIndex === 'number') {
          payload.sdpMLineIndex = cand.sdpMLineIndex;
        }
        void addDoc(collection(db, 'calls', callId, 'callerCandidates'), payload).catch(
          () => undefined
        );
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !event.candidate.candidate) return;
        const candObj = {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid ?? undefined,
          sdpMLineIndex:
            typeof event.candidate.sdpMLineIndex === 'number'
              ? event.candidate.sdpMLineIndex
              : undefined,
        };
        if (callDocCreated) {
          writeLocalCandidate(candObj);
        } else {
          queuedLocalCandidates.push(candObj);
        }
      };

      try {
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
        await pc.setLocalDescription(offer);

        const sdpText = (offer.sdp ?? '').slice(0, SCHEMA_LIMITS.CALL_SDP_MAX);
        const safeCallerPhoto =
          profile.photoURL && profile.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
            ? profile.photoURL
            : undefined;
        const safeCalleePhoto =
          target.photoURL && target.photoURL.length <= SCHEMA_LIMITS.PHOTO_URL_MAX
            ? target.photoURL
            : undefined;

        const callPayload: Record<string, unknown> = {
          callerUid: user.uid,
          callerName: profile.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
          callerUsername: profile.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
          calleeUid: target.uid,
          calleeName: target.fullName.slice(0, SCHEMA_LIMITS.FULL_NAME_MAX),
          calleeUsername: target.username.slice(0, SCHEMA_LIMITS.USERNAME_MAX),
          participantIds: pair,
          status: 'ringing',
          offer: {
            type: 'offer',
            sdp: sdpText,
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safeCallerPhoto) callPayload.callerPhotoURL = safeCallerPhoto;
        if (safeCalleePhoto) callPayload.calleePhotoURL = safeCalleePhoto;

        await setDoc(doc(db, 'calls', callId), callPayload);
        callDocCreated = true;

        for (const c of queuedLocalCandidates) {
          writeLocalCandidate(c);
        }
        queuedLocalCandidates.length = 0;

        // Subscribe to call updates (answer + hangup/decline)
        callDocUnsubRef.current = onSnapshot(doc(db, 'calls', callId), (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          const status = String(data.status ?? '');

          if (
            !answerAppliedRef.current &&
            data.answer &&
            typeof data.answer.sdp === 'string'
          ) {
            answerAppliedRef.current = true;
            setPhase('connecting');
            void pc
              .setRemoteDescription(
                new RTCSessionDescription({ type: 'answer', sdp: String(data.answer.sdp) })
              )
              .then(() => {
                remoteDescSetRef.current = true;
                return flushRemoteCandidates(pc);
              })
              .then(() => {
                if (ringTimeoutRef.current !== null) {
                  window.clearTimeout(ringTimeoutRef.current);
                  ringTimeoutRef.current = null;
                }
                setPhase('active');
              })
              .catch(() => {
                setCallError('Unable to establish audio connection.');
                void endActiveCall();
              });
          }

          if (status === 'declined') {
            setCallError(`${target.fullName} declined the call.`);
            cleanupMediaAndRtc();
          } else if (status === 'ended' || status === 'missed') {
            cleanupMediaAndRtc();
          }
        });

        // Subscribe to callee ICE candidates
        const calleeCandQuery = query(
          collection(db, 'calls', callId, 'calleeCandidates'),
          where('participantIds', 'array-contains', user.uid)
        );
        candidatesUnsubRef.current = onSnapshot(calleeCandQuery, (snapshot) => {
          for (const d of snapshot.docs) {
            if (addedCandidateIdsRef.current.has(d.id)) continue;
            addedCandidateIdsRef.current.add(d.id);
            const c = d.data();
            const init: RTCIceCandidateInit = {
              candidate: String(c.candidate ?? ''),
              sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid : undefined,
              sdpMLineIndex:
                typeof c.sdpMLineIndex === 'number' ? c.sdpMLineIndex : undefined,
            };
            if (remoteDescSetRef.current) {
              void pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => undefined);
            } else {
              pendingRemoteIceRef.current.push(init);
            }
          }
        });

        // Auto-cancel if unanswered after 45s
        ringTimeoutRef.current = window.setTimeout(() => {
          if (activeCallIdRef.current === callId && !answerAppliedRef.current) {
            setCallError(`No answer from ${target.fullName}.`);
            void endActiveCall();
          }
        }, 45_000);
      } catch (err) {
        cleanupMediaAndRtc();
        setCallError(
          err instanceof Error ? err.message : 'Unable to start audio call.'
        );
      }
    },
    [user, profile, cleanupMediaAndRtc, endActiveCall, flushRemoteCandidates]
  );

  const acceptIncomingCall = useCallback(async () => {
    setCallError(null);
    const incoming = incomingCallRef.current;
    if (!user || !incoming) return;
    if (
      typeof RTCPeerConnection === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCallError('Audio calling is not supported in this browser.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      setCallError('Microphone permission is required to answer an audio call.');
      return;
    }

    const callId = incoming.id;
    const pair = sortedPair(incoming.callerUid, incoming.calleeUid);

    activeCallIdRef.current = callId;
    incomingCallRef.current = null;
    callRoleRef.current = 'callee';
    localStreamRef.current = stream;
    addedCandidateIdsRef.current.clear();
    pendingRemoteIceRef.current = [];
    remoteDescSetRef.current = false;

    setPeer({
      uid: incoming.callerUid,
      fullName: incoming.callerName,
      username: incoming.callerUsername,
      photoURL: incoming.callerPhotoURL,
    });
    setPhase('connecting');
    setIsMuted(false);

    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream);
    });

    const remote = new MediaStream();
    setRemoteStream(remote);
    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => {
        remote.addTrack(track);
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setPhase('active');
      } else if (pc.connectionState === 'failed') {
        setCallError('Audio connection dropped.');
        void endActiveCall();
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !event.candidate.candidate) return;
      const payload: Record<string, unknown> = {
        senderUid: user.uid,
        participantIds: pair,
        candidate: event.candidate.candidate.slice(0, 2000),
        createdAt: serverTimestamp(),
      };
      if (event.candidate.sdpMid) {
        payload.sdpMid = event.candidate.sdpMid.slice(0, 64);
      }
      if (typeof event.candidate.sdpMLineIndex === 'number') {
        payload.sdpMLineIndex = event.candidate.sdpMLineIndex;
      }
      void addDoc(collection(db, 'calls', callId, 'calleeCandidates'), payload).catch(
        () => undefined
      );
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(incoming.offer));
      remoteDescSetRef.current = true;

      const callerCandQuery = query(
        collection(db, 'calls', callId, 'callerCandidates'),
        where('participantIds', 'array-contains', user.uid)
      );
      candidatesUnsubRef.current = onSnapshot(callerCandQuery, (snapshot) => {
        for (const d of snapshot.docs) {
          if (addedCandidateIdsRef.current.has(d.id)) continue;
          addedCandidateIdsRef.current.add(d.id);
          const c = d.data();
          const init: RTCIceCandidateInit = {
            candidate: String(c.candidate ?? ''),
            sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid : undefined,
            sdpMLineIndex:
              typeof c.sdpMLineIndex === 'number' ? c.sdpMLineIndex : undefined,
          };
          void pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => undefined);
        }
      });

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await updateDoc(doc(db, 'calls', callId), {
        status: 'active',
        answer: {
          type: 'answer',
          sdp: (answer.sdp ?? '').slice(0, SCHEMA_LIMITS.CALL_SDP_MAX),
        },
        updatedAt: serverTimestamp(),
      });

      setPhase('active');

      callDocUnsubRef.current = onSnapshot(doc(db, 'calls', callId), (snap) => {
        if (!snap.exists()) return;
        const status = String(snap.data().status ?? '');
        if (status === 'ended' || status === 'missed' || status === 'declined') {
          cleanupMediaAndRtc();
        }
      });
    } catch (err) {
      cleanupMediaAndRtc();
      setCallError(
        err instanceof Error ? err.message : 'Unable to answer audio call.'
      );
    }
  }, [user, cleanupMediaAndRtc, endActiveCall]);

  const declineIncomingCall = useCallback(async () => {
    const incoming = incomingCallRef.current;
    cleanupMediaAndRtc();
    if (incoming) {
      await updateDoc(doc(db, 'calls', incoming.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }, [cleanupMediaAndRtc]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  }, [isMuted]);

  return (
    <AudioCallContext.Provider
      value={{
        phase,
        peer,
        isMuted,
        durationSec,
        callError,
        clearCallError: () => setCallError(null),
        startAudioCall,
        acceptIncomingCall,
        declineIncomingCall,
        endActiveCall,
        toggleMute,
      }}
    >
      {children}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
    </AudioCallContext.Provider>
  );
}

export function useAudioCall(): AudioCallContextValue {
  const ctx = useContext(AudioCallContext);
  if (!ctx) {
    throw new Error('useAudioCall must be used inside AudioCallProvider.');
  }
  return ctx;
}
