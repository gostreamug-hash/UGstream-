import React, { useState } from 'react';
import { Check, Download, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { LOGO_SRC } from './LogoMark';

export const PWAInstallSection: React.FC = () => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [status, setStatus] = useState<'idle' | 'installing' | 'installed' | 'unsupported'>('idle');

  if (isInstalled || status === 'installed') return null;

  const handleDirectInstall = async () => {
    setStatus('installing');
    const result = await install();
    if (result === 'accepted') {
      setStatus('installed');
    } else if (result === 'dismissed') {
      setStatus('idle');
    } else {
      // No modal guide and no redirect — just brief quiet feedback
      setStatus('unsupported');
      window.setTimeout(() => setStatus('idle'), 3500);
    }
  };

  return (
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
            Install the UGstream App
          </h2>
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
            Add UGstream directly to your home screen for one-tap launching and full-screen viewing.
          </p>
          {status === 'unsupported' && (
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
        {isInstalled ? (
          <Check className="w-4 h-4" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        {isInstallable ? 'Install Now' : 'Install App'}
      </button>
    </section>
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
