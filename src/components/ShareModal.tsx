import React, { useState } from 'react';
import { Check, Copy, Mail, Share2, X } from 'lucide-react';
import type { MediaItem } from '../types';

interface ShareModalProps {
  open: boolean;
  item?: MediaItem | null;
  onClose: () => void;
}

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M12.04 2a9.94 9.94 0 0 0-8.49 15.1L2 22l5.05-1.48A9.94 9.94 0 1 0 12.04 2zm5.82 14.08c-.24.68-1.4 1.3-1.93 1.38-.5.07-1.13.1-1.82-.12-.42-.14-.96-.32-1.65-.62-2.9-1.25-4.79-4.18-4.93-4.37-.14-.19-1.17-1.55-1.17-2.96 0-1.4.74-2.1 1-2.38.26-.29.57-.36.76-.36h.55c.17 0 .41-.07.64.49.24.57.82 2 .89 2.14.07.15.12.32.02.51-.09.19-.14.31-.28.48-.14.17-.3.38-.42.51-.14.14-.29.3-.13.59.17.29.74 1.22 1.59 1.97 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.09 1.67.79 1.96.93.29.14.48.22.55.34.07.12.07.69-.17 1.37z" />
  </svg>
);

const FacebookIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M13.5 22v-8.2h2.76l.41-3.2H13.5V8.56c0-.93.26-1.56 1.59-1.56h1.7V4.14c-.29-.04-1.3-.14-2.48-.14-2.45 0-4.13 1.5-4.13 4.24v2.36H7.4v3.2h2.78V22h3.32z" />
  </svg>
);

const XIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
    <path d="M18.9 2H22l-6.77 7.74L23.2 22h-6.24l-4.89-6.39L6.47 22H3.36l7.24-8.28L.95 2h6.4l4.42 5.84L18.9 2zm-1.1 18h1.73L6.4 3.9H4.54L17.8 20z" />
  </svg>
);

const TelegramIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M21.9 4.3a1 1 0 0 0-1.34-.7L2.6 10.75a1 1 0 0 0 .06 1.88l4.53 1.48 1.73 5.52a.9.9 0 0 0 1.53.36l2.53-2.58 4.44 3.26a1 1 0 0 0 1.57-.61l2.9-14.76a1 1 0 0 0 .01-1zM9.2 13.7l8.2-5.15-6.6 6.32-.25 3.16-1.35-4.33z" />
  </svg>
);

const RedditIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M12 22C6.48 22 2 17.52 2 12S6.48 2 12 2s10 4.48 10 10-4.48 10-10 10zm5.8-9.3a1.45 1.45 0 0 0-1.45-1.45c-.38 0-.72.15-.98.39-.97-.67-2.28-1.1-3.73-1.15l.63-2.99 2.08.44a1.05 1.05 0 1 0 .21-.98l-2.36-.5a.5.5 0 0 0-.59.38l-.71 3.36c-1.49.04-2.83.47-3.82 1.15a1.44 1.44 0 0 0-2.43 1.05c0 .57.33 1.06.82 1.3-.03.16-.04.33-.04.5 0 2.48 2.89 4.5 6.45 4.5s6.45-2.02 6.45-4.5c0-.17-.02-.34-.05-.5.49-.24.82-.73.82-1.3zm-8.55.85a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm5.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm-.48 3.16c-.66.66-1.92.71-2.27.71s-1.61-.05-2.27-.71a.36.36 0 0 1 .51-.51c.41.41 1.29.55 1.76.55s1.35-.14 1.76-.55a.36.36 0 1 1 .51.51z" />
  </svg>
);

const LinkedInIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
    <path d="M6.94 8.5H3.56V19h3.38V8.5zM5.25 3A2 2 0 1 0 5.25 7a2 2 0 0 0 0-4zM20.44 19h-3.37v-5.6c0-1.34-.02-3.06-1.86-3.06-1.87 0-2.15 1.46-2.15 2.96V19H9.68V8.5h3.24v1.43h.05c.45-.85 1.55-1.75 3.19-1.75 3.41 0 4.04 2.25 4.04 5.17V19h.24z" />
  </svg>
);

const InstagramIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2zm-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6zm9.65 1.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
  </svg>
);

const TikTokIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
    <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 1 1-1.82-2.47V9.75a5.69 5.69 0 1 0 4.91 5.65V8.96a7.3 7.3 0 0 0 4.26 1.37V7.24a4.28 4.28 0 0 1-3.2-1.42z" />
  </svg>
);

export const ShareModal: React.FC<ShareModalProps> = ({ open, item, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://ugstream.app';
  const baseUrl = rawOrigin.replace('://ais-dev-', '://ais-pre-');
  const shareUrl = item ? `${baseUrl}?watch=${encodeURIComponent(item.id)}` : baseUrl;
  const shareText = item
    ? `Watch "${item.title}" on UGstream — Movies, Series & K-Drama starting at UGX 1,000!`
    : 'Stream Ugandan movies, series, and K-dramas on UGstream starting at UGX 1,000!';
  const fullPaste = `${shareText}\n${shareUrl}`;

  const encodedText = encodeURIComponent(shareText);
  const encodedUrl = encodeURIComponent(shareUrl);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullPaste);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const targets = [
    { name: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(fullPaste)}`, bg: 'bg-[#25D366]/15 text-[#1DA851] dark:text-[#4ADE80]', icon: <WhatsAppIcon /> },
    { name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, bg: 'bg-[#1877F2]/15 text-[#1877F2]', icon: <FacebookIcon /> },
    { name: 'X', href: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`, bg: 'bg-neutral-200 dark:bg-white/15 text-neutral-900 dark:text-white', icon: <XIcon /> },
    { name: 'Telegram', href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`, bg: 'bg-[#229ED9]/15 text-[#229ED9]', icon: <TelegramIcon /> },
    { name: 'Reddit', href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedText}`, bg: 'bg-[#FF4500]/15 text-[#FF4500]', icon: <RedditIcon /> },
    { name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`, bg: 'bg-[#0A66C2]/15 text-[#0A66C2]', icon: <LinkedInIcon /> },
    { name: 'Instagram', onClick: handleCopy, bg: 'bg-[#E1306C]/15 text-[#E1306C]', icon: <InstagramIcon /> },
    { name: 'TikTok', onClick: handleCopy, bg: 'bg-neutral-200 dark:bg-white/15 text-neutral-900 dark:text-white', icon: <TikTokIcon /> },
    { name: 'Email', href: `mailto:?subject=${encodedText}&body=${encodeURIComponent(fullPaste)}`, bg: 'bg-amber-500/15 text-amber-600 dark:text-[#F5B324]', icon: <Mail className="w-5 h-5" /> },
  ];

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: item ? item.title : 'UGstream', text: shareText, url: shareUrl });
      } catch {
        // User dismissed share sheet
      }
    } else {
      handleCopy();
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13161E] border border-neutral-200 dark:border-white/10 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-neutral-900 dark:text-white">
            Share {item ? item.title : 'UGstream'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {targets.map((t) =>
            t.href ? (
              <a
                key={t.name}
                href={t.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border border-neutral-200 dark:border-white/10 hover:border-[#F5B324] transition-colors"
              >
                <span className={`w-10 h-10 rounded-full flex items-center justify-center ${t.bg}`}>
                  {t.icon}
                </span>
                <span className="text-[11px] font-medium text-neutral-800 dark:text-neutral-200">{t.name}</span>
              </a>
            ) : (
              <button
                key={t.name}
                type="button"
                onClick={t.onClick}
                className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border border-neutral-200 dark:border-white/10 hover:border-[#F5B324] transition-colors cursor-pointer"
              >
                <span className={`w-10 h-10 rounded-full flex items-center justify-center ${t.bg}`}>
                  {t.icon}
                </span>
                <span className="text-[11px] font-medium text-neutral-800 dark:text-neutral-200">{t.name}</span>
              </button>
            )
          )}
        </div>

        <div className="mt-4 p-3 rounded-xl bg-neutral-100 dark:bg-[#1A1F29] text-xs text-neutral-700 dark:text-neutral-300 break-words whitespace-pre-line">
          {fullPaste}
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied for Paste!' : 'Copy Link'}
          </button>
          <button
            type="button"
            onClick={handleNativeShare}
            className="px-4 h-10 rounded-xl border border-neutral-300 dark:border-white/15 text-xs font-semibold text-neutral-800 dark:text-neutral-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            More
          </button>
        </div>
      </div>
    </div>
  );
};
