import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Volume2, X } from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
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

  return (
    <>
      {/* Call Error Banner */}
      {callError && phase === 'idle' && (
        <div
          role="alert"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm bg-white border border-red-200 rounded-2xl p-3.5 shadow-lg flex items-start justify-between gap-3"
        >
          <p className="text-xs font-medium text-red-700 leading-relaxed">{callError}</p>
          <button
            type="button"
            onClick={clearCallError}
            aria-label="Dismiss call error"
            className="p-1 text-slate-400 hover:text-slate-700 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active / Ringing / Connecting Call Overlay */}
      {phase !== 'idle' && peer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Audio call"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-sm bg-slate-900 text-white rounded-t-3xl sm:rounded-3xl border border-slate-800 p-6 sm:p-7 shadow-2xl space-y-6">
            <div className="flex flex-col items-center text-center">
              <div className="relative mb-4">
                {peer.photoURL ? (
                  <img
                    src={peer.photoURL}
                    alt={peer.fullName}
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-full object-cover border-2 border-slate-700"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-indigo-600 text-white flex items-center justify-center text-2xl font-bold border-2 border-slate-700">
                    {peer.fullName.charAt(0).toUpperCase()}
                  </div>
                )}
                <span
                  className={`absolute bottom-1 right-1 w-7 h-7 rounded-full flex items-center justify-center border-2 border-slate-900 ${
                    phase === 'active'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-indigo-500 text-white animate-pulse'
                  }`}
                >
                  {phase === 'ringing' ? (
                    <PhoneIncoming className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </span>
              </div>

              <h2 className="text-lg font-bold text-white">{peer.fullName}</h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">@{peer.username}</p>

              <p className="mt-3 text-sm font-medium text-indigo-300 font-mono tabular-nums">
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
                  className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Decline</span>
                </button>
                <button
                  type="button"
                  onClick={() => void acceptIncomingCall()}
                  className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>Accept</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`min-h-[52px] min-w-[52px] px-4 rounded-2xl text-sm font-medium inline-flex items-center justify-center gap-2 border transition-colors ${
                    isMuted
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  aria-label="End audio call"
                  className="min-h-[52px] px-6 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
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
