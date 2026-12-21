import React, { useState } from 'react';
import { Bookmark, Download, Film, Heart, Lock, Play, Share2 } from 'lucide-react';
import type { MediaItem, WatchProgress } from '../types';

interface MediaCardProps {
  item: MediaItem;
  progress?: WatchProgress;
  lockedAdult?: boolean;
  lockedPass?: boolean;
  isLiked?: boolean;
  isFavorited?: boolean;
  onSelect: (item: MediaItem) => void;
  onPlay: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onToggleLike: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onShare: (item: MediaItem) => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  progress,
  lockedAdult = false,
  lockedPass = false,
  isLiked = false,
  isFavorited = false,
  onSelect,
  onPlay,
  onDownload,
  onToggleLike,
  onToggleFavorite,
  onShare,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const progressPct =
    progress && progress.duration > 0
      ? Math.min(98, Math.max(4, Math.round((progress.currentTime / progress.duration) * 100)))
      : 0;

  return (
    <article
      onClick={() => onSelect(item)}
      className="group flex flex-col cursor-pointer focus-within:ring-2 focus-within:ring-[#F5B324] rounded-xl"
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-neutral-200 dark:bg-[#171B24]">
        {!imgFailed && item.poster ? (
          <img
            src={item.poster}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
              lockedAdult ? 'blur-md scale-105' : lockedPass ? 'brightness-[0.82]' : ''
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-[#1B212E] dark:to-[#111319]">
            <Film className="w-8 h-8 text-neutral-500 dark:text-amber-400/70 mb-2" />
            <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300 line-clamp-2">
              {item.title}
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />

        {lockedAdult && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 text-white p-3 text-center">
            <Lock className="w-6 h-6 text-[#F5B324] mb-1.5" />
            <span className="text-xs font-semibold">18+ Pass Required</span>
          </div>
        )}

        {!lockedAdult && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlay(item);
            }}
            aria-label={lockedPass ? `Unlock ${item.title}` : `Play ${item.title}`}
            title={lockedPass ? 'Locked · Tap to unlock with a pass' : `Play ${item.title}`}
            className={`absolute right-1.5 bottom-1.5 sm:right-2.5 sm:bottom-3 w-7 h-7 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer ${
              lockedPass
                ? 'bg-[#141821]/90 border border-[#F5B324]/75 text-[#F5B324] hover:bg-[#F5B324] hover:text-[#0B0D11]'
                : 'bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11]'
            }`}
          >
            {lockedPass ? (
              <Lock className="w-3 h-3 sm:w-4 sm:h-4" />
            ) : (
              <Play className="w-3 h-3 sm:w-4 sm:h-4 fill-current ml-0.5" />
            )}
          </button>
        )}

        {progressPct > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
            <div className="h-full bg-[#E53946]" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </div>

      {/* Title & unboxed metadata */}
      <div className="pt-1.5 sm:pt-2 px-0.5 min-w-0">
        <h3 className="text-[11px] sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100 line-clamp-1 group-hover:text-[#D99100] dark:group-hover:text-[#F5B324] transition-colors">
          {item.title}
        </h3>
        <div className="mt-0.5 flex items-center gap-1 sm:gap-1.5 text-[9px] sm:text-xs text-neutral-500 dark:text-neutral-400 truncate">
          <span className="tabular-nums">{item.year}</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline truncate">{item.vj || item.category}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums text-amber-600 dark:text-amber-400 font-medium">
            {item.rating.toFixed(1)}
          </span>
        </div>

        {/* Quick action row on every movie/series card: Download, Like, Favorite, Share */}
        <div
          className="mt-1 sm:mt-2 flex items-center justify-between gap-0.5 sm:gap-1 pt-1 sm:pt-1.5 border-t border-neutral-200/70 dark:border-white/10"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onDownload(item)}
            aria-label={`Download ${item.title}`}
            title="Download"
            className="inline-flex items-center gap-0.5 sm:gap-1 text-[10px] sm:text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 hover:text-emerald-600 dark:hover:text-emerald-400 py-0.5 px-1 sm:py-1 sm:px-1.5 rounded-md cursor-pointer shrink-0"
          >
            <Download className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span>DL</span>
          </button>

          <div className="flex items-center gap-0 sm:gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleLike(item)}
              aria-label={isLiked ? `Unlike ${item.title}` : `Like ${item.title}`}
              title="Like"
              className={`p-1 sm:p-1.5 rounded-md transition-colors cursor-pointer ${
                isLiked ? 'text-[#E53946]' : 'text-neutral-500 hover:text-[#E53946]'
              }`}
            >
              <Heart className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(item)}
              aria-label={isFavorited ? `Remove ${item.title} from favorites` : `Save ${item.title} to favorites`}
              title="Favorite"
              className={`p-1 sm:p-1.5 rounded-md transition-colors cursor-pointer ${
                isFavorited ? 'text-[#F5B324]' : 'text-neutral-500 hover:text-[#F5B324]'
              }`}
            >
              <Bookmark className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onShare(item)}
              aria-label={`Share ${item.title}`}
              title="Share"
              className="p-1 sm:p-1.5 rounded-md text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <Share2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
