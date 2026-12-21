import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Airplay,
  Bookmark,
  Cast,
  Check,
  ChevronLeft,
  Download,
  Heart,
  ListVideo,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Share2,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useVideoCast } from '../hooks/useVideoCast';
import type { MediaEpisode, MediaItem, WatchProgress } from '../types';

interface VideoPlayerModalProps {
  item: MediaItem;
  autoPlay?: boolean;
  savedProgress?: WatchProgress;
  hasActivePass: boolean;
  canDownload: boolean;
  downloadsLabel: string;
  overrideUrl?: string;
  isLiked: boolean;
  isFavorited: boolean;
  onClose: () => void;
  onSaveProgress: (item: MediaItem, currentTime: number, duration: number) => void;
  onDownload: (item: MediaItem, downloadUrl?: string, ep?: MediaEpisode) => Promise<void>;
  onToggleLike: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenPlans: (adultOnly?: boolean) => void;
  onOpenRedeemCode: () => void;
  onOpenHelpline: () => void;
  onShare: (item: MediaItem) => void;
  onRemoveBrokenItem?: (itemId: string) => void;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  autoPlay = true,
  savedProgress,
  hasActivePass,
  canDownload,
  downloadsLabel,
  overrideUrl,
  isLiked,
  isFavorited,
  onClose,
  onSaveProgress,
  onDownload,
  onToggleLike,
  onToggleFavorite,
  onOpenPlans,
  onOpenRedeemCode,
  onOpenHelpline,
  onShare,
  onRemoveBrokenItem,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSavedRef = useRef<number>(0);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' }>({ time: 0, zone: 'center' });
  const hideTimerRef = useRef<number | null>(null);
  const userPausedRef = useRef<boolean>(false);

  const [season, setSeason] = useState(1);
  const [episodes, setEpisodes] = useState<MediaEpisode[]>(item.episodes ?? []);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [selectedEp, setSelectedEp] = useState<MediaEpisode | null>(null);
  const [episodesOpen, setEpisodesOpen] = useState(false);

  const [streamUrl, setStreamUrl] = useState('');
  const [castStreamUrl, setCastStreamUrl] = useState('');
  const [fallbackUrls, setFallbackUrls] = useState<string[]>([]);
  const [streamQuality, setStreamQuality] = useState('');
  const [subtitleUrl, setSubtitleUrl] = useState('');
  const [loadingStream, setLoadingStream] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [streamError, setStreamError] = useState('');

  // Playback HUD state
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [autoMutedNotice, setAutoMutedNotice] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.durationSeconds || 0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<null | { label: string; side: 'left' | 'center' | 'right' }>(null);

  // 5-second Download popup when playing starts
  const [showDownloadPopup, setShowDownloadPopup] = useState(false);
  const dlPopupShownRef = useRef(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState('');

  // Auto-Next 5-second episode countdown
  const [autoNextEp, setAutoNextEp] = useState<MediaEpisode | null>(null);
  const [autoNextSec, setAutoNextSec] = useState(5);

  const resumeAt = savedProgress && savedProgress.currentTime > 5 ? savedProgress.currentTime : 0;
  const totalSeasons = Math.max(1, item.totalSeasons || 1);

  const {
    isCasting,
    isAirplaying,
    castFeedback,
    triggerChromecast,
    triggerAirplay,
    stopCasting,
  } = useVideoCast(videoRef, {
    url: castStreamUrl || streamUrl,
    title: selectedEp ? `${item.title} · S${selectedEp.seasonNumber}E${selectedEp.number}` : item.title,
    subtitle: `${item.year} · ${item.language}`,
    poster: item.backdrop || item.poster,
    currentTime,
  });

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false);
      }
    }, 3500);
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  // Trigger 5-second download popup once video starts playing
  useEffect(() => {
    if (isPlaying && !dlPopupShownRef.current) {
      dlPopupShownRef.current = true;
      setShowDownloadPopup(true);
      const t = window.setTimeout(() => setShowDownloadPopup(false), 5000);
      return () => window.clearTimeout(t);
    }
  }, [isPlaying]);

  // Keyboard controls & Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      else if (e.key === ' ' && videoRef.current) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') skip(10);
      else if (e.key === 'ArrowLeft') skip(-10);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Track browser fullscreen state
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Load real episodes for series / K-drama (only when pass is active)
  useEffect(() => {
    if (item.kind !== 'series' || !hasActivePass) return;
    let active = true;
    setLoadingEpisodes(true);
    fetch(`/api/series/${encodeURIComponent(item.id)}/episodes?season=${season}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { episodes?: MediaEpisode[] } | null) => {
        if (!active) return;
        const list = data?.episodes ?? [];
        setEpisodes(list);
        if (list.length > 0) {
          setSelectedEp((prev) => (prev && prev.seasonNumber === season ? prev : list[0]));
        } else if (!overrideUrl) {
          setStreamError('Episodes for this season are temporarily unavailable. Tap Retry or contact Helpline 0740523878.');
        }
      })
      .catch(() => {
        if (active && !overrideUrl) {
          setStreamError('Could not load episodes right now. Tap Retry or contact Helpline 0740523878.');
        }
      })
      .finally(() => {
        if (active) setLoadingEpisodes(false);
      });
    return () => {
      active = false;
    };
  }, [hasActivePass, item.id, item.kind, season, overrideUrl]);

  const fetchPlaybackStream = useCallback(
    async (episode?: MediaEpisode | null) => {
      if (!hasActivePass) {
        setStreamUrl('');
        setCastStreamUrl('');
        setLoadingStream(false);
        return;
      }
      userPausedRef.current = false;
      setAutoMutedNotice(false);
      setLoadingStream(true);
      setStreamError('');
      setStreamUrl('');
      setCastStreamUrl('');
      setFallbackUrls([]);
      setAutoNextEp(null);
      dlPopupShownRef.current = false;
      setShowDownloadPopup(false);

      // Direct owner-configured backup stream or 18+ vault MP4/HLS link bypasses primary API block
      const directCandidate = episode?.videoUrl || overrideUrl || item.videoUrl;
      if (directCandidate && /^https?:\/\//i.test(directCandidate)) {
        setStreamUrl(directCandidate);
        setCastStreamUrl(directCandidate);
        setStreamQuality('HD Direct');
        setControlsVisible(true);
        setLoadingStream(false);
        return;
      }

      try {
        const qs = new URLSearchParams();
        if (item.title) qs.set('title', item.title);
        if (item.year) qs.set('year', String(item.year));
        if (episode) {
          qs.set('season', String(episode.seasonNumber));
          qs.set('episode', String(episode.number));
        }
        const url =
          item.kind === 'series' && episode
            ? `/api/play/episode/${encodeURIComponent(episode.id)}?${qs.toString()}`
            : `/api/play/movie/${encodeURIComponent(item.id)}?${qs.toString()}`;
        const res = await fetch(url);
        const data = (await res.json()) as {
          playbackUrl?: string;
          directUrl?: string;
          upstreamStatus?: number;
          upstreamError?: string;
          broken?: boolean;
          quality?: string;
          subtitleUrl?: string;
          error?: string;
        };

        if (data.broken || (data.upstreamStatus && data.upstreamStatus >= 400)) {
          if (item.kind === 'movie') {
            onRemoveBrokenItem?.(item.id);
          } else if (episode) {
            setEpisodes((prev) => prev.filter((e) => e.id !== episode.id));
          }
          setStreamError(
            episode
              ? `Episode ${episode.number} is currently unavailable on the stream server. Select another episode or tap Next Episode.`
              : data.error ||
                  data.upstreamError ||
                  'This movie is currently unavailable from the source and has been removed.'
          );
          return;
        }

        if (!res.ok || (!data.playbackUrl && !data.directUrl)) {
          setStreamError(data.error || 'Could not load playback stream right now.');
          return;
        }

        // Prefer direct CDN URL (supports Range & CORS without proxy size limits), then fall back to chunked /api/stream proxy
        const candidates = [data.directUrl, data.playbackUrl].filter(
          (u): u is string => Boolean(u && typeof u === 'string')
        );
        const unique = Array.from(new Set(candidates));
        setStreamUrl(unique[0] || '');
        setCastStreamUrl(data.directUrl || data.playbackUrl || '');
        setFallbackUrls(unique.slice(1));
        setStreamQuality(data.quality || 'HD');
        setSubtitleUrl(data.subtitleUrl || '');
        setControlsVisible(true);
      } catch {
        setStreamError('Network error while starting video playback.');
      } finally {
        setLoadingStream(false);
      }
    },
    [hasActivePass, item.id, item.kind, item.title, item.videoUrl, item.year, onRemoveBrokenItem, overrideUrl]
  );

  // Auto-Next countdown ticker
  useEffect(() => {
    if (!autoNextEp) return;
    if (autoNextSec <= 0) {
      const next = autoNextEp;
      setAutoNextEp(null);
      setSelectedEp(next);
      fetchPlaybackStream(next);
      return;
    }
    const timer = window.setTimeout(() => setAutoNextSec((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [autoNextEp, autoNextSec, fetchPlaybackStream]);

  // Start stream immediately when full-screen player opens (only if unlocked)
  useEffect(() => {
    if (!hasActivePass) {
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      setStreamUrl('');
      setCastStreamUrl('');
      setIsPlaying(false);
      return;
    }
    if (item.kind === 'movie' || overrideUrl) {
      fetchPlaybackStream();
    } else if (selectedEp) {
      fetchPlaybackStream(selectedEp);
    }
  }, [hasActivePass, item.id, item.kind, selectedEp?.id, overrideUrl]);

  // Try native fullscreen gently on mount for supported devices
  useEffect(() => {
    const el = stageRef.current;
    if (el && el.requestFullscreen && window.matchMedia('(max-width: 900px)').matches) {
      el.requestFullscreen().catch(() => {});
    }
  }, []);

  const flashFeedback = (label: string, side: 'left' | 'center' | 'right') => {
    setSeekFeedback({ label, side });
    window.setTimeout(() => setSeekFeedback(null), 650);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      userPausedRef.current = false;
      v.play().catch(() => {});
      flashFeedback('Play', 'center');
      scheduleHide();
    } else {
      userPausedRef.current = true;
      v.pause();
      flashFeedback('Paused', 'center');
      setControlsVisible(true);
    }
  };

  const skip = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    const next = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    v.currentTime = next;
    setCurrentTime(next);
    flashFeedback(delta > 0 ? `+${delta}s` : `${delta}s`, delta > 0 ? 'right' : 'left');
    revealControls();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
    if (!v.muted) setAutoMutedNotice(false);
    revealControls();
  };

  const cycleSpeed = () => {
    const rates = [1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
    revealControls();
  };

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
    revealControls();
  };

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const zone: 'left' | 'center' | 'right' = relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : 'center';
    const now = Date.now();

    if (now - lastTapRef.current.time < 280 && lastTapRef.current.zone === zone) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = { time: 0, zone };
      if (zone === 'left') skip(-10);
      else if (zone === 'right') skip(10);
      else togglePlay();
      return;
    }

    lastTapRef.current = { time: now, zone };
    tapTimerRef.current = window.setTimeout(() => {
      setControlsVisible((prev) => {
        if (!prev) scheduleHide();
        return !prev;
      });
    }, 260);
  };

  const attemptAutoPlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || !autoPlay || !hasActivePass || userPausedRef.current) return;
    const prefEnabled = typeof localStorage === 'undefined' || localStorage.getItem('ug_autoplay') !== '0';
    if (!prefEnabled || !v.paused) return;

    v.play()
      .then(() => {
        scheduleHide();
      })
      .catch(() => {
        // Browsers may block unmuted autoplay before direct media interaction:
        // start muted immediately so playback begins seamlessly and offer a 1-tap unmute pill.
        v.muted = true;
        setIsMuted(true);
        setAutoMutedNotice(true);
        v.play()
          .then(() => {
            scheduleHide();
          })
          .catch(() => {
            setControlsVisible(true);
          });
      });
  }, [autoPlay, hasActivePass, scheduleHide]);

  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
    if (resumeAt > 5 && (!selectedEp || selectedEp.number === 1) && resumeAt < (v.duration || 0) - 5) {
      v.currentTime = resumeAt;
      setCurrentTime(resumeAt);
    }
    attemptAutoPlay();
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!hasActivePass) {
      v.pause();
      setIsPlaying(false);
      setControlsVisible(true);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      return;
    }
    setCurrentTime(v.currentTime);
    if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
    const now = Date.now();
    if (now - lastSavedRef.current >= 5000 && v.duration > 0) {
      lastSavedRef.current = now;
      onSaveProgress(item, v.currentTime, v.duration);
    }
  };

  const handleVideoEnded = () => {
    setIsPlaying(false);
    setControlsVisible(true);
    if (item.kind === 'series' && selectedEp && episodes.length > 0) {
      const idx = episodes.findIndex((e) => e.id === selectedEp.id);
      if (idx >= 0 && idx + 1 < episodes.length) {
        setAutoNextSec(5);
        setAutoNextEp(episodes[idx + 1]);
      }
    }
  };

  const handleClose = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    const v = videoRef.current;
    if (v && v.currentTime > 2 && v.duration > 0) {
      onSaveProgress(item, v.currentTime, v.duration);
    }
    onClose();
  };

  const handleDownloadAction = async (ep?: MediaEpisode) => {
    if (!canDownload) {
      setToast('Pick a pass to unlock downloads.');
      onOpenPlans(false);
      return;
    }
    const targetId = ep ? ep.id : item.id;
    setDownloadingId(targetId);
    try {
      const apiUrl =
        ep || (item.kind === 'series' && selectedEp)
          ? `/api/play/episode/${encodeURIComponent(ep?.id || selectedEp!.id)}?kind=download`
          : `/api/play/movie/${encodeURIComponent(item.id)}?kind=download`;
      const res = await fetch(apiUrl);
      const data = (await res.json()) as { playbackUrl?: string; upstreamStatus?: number; upstreamError?: string };
      if (data.upstreamStatus && data.upstreamStatus >= 400) {
        setToast(data.upstreamError || 'Download temporarily unavailable from stream server.');
        return;
      }
      await onDownload(item, data.playbackUrl, ep);
      setDownloadedIds((prev) => ({ ...prev, [targetId]: true }));
      setToast('Saved to Downloads.');
      window.setTimeout(() => setToast(''), 3000);
    } catch {
      setToast('Could not start download right now.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      ref={stageRef}
      className="fixed inset-0 z-50 bg-black text-white flex flex-col select-none overflow-hidden"
    >
      {/* Main Full-Screen Interactive Video Surface */}
      <div
        className="relative flex-1 w-full h-full flex items-center justify-center bg-black overflow-hidden"
        onClick={handleStageTap}
      >
        {streamUrl ? (
          <video
            ref={videoRef}
            key={streamUrl}
            src={streamUrl}
            autoPlay
            playsInline
            preload="auto"
            {...({ 'x-webkit-airplay': 'allow' } as Record<string, string>)}
            onPlay={() => {
              setIsPlaying(true);
              setIsBuffering(false);
            }}
            onPlaying={() => setIsBuffering(false)}
            onCanPlay={() => {
              setIsBuffering(false);
              attemptAutoPlay();
            }}
            onWaiting={() => setIsBuffering(true)}
            onPause={() => {
              setIsPlaying(false);
              setIsBuffering(false);
              setControlsVisible(true);
            }}
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleVideoEnded}
            onError={() => {
              setIsBuffering(false);
              if (fallbackUrls.length > 0) {
                const [nextUrl, ...rest] = fallbackUrls;
                setFallbackUrls(rest);
                setStreamUrl(nextUrl);
                return;
              }
              setStreamError('Video stream could not be played. Tap Retry or contact Helpline 0740523878.');
            }}
            poster={item.backdrop || item.poster}
            className="w-full h-full object-contain bg-black"
          >
            {subtitleUrl && (
              <track kind="subtitles" src={subtitleUrl} srcLang="en" label="English" default />
            )}
          </video>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            {(item.backdrop || item.poster) && (
              <img
                src={item.backdrop || item.poster}
                alt={item.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-40"
              />
            )}
          </div>
        )}

        {/* Loading / Buffering Spinner */}
        {(loadingStream || isBuffering) && !streamError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 gap-3 pointer-events-none">
            <Loader2 className="w-10 h-10 animate-spin text-[#F5B324]" />
            <span className="text-sm font-medium text-neutral-200">
              {loadingStream ? 'Loading stream...' : 'Buffering...'}
            </span>
          </div>
        )}

        {/* Strict Pass Lock Overlay whenever !hasActivePass */}
        {!hasActivePass && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-md w-full rounded-2xl bg-[#141821] border border-[#F5B324]/40 p-6 text-center space-y-3.5 shadow-2xl">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#F5B324]/15 border border-[#F5B324]/45 flex items-center justify-center text-[#F5B324]">
                <Lock className="w-5 h-5" />
              </div>
              <h3 className="font-display text-xl font-bold text-white">
                {item.isAdult ? '18+ Pass Required' : 'Movies Locked'}
              </h3>
              <p className="text-xs text-neutral-300 leading-relaxed">
                Pick a pass starting at <strong className="text-[#F5B324]">UGX 1,000</strong> or enter an activation code to unlock <strong>{item.title}</strong> and all movies, series, and downloads.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenPlans(Boolean(item.isAdult))}
                  className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  PAY to Watch
                </button>
                <button
                  type="button"
                  onClick={onOpenRedeemCode}
                  className="px-5 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold cursor-pointer"
                >
                  Redeem Code
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 h-10 rounded-xl text-neutral-300 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Auto-Next Episode 5-Second Countdown Card */}
        {autoNextEp && hasActivePass && (
          <div
            className="absolute bottom-24 right-4 z-40 w-72 rounded-2xl bg-[#141821]/95 border border-[#F5B324]/50 p-4 shadow-2xl space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-[11px] font-bold text-[#F5B324]">
              <span>Up Next in {autoNextSec}s</span>
              <button
                type="button"
                onClick={() => setAutoNextEp(null)}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="text-sm font-semibold text-white truncate">
              E{autoNextEp.number} · {autoNextEp.title}
            </div>
            <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-[#F5B324] transition-all duration-1000"
                style={{ width: `${((5 - autoNextSec) / 5) * 100}%` }}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const next = autoNextEp;
                setAutoNextEp(null);
                setSelectedEp(next);
                fetchPlaybackStream(next);
              }}
              className="w-full h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
            >
              Play Next Now
            </button>
          </div>
        )}

        {/* Clean Stream Error Card */}
        {!loadingStream && streamError && hasActivePass && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-black/80 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-md w-full rounded-2xl bg-[#141821] border border-white/15 p-6 text-center space-y-3">
              <h3 className="font-display text-lg font-bold text-white">Stream Temporarily Unavailable</h3>
              <p className="text-xs text-neutral-300 leading-relaxed">{streamError}</p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                {item.kind === 'series' && episodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextEp =
                        episodes.find((e) => !selectedEp || e.id !== selectedEp.id) || episodes[0];
                      if (nextEp) {
                        setSelectedEp(nextEp);
                        fetchPlaybackStream(nextEp);
                      }
                    }}
                    className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Play Next Episode
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fetchPlaybackStream(selectedEp)}
                  className="px-5 h-10 rounded-xl bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
                >
                  Retry Play
                </button>
                <button
                  type="button"
                  onClick={onOpenHelpline}
                  className="px-4 h-10 rounded-xl border border-white/20 text-white text-xs font-semibold cursor-pointer"
                >
                  Helpline
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 h-10 rounded-xl text-neutral-300 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Double-tap visual ripple badge */}
        {seekFeedback && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 px-5 py-3 rounded-full bg-black/75 border border-white/20 text-white text-sm font-bold pointer-events-none ${
              seekFeedback.side === 'left'
                ? 'left-10'
                : seekFeedback.side === 'right'
                  ? 'right-10'
                  : 'left-1/2 -translate-x-1/2'
            }`}
          >
            {seekFeedback.label}
          </div>
        )}

        {/* 5-second Download Pop-Up shown when playback begins */}
        {showDownloadPopup && (
          <div
            className="absolute top-16 right-4 z-30 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#141821]/95 border border-[#F5B324]/50 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs">
              <div className="font-bold text-white">Save for offline?</div>
              <div className="text-[11px] text-neutral-300">{downloadsLabel}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowDownloadPopup(false);
                handleDownloadAction(selectedEp || undefined);
              }}
              className="px-3 h-8 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={() => setShowDownloadPopup(false)}
              aria-label="Dismiss download prompt"
              className="text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active TV Cast Banner */}
        {(isCasting || isAirplaying) && !streamError && (
          <div
            className="absolute top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2 rounded-full bg-[#141821]/95 border border-[#F5B324]/60 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Tv className="w-4 h-4 text-[#F5B324]" />
            <span className="text-xs font-semibold text-white">
              {isAirplaying ? 'Playing on AirPlay TV' : 'Casting to Smart TV'}
            </span>
            {isCasting && (
              <button
                type="button"
                onClick={stopCasting}
                className="px-2.5 h-6 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white cursor-pointer"
              >
                Stop
              </button>
            )}
          </div>
        )}

        {/* Tap to Unmute Pill when browser enforced muted autoplay */}
        {autoMutedNotice && isMuted && isPlaying && !streamError && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (videoRef.current) videoRef.current.muted = false;
              setIsMuted(false);
              setAutoMutedNotice(false);
            }}
            className="absolute top-16 left-4 z-30 inline-flex items-center gap-2 px-3.5 h-9 rounded-full bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold shadow-xl cursor-pointer"
          >
            <VolumeX className="w-4 h-4" />
            Tap to Unmute
          </button>
        )}

        {/* Action Toast / Cast Feedback */}
        {(toast || castFeedback) && (
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 max-w-[90vw] px-4 py-2 rounded-full bg-black/85 border border-white/15 text-xs font-medium text-amber-300 text-center">
            {castFeedback || toast}
          </div>
        )}

        {/* Single-Tap Overlay Controls */}
        <div
          className={`absolute inset-0 flex flex-col justify-between transition-opacity duration-200 pointer-events-none ${
            controlsVisible || !streamUrl ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Top Overlay Bar */}
          <div
            className="flex items-center justify-between gap-3 px-4 py-3.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent pointer-events-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close player"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <div className="min-w-0">
                <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                  {item.title}
                  {selectedEp ? ` · S${selectedEp.seasonNumber}E${selectedEp.number}` : ''}
                </h2>
                <p className="text-[11px] text-neutral-300 truncate">
                  {item.year} · {item.language}
                  {streamQuality ? ` · ${streamQuality}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              <button
                type="button"
                onClick={triggerChromecast}
                aria-label="Cast to Chromecast or Smart TV"
                title="Chromecast / Smart TV"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isCasting ? 'text-[#F5B324] bg-white/20' : 'text-white hover:bg-white/15'
                }`}
              >
                <Cast className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={triggerAirplay}
                aria-label="AirPlay to Apple TV or Smart TV"
                title="AirPlay"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  isAirplaying ? 'text-[#F5B324] bg-white/20' : 'text-white hover:bg-white/15'
                }`}
              >
                <Airplay className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => onToggleLike(item)}
                aria-label="Like"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                  isLiked ? 'text-[#E53946] bg-white/15' : 'text-white hover:bg-white/15'
                }`}
              >
                <Heart className={`w-4.5 h-4.5 ${isLiked ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(item)}
                aria-label="Favorite"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                  isFavorited ? 'text-[#F5B324] bg-white/15' : 'text-white hover:bg-white/15'
                }`}
              >
                <Bookmark className={`w-4.5 h-4.5 ${isFavorited ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onShare(item)}
                aria-label="Share"
                className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/15 cursor-pointer"
              >
                <Share2 className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDownloadAction(selectedEp || undefined)}
                aria-label="Download"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#F5B324] hover:bg-white/15 cursor-pointer"
              >
                {downloadingId === (selectedEp?.id || item.id) ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : downloadedIds[selectedEp?.id || item.id] ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Download className="w-4.5 h-4.5" />
                )}
              </button>
            </div>
          </div>

          {/* Center Transport: Back 10s · Play/Pause · Forward 10s */}
          {streamUrl && !streamError && (
            <div
              className="flex items-center justify-center gap-8 sm:gap-12 pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => skip(-10)}
                aria-label="Back 10 seconds"
                className="w-12 h-12 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 flex flex-col items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                <span className="text-[9px] font-bold leading-none">10</span>
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-16 h-16 rounded-full bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] flex items-center justify-center shadow-2xl cursor-pointer active:scale-95 transition-transform"
              >
                {isPlaying ? <Pause className="w-8 h-8 fill-current" /> : <Play className="w-8 h-8 fill-current ml-1" />}
              </button>

              <button
                type="button"
                onClick={() => skip(10)}
                aria-label="Forward 10 seconds"
                className="w-12 h-12 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 flex flex-col items-center justify-center cursor-pointer"
              >
                <RotateCw className="w-5 h-5" />
                <span className="text-[9px] font-bold leading-none">10</span>
              </button>
            </div>
          )}

          {/* Bottom Scrubber & Utility Bar */}
          <div
            className="px-4 pb-5 pt-8 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2.5 pointer-events-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Runtime Scrubber */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono-nums text-neutral-200 w-12 text-right">
                {fmt(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                value={Math.min(currentTime, duration)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (videoRef.current) videoRef.current.currentTime = val;
                  revealControls();
                }}
                className="flex-1 h-1.5 accent-[#F5B324] cursor-pointer"
              />
              <span className="text-[11px] font-mono-nums text-neutral-300 w-12">
                {fmt(duration)}
              </span>
            </div>

            {/* Bottom buttons */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={cycleSpeed}
                  className="px-2.5 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono-nums font-semibold cursor-pointer"
                >
                  {playbackRate}x
                </button>
                <span className="hidden sm:inline text-[11px] text-neutral-400">
                  Double-tap sides ±10s · Center pause
                </span>
              </div>

              <div className="flex items-center gap-2">
                {item.kind === 'series' && (
                  <button
                    type="button"
                    onClick={() => setEpisodesOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
                  >
                    <ListVideo className="w-4 h-4" />
                    Episodes
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label="Toggle fullscreen"
                  className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Episodes Slide-Up Drawer with Download on every episode */}
      {episodesOpen && item.kind === 'series' && (
        <div
          className="fixed inset-0 z-[55] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={() => setEpisodesOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#13161E] border border-white/10 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
                <h3 className="font-display text-base font-bold text-white shrink-0">Episodes</h3>
                {totalSeasons > 1 &&
                  Array.from({ length: totalSeasons }, (_, i) => i + 1).map((sNum) => (
                    <button
                      key={sNum}
                      type="button"
                      onClick={() => setSeason(sNum)}
                      className={`px-3 h-7 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                        season === sNum ? 'bg-[#F5B324] text-[#0B0D11]' : 'bg-white/10 text-neutral-300'
                      }`}
                    >
                      S{sNum}
                    </button>
                  ))}
              </div>
              <button
                type="button"
                onClick={() => setEpisodesOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-neutral-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loadingEpisodes ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading season {season}...
                </div>
              ) : (
                episodes.map((ep) => (
                  <div
                    key={ep.id}
                    className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                      selectedEp?.id === ep.id
                        ? 'border-[#F5B324] bg-amber-500/10'
                        : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEp(ep);
                        setEpisodesOpen(false);
                        fetchPlaybackStream(ep);
                      }}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="text-sm font-semibold text-white truncate">
                        {ep.number}. {ep.title}
                      </div>
                      <div className="text-[11px] text-neutral-400">{ep.duration}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadAction(ep)}
                      aria-label={`Download episode ${ep.number}`}
                      className="px-3 h-9 rounded-lg bg-white/10 hover:bg-[#F5B324] hover:text-[#0B0D11] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                    >
                      {downloadingId === ep.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : downloadedIds[ep.id] ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      DL
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
