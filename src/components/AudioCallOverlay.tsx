import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Volume2, X } from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { useDirectory } from '../contexts/DirectoryContext';
import { formatClockDuration } from '../utils/audioRecorder';

export function AudioCallOverlay() {
  const {
    phase,
    peer,
    isMuted,
    durationSec,
    callError,
    clearCallError,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
  } = useAudioCall();
  const { resolveMember } = useDirectory();

  const resolvedPeer = peer
    ? resolveMember(peer.uid, {
        fullName: peer.fullName,
        username: peer.username,
        photoURL: peer.photoURL,
      })
    : null;

  return (
    <>
      {/* Call Error Banner */}
      {callError && phase === 'idle' && (
        <div
          role="alert"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm bg-white border border-red-200 rounded-xl p-3.5 shadow-lg flex items-start justify-between gap-3"
        >
          <p className="text-xs font-medium text-[#E41E3F] leading-relaxed">{callError}</p>
          <button
            type="button"
            onClick={clearCallError}
            aria-label="Dismiss call error"
            className="p-1 text-[#65676B] hover:text-[#050505] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active / Ringing / Connecting Call Overlay */}
      {phase !== 'idle' && peer && resolvedPeer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Audio call"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-sm bg-white text-[#050505] rounded-t-3xl sm:rounded-2xl border border-[#E4E6EB] p-6 sm:p-7 shadow-2xl space-y-6">
            <div className="flex flex-col items-center text-center">
              <div className="relative mb-4">
                {resolvedPeer.photoURL ? (
                  <img
                    src={resolvedPeer.photoURL}
                    alt={resolvedPeer.fullName}
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-full object-cover border-4 border-[#E7F3FF]"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-2xl font-bold border-4 border-[#E7F3FF]">
                    {resolvedPeer.fullName.charAt(0).toUpperCase()}
                  </div>
                )}
                <span
                  className={`absolute bottom-1 right-1 w-7 h-7 rounded-full flex items-center justify-center border-2 border-white ${
                    phase === 'active'
                      ? 'bg-[#31A24C] text-white'
                      : 'bg-[#1877F2] text-white animate-pulse'
                  }`}
                >
                  {phase === 'ringing' ? (
                    <PhoneIncoming className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </span>
              </div>

              <h2 className="text-lg font-bold text-[#050505]">{resolvedPeer.fullName}</h2>
              <p className="text-xs font-mono text-[#65676B] mt-0.5">@{resolvedPeer.username}</p>

              <p className="mt-3 text-sm font-semibold text-[#1877F2] font-mono tabular-nums">
                {phase === 'ringing' && 'Incoming MirBook Audio Call...'}
                {phase === 'calling' && 'Calling...'}
                {phase === 'connecting' && 'Connecting audio...'}
                {phase === 'active' && `Connected · ${formatClockDuration(durationSec)}`}
              </p>
            </div>

            {phase === 'ringing' ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void declineIncomingCall()}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#E41E3F] hover:bg-[#C81835] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Decline</span>
                </button>
                <button
                  type="button"
                  onClick={() => void acceptIncomingCall()}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#42B72A] hover:bg-[#36A420] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>Accept</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`min-h-[50px] min-w-[50px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    isMuted
                      ? 'bg-[#E7F3FF] text-[#1877F2]'
                      : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF]'
                  }`}
                >
                  {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  aria-label="End audio call"
                  className="min-h-[50px] px-6 rounded-xl bg-[#E41E3F] hover:bg-[#C81835] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>End Call</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
