import React, { useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const inIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-xs sm:text-sm'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{isInstallable ? 'Install App' : 'Download / Install'}</span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-6 shadow-2xl text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-sky-400 shrink-0" />
                <h3 className="font-display text-2xl font-bold text-white">
                  Download Tacoma Run 253
                </h3>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
              Install this game directly to your phone&apos;s home screen for fullscreen offline play and automatic Bluetooth Xbox controller switching.
            </p>

            {inIframe && (
              <div className="mt-4 p-3.5 rounded-lg bg-sky-500/10 border border-sky-400/30">
                <div className="text-xs font-semibold text-sky-300">
                  Step 1 — Open Standalone Tab First
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  Browser install prompts are blocked inside preview frames. Open the standalone game URL first, then tap Install.
                </p>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Standalone Game</span>
                </a>
              </div>
            )}

            <div className="mt-4 space-y-2.5 text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-lg p-4">
              {isIOS ? (
                <>
                  <div className="font-semibold text-amber-400">
                    iPhone / iPad (Safari)
                  </div>
                  <div>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</div>
                  <div>2. Scroll down and tap <strong>Add to Home Screen</strong>.</div>
                  <div>3. Launch from your Home Screen to play fullscreen offline.</div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-amber-400">
                    Android (Chrome / Edge)
                  </div>
                  <div>1. Open the standalone tab above if you are inside a preview frame.</div>
                  <div>2. Tap Chrome&apos;s <strong>⋮ menu</strong> (top-right) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</div>
                  <div>3. Confirm <strong>Install</strong> to add the Tacoma 253 app icon to your phone.</div>
                </>
              )}
              <div className="pt-2 border-t border-slate-800 flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Offline cache & Bluetooth Xbox auto-hide ready</span>
              </div>
            </div>

            <button
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full rounded-lg bg-amber-500 hover:bg-amber-400 py-2.5 text-sm font-semibold text-slate-950 transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
