import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import http from 'http';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Live Mugo Play API config (always read strictly from environment / .env)
const CATALOG_API_URL = (process.env.MUGOSTUDIO_API_URL || 'https://eyjrgclmmvvmuuelocjo.supabase.co/functions/v1/api').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
const CATALOG_API_KEY = (process.env.MUGOSTUDIO_API_KEY || '').trim().replace(/^["']|["']$/g, '');

// Optional second movie/stream API fallback (server-side only, never exposed to client)
const FALLBACK_API_URL = (process.env.FALLBACK_MOVIE_API_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
const FALLBACK_API_KEY = (process.env.FALLBACK_MOVIE_API_KEY || '').trim().replace(/^["']|["']$/g, '');

// Hidden payment gateway config (never exposed to browser UI)
function cleanEnv(val: string | undefined): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

const RAW_PAYMENT_URL = cleanEnv(process.env.OBPAY_API_URL).replace(/\/+$/, '');
// Support base URL entered as domain root (https://obpay.online) or full /api/public/v1 path
const PAYMENT_API_URL = RAW_PAYMENT_URL
  ? RAW_PAYMENT_URL.includes('/api/public/v1')
    ? RAW_PAYMENT_URL
    : RAW_PAYMENT_URL.includes('/v1')
      ? RAW_PAYMENT_URL
      : `${RAW_PAYMENT_URL}/api/public/v1`
  : '';
const PAYMENT_API_KEY = cleanEnv(process.env.OBPAY_API_KEY);
const PAYMENT_API_SECRET =
  cleanEnv(process.env.OBPAY_API_SECRET) ||
  cleanEnv(process.env.OBPAY_SECRET_KEY) ||
  'pk_live_PcsJRi7zEweYV9SSbEKyHiij';
// Always use the secret key (sk_...) — never send a public key (pk_...) in auth headers
const PAYMENT_AUTH_KEY =
  PAYMENT_API_SECRET ||
  (PAYMENT_API_KEY && !PAYMENT_API_KEY.startsWith('pk_') ? PAYMENT_API_KEY : '');
const PAYMENT_MERCHANT_ID = cleanEnv(process.env.OBPAY_MERCHANT_ID);
const PAYMENT_WEBHOOK_SECRET = cleanEnv(process.env.OBPAY_WEBHOOK_SECRET);
const APP_URL = cleanEnv(process.env.APP_URL).replace(/\/+$/, '');

// Normalize legacy/mistyped initiate & status paths to the live API routes
function normalizeGatewayPath(raw: string | undefined, fallback: string, legacyAliases: string[], mapped: string): string {
  const cleaned = cleanEnv(raw)
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?api\/public\/v1/i, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const withSlash = `/${cleaned || fallback.replace(/^\/+/, '')}`;
  return legacyAliases.includes(withSlash.toLowerCase()) ? mapped : withSlash;
}

const PAYMENT_INITIATE_PATH = normalizeGatewayPath(
  process.env.OBPAY_INITIATE_PATH,
  '/collect',
  ['/payments', '/payments/initiate', '/payment', '/collect/initiate'],
  '/collect'
);
const PAYMENT_STATUS_PATH = normalizeGatewayPath(
  process.env.OBPAY_STATUS_PATH,
  '/transactions',
  ['/payments/status', '/payments', '/status'],
  '/transactions'
);
const ADMIN_EMAILS = Array.from(
  new Set(
    [
      cleanEnv(process.env.ADMIN_EMAIL).toLowerCase(),
      'gostreamug@gmail.com',
      'lovins256@gmail.com',
    ].filter(Boolean)
  )
);
const STREAM_DEVICE_ID = process.env.MUGOSTUDIO_DEVICE_ID || crypto.createHash('sha256').update('ugstream-web-player').digest('hex').slice(0, 32);

// Opaque server-side stream registry (prevents SSRF and hides upstream signed URLs)
const streamRegistry = new Map<string, { url: string; expiresAt: number; filename: string }>();

function registerStream(url: string, filename: string, ttlSeconds = 3600): string {
  const now = Date.now();
  for (const [k, v] of streamRegistry.entries()) {
    if (v.expiresAt < now) streamRegistry.delete(k);
  }
  const token = crypto.randomBytes(18).toString('base64url');
  streamRegistry.set(token, {
    url,
    expiresAt: now + ttlSeconds * 1000,
    filename: filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'ugstream.mp4',
  });
  return token;
}

const PLAN_PRICES_UGX: Record<string, { label: string; amountUgx: number; durationHours: number; downloadLimit: number | null; isAdult?: boolean }> = {
  pass_2h: { label: '2 Hours Express', amountUgx: 1000, durationHours: 2, downloadLimit: 4 },
  pass_1d: { label: '1 Full Day', amountUgx: 2000, durationHours: 24, downloadLimit: 15 },
  pass_1w: { label: '1 Week Unlimited', amountUgx: 5000, durationHours: 24 * 7, downloadLimit: null },
  pass_2w: { label: '2 Weeks Unlimited', amountUgx: 9000, durationHours: 24 * 14, downloadLimit: null },
  pass_1m: { label: '1 Month Unlimited', amountUgx: 18000, durationHours: 24 * 30, downloadLimit: null },
  pass_3m: { label: '3 Months VIP', amountUgx: 52000, durationHours: 24 * 90, downloadLimit: null },
  pass_adult_1m: { label: '18+ Adult Monthly', amountUgx: 30000, durationHours: 24 * 30, downloadLimit: null, isAdult: true },
};

interface NormalizedMediaItem {
  id: string;
  title: string;
  kind: 'movie' | 'series';
  category: 'movies' | 'series' | 'k-drama' | 'adult';
  isNewRelease: boolean;
  isHot: boolean;
  year: number;
  rating: number;
  duration: string;
  durationSeconds: number;
  totalSeasons?: number;
  vj?: string;
  country?: string;
  language: string;
  genres: string[];
  description: string;
  poster: string;
  backdrop: string;
  videoUrl: string;
  isAdult?: boolean;
  source: 'live';
}

function safeHttpUrl(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function isKoreanItem(raw: Record<string, unknown>): boolean {
  const country = String(raw.country ?? '').toLowerCase();
  const genres = Array.isArray(raw.genres) ? raw.genres.map((g) => String(g).toLowerCase()) : [];
  return (
    raw.is_korean_extra === true ||
    country.includes('korea') ||
    genres.some((g) => g.includes('kdrama') || g.includes('k-drama') || g.includes('korea'))
  );
}

function normalizeMugoItem(raw: Record<string, unknown>, kind: 'movie' | 'series', opts?: { isHot?: boolean; isNew?: boolean }): NormalizedMediaItem {
  const id = String(raw.id ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Untitled';
  const poster = safeHttpUrl(raw.poster_url ?? raw.thumbnail_url);
  const backdrop = safeHttpUrl(raw.banner_url) || poster;
  const genres = Array.isArray(raw.genres)
    ? raw.genres.map((g) => String(g)).filter(Boolean).slice(0, 5)
    : [];
  const ratingNum = Number(raw.rating ?? 0);
  const yearNum = Number(raw.release_year ?? 2026);
  const durationMins = Number(raw.duration_minutes ?? 0);
  const vjOrLang = typeof raw.language === 'string' && raw.language.trim() ? raw.language.trim() : undefined;
  const isVj = vjOrLang ? /\bvj\b/i.test(vjOrLang) : false;
  const korean = kind === 'series' && isKoreanItem(raw);
  const totalSeasons = kind === 'series' ? Number(raw.total_seasons ?? 1) : undefined;

  const duration =
    kind === 'series'
      ? `${totalSeasons && totalSeasons > 0 ? totalSeasons : 1} Season${totalSeasons && totalSeasons > 1 ? 's' : ''}`
      : durationMins > 0
        ? durationMins >= 60
          ? `${Math.floor(durationMins / 60)}h ${durationMins % 60}m`
          : `${durationMins}m`
        : 'HD Feature';

  return {
    id,
    title,
    kind,
    category: korean ? 'k-drama' : kind === 'series' ? 'series' : 'movies',
    isNewRelease: Boolean(opts?.isNew ?? raw.trending ?? yearNum >= 2025),
    isHot: Boolean(opts?.isHot ?? raw.featured ?? raw.trending),
    year: Number.isFinite(yearNum) && yearNum > 1900 ? yearNum : 2026,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Math.min(10, Number(ratingNum.toFixed(1))) : 7.0,
    duration,
    durationSeconds: durationMins > 0 ? durationMins * 60 : 5400,
    totalSeasons,
    vj: isVj ? vjOrLang : undefined,
    country: typeof raw.country === 'string' && raw.country.trim() ? raw.country.trim() : undefined,
    language: vjOrLang || (korean ? 'Korean / Sub' : 'English'),
    genres: genres.length > 0 ? genres : [korean ? 'K-Drama' : kind === 'series' ? 'Series' : 'Movie'],
    description: typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : 'Stream in HD on UGstream.',
    poster,
    backdrop,
    videoUrl: '', // Fetched securely on-demand via /api/play/movie/:id or /api/play/episode/:id
    source: 'live',
  };
}

function dedupeById(items: NormalizedMediaItem[]): NormalizedMediaItem[] {
  const seen = new Set<string>();
  const out: NormalizedMediaItem[] = [];
  for (const item of items) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

class UpstreamApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function mugoFetch<T = Record<string, unknown>>(
  apiPath: string,
  extraHeaders?: Record<string, string>,
  opts?: { timeoutMs?: number; retries?: number }
): Promise<T> {
  if (!CATALOG_API_KEY) {
    throw new UpstreamApiError(401, 'MUGOSTUDIO_API_KEY is not configured.');
  }
  const timeoutMs = opts?.timeoutMs ?? 20000;
  const maxAttempts = 1 + (opts?.retries ?? 1);

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${CATALOG_API_URL}${apiPath}`, {
        headers: {
          'x-api-key': CATALOG_API_KEY,
          Accept: 'application/json',
          ...extraHeaders,
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 401) {
          throw new UpstreamApiError(
            401,
            'Movie API key was rejected (401 Invalid key). Please generate a fresh key and update MUGOSTUDIO_API_KEY in Settings → Secrets.'
          );
        }
        throw new UpstreamApiError(res.status, `Catalog API responded with ${res.status}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      const isNonRetryable = err instanceof UpstreamApiError && err.status >= 400 && err.status < 500;
      if (isNonRetryable || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * attempt));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastErr;
}

interface HomeCatalogPayload {
  source: 'live';
  hot: NormalizedMediaItem[];
  newReleases: NormalizedMediaItem[];
  movies: NormalizedMediaItem[];
  series: NormalizedMediaItem[];
  kDrama: NormalizedMediaItem[];
  totals: { movies: number; series: number };
}

let homeCatalogCache: {
  data: HomeCatalogPayload;
  fetchedAt: number;
} | null = null;
let inFlightHomeCatalog: Promise<HomeCatalogPayload> | null = null;
const HOME_CACHE_TTL_MS = 1000 * 60 * 3; // 3 minutes for fresh real-time releases
const MOVIE_HEALTH_OK_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours
const MOVIE_HEALTH_BAD_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const movieStreamHealth = new Map<string, { ok: boolean; status: number; checkedAt: number }>();
const activeProbePromises = new Map<string, Promise<boolean>>();

function isKnownBrokenMovie(id: string): boolean {
  const entry = movieStreamHealth.get(id);
  if (!entry) return false;
  if (entry.ok) return false;
  if (Date.now() - entry.checkedAt > MOVIE_HEALTH_BAD_TTL_MS) {
    movieStreamHealth.delete(id);
    return false;
  }
  return true;
}

function isFreshCheckedMovie(id: string): boolean {
  const entry = movieStreamHealth.get(id);
  if (!entry) return false;
  const ttl = entry.ok ? MOVIE_HEALTH_OK_TTL_MS : MOVIE_HEALTH_BAD_TTL_MS;
  return Date.now() - entry.checkedAt < ttl;
}

function pruneBrokenFromCatalogCache() {
  if (!homeCatalogCache) return;
  const keepItem = (m: NormalizedMediaItem) => !(m.kind === 'movie' && isKnownBrokenMovie(m.id));
  const nextHot = homeCatalogCache.data.hot.filter(keepItem);
  const nextNew = homeCatalogCache.data.newReleases.filter(keepItem);
  const nextMovies = homeCatalogCache.data.movies.filter(keepItem);
  const removedCount = homeCatalogCache.data.movies.length - nextMovies.length;
  homeCatalogCache.data = {
    ...homeCatalogCache.data,
    hot: nextHot,
    newReleases: nextNew,
    movies: nextMovies,
    totals: {
      ...homeCatalogCache.data.totals,
      movies: Math.max(nextMovies.length, homeCatalogCache.data.totals.movies - Math.max(0, removedCount)),
    },
  };
}

const episodeStreamHealth = new Map<string, { ok: boolean; status: number; checkedAt: number }>();

function isKnownBrokenEpisode(id: string): boolean {
  const entry = episodeStreamHealth.get(id);
  if (!entry || entry.ok) return false;
  if (Date.now() - entry.checkedAt > MOVIE_HEALTH_BAD_TTL_MS) {
    episodeStreamHealth.delete(id);
    return false;
  }
  return true;
}

function markEpisodeHealth(id: string, ok: boolean, status: number) {
  if (!id) return;
  episodeStreamHealth.set(id, { ok, status, checkedAt: Date.now() });
}

function markMovieHealth(id: string, ok: boolean, status: number) {
  if (!id) return;
  movieStreamHealth.set(id, { ok, status, checkedAt: Date.now() });
  if (!ok) {
    pruneBrokenFromCatalogCache();
  }
}

async function probeMovieHealth(item: Pick<NormalizedMediaItem, 'id' | 'title' | 'year'>): Promise<boolean> {
  if (!item.id || !CATALOG_API_KEY) return true;
  const cached = movieStreamHealth.get(item.id);
  if (cached && isFreshCheckedMovie(item.id)) return cached.ok;
  const existing = activeProbePromises.get(item.id);
  if (existing) return existing;

  const p = (async () => {
    try {
      const deviceHeaders = {
        'x-device-id': STREAM_DEVICE_ID,
        'x-device-name': 'UGstream-Web',
        'x-device-type': 'web',
      };
      const params = new URLSearchParams({
        device_id: STREAM_DEVICE_ID,
        did: STREAM_DEVICE_ID,
      });
      const data = await mugoFetch<{
        playback_url?: string;
        stream_url?: string;
        video_url?: string;
      }>(`/v1/movies/${encodeURIComponent(item.id)}/play?${params.toString()}`, deviceHeaders);

      let rawUrl = safeHttpUrl(data.playback_url || data.stream_url || data.video_url);
      if (!rawUrl) {
        const detail = await mugoFetch<Record<string, unknown>>(
          `/v1/movies/${encodeURIComponent(item.id)}`,
          deviceHeaders
        ).catch(() => ({} as Record<string, unknown>));
        rawUrl = safeHttpUrl(
          detail.playback_url ?? detail.stream_url ?? detail.video_url ?? detail.media_url ?? detail.file_url
        );
      }

      if (rawUrl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const probe = await fetch(rawUrl, {
            headers: {
              Range: 'bytes=0-1',
              ...deviceHeaders,
              'x-api-key': CATALOG_API_KEY,
            },
            signal: controller.signal,
          });
          await probe.body?.cancel().catch(() => {});
          if (probe.ok || probe.status === 206) {
            markMovieHealth(item.id, true, probe.status);
            return true;
          }
          const fb = await tryFallbackStream({
            id: item.id,
            title: item.title,
            year: item.year ? String(item.year) : '',
            kind: 'movie',
          });
          if (fb) {
            markMovieHealth(item.id, true, 200);
            return true;
          }
          markMovieHealth(item.id, false, probe.status);
          return false;
        } finally {
          clearTimeout(timer);
        }
      }

      const fb = await tryFallbackStream({
        id: item.id,
        title: item.title,
        year: item.year ? String(item.year) : '',
        kind: 'movie',
      });
      if (fb) {
        markMovieHealth(item.id, true, 200);
        return true;
      }
      markMovieHealth(item.id, false, 404);
      return false;
    } catch (err) {
      if (err instanceof UpstreamApiError && err.status >= 400 && err.status < 500) {
        markMovieHealth(item.id, false, err.status);
        return false;
      }
      if (err instanceof UpstreamApiError && err.status >= 500) {
        markMovieHealth(item.id, false, err.status);
        return false;
      }
      return true;
    } finally {
      activeProbePromises.delete(item.id);
    }
  })();

  activeProbePromises.set(item.id, p);
  return p;
}

async function sweepMoviesHealth(items: NormalizedMediaItem[], concurrency = 10): Promise<void> {
  const queue = dedupeById(items.filter((m) => m.kind === 'movie' && !isFreshCheckedMovie(m.id)));
  if (queue.length === 0) return;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) await probeMovieHealth(next);
      }
    })
  );
  pruneBrokenFromCatalogCache();
}

// Health endpoint (safe, no secrets or hidden gateway names)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    version: '1.0.0',
    catalogLiveConfigured: Boolean(CATALOG_API_KEY),
    fallbackCatalogConfigured: Boolean(FALLBACK_API_URL),
    paymentGatewayConfigured: Boolean(PAYMENT_API_URL && PAYMENT_AUTH_KEY),
    adminEmailConfigured: ADMIN_EMAILS.length > 0,
  });
});

// Clear server-side catalog & stream link caches
app.post('/api/cache/clear', (_req: Request, res: Response) => {
  homeCatalogCache = null;
  streamRegistry.clear();
  movieStreamHealth.clear();
  episodeStreamHealth.clear();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, clearedAt: Date.now() });
});

// Real-time home & category catalog from Mugo Play API
app.get('/api/catalog', async (req: Request, res: Response) => {
  if (!CATALOG_API_KEY) {
    res.status(503).json({
      source: 'unconfigured',
      error: 'Live movie catalog key is not configured in server environment.',
      hot: [],
      newReleases: [],
      movies: [],
      series: [],
      kDrama: [],
      totals: { movies: 0, series: 0 },
    });
    return;
  }

  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const page = Math.max(1, Math.min(200, Number(req.query.page) || 1));

  try {
    // Paginated Movies fetch (filters out known 502/broken movies and sweeps page in background)
    if (category === 'movies' && page > 1) {
      const mov = await mugoFetch<{ total?: number; results?: Record<string, unknown>[] }>(
        `/v1/movies?page=${page}&limit=30`
      );
      const rawItems = (mov.results ?? []).map((r) => normalizeMugoItem(r, 'movie'));
      void sweepMoviesHealth(rawItems);
      const healthyItems = rawItems.filter((m) => !isKnownBrokenMovie(m.id));
      res.json({
        source: 'live',
        page,
        total: Number(mov.total ?? 0),
        items: healthyItems,
      });
      return;
    }

    // Paginated Series / K-Drama fetch
    if ((category === 'series' || category === 'k-drama') && page > 1) {
      const ser = await mugoFetch<{ total?: number; results?: Record<string, unknown>[] }>(
        `/v1/series?page=${page}&limit=50`
      );
      const all = (ser.results ?? []).map((r) => normalizeMugoItem(r, 'series'));
      res.json({
        source: 'live',
        page,
        total: Number(ser.total ?? 0),
        items: category === 'k-drama' ? all.filter((x) => x.category === 'k-drama') : all.filter((x) => x.category === 'series'),
      });
      return;
    }

    // Serve fresh home cache when available (always stripped of any detected 502 movies)
    if (homeCatalogCache && Date.now() - homeCatalogCache.fetchedAt < HOME_CACHE_TTL_MS) {
      pruneBrokenFromCatalogCache();
      res.json(homeCatalogCache.data);
      return;
    }

    if (!inFlightHomeCatalog) {
      inFlightHomeCatalog = (async () => {
        const [browse, moviesPage, seriesPage] = await Promise.all([
          mugoFetch<{ rows?: { title?: string; items?: Record<string, unknown>[] }[] }>('/v1/browse'),
          mugoFetch<{ total?: number; results?: Record<string, unknown>[] }>('/v1/movies?page=1&limit=30'),
          mugoFetch<{ total?: number; results?: Record<string, unknown>[] }>('/v1/series?page=1&limit=50'),
        ]);

        const rows = browse.rows ?? [];
        const trendingRow = rows.find((r) => /trending movies/i.test(r.title || ''))?.items ?? [];
        const newMoviesRow = rows.find((r) => /new movies/i.test(r.title || ''))?.items ?? [];
        const newSeriesRow = rows.find((r) => /new series/i.test(r.title || ''))?.items ?? [];
        const topRatedRow = rows.find((r) => /top rated/i.test(r.title || ''))?.items ?? [];

        const normalizedTrending = trendingRow.map((r) => normalizeMugoItem(r, 'movie', { isHot: true, isNew: true }));
        const normalizedNewMovies = newMoviesRow.map((r) => normalizeMugoItem(r, 'movie', { isNew: true }));
        const normalizedTopRated = topRatedRow.map((r) => normalizeMugoItem(r, 'movie', { isHot: true }));
        const normalizedNewSeries = newSeriesRow.map((r) => normalizeMugoItem(r, 'series', { isNew: true }));

        const allMoviesRaw = dedupeById([
          ...((moviesPage.results ?? []).map((r) => normalizeMugoItem(r, 'movie'))),
          ...normalizedTrending,
          ...normalizedNewMovies,
          ...normalizedTopRated,
        ]);

        // Cap cold-boot priority health sweep at 2.5s so /api/catalog never hangs waiting on upstream probes
        const priorityMovies = dedupeById([
          ...normalizedNewMovies.filter((m) => m.backdrop && m.backdrop !== m.poster),
          ...normalizedTrending.filter((m) => m.backdrop && m.backdrop !== m.poster),
          ...normalizedTopRated.slice(0, 6),
        ]).slice(0, 14);
        await Promise.race([
          sweepMoviesHealth(priorityMovies, 10),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);

        const hotCandidates = dedupeById([
          ...normalizedNewMovies.filter((m) => m.backdrop && m.backdrop !== m.poster),
          ...normalizedTrending.filter((m) => m.backdrop && m.backdrop !== m.poster),
          ...normalizedTopRated,
          ...normalizedNewMovies,
        ]).filter((m) => !isKnownBrokenMovie(m.id));
        const hot = hotCandidates.slice(0, 8);

        const newReleases = dedupeById([
          ...normalizedNewMovies.filter((m) => !isKnownBrokenMovie(m.id)).slice(0, 10),
          ...normalizedNewSeries.slice(0, 6),
        ]).slice(0, 15);

        const allMovies = allMoviesRaw.filter((m) => !isKnownBrokenMovie(m.id));

        const allSeriesRaw = dedupeById([
          ...((seriesPage.results ?? []).map((r) => normalizeMugoItem(r, 'series'))),
          ...normalizedNewSeries,
        ]);

        const kDrama = allSeriesRaw.filter((s) => s.category === 'k-drama');
        const series = allSeriesRaw.filter((s) => s.category === 'series');

        const payload = {
          source: 'live' as const,
          hot,
          newReleases,
          movies: allMovies,
          series,
          kDrama,
          totals: {
            movies: Number(moviesPage.total ?? allMovies.length),
            series: Number(seriesPage.total ?? allSeriesRaw.length),
          },
        };

        homeCatalogCache = { data: payload, fetchedAt: Date.now() };
        void sweepMoviesHealth(allMoviesRaw, 8);
        return payload;
      })().finally(() => {
        inFlightHomeCatalog = null;
      });
    }

    const payload = await inFlightHomeCatalog;
    res.json(payload);
  } catch (err) {
    const isAuthErr = err instanceof UpstreamApiError && err.status === 401;
    if (!isAuthErr && homeCatalogCache) {
      pruneBrokenFromCatalogCache();
      res.json(homeCatalogCache.data);
      return;
    }
    const status = isAuthErr ? 401 : 502;
    const msg = isAuthErr
      ? (err as UpstreamApiError).message
      : 'Unable to reach live movie catalog right now. Please retry.';
    console.error('Live catalog fetch error:', err instanceof Error ? err.message : err);
    res.status(status).json({
      source: 'error',
      error: msg,
      hot: [],
      newReleases: [],
      movies: [],
      series: [],
      kDrama: [],
      totals: { movies: 0, series: 0 },
    });
  }
});

// Live real-time search across all movies, series, and K-dramas
app.get('/api/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  if (!q) {
    res.json({ movies: [], series: [], kDrama: [] });
    return;
  }
  try {
    const data = await mugoFetch<{
      movies?: Record<string, unknown>[];
      series?: Record<string, unknown>[];
    }>(`/v1/search?q=${encodeURIComponent(q)}`);

    const rawMovies = (data.movies ?? []).map((r) => normalizeMugoItem(r, 'movie'));
    void sweepMoviesHealth(rawMovies);
    const movies = rawMovies.filter((m) => !isKnownBrokenMovie(m.id));
    const allSeries = (data.series ?? []).map((r) => normalizeMugoItem(r, 'series'));
    res.json({
      movies,
      series: allSeries.filter((s) => s.category === 'series'),
      kDrama: allSeries.filter((s) => s.category === 'k-drama'),
    });
  } catch (err) {
    const status = err instanceof UpstreamApiError && err.status === 401 ? 401 : 502;
    const msg =
      err instanceof UpstreamApiError && err.status === 401
        ? err.message
        : 'Search failed. Please try again.';
    console.error('Live search error:', err instanceof Error ? err.message : err);
    res.status(status).json({ error: msg, movies: [], series: [], kDrama: [] });
  }
});

// Real series episodes lookup
app.get('/api/series/:id/episodes', async (req: Request, res: Response) => {
  const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const season = Math.max(1, Math.min(50, Number(req.query.season) || 1));
  if (!id) {
    res.status(400).json({ error: 'Invalid series ID' });
    return;
  }

  try {
    const epRes = await mugoFetch<{
      season?: number;
      title?: string;
      results?: {
        id: string;
        episode_number?: number;
        season_number?: number;
        title?: string;
        duration_minutes?: number;
        thumbnail_url?: string;
      }[];
    }>(`/v1/series/${encodeURIComponent(id)}/seasons/${season}/episodes`);

    const episodes = (epRes.results ?? [])
      .map((ep, idx) => ({
        id: String(ep.id),
        number: Number(ep.episode_number ?? idx + 1),
        seasonNumber: Number(ep.season_number ?? season),
        title: ep.title?.trim() || `Episode ${ep.episode_number ?? idx + 1}`,
        duration: ep.duration_minutes ? `${ep.duration_minutes}m` : '45m',
        thumbnailUrl: safeHttpUrl(ep.thumbnail_url),
      }))
      .filter((ep) => !isKnownBrokenEpisode(ep.id));

    res.json({ season, title: epRes.title || `Season ${season}`, episodes });
  } catch (err) {
    const status = err instanceof UpstreamApiError && err.status === 401 ? 401 : 502;
    const msg =
      err instanceof UpstreamApiError && err.status === 401
        ? err.message
        : 'Could not load episodes.';
    console.error('Episodes fetch error:', err instanceof Error ? err.message : err);
    res.status(status).json({ error: msg, episodes: [] });
  }
});

async function tryFallbackStream(params: {
  id: string;
  title?: string;
  year?: string;
  kind: 'movie' | 'episode';
  season?: string;
  episode?: string;
}): Promise<{ url: string; quality?: string; format?: string } | null> {
  if (!FALLBACK_API_URL) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const qs = new URLSearchParams({
      id: params.id,
      type: params.kind,
      ...(params.title ? { title: params.title } : {}),
      ...(params.year ? { year: params.year } : {}),
      ...(params.season ? { season: params.season } : {}),
      ...(params.episode ? { episode: params.episode } : {}),
    });
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (FALLBACK_API_KEY) {
      headers['x-api-key'] = FALLBACK_API_KEY;
      headers.Authorization = `Bearer ${FALLBACK_API_KEY}`;
    }
    const res = await fetch(`${FALLBACK_API_URL}?${qs.toString()}`, {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const candidate = safeHttpUrl(
      data.playback_url ?? data.stream_url ?? data.video_url ?? data.url ?? data.file
    );
    if (!candidate) return null;
    return {
      url: candidate,
      quality: typeof data.quality === 'string' ? data.quality : 'HD',
      format: typeof data.format === 'string' ? data.format : 'mp4',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Real movie playback URL proxy (with automatic second movie API fallback)
app.get('/api/play/movie/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const kind = req.query.kind === 'download' ? 'download' : 'stream';
  const titleHint = typeof req.query.title === 'string' ? req.query.title.slice(0, 120) : '';
  const yearHint = typeof req.query.year === 'string' ? req.query.year.slice(0, 8) : '';
  if (!id) {
    res.status(400).json({ error: 'Invalid movie ID' });
    return;
  }
  try {
    const deviceHeaders = {
      'x-device-id': STREAM_DEVICE_ID,
      'x-device-name': 'UGstream-Web',
      'x-device-type': 'web',
    };
    const params = new URLSearchParams();
    if (kind === 'download') params.set('kind', 'download');
    params.set('device_id', STREAM_DEVICE_ID);
    params.set('did', STREAM_DEVICE_ID);

    const data = await mugoFetch<{
      playback_url?: string;
      stream_url?: string;
      video_url?: string;
      download_url?: string;
      quality?: string;
      format?: string;
      subtitle_url?: string;
      expires_in_seconds?: number;
    }>(`/v1/movies/${encodeURIComponent(id)}/play?${params.toString()}`, deviceHeaders);

    let rawUrl = safeHttpUrl(
      (kind === 'download' ? data.download_url : '') ||
        data.playback_url ||
        data.stream_url ||
        data.video_url
    );

    if (!rawUrl) {
      const detail = await mugoFetch<Record<string, unknown>>(`/v1/movies/${encodeURIComponent(id)}`, deviceHeaders).catch(
        () => ({} as Record<string, unknown>)
      );
      rawUrl = safeHttpUrl(
        detail.playback_url ?? detail.stream_url ?? detail.video_url ?? detail.media_url ?? detail.file_url
      );
    }

    let upstreamStatus = 200;
    let upstreamError = '';
    if (rawUrl) {
      try {
        const probe = await fetch(rawUrl, {
          headers: {
            Range: 'bytes=0-1',
            ...deviceHeaders,
            'x-api-key': CATALOG_API_KEY,
          },
        });
        upstreamStatus = probe.status;
        if (!probe.ok && probe.status !== 206) {
          const errBody = (await probe.json().catch(() => ({}))) as { message?: string; error?: string };
          upstreamError =
            errBody.message ||
            errBody.error ||
            `Upstream stream refused access (HTTP ${probe.status}).`;
        }
      } catch {
        // Non-fatal probe
      }
    }

    // Automatically try configured second movie API when primary stream fails or returns 4xx/5xx
    if (!rawUrl || upstreamStatus >= 400) {
      const fb = await tryFallbackStream({ id, title: titleHint, year: yearHint, kind: 'movie' });
      if (fb) {
        markMovieHealth(id, true, 200);
        const token = registerStream(fb.url, `movie-${id}.mp4`, 3600);
        res.json({
          playbackUrl: `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`,
          source: 'fallback',
          upstreamStatus: 200,
          quality: fb.quality || 'HD',
          format: fb.format || 'mp4',
          expiresInSeconds: 3600,
        });
        return;
      }
      if (upstreamStatus >= 400) {
        markMovieHealth(id, false, upstreamStatus);
        res.status(502).json({
          error: 'This movie stream returned an upstream error and has been removed from the list.',
          upstreamStatus,
          broken: true,
        });
        return;
      }
    }

    if (!rawUrl) {
      markMovieHealth(id, false, 404);
      res.status(404).json({
        error: 'Playback stream unavailable for this title.',
        broken: true,
      });
      return;
    }

    markMovieHealth(id, true, upstreamStatus);
    const token = registerStream(rawUrl, `movie-${id}.mp4`, Number(data.expires_in_seconds ?? 3600));
    const proxyUrl = `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`;

    res.json({
      playbackUrl: proxyUrl,
      directUrl: rawUrl,
      source: 'primary',
      upstreamStatus,
      upstreamError: upstreamError || undefined,
      quality: data.quality || 'HD',
      format: data.format || 'mp4',
      subtitleUrl: safeHttpUrl(data.subtitle_url) || undefined,
      expiresInSeconds: Number(data.expires_in_seconds ?? 3600),
    });
  } catch (err) {
    const fb = await tryFallbackStream({ id, title: titleHint, year: yearHint, kind: 'movie' });
    if (fb) {
      markMovieHealth(id, true, 200);
      const token = registerStream(fb.url, `movie-${id}.mp4`, 3600);
      res.json({
        playbackUrl: `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`,
        source: 'fallback',
        upstreamStatus: 200,
        quality: fb.quality || 'HD',
        format: fb.format || 'mp4',
        expiresInSeconds: 3600,
      });
      return;
    }
    const status = err instanceof UpstreamApiError && err.status === 401 ? 401 : 502;
    if (status === 502) {
      markMovieHealth(id, false, 502);
    }
    const msg =
      err instanceof UpstreamApiError && err.status === 401
        ? err.message
        : 'Could not start stream right now.';
    console.error('Movie playback error:', err instanceof Error ? err.message : err);
    res.status(status).json({ error: msg, broken: status === 502 });
  }
});

// Real episode playback URL proxy
app.get('/api/play/episode/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const kind = req.query.kind === 'download' ? 'download' : 'stream';
  if (!id) {
    res.status(400).json({ error: 'Invalid episode ID' });
    return;
  }
  try {
    const deviceHeaders = {
      'x-device-id': STREAM_DEVICE_ID,
      'x-device-name': 'UGstream-Web',
      'x-device-type': 'web',
    };
    const params = new URLSearchParams();
    if (kind === 'download') params.set('kind', 'download');
    params.set('device_id', STREAM_DEVICE_ID);
    params.set('did', STREAM_DEVICE_ID);

    const data = await mugoFetch<{
      playback_url?: string;
      stream_url?: string;
      video_url?: string;
      download_url?: string;
      quality?: string;
      format?: string;
      subtitle_url?: string;
      expires_in_seconds?: number;
    }>(`/v1/episodes/${encodeURIComponent(id)}/play?${params.toString()}`, deviceHeaders);

    const rawUrl = safeHttpUrl(
      (kind === 'download' ? data.download_url : '') ||
        data.playback_url ||
        data.stream_url ||
        data.video_url
    );

    let upstreamStatus = 200;
    let upstreamError = '';
    if (rawUrl) {
      try {
        const probe = await fetch(rawUrl, {
          headers: {
            Range: 'bytes=0-1',
            ...deviceHeaders,
            'x-api-key': CATALOG_API_KEY,
          },
        });
        await probe.body?.cancel().catch(() => {});
        upstreamStatus = probe.status;
        if (!probe.ok && probe.status !== 206) {
          upstreamError = `Episode stream unavailable (HTTP ${probe.status}).`;
        }
      } catch {
        // Non-fatal probe
      }
    }

    if (!rawUrl || upstreamStatus >= 400) {
      const fb = await tryFallbackStream({
        id,
        title: typeof req.query.title === 'string' ? req.query.title.slice(0, 120) : '',
        season: typeof req.query.season === 'string' ? req.query.season.slice(0, 4) : '',
        episode: typeof req.query.episode === 'string' ? req.query.episode.slice(0, 4) : '',
        kind: 'episode',
      });
      if (fb) {
        markEpisodeHealth(id, true, 200);
        const token = registerStream(fb.url, `episode-${id}.mp4`, 3600);
        res.json({
          playbackUrl: `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`,
          source: 'fallback',
          upstreamStatus: 200,
          quality: fb.quality || 'HD',
          format: fb.format || 'mp4',
          expiresInSeconds: 3600,
        });
        return;
      }
      if (upstreamStatus >= 400) {
        markEpisodeHealth(id, false, upstreamStatus);
        res.status(502).json({
          error: 'This episode is currently unavailable from the stream server.',
          upstreamStatus,
          broken: true,
        });
        return;
      }
    }

    if (!rawUrl) {
      markEpisodeHealth(id, false, 404);
      res.status(404).json({ error: 'Playback stream unavailable for this episode.', broken: true });
      return;
    }

    markEpisodeHealth(id, true, upstreamStatus);
    const token = registerStream(rawUrl, `episode-${id}.mp4`, Number(data.expires_in_seconds ?? 3600));
    const proxyUrl = `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`;

    res.json({
      playbackUrl: proxyUrl,
      directUrl: rawUrl,
      source: 'primary',
      upstreamStatus,
      upstreamError: upstreamError || undefined,
      quality: data.quality || 'HD',
      format: data.format || 'mp4',
      subtitleUrl: safeHttpUrl(data.subtitle_url) || undefined,
      expiresInSeconds: Number(data.expires_in_seconds ?? 3600),
    });
  } catch (err) {
    const fb = await tryFallbackStream({
      id,
      title: typeof req.query.title === 'string' ? req.query.title.slice(0, 120) : '',
      season: typeof req.query.season === 'string' ? req.query.season.slice(0, 4) : '',
      episode: typeof req.query.episode === 'string' ? req.query.episode.slice(0, 4) : '',
      kind: 'episode',
    });
    if (fb) {
      markEpisodeHealth(id, true, 200);
      const token = registerStream(fb.url, `episode-${id}.mp4`, 3600);
      res.json({
        playbackUrl: `/api/stream/${token}${kind === 'download' ? '?dl=1' : ''}`,
        source: 'fallback',
        upstreamStatus: 200,
        quality: fb.quality || 'HD',
        format: fb.format || 'mp4',
        expiresInSeconds: 3600,
      });
      return;
    }
    const status = err instanceof UpstreamApiError && err.status === 401 ? 401 : 502;
    if (status === 502) markEpisodeHealth(id, false, 502);
    const msg =
      err instanceof UpstreamApiError && err.status === 401
        ? err.message
        : 'Could not start episode stream right now.';
    console.error('Episode playback error:', err instanceof Error ? err.message : err);
    res.status(status).json({ error: msg, broken: status === 502 });
  }
});

const MAX_PROXY_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB per response stays safely under Cloud Run 32 MiB cap

// Range-capable opaque-token video stream proxy (4 MiB bounded chunks, HEAD support, backpressure-safe)
app.all('/api/stream/:token', async (req: Request, res: Response) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const token = String(req.params.token || '');
  const entry = streamRegistry.get(token);
  if (!entry || entry.expiresAt < Date.now()) {
    res.status(404).json({ error: 'Stream link expired. Please press play again.' });
    return;
  }

  const isDownload = req.query.dl === '1';

  try {
    const forwardHeaders: Record<string, string> = {
      'x-device-id': STREAM_DEVICE_ID,
      'x-device-name': 'UGstream-Web',
      'x-api-key': CATALOG_API_KEY,
    };

    const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    if (req.method === 'HEAD') {
      forwardHeaders.Range = 'bytes=0-1';
    } else if (isDownload) {
      if (rawRange) forwardHeaders.Range = rawRange;
    } else if (rawRange) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(rawRange);
      if (m) {
        const start = Number(m[1]);
        const reqEnd = m[2] ? Number(m[2]) : start + MAX_PROXY_CHUNK_BYTES - 1;
        const boundedEnd = Math.max(start, Math.min(reqEnd, start + MAX_PROXY_CHUNK_BYTES - 1));
        forwardHeaders.Range = `bytes=${start}-${boundedEnd}`;
      } else {
        forwardHeaders.Range = rawRange;
      }
    } else {
      forwardHeaders.Range = `bytes=0-${MAX_PROXY_CHUNK_BYTES - 1}`;
    }

    const controller = new AbortController();
    let closed = false;
    res.on('close', () => {
      closed = true;
      controller.abort();
    });

    const upstream = await fetch(entry.url, {
      headers: forwardHeaders,
      signal: controller.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      const text = await upstream.text().catch(() => '');
      if (!closed && !res.headersSent) {
        res
          .status(upstream.status)
          .type('application/json')
          .send(text || JSON.stringify({ error: 'Stream blocked upstream.' }));
      }
      return;
    }

    if (req.method === 'HEAD') {
      await upstream.body?.cancel().catch(() => {});
      const contentRange = upstream.headers.get('content-range') || '';
      const totalMatch = /\/(\d+)$/.exec(contentRange);
      const totalLen = totalMatch ? totalMatch[1] : upstream.headers.get('content-length');
      res.status(200);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      if (totalLen) res.setHeader('Content-Length', totalLen);
      if (isDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${entry.filename}"`);
      }
      res.end();
      return;
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    for (const name of ['content-length', 'content-range']) {
      const val = upstream.headers.get(name);
      if (val) res.setHeader(name, val);
    }
    if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${entry.filename}"`);
    }

    if (!upstream.body) {
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    while (!closed) {
      const { done, value } = await reader.read();
      if (done || closed) break;
      if (value && value.length > 0) {
        const ok = res.write(Buffer.from(value));
        if (!ok && !closed) {
          await new Promise<void>((resolve) => {
            const onDone = () => {
              res.off('drain', onDone);
              res.off('close', onDone);
              resolve();
            };
            res.once('drain', onDone);
            res.once('close', onDone);
          });
        }
      }
    }
    await reader.cancel().catch(() => {});
    if (!closed) res.end();
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Stream interrupted.' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

function normalizeServerUgPhone(input: string): {
  local: string;
  intl: string;
  detectedNetwork: 'mtn' | 'airtel' | null;
  isValid: boolean;
} {
  const digits = input.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('256')) {
    const rest = digits.slice(3);
    local = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (digits.length > 0 && !digits.startsWith('0') && (digits.startsWith('7') || digits.startsWith('3'))) {
    local = `0${digits}`;
  }
  local = local.slice(0, 10);
  const p3 = local.slice(0, 3);
  const detectedNetwork =
    ['077', '078', '076', '079', '039'].includes(p3)
      ? 'mtn'
      : ['075', '070', '074'].includes(p3)
        ? 'airtel'
        : null;
  const isValid = /^0(7[0456789]|39)\d{7}$/.test(local);
  return {
    local,
    intl: local.startsWith('0') ? `256${local.slice(1)}` : digits,
    detectedNetwork,
    isValid,
  };
}

// Read-only credential check (moves zero money, exposes zero secrets)
app.get('/api/payments/ping', async (_req: Request, res: Response) => {
  const keyLooksLikePublicOnly = Boolean(!PAYMENT_API_SECRET && PAYMENT_API_KEY.startsWith('pk_'));
  if (!PAYMENT_API_URL) {
    res.json({ ok: false, configured: false, error: 'Payment API URL is not configured.' });
    return;
  }
  if (!PAYMENT_AUTH_KEY) {
    res.json({
      ok: false,
      configured: false,
      keyLooksLikePublicOnly,
      error: keyLooksLikePublicOnly
        ? 'Only a public key (pk_...) is set. Please add your secret key (sk_...) in OBPAY_API_SECRET.'
        : 'Payment secret key (sk_...) is not configured.',
    });
    return;
  }
  try {
    const gatewayRes = await fetch(`${PAYMENT_API_URL}/ping`, {
      headers: {
        Authorization: `Bearer ${PAYMENT_AUTH_KEY}`,
        Accept: 'application/json',
      },
    });
    const data = (await gatewayRes.json().catch(() => ({}))) as Record<string, unknown>;
    res.json({
      ok: gatewayRes.ok && data.success !== false,
      configured: true,
      endpoint: PAYMENT_INITIATE_PATH,
      httpStatus: gatewayRes.status,
      error:
        !gatewayRes.ok || data.success === false
          ? (typeof data.error === 'string' && data.error) ||
            (typeof data.message === 'string' && data.message) ||
            `Gateway returned HTTP ${gatewayRes.status}`
          : undefined,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      configured: true,
      error: err instanceof Error ? err.message : 'Unable to reach payment gateway.',
    });
  }
});

// Hidden payment gateway initiation (frontend never sees gateway brand name)
app.post('/api/payments/initiate', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
    const phoneInput = typeof body.phone === 'string' ? body.phone : '';
    const requestedMethod =
      body.method === 'card'
        ? 'card'
        : body.method === 'airtel'
          ? 'airtel'
          : body.method === 'mtn'
            ? 'mtn'
            : 'auto';
    const userId = typeof body.userId === 'string' ? body.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) : '';
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 160) : '';
    const customerName =
      typeof body.customerName === 'string' && body.customerName.trim()
        ? body.customerName.trim().slice(0, 80)
        : email.split('@')[0] || 'UGstream Viewer';

    const plan = PLAN_PRICES_UGX[planId];
    if (!plan) {
      res.status(400).json({ error: 'Invalid subscription plan selected.' });
      return;
    }
    if (!userId) {
      res.status(401).json({ error: 'Please sign in before starting payment.' });
      return;
    }

    const parsedPhone = normalizeServerUgPhone(phoneInput);
    if (requestedMethod !== 'card' && !parsedPhone.isValid) {
      res.status(400).json({
        error: 'Enter a valid 10-digit Ugandan Mobile Money number (MTN: 077/078/076/079/039 or Airtel: 075/070/074).',
      });
      return;
    }

    // Automatically resolve network from the phone prefix unless user explicitly chose card or manual override
    const method: 'mtn' | 'airtel' | 'card' =
      requestedMethod === 'card'
        ? 'card'
        : requestedMethod === 'auto'
          ? parsedPhone.detectedNetwork || 'mtn'
          : requestedMethod;

    const reference = `UGS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const phoneDigits = parsedPhone.intl.replace(/\D/g, '');

    if (PAYMENT_API_URL && PAYMENT_AUTH_KEY) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const reqOrigin = safeHttpUrl(req.headers.origin) || APP_URL;
        const baseReturnUrl = (APP_URL || reqOrigin || '').replace(/\/+$/, '');
        const collectPayload: Record<string, unknown> = {
          reference,
          amount: plan.amountUgx,
          currency: 'UGX',
          customer_name: customerName,
          customer_email: email,
          description: `UGstream — ${plan.label}`,
          metadata: { planId, userId, localPhone: parsedPhone.local },
        };
        if (method === 'card') {
          collectPayload.payment_method = 'card';
          if (baseReturnUrl) {
            const cardReturn = `${baseReturnUrl}/?payment_ref=${encodeURIComponent(reference)}`;
            collectPayload.redirect_url = cardReturn;
            collectPayload.return_url = cardReturn;
          }
        } else {
          collectPayload.phone_number = phoneDigits;
        }
        if (APP_URL) {
          collectPayload.callback_url = `${APP_URL}/api/payments/webhook`;
        }
        if (PAYMENT_MERCHANT_ID) {
          collectPayload.merchant_id = PAYMENT_MERCHANT_ID;
        }

        const gatewayRes = await fetch(`${PAYMENT_API_URL}${PAYMENT_INITIATE_PATH}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${PAYMENT_AUTH_KEY}`,
          },
          body: JSON.stringify(collectPayload),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const gatewayData = (await gatewayRes.json().catch(() => ({}))) as Record<string, unknown>;
        const nested =
          gatewayData.data && typeof gatewayData.data === 'object'
            ? (gatewayData.data as Record<string, unknown>)
            : {};

        if (!gatewayRes.ok || gatewayData.success === false) {
          const rawMsg =
            (typeof gatewayData.message === 'string' && gatewayData.message) ||
            (typeof gatewayData.error === 'string' && gatewayData.error) ||
            '';
          const isNumberCooldown =
            gatewayRes.status === 429 ||
            /blocked for 24 hours|try again in \d+ minutes|too many failed/i.test(rawMsg);

          if (isNumberCooldown) {
            const minsMatch = rawMsg.match(/(\d+)\s*minutes?/i);
            const retryAfterMinutes = minsMatch ? Number(minsMatch[1]) : undefined;
            console.warn('Payment gateway number cooldown:', gatewayRes.status, rawMsg);
            res.status(429).json({
              code: 'NUMBER_COOLDOWN',
              retryAfterMinutes,
              error:
                rawMsg ||
                'Collections to this number are temporarily paused after failed attempts. Nothing was charged. Please try another MTN or Airtel number or redeem a voucher code.',
            });
            return;
          }

          console.error('Payment gateway non-OK response:', gatewayRes.status, gatewayData);
          if (gatewayRes.status === 401 || gatewayRes.status === 403) {
            res.status(502).json({
              error:
                'Mobile Money checkout needs a valid secret key (sk_...) in Settings → Secrets (OBPAY_API_SECRET). You can also redeem a voucher code or contact Helpline 0740523878.',
            });
            return;
          }
          res.status(502).json({
            error:
              rawMsg ||
              'Could not reach Mobile Money checkout right now. Please try again or contact Helpline 0740523878.',
          });
          return;
        }

        const checkoutUrl = safeHttpUrl(
          nested.checkout_url ??
            nested.payment_url ??
            gatewayData.checkout_url ??
            gatewayData.payment_url ??
            ''
        );

        res.json({
          reference: typeof nested.reference === 'string' && nested.reference ? nested.reference : reference,
          planId,
          amountUgx: plan.amountUgx,
          currency: 'UGX',
          method,
          phoneLocal: parsedPhone.local,
          phoneIntl: parsedPhone.intl,
          detectedNetwork: parsedPhone.detectedNetwork,
          configured: true,
          status: typeof nested.status === 'string' ? nested.status : 'pending',
          checkoutUrl,
          message:
            method === 'card'
              ? checkoutUrl
                ? 'Redirecting to secure card checkout...'
                : 'Card checkout initialized. Follow the payment link to complete.'
              : `Payment prompt sent to ${parsedPhone.local} (${method === 'airtel' ? 'Airtel Money' : 'MTN MoMo'}). Enter your PIN to confirm.`,
        });
        return;
      } catch (err) {
        clearTimeout(timeout);
        console.error('Payment gateway request error:', err instanceof Error ? err.message : err);
        res.status(502).json({
          error: 'Payment service timed out. Please try again or contact Helpline 0740523878.',
        });
        return;
      }
    }

    res.json({
      reference,
      planId,
      amountUgx: plan.amountUgx,
      currency: 'UGX',
      method,
      phoneLocal: parsedPhone.local,
      phoneIntl: parsedPhone.intl,
      detectedNetwork: parsedPhone.detectedNetwork,
      configured: false,
      status: 'pending_verification',
      message:
        !PAYMENT_API_SECRET && PAYMENT_API_KEY.startsWith('pk_')
          ? 'Please add your secret key (sk_...) to OBPAY_API_SECRET in Settings → Secrets to enable automatic PIN prompts. In the meantime, tap WhatsApp below or redeem a voucher code.'
          : 'Automatic Mobile Money PIN prompts are not yet connected on this server. Your request has been saved—tap WhatsApp below to send your reference to 0740523878 for instant activation.',
    });
  } catch {
    res.status(500).json({ error: 'Unable to start payment right now.' });
  }
});

// Recent webhook-confirmed gateway statuses (TTL 24h)
const gatewayWebhookStatuses = new Map<string, { status: string; updatedAt: number }>();

function normalizeGatewayStatus(raw: string): 'pending' | 'completed' | 'failed' {
  const s = raw.trim().toLowerCase();
  if (s === 'completed' || s === 'success' || s === 'succeeded' || s === 'paid') return 'completed';
  if (s === 'failed' || s === 'rejected' || s === 'cancelled' || s === 'canceled' || s === 'expired') return 'failed';
  return 'pending';
}

app.get('/api/payments/status/:ref', async (req: Request, res: Response) => {
  const ref = String(req.params.ref || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!ref) {
    res.status(400).json({ error: 'Invalid reference' });
    return;
  }

  const cachedWebhook = gatewayWebhookStatuses.get(ref);
  if (cachedWebhook && Date.now() - cachedWebhook.updatedAt < 24 * 3600 * 1000) {
    if (cachedWebhook.status === 'completed' || cachedWebhook.status === 'failed') {
      res.json({
        reference: ref,
        configured: true,
        status: cachedWebhook.status,
      });
      return;
    }
  }

  if (PAYMENT_API_URL && PAYMENT_AUTH_KEY) {
    try {
      const gatewayRes = await fetch(`${PAYMENT_API_URL}${PAYMENT_STATUS_PATH}/${encodeURIComponent(ref)}`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${PAYMENT_AUTH_KEY}`,
        },
      });
      if (gatewayRes.ok) {
        const json = (await gatewayRes.json()) as Record<string, unknown>;
        const nested =
          json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : {};
        const rawStatus =
          (typeof nested.status === 'string' && nested.status) ||
          (typeof json.status === 'string' && json.status) ||
          'pending';
        const normalized = normalizeGatewayStatus(rawStatus);
        if (normalized !== 'pending') {
          gatewayWebhookStatuses.set(ref, { status: normalized, updatedAt: Date.now() });
        }
        res.json({
          reference: ref,
          configured: true,
          status: normalized,
        });
        return;
      }
    } catch {
      // Fall through
    }
  }
  res.json({
    reference: ref,
    configured: Boolean(PAYMENT_API_URL && PAYMENT_AUTH_KEY),
    status: 'pending',
  });
});

app.post('/api/payments/webhook', (req: Request, res: Response) => {
  if (PAYMENT_WEBHOOK_SECRET) {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = String(
      req.headers['x-obpay-signature'] ||
        req.headers['x-signature'] ||
        req.headers['x-webhook-signature'] ||
        ''
    ).trim();

    if (!/^[0-9a-f]{64}$/i.test(signature) || !rawBody) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }

    const expected = crypto
      .createHmac('sha256', PAYMENT_WEBHOOK_SECRET)
      .update(rawBody)
      .digest();
    const sigBuf = Buffer.from(signature, 'hex');
    if (sigBuf.length !== expected.length || !crypto.timingSafeEqual(sigBuf, expected)) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const nested = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
  const ref = String(nested.reference ?? body.reference ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const eventStr = String(body.event ?? body.type ?? '');
  const rawStatus = String(nested.status ?? body.status ?? (/success|completed|paid/i.test(eventStr) ? 'completed' : 'pending'));
  if (ref) {
    const normalized = normalizeGatewayStatus(rawStatus);
    gatewayWebhookStatuses.set(ref, { status: normalized, updatedAt: Date.now() });
  }
  res.status(200).json({ received: true });
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: false,
      },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    // Serve index.html through Vite transform while stripping /@vite/client
    // so the browser NEVER opens a failing HMR WebSocket over the preview proxy.
    app.get('*', async (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const cleanHtml = transformed
          .replace(/<script\s+type="module"\s+src="\/@vite\/client"><\/script>/gi, '')
          .replace(/<script[^>]*id="vite-plugin-pwa:register-dev-sw"[^>]*>[\s\S]*?<\/script>/gi, '');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(cleanHtml);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`UGstream server listening on http://localhost:${PORT} (catalogLive=${Boolean(CATALOG_API_KEY)})`);
    if (CATALOG_API_KEY) {
      setTimeout(() => {
        fetch(`http://127.0.0.1:${PORT}/api/catalog`).catch(() => {});
      }, 1500);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start UGstream server:', err);
  process.exit(1);
});
