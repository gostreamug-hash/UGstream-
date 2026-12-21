import React from 'react';
import { X } from 'lucide-react';
import type { LegalDocKey } from '../types';

interface LegalModalProps {
  docKey: LegalDocKey | null;
  onClose: () => void;
}

const LEGAL_COPY: Record<LegalDocKey, { title: string; paragraphs: string[] }> = {
  terms: {
    title: 'Terms of Service',
    paragraphs: [
      'UGstream is operated by KBR ENTERPRISE. By creating an account or purchasing any streaming pass, you agree to use the service strictly for personal, non-commercial viewing.',
      'Passes apply to a single user account and automatically expire at the end of the chosen window (2 hours, 1 day, 1 week, 2 weeks, 1 month, or 3 months).',
      'Access to the 18+ Adult Section requires confirming you are at least 18 years old and purchasing the dedicated UGX 30,000 monthly pass.',
    ],
  },
  conditions: {
    title: 'Conditions of Use',
    paragraphs: [
      'Offline download allowances depend on your active tier: 4 downloads on the 1K pass, 15 downloads on the 2K pass, and unlimited downloads on 5K, 9K, 18K, 52K, and 18+ passes.',
      'Abusing accounts, bypassing access gates, or redistributing downloaded content may result in suspension of your UGstream account.',
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    paragraphs: [
      'We collect only the account details provided by Google Sign-In (name, email, avatar) plus optional phone number for Mobile Money checkout and your watch progress for Resume Playback.',
      'Your email and phone number are never shown publicly on community leaderboards. Only your display name, photo, and earned badge appear in Top Watcher rankings.',
    ],
  },
  refund: {
    title: 'Refund Policy',
    paragraphs: [
      'Because digital streaming passes activate immediately once confirmed, completed passes are non-refundable after playback or downloads begin.',
      'If a Mobile Money deduction occurred without activating your pass, contact Helpline 0740523878 (WhatsApp or call) or rookiefik@gmail.com with your payment reference for resolution.',
    ],
  },
  support: {
    title: 'Support',
    paragraphs: [
      'Our KBR ENTERPRISE support desk assists with pass activation, playback help, download limits, and movie requests.',
      'WhatsApp & Calls: 0740523878 · Email: rookiefik@gmail.com',
    ],
  },
};

export const LegalModal: React.FC<LegalModalProps> = ({ docKey, onClose }) => {
  if (!docKey) return null;
  const content = LEGAL_COPY[docKey];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13161E] border border-neutral-200 dark:border-white/10 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-neutral-900 dark:text-white">
            {content.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-4 space-y-3 text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
          {content.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <p className="mt-5 pt-3 border-t border-neutral-200 dark:border-white/10 text-xs text-neutral-500">
          KBR ENTERPRISE · UGstream
        </p>
      </div>
    </div>
  );
};
