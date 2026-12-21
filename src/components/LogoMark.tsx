import React, { useState } from 'react';

interface LogoMarkProps {
  onClick?: () => void;
  compact?: boolean;
}

export const LOGO_SRC = '/assets/aistudio/Gemini_Generated_Image_u648pcu648pcu648_94667105.jpeg';

export const LogoMark: React.FC<LogoMarkProps> = ({ onClick, compact = false }) => {
  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324] rounded-lg cursor-pointer"
      aria-label="UGstream Home"
    >
      {!imgError ? (
        <img
          src={LOGO_SRC}
          alt="UGstream"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`${compact ? 'w-8 h-8' : 'w-9 h-9'} rounded-lg object-cover shrink-0 bg-[#0B0D11]`}
        />
      ) : (
        <span className={`${compact ? 'w-8 h-8 text-xs' : 'w-9 h-9 text-sm'} rounded-lg bg-[#0B0D11] text-[#F5B324] font-bold flex items-center justify-center shrink-0`}>
          UG
        </span>
      )}
      <span className={`font-display font-bold tracking-tight ${compact ? 'text-lg' : 'text-xl'} leading-none`}>
        <span className="text-[#E5A00D] dark:text-[#F5B324]">UG</span>
        <span className="text-neutral-900 dark:text-white">stream</span>
      </span>
    </button>
  );
};
