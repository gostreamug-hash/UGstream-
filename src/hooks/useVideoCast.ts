import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

interface RemotePlaybackLike {
  state?: 'connecting' | 'connected' | 'disconnected';
  watchAvailability?: (cb: (available: boolean) => void) => Promise<number>;
  cancelWatchAvailability?: (id?: number) => Promise<void>;
  prompt: () => Promise<void>;
}

type WebKitVideoElement = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
  remote?: RemotePlaybackLike;
};

interface CastMediaInfo {
  contentId: string;
  contentType: string;
  streamType: string;
  metadata?: unknown;
}

interface CastLoadRequest {
  mediaInfo: CastMediaInfo;
  autoplay: boolean;
  currentTime: number;
}

interface CastSessionLike {
  getSessionState?: () => string;
  getMediaSession?: () => {
    getEstimatedTime?: () => number;
    stop?: (req: unknown, ok?: () => void, err?: (e: unknown) => void) => void;
  } | null;
  loadMedia: (req: CastLoadRequest) => Promise<void>;
  endSession?: (stopCasting: boolean) => void;
}

interface CastContextLike {
  setOptions: (opts: { receiverApplicationId: string; autoJoinPolicy: string }) => void;
  addEventListener: (type: string, cb: (event: { sessionState?: string }) => void) => void;
  removeEventListener: (type: string, cb: (event: { sessionState?: string }) => void) => void;
  getCurrentSession: () => CastSessionLike | null;
  requestSession: () => Promise<void>;
}

declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
    cast?: {
      framework?: {
        CastContext?: { getInstance: () => CastContextLike };
        CastContextEventType?: { SESSION_STATE_CHANGED: string };
        SessionState?: {
          SESSION_STARTED: string;
          SESSION_RESUMED: string;
          SESSION_ENDED: string;
        };
      };
    };
    chrome?: {
      cast?: {
        AutoJoinPolicy?: { ORIGIN_SCOPED: string };
        media?: {
          DEFAULT_MEDIA_RECEIVER_APP_ID?: string;
          MediaInfo: new (contentId: string, contentType: string) => CastMediaInfo;
          GenericMediaMetadata: new () => {
            title?: string;
            subtitle?: string;
            images?: Array<{ url: string }>;
          };
          LoadRequest: new (mediaInfo: CastMediaInfo) => CastLoadRequest;
          StreamType?: { BUFFERED: string };
        };
      };
    };
  }
}

export interface CastMediaPayload {
  url: string;
  title: string;
  subtitle?: string;
  poster?: string;
  currentTime?: number;
}

export function useVideoCast(
  videoRef: RefObject<HTMLVideoElement | null>,
  media: CastMediaPayload
) {
  const [castFrameworkReady, setCastFrameworkReady] = useState(false);
  const [isCasting, setIsCasting] = useState(false);
  const [airplayAvailable, setAirplayAvailable] = useState(false);
  const [isAirplaying, setIsAirplaying] = useState(false);
  const [remoteAvailable, setRemoteAvailable] = useState(false);
  const [castFeedback, setCastFeedback] = useState('');
  const feedbackTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setCastFeedback(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setCastFeedback(''), 3500);
  }, []);

  const toAbsoluteUrl = useCallback((rawUrl: string): string => {
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    if (typeof window !== 'undefined') {
      return new URL(rawUrl, window.location.origin).toString();
    }
    return rawUrl;
  }, []);

  const loadMediaToCastSession = useCallback(
    async (session: CastSessionLike, payload: CastMediaPayload) => {
      const chromeCast = window.chrome?.cast;
      const absUrl = toAbsoluteUrl(payload.url);
      if (!chromeCast?.media || !absUrl) return false;
      const isHls = /\.m3u8(\?|$)/i.test(absUrl);
      const contentType = isHls ? 'application/x-mpegURL' : 'video/mp4';
      const mediaInfo = new chromeCast.media.MediaInfo(absUrl, contentType);
      if (chromeCast.media.StreamType?.BUFFERED) {
        mediaInfo.streamType = chromeCast.media.StreamType.BUFFERED;
      }
      const meta = new chromeCast.media.GenericMediaMetadata();
      meta.title = payload.title;
      if (payload.subtitle) meta.subtitle = payload.subtitle;
      if (payload.poster && /^https?:\/\//i.test(payload.poster)) {
        meta.images = [{ url: payload.poster }];
      }
      mediaInfo.metadata = meta;

      const request = new chromeCast.media.LoadRequest(mediaInfo);
      request.autoplay = true;
      request.currentTime = Math.max(0, Math.floor(payload.currentTime || 0));
      await session.loadMedia(request);
      videoRef.current?.pause();
      setIsCasting(true);
      notify(`Casting "${payload.title}" to TV`);
      return true;
    },
    [notify, toAbsoluteUrl, videoRef]
  );

  // Initialize Google Cast Web Sender Framework
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const initCast = () => {
      const fw = window.cast?.framework;
      const cc = window.chrome?.cast;
      if (!fw?.CastContext || !cc) return false;
      try {
        const ctx = fw.CastContext.getInstance();
        ctx.setOptions({
          receiverApplicationId: cc.media?.DEFAULT_MEDIA_RECEIVER_APP_ID || 'CC1AD845',
          autoJoinPolicy: cc.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
        });
        setCastFrameworkReady(true);

        const existing = ctx.getCurrentSession();
        if (existing) setIsCasting(true);

        const eventType = fw.CastContextEventType?.SESSION_STATE_CHANGED;
        if (eventType) {
          const onSessionChange = (ev: { sessionState?: string }) => {
            const st = ev.sessionState;
            if (
              st === fw.SessionState?.SESSION_STARTED ||
              st === fw.SessionState?.SESSION_RESUMED
            ) {
              setIsCasting(true);
            } else if (st === fw.SessionState?.SESSION_ENDED) {
              setIsCasting(false);
            }
          };
          ctx.addEventListener(eventType, onSessionChange);
        }
        return true;
      } catch {
        return false;
      }
    };

    if (!initCast()) {
      const prevHandler = window.__onGCastApiAvailable;
      window.__onGCastApiAvailable = (available: boolean) => {
        prevHandler?.(available);
        if (available) initCast();
      };
    }
  }, []);

  // Watch AirPlay & W3C Remote Playback availability on the <video> element
  useEffect(() => {
    const v = videoRef.current as WebKitVideoElement | null;
    if (!v) return;

    const onAirplayAvail = (e: Event) => {
      const avail = (e as Event & { availability?: string }).availability === 'available';
      setAirplayAvailable(avail);
    };
    const onWirelessChange = () => {
      setIsAirplaying(Boolean(v.webkitCurrentPlaybackTargetIsWireless));
    };

    v.addEventListener('webkitplaybacktargetavailabilitychanged', onAirplayAvail);
    v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChange);

    let watchId: number | undefined;
    if (v.remote?.watchAvailability) {
      v.remote
        .watchAvailability((avail) => setRemoteAvailable(avail))
        .then((id) => {
          watchId = id;
        })
        .catch(() => {
          // Many browsers allow prompt() even if background availability watching is unsupported
          setRemoteAvailable(true);
        });
    }

    return () => {
      v.removeEventListener('webkitplaybacktargetavailabilitychanged', onAirplayAvail);
      v.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChange);
      if (watchId !== undefined && v.remote?.cancelWatchAvailability) {
        v.remote.cancelWatchAvailability(watchId).catch(() => {});
      }
    };
  }, [media.url, videoRef]);

  // Trigger Chromecast or universal Smart TV Remote Playback
  const triggerChromecast = useCallback(async () => {
    if (!media.url) {
      notify('Start playback first to cast to a TV.');
      return;
    }

    const fw = window.cast?.framework;
    if (castFrameworkReady && fw?.CastContext) {
      try {
        const ctx = fw.CastContext.getInstance();
        let session = ctx.getCurrentSession();
        if (!session) {
          await ctx.requestSession();
          session = ctx.getCurrentSession();
        }
        if (session) {
          await loadMediaToCastSession(session, {
            ...media,
            currentTime: videoRef.current?.currentTime || media.currentTime || 0,
          });
          return;
        }
      } catch (err) {
        const code = typeof err === 'string' ? err : (err as { code?: string })?.code || '';
        if (code === 'cancel') return;
        // Fall through to universal Remote Playback API for Edge / Android / Smart TVs
      }
    }

    const v = videoRef.current as WebKitVideoElement | null;
    if (v?.remote?.prompt) {
      try {
        await v.remote.prompt();
        notify('Select your Chromecast or Smart TV to cast.');
        return;
      } catch (err) {
        const name = (err as { name?: string })?.name || '';
        if (name === 'AbortError') return;
      }
    }

    if (v?.webkitShowPlaybackTargetPicker) {
      try {
        v.webkitShowPlaybackTargetPicker();
        return;
      } catch {
        // Ignore
      }
    }

    notify('Use Chrome or Edge menu → Cast to send this movie to your TV on the same Wi-Fi.');
  }, [castFrameworkReady, loadMediaToCastSession, media, notify, videoRef]);

  // Trigger Apple AirPlay (or universal wireless TV fallback on non-Apple browsers)
  const triggerAirplay = useCallback(async () => {
    if (!media.url) {
      notify('Start playback first to send via AirPlay.');
      return;
    }

    const v = videoRef.current as WebKitVideoElement | null;
    if (v?.webkitShowPlaybackTargetPicker) {
      try {
        v.webkitShowPlaybackTargetPicker();
        return;
      } catch {
        // Ignore and try fallback
      }
    }

    if (v?.remote?.prompt) {
      try {
        await v.remote.prompt();
        notify('Choose your Smart TV or wireless display.');
        return;
      } catch (err) {
        const name = (err as { name?: string })?.name || '';
        if (name === 'AbortError') return;
      }
    }

    if (castFrameworkReady) {
      await triggerChromecast();
      return;
    }

    notify('AirPlay works in Safari on iPhone, iPad, or Mac. Tap Chromecast on Android/Chrome.');
  }, [castFrameworkReady, media.url, notify, triggerChromecast, videoRef]);

  const stopCasting = useCallback(() => {
    try {
      const ctx = window.cast?.framework?.CastContext?.getInstance();
      const session = ctx?.getCurrentSession();
      session?.endSession?.(true);
    } catch {
      // Ignore
    }
    setIsCasting(false);
    notify('Disconnected from TV');
  }, [notify]);

  return {
    castFrameworkReady,
    isCasting,
    airplayAvailable,
    isAirplaying,
    remoteAvailable,
    castFeedback,
    triggerChromecast,
    triggerAirplay,
    stopCasting,
  };
}
