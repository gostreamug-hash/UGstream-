import React from 'react';
import { Headphones, Mail, MessageCircle, Phone, X } from 'lucide-react';

interface HelplineModalProps {
  open: boolean;
  onClose: () => void;
}

export const HelplineModal: React.FC<HelplineModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#13161E] border border-neutral-200 dark:border-white/10 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Headphones className="w-5 h-5 text-[#F5B324]" />
            <h2 className="font-display text-lg font-bold text-neutral-900 dark:text-white">
              UGstream Helpline
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close helpline"
            className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
          Need help with a subscription pass, downloads, or movie request? Reach KBR ENTERPRISE directly:
        </p>

        <div className="mt-4 space-y-2.5">
          <a
            href="https://wa.me/256740523878"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-2.5 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp · 0740523878
          </a>
          <a
            href="tel:+256740523878"
            className="w-full h-11 px-4 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-semibold flex items-center gap-2.5 transition-colors"
          >
            <Phone className="w-4 h-4" />
            Call · 0740523878
          </a>
          <a
            href="mailto:rookiefik@gmail.com"
            className="w-full h-11 px-4 rounded-xl border border-neutral-300 dark:border-white/15 hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-900 dark:text-neutral-100 text-sm font-medium flex items-center gap-2.5 transition-colors"
          >
            <Mail className="w-4 h-4" />
            rookiefik@gmail.com
          </a>
        </div>
      </div>
    </div>
  );
};
