import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import type { MediaItem } from '../types';

interface HeroCarouselProps {
  items: MediaItem[];
  lockedPass?: boolean;
  onPlay: (item: MediaItem) => void;
}

export const HeroCarousel: React.FC<HeroCarouselProps> = ({ items, lockedPass = false, onPlay }) => {
  const slides = items.slice(0, 8);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 4800);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  if (slides.length === 0) return null;

  const active = slides[index % slides.length];
  const goPrev = () => setIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const goNext = () => setIndex((prev) => (prev + 1) % slides.length);

  return (
    <section
      aria-label="Hot New Movies"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        if (dx > 45) goPrev();
        else if (dx < -45) goNext();
        touchStartX.current = null;
      }}
      className="relative w-full overflow-hidden rounded-2xl bg-[#0F1219] border border-neutral-200 dark:border-white/10"
    >
      <div
        onClick={() => onPlay(active)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlay(active);
          }
        }}
        className="relative aspect-[16/10] sm:aspect-[16/8] lg:aspect-[21/9] min-h-[240px] max-h-[460px] w-full cursor-pointer"
      >
        {!imgErrors[active.id] ? (
          <img
            key={active.id}
            src={active.backdrop || active.poster}
            alt={active.title}
            referrerPolicy="no-referrer"
            onError={() => setImgErrors((prev) => ({ ...prev, [active.id]: true }))}
            className="w-full h-full object-cover object-center transition-opacity duration-500"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#191E2A] via-[#0B0D11] to-[#2C1518]" />
        )}

        {/* Clean bottom contrast scrim for poster title only */}
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

        {lockedPass && (
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg bg-black/70 border border-[#F5B324]/55 text-[#F5B324] text-[11px] font-semibold backdrop-blur-sm">
            <Lock className="w-3 h-3" />
            <span>Locked · Pass Required</span>
          </div>
        )}

        {/* Movie name ONLY on poster */}
        <div className="absolute inset-x-0 bottom-0 p-4 sm:p-7 flex items-end justify-between gap-4">
          <h1 className="font-display text-2xl sm:text-4xl font-bold text-white leading-tight tracking-tight drop-shadow-lg line-clamp-2">
            {active.title}
          </h1>

          {/* Minimal pagination dots */}
          <div
            className="flex items-center gap-1.5 pb-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {slides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setIndex(idx)}
                aria-label={`Slide ${idx + 1}: ${slide.title}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === index ? 'w-6 bg-[#F5B324]' : 'w-2 bg-white/45 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Desktop slide arrows */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Previous slide"
              className="hidden sm:flex w-10 h-10 items-center justify-center rounded-full bg-black/45 hover:bg-black/75 text-white border border-white/15 absolute left-3 top-1/2 -translate-y-1/2 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Next slide"
              className="hidden sm:flex w-10 h-10 items-center justify-center rounded-full bg-black/45 hover:bg-black/75 text-white border border-white/15 absolute right-3 top-1/2 -translate-y-1/2 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>
    </section>
  );
};
