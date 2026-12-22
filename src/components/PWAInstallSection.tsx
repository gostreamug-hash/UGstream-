import React, { useState } from 'react';
import { Check, Download, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { LOGO_SRC } from './LogoMark';

export const PWAInstallSection: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [status, setStatus] = useState<'idle' | 'installing' | 'installed' | 'unsupported'>('idle');
  const [iosModalOpen, setIosModalOpen] = useState(false);

  if (isInstalled || status === 'installed') return null;

  const handleDirectInstall = async () => {
    if (isIOS) {
      setIosModalOpen(true);
      return;
    }
    setStatus('installing');
    const result = await install();
    if (result === 'accepted') {
      setStatus('installed');
    } else if (result === 'dismissed') {
      setStatus('idle');
    } else {
      setStatus('unsupported');
      window.setTimeout(() => setStatus('idle'), 3500);
    }
  };

  return (
    <>
      <section
        aria-label="Install UGstream app"
        className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4 min-w-0">
          <img
            src={LOGO_SRC}
            alt="UGstream app icon"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover shrink-0 bg-[#0B0D11]"
          />
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-neutral-900 dark:text-white">
              {isIOS ? 'Install UGstream on iPhone & iPad' : 'Install the UGstream App'}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
              {isIOS
                ? 'Add UGstream to your iPhone home screen for an immersive full-screen app experience.'
                : 'Add UGstream directly to your home screen for one-tap launching and full-screen viewing.'}
            </p>
            {status === 'unsupported' && !isIOS && (
              <p className="mt-1 text-xs font-medium text-amber-600 dark:text-[#F5B324]">
                Direct install opens automatically in Chrome/Edge on the main app window.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleDirectInstall}
          disabled={status === 'installing'}
          className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-70"
        >
          <Download className="w-4 h-4" />
          {isIOS ? 'Add to iPhone' : isInstallable ? 'Install Now' : 'Install App'}
        </button>
      </section>

      {/* iOS / iPhone Install Guide Modal */}
      {iosModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setIosModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#141821] border border-neutral-200 dark:border-white/15 p-6 space-y-4 shadow-2xl text-neutral-900 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Add to iPhone Home Screen</h3>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-white/10 flex items-center justify-center text-neutral-500 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
              Apple requires 2 quick taps in Safari to place UGstream on your home screen:
            </p>

            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-neutral-100 dark:bg-white/5">
                <span className="w-6 h-6 rounded-full bg-[#F5B324] text-[#0B0D11] font-bold flex items-center justify-center shrink-0">1</span>
                <div>
                  <strong className="block text-neutral-900 dark:text-white">Tap the Share button</strong>
                  <span className="text-neutral-500 dark:text-neutral-400">At the bottom (iPhone) or top (iPad) of Safari, tap the box-with-arrow Share icon.</span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-neutral-100 dark:bg-white/5">
                <span className="w-6 h-6 rounded-full bg-[#F5B324] text-[#0B0D11] font-bold flex items-center justify-center shrink-0">2</span>
                <div>
                  <strong className="block text-neutral-900 dark:text-white">Tap &ldquo;Add to Home Screen&rdquo;</strong>
                  <span className="text-neutral-500 dark:text-neutral-400">Scroll down the share menu and tap Add to Home Screen, then tap Add in the top right.</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIosModalOpen(false)}
              className="w-full h-11 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-3 z-50 flex items-center gap-2 rounded-xl bg-amber-600 text-white px-3.5 py-2 text-xs font-semibold shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Offline — Cached catalog available</span>
    </div>
  );
};
