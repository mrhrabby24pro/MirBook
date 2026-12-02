import { useState } from 'react';
import { CheckCircle2, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Installed as App</h3>
              <p className="text-sm text-slate-600 mt-1">
                Baseplate is running in standalone app mode with live online Firebase sync.
              </p>
            </div>
          </div>
        </div>
      );
    }
    return null;
  }

  const handleAction = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  if (variant === 'compact' && !isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleAction}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>{isIOS && !isInstallable ? 'Install on iOS' : 'Install App'}</span>
        </button>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Install on Phone or Desktop</h3>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                Install Baseplate to your Android home screen or desktop app launcher. Runs in
                standalone full-screen mode with live online sync.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleAction}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{isInstallable ? 'Install App' : 'How to Install'}</span>
          </button>
        </section>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 shadow-xl">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between gap-4 mb-3">
              <h3 id="pwa-guide-title" className="text-base font-semibold text-slate-900">
                {isIOS
                  ? 'Install on iPhone / iPad'
                  : isAndroid
                    ? 'Install on Android'
                    : 'Install Baseplate'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close instructions"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-slate-600 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="font-semibold text-slate-900">Share</strong> button in
                  Safari.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="font-semibold text-slate-900">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="font-semibold text-slate-900">Add</strong> to launch
                  Baseplate like a native app.
                </li>
              </ol>
            ) : isAndroid ? (
              <ol className="space-y-2 text-sm text-slate-600 list-decimal list-inside leading-relaxed">
                <li>
                  Open this deployed URL in <strong className="font-semibold text-slate-900">Chrome</strong> on Android.
                </li>
                <li>
                  Tap the <strong className="font-semibold text-slate-900">⋮ Menu</strong> icon in
                  the top-right corner.
                </li>
                <li>
                  Tap <strong className="font-semibold text-slate-900">Install app</strong> (or{' '}
                  <strong className="font-semibold text-slate-900">Add to Home screen</strong>).
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-sm text-slate-600 list-decimal list-inside leading-relaxed">
                <li>
                  Open the deployed site directly in Chrome or Edge (outside an embedded iframe).
                </li>
                <li>
                  Click the <strong className="font-semibold text-slate-900">Install</strong> icon
                  in the browser address bar or menu.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
