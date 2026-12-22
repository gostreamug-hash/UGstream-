import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  Headphones,
  Heart,
  History,
  ImageDown,
  LogIn,
  QrCode,
  Settings,
  Share2,
  Star,
  UserPen,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LOGO_SRC } from './LogoMark';
import type { DownloadRecord, MediaItem, UserProfile, WatchProgress } from '../types';

interface MenuDrawerProps {
  open: boolean;
  darkMode: boolean;
  userProfile: UserProfile | null;
  downloads: DownloadRecord[];
  history: WatchProgress[];
  favorites: MediaItem[];
  likesCount: number;
  onClose: () => void;
  onToggleTheme: () => void;
  onOpenEditProfile: () => void;
  onOpenHelpline: () => void;
  onOpenShare: () => void;
  onOpenPlans: () => void;
  onPlayItem: (item: MediaItem) => void;
  onRequireSignIn: () => void;
  onOpenGetStarted?: () => void;
}

type DrawerSection = 'menu' | 'settings' | 'downloads' | 'history' | 'favorites' | 'qr' | 'rate';

export const MenuDrawer: React.FC<MenuDrawerProps> = ({
  open,
  darkMode,
  userProfile,
  downloads,
  history,
  favorites,
  likesCount,
  onClose,
  onToggleTheme,
  onOpenEditProfile,
  onOpenHelpline,
  onOpenShare,
  onOpenPlans,
  onPlayItem,
  onRequireSignIn,
  onOpenGetStarted,
}) => {
  const [section, setSection] = useState<DrawerSection>('menu');
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem('ug_autoplay') !== '0');
  const [dataSaver, setDataSaver] = useState(() => localStorage.getItem('ug_datasaver') === '1');
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [ratingSaved, setRatingSaved] = useState(false);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheClearedMsg, setCacheClearedMsg] = useState('');

  // Dynamic QR code generator modal state
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrMode, setQrMode] = useState<'install' | 'app' | 'custom'>('install');
  const [qrCustomLabel, setQrCustomLabel] = useState('');
  const [qrTheme, setQrTheme] = useState<'classic' | 'gold' | 'midnight'>('classic');
  const [qrCopied, setQrCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement>(null);
  const { isInstalled, isInstallable, install } = usePWAInstall();

  if (!open) return null;

  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://ugstream.app';
  const baseOrigin = rawOrigin.replace('://ais-dev-', '://ais-pre-');
  const qrValue =
    qrMode === 'install'
      ? `${baseOrigin}/?install=1`
      : qrMode === 'custom' && qrCustomLabel.trim()
        ? `${baseOrigin}/?ref=${encodeURIComponent(qrCustomLabel.trim().slice(0, 32))}`
        : baseOrigin;

  const qrColors =
    qrTheme === 'gold'
      ? { bg: '#0B0D11', fg: '#F5B324' }
      : qrTheme === 'midnight'
        ? { bg: '#111827', fg: '#FFFFFF' }
        : { bg: '#FFFFFF', fg: '#0B0D11' };

  const handleClose = () => {
    setSection('menu');
    setRatingSaved(false);
    setQrModalOpen(false);
    onClose();
  };

  const handleCopyQrLink = async () => {
    try {
      await navigator.clipboard.writeText(qrValue);
      setQrCopied(true);
      window.setTimeout(() => setQrCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleShareQrLink = async () => {
    const shareText = 'Install UGstream to stream Ugandan movies, series & K-dramas right from your home screen:';
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: 'UGstream App', text: shareText, url: qrValue });
        return;
      } catch {
        // User cancelled or unsupported — fall back to WhatsApp share
      }
    }
    const waUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${qrValue}`)}`;
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  };

  const handleDownloadQrPng = () => {
    const svg = qrWrapRef.current?.querySelector('svg');
    if (!svg) return;
    const serialized = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const size = 1024;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = qrColors.bg;
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, 64, 64, size - 128, size - 128);
        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = pngUrl;
        link.download = 'ugstream-install-qr.png';
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) {
      onRequireSignIn();
      return;
    }
    try {
      await addDoc(collection(db, 'ratings'), {
        uid: userProfile.uid,
        displayName: userProfile.displayName,
        stars,
        comment: comment.trim().slice(0, 400),
        createdAt: serverTimestamp(),
      });
      setRatingSaved(true);
      setComment('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ratings');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <button type="button" className="flex-1 cursor-default" aria-label="Close menu backdrop" onClick={handleClose} />
      <aside className="w-full max-w-sm h-full bg-white dark:bg-[#11141B] border-l border-neutral-200 dark:border-white/10 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-white/10">
          <div className="flex items-center gap-2">
            {section !== 'menu' && (
              <button
                type="button"
                onClick={() => setSection('menu')}
                className="text-xs font-medium text-[#D99100] dark:text-[#F5B324] mr-1 cursor-pointer"
              >
                ← Back
              </button>
            )}
            <h2 className="font-display text-lg font-bold text-neutral-900 dark:text-white capitalize">
              {section === 'qr' ? 'App QR Code' : section === 'rate' ? 'Rate Our App' : section}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close menu"
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
          {section === 'menu' && (
            <>
              {!userProfile && (
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    if (onOpenGetStarted) onOpenGetStarted();
                    else onRequireSignIn();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 h-12 mb-2 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold shadow-sm cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <LogIn className="w-[18px] h-[18px]" />
                    Get Started · Sign In
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSection('settings')}
                className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <Settings className="w-[19px] h-[19px] text-neutral-500" />
                Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenEditProfile();
                }}
                className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <UserPen className="w-[19px] h-[19px] text-neutral-500" />
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => setSection('favorites')}
                className="w-full flex items-center justify-between gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <Bookmark className="w-[19px] h-[19px] text-[#F5B324]" />
                  Favorites
                </span>
                <span className="text-xs text-neutral-500 tabular-nums">{favorites.length}</span>
              </button>
              <div className="w-full flex items-center justify-between gap-3.5 px-4 h-11 text-sm text-neutral-600 dark:text-neutral-300">
                <span className="flex items-center gap-3.5">
                  <Heart className="w-[19px] h-[19px] text-[#E53946]" />
                  Liked Movies
                </span>
                <span className="text-xs text-neutral-500 tabular-nums">{likesCount}</span>
              </div>
              <button
                type="button"
                onClick={() => setSection('downloads')}
                className="w-full flex items-center justify-between gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <Download className="w-[19px] h-[19px] text-neutral-500" />
                  Downloads
                </span>
                <span className="text-xs text-neutral-500 tabular-nums">{downloads.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('history')}
                className="w-full flex items-center justify-between gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <History className="w-[19px] h-[19px] text-neutral-500" />
                  Watch History
                </span>
                <span className="text-xs text-neutral-500 tabular-nums">{history.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="w-full flex items-center justify-between gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <span className="flex items-center gap-3.5">
                  <QrCode className="w-[19px] h-[19px] text-[#F5B324]" />
                  App QR Code
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-[#F5B324]">
                  Share
                </span>
              </button>
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    await install();
                  }}
                  className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-sm font-semibold text-amber-800 dark:text-[#F5B324] cursor-pointer"
                >
                  <Download className="w-[19px] h-[19px]" />
                  Install App to Home Screen
                </button>
              )}
              <button
                type="button"
                onClick={() => setSection('rate')}
                className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <Star className="w-[19px] h-[19px] text-neutral-500" />
                Rate Our App
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenHelpline();
                }}
                className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <Headphones className="w-[19px] h-[19px] text-neutral-500" />
                Helpline
              </button>

              <div className="my-3 border-t border-neutral-200 dark:border-white/10" />

              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenShare();
                }}
                className="w-full flex items-center gap-3.5 px-4 h-12 rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-sm font-medium text-neutral-800 dark:text-neutral-100 cursor-pointer"
              >
                <Share2 className="w-[19px] h-[19px] text-[#F5B324]" />
                Share UGstream
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onOpenPlans();
                }}
                className="w-full flex items-center justify-center gap-2 px-4 h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-bold text-white cursor-pointer"
              >
                PAY to Watch Plans
              </button>
            </>
          )}

          {section === 'favorites' && (
            <div className="space-y-2.5 p-1">
              {favorites.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-8">
                  Tap the bookmark icon on any movie or series to save it here.
                </p>
              ) : (
                favorites.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      handleClose();
                      onPlayItem(item);
                    }}
                    className="w-full text-left flex items-center gap-3 p-2.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] hover:border-[#F5B324] border border-transparent cursor-pointer"
                  >
                    {item.poster && (
                      <img src={item.poster} alt={item.title} referrerPolicy="no-referrer" className="w-11 h-14 object-cover rounded-lg shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">{item.title}</div>
                      <div className="text-xs text-neutral-500 capitalize">{item.category} · {item.year}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {section === 'settings' && (
            <div className="space-y-4 p-1">
              <div className="flex items-center justify-between py-2 border-b border-neutral-200 dark:border-white/10">
                <div>
                  <div className="text-sm font-medium text-neutral-900 dark:text-white">Appearance</div>
                  <div className="text-xs text-neutral-500">{darkMode ? 'Dark cinema mode' : 'Light mode'}</div>
                </div>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="px-3.5 h-9 rounded-lg border border-neutral-300 dark:border-white/15 text-xs font-semibold text-neutral-800 dark:text-neutral-100 cursor-pointer"
                >
                  {darkMode ? 'Use Light' : 'Use Dark'}
                </button>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-neutral-200 dark:border-white/10">
                <div>
                  <div className="text-sm font-medium text-neutral-900 dark:text-white">Autoplay next</div>
                  <div className="text-xs text-neutral-500">Continue smoothly through episodes</div>
                </div>
                <input
                  type="checkbox"
                  checked={autoplay}
                  onChange={(e) => {
                    setAutoplay(e.target.checked);
                    localStorage.setItem('ug_autoplay', e.target.checked ? '1' : '0');
                  }}
                  className="w-5 h-5 accent-[#F5B324]"
                />
              </div>
              <div className="flex items-center justify-between py-2 border-b border-neutral-200 dark:border-white/10">
                <div>
                  <div className="text-sm font-medium text-neutral-900 dark:text-white">Mobile Data Saver</div>
                  <div className="text-xs text-neutral-500">Lower preview bitrate on cellular</div>
                </div>
                <input
                  type="checkbox"
                  checked={dataSaver}
                  onChange={(e) => {
                    setDataSaver(e.target.checked);
                    localStorage.setItem('ug_datasaver', e.target.checked ? '1' : '0');
                  }}
                  className="w-5 h-5 accent-[#F5B324]"
                />
              </div>
              <div className="flex items-center justify-between gap-3 py-2 border-b border-neutral-200 dark:border-white/10">
                <div>
                  <div className="text-sm font-medium text-neutral-900 dark:text-white">App & Stream Cache</div>
                  <div className="text-xs text-neutral-500">
                    {cacheClearedMsg || 'Refresh cached catalog, assets & stream links'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={cacheClearing}
                  onClick={async () => {
                    setCacheClearing(true);
                    setCacheClearedMsg('');
                    try {
                      await fetch('/api/cache/clear', { method: 'POST' }).catch(() => {});
                      if (typeof window !== 'undefined' && 'caches' in window) {
                        const names = await window.caches.keys();
                        await Promise.all(names.map((n) => window.caches.delete(n)));
                      }
                      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
                        const regs = await navigator.serviceWorker.getRegistrations();
                        await Promise.all(regs.map((r) => r.update().catch(() => {})));
                      }
                      setCacheClearedMsg('Caches cleared! Reloading...');
                      window.setTimeout(() => window.location.reload(), 500);
                    } catch {
                      setCacheClearedMsg('Could not clear all caches.');
                    } finally {
                      setCacheClearing(false);
                    }
                  }}
                  className="px-3.5 h-9 rounded-lg border border-neutral-300 dark:border-white/15 hover:border-[#F5B324] text-xs font-semibold text-neutral-800 dark:text-neutral-100 shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {cacheClearing ? 'Clearing...' : 'Clear Cache'}
                </button>
              </div>
            </div>
          )}

          {section === 'downloads' && (
            <div className="space-y-2.5 p-1">
              {downloads.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-8">
                  No offline downloads yet. Tap DL on any movie or episode.
                </p>
              ) : (
                downloads.map((d) => (
                  <div key={d.itemId} className="flex items-center gap-3 p-2.5 rounded-xl bg-neutral-100 dark:bg-[#191D26]">
                    {d.poster && (
                      <img src={d.poster} alt={d.title} referrerPolicy="no-referrer" className="w-11 h-14 object-cover rounded-lg shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">{d.title}</div>
                      <div className="text-xs text-neutral-500 capitalize">{d.category} · {d.sizeLabel}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {section === 'history' && (
            <div className="space-y-2.5 p-1">
              {history.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-8">
                  Your watch history will appear here once you play a title.
                </p>
              ) : (
                history.map((h) => {
                  const pct = h.duration > 0 ? Math.min(100, Math.round((h.currentTime / h.duration) * 100)) : 0;
                  return (
                    <div key={h.itemId} className="flex items-center gap-3 p-2.5 rounded-xl bg-neutral-100 dark:bg-[#191D26]">
                      {h.poster && (
                        <img src={h.poster} alt={h.title} referrerPolicy="no-referrer" className="w-11 h-14 object-cover rounded-lg shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">{h.title}</div>
                        <div className="text-xs text-neutral-500 capitalize">{h.category} · {pct}% watched</div>
                        <div className="mt-1.5 h-1 rounded-full bg-neutral-300 dark:bg-white/15 overflow-hidden">
                          <div className="h-full bg-[#E53946]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {section === 'qr' && (
            <div className="flex flex-col items-center text-center py-6 px-3">
              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="px-5 h-11 rounded-xl bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
              >
                Open QR Code Generator
              </button>
            </div>
          )}

          {section === 'rate' && (
            <form onSubmit={handleRateSubmit} className="space-y-4 p-2">
              {ratingSaved ? (
                <div className="text-center py-8">
                  <div className="text-lg font-bold text-emerald-500">Thank you for rating UGstream!</div>
                  <p className="mt-1 text-xs text-neutral-500">Your feedback helps KBR ENTERPRISE improve every update.</p>
                </div>
              ) : (
                <>
                  <p className="text-sm text-neutral-600 dark:text-neutral-300">
                    How is your streaming experience on UGstream?
                  </p>
                  <div className="flex items-center gap-2">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setStars(value)}
                        aria-label={`Rate ${value} stars`}
                        className="p-2 cursor-pointer"
                      >
                        <Star
                          className={`w-7 h-7 ${
                            value <= stars
                              ? 'text-[#F5B324] fill-[#F5B324]'
                              : 'text-neutral-300 dark:text-neutral-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    maxLength={400}
                    rows={3}
                    placeholder="Share a quick comment (optional)..."
                    className="w-full p-3 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#F5B324]"
                  />
                  <button
                    type="submit"
                    className="w-full h-11 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold cursor-pointer"
                  >
                    Submit Rating
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      </aside>

      {/* Dynamic QR Code Generator Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5">
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#11141B] border border-neutral-200 dark:border-white/10 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#F5B324] flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-neutral-900 dark:text-white truncate">
                    Share UGstream QR Code
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Scan with any phone camera to open & install
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                aria-label="Close QR modal"
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live QR Preview */}
            <div className="flex flex-col items-center">
              <div
                ref={qrWrapRef}
                className="p-4 rounded-2xl border border-neutral-200 dark:border-white/15 shadow-lg transition-colors"
                style={{ backgroundColor: qrColors.bg }}
              >
                <QRCodeSVG
                  value={qrValue}
                  size={212}
                  level="H"
                  bgColor={qrColors.bg}
                  fgColor={qrColors.fg}
                  imageSettings={{
                    src: LOGO_SRC,
                    height: 36,
                    width: 36,
                    excavate: true,
                  }}
                />
              </div>
              <p className="mt-2.5 text-[11px] font-mono-nums text-neutral-500 dark:text-neutral-400 break-all text-center px-2">
                {qrValue}
              </p>
            </div>

            {/* Link target switcher */}
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'install', label: 'Install Link' },
                  { id: 'app', label: 'App Home' },
                  { id: 'custom', label: 'Invite Tag' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQrMode(tab.id)}
                  className={`h-9 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    qrMode === tab.id
                      ? 'bg-[#F5B324] text-[#0B0D11]'
                      : 'bg-neutral-100 dark:bg-[#191D26] text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {qrMode === 'custom' && (
              <input
                type="text"
                value={qrCustomLabel}
                onChange={(e) => setQrCustomLabel(e.target.value)}
                maxLength={32}
                placeholder="Friend name or invite code (e.g. kampala)"
                className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-[#F5B324]"
              />
            )}

            {/* Dynamic QR style picker */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                QR Style
              </span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'classic', label: 'Classic' },
                    { id: 'gold', label: 'Gold' },
                    { id: 'midnight', label: 'Dark' },
                  ] as const
                ).map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setQrTheme(theme.id)}
                    className={`px-3 h-7 rounded-full text-[11px] font-semibold cursor-pointer ${
                      qrTheme === theme.id
                        ? 'bg-neutral-900 dark:bg-white text-white dark:text-[#0B0D11]'
                        : 'bg-neutral-100 dark:bg-[#191D26] text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {theme.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Instant Actions: Copy, Share, Download PNG */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyQrLink}
                className="h-10 rounded-xl bg-neutral-100 dark:bg-[#191D26] hover:bg-neutral-200 dark:hover:bg-white/15 text-xs font-bold text-neutral-800 dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {qrCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {qrCopied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadQrPng}
                className="h-10 rounded-xl bg-neutral-100 dark:bg-[#191D26] hover:bg-neutral-200 dark:hover:bg-white/15 text-xs font-bold text-neutral-800 dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImageDown className="w-3.5 h-3.5" />
                Save PNG
              </button>
              <button
                type="button"
                onClick={handleShareQrLink}
                className="h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
