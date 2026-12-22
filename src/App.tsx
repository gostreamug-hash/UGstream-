import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Download, Headphones, Loader2, Lock, RefreshCw, RotateCcw, Share2, ShieldCheck, Ticket, X } from 'lucide-react';
import {
  ADMIN_EMAILS,
  APP_VERSION,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  activateVerifiedPaymentPass,
  claimPendingGrantsForUser,
  clearPendingPaymentRef,
  readPendingPaymentRef,
} from './lib/activatePass';
import { getPassStatus } from './lib/passStatus';
import { getPlanById } from './data/plans';
import type {
  AppNotification,
  CatalogResponse,
  DownloadRecord,
  LegalDocKey,
  MediaEpisode,
  MediaItem,
  MediaOverride,
  NavTab,
  PublicProfile,
  SavedMediaRecord,
  UserProfile,
  WatchProgress,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { HeroCarousel } from './components/HeroCarousel';
import { MediaCard } from './components/MediaCard';
import { BottomNav } from './components/BottomNav';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { MenuDrawer } from './components/MenuDrawer';
import { NotificationsPanel } from './components/NotificationsPanel';
import { ShareModal } from './components/ShareModal';
import { HelplineModal } from './components/HelplineWidget';
import { LegalModal } from './components/LegalModal';
import { OfflineIndicator, PWAInstallSection } from './components/PWAInstallSection';
import { ProfileView } from './components/ProfileView';
import { AdminConsole } from './components/AdminConsole';
import { LogoMark } from './components/LogoMark';

const LOCAL_PROGRESS_KEY = 'ugstream_guest_progress_v1';
const LOCAL_LIKES_KEY = 'ugstream_likes_v1';
const LOCAL_FAVORITES_KEY = 'ugstream_favorites_v1';
const SEEN_NOTIFS_KEY = 'ugstream_seen_notifs_v1';

function readLocalProgress(): Record<string, WatchProgress> {
  try {
    const raw = localStorage.getItem(LOCAL_PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WatchProgress>) : {};
  } catch {
    return {};
  }
}

function readLocalLikes(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LOCAL_LIKES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function readLocalFavorites(): Record<string, MediaItem> {
  try {
    const raw = localStorage.getItem(LOCAL_FAVORITES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, MediaItem>) : {};
  } catch {
    return {};
  }
}

function toSafeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || 'item';
}

function buildSavedMediaPayload(uid: string, item: MediaItem): Record<string, unknown> {
  const safeId = toSafeId(item.id);
  const payload: Record<string, unknown> = {
    uid,
    itemId: safeId,
    title: (item.title || 'Untitled').slice(0, 160),
    category: item.category,
    kind: item.kind,
    updatedAt: serverTimestamp(),
  };
  if (item.poster) payload.poster = item.poster.slice(0, 500);
  if (Number.isFinite(item.year) && item.year >= 1900 && item.year <= 2100) {
    payload.year = Math.floor(item.year);
  }
  if (Number.isFinite(item.rating) && item.rating >= 0 && item.rating <= 10) {
    payload.rating = Number(item.rating.toFixed(1));
  }
  if (item.vj) payload.vj = item.vj.slice(0, 80);
  if (item.duration) payload.duration = item.duration.slice(0, 40);
  return payload;
}

function savedRecordToMediaItem(rec: SavedMediaRecord): MediaItem {
  return {
    id: rec.itemId,
    title: rec.title,
    kind: rec.kind || 'movie',
    category: rec.category,
    isNewRelease: false,
    isHot: false,
    year: rec.year || new Date().getFullYear(),
    rating: typeof rec.rating === 'number' ? rec.rating : 0,
    duration: rec.duration || '',
    durationSeconds: 0,
    vj: rec.vj,
    language: 'English',
    genres: [],
    description: '',
    poster: rec.poster || '',
    backdrop: rec.poster || '',
    videoUrl: '',
    isAdult: rec.category === 'adult',
    source: rec.category === 'adult' ? 'vault' : 'live',
  };
}

function UGstreamApp() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = localStorage.getItem('ugstream_theme');
    return saved ? saved === 'dark' : true;
  });

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [homeSectionFilter, setHomeSectionFilter] = useState<'all' | 'new' | 'movies' | 'series' | 'k-drama' | 'adult'>('all');
  const [selectedVj, setSelectedVj] = useState<string>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Live catalog state (NO demo data)
  const [hotSlides, setHotSlides] = useState<MediaItem[]>([]);
  const [newReleases, setNewReleases] = useState<MediaItem[]>([]);
  const [moviesList, setMoviesList] = useState<MediaItem[]>([]);
  const [seriesList, setSeriesList] = useState<MediaItem[]>([]);
  const [kdramaList, setKdramaList] = useState<MediaItem[]>([]);
  const [mediaOverrides, setMediaOverrides] = useState<MediaOverride[]>([]);
  const [totals, setTotals] = useState<{ movies: number; series: number }>({ movies: 0, series: 0 });
  const [moviesPage, setMoviesPage] = useState(1);
  const [seriesPage, setSeriesPage] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  // Live server search state
  const [searchResults, setSearchResults] = useState<{ movies: MediaItem[]; series: MediaItem[]; kDrama: MediaItem[] } | null>(null);
  const [searching, setSearching] = useState(false);

  // Auth & Firestore state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [topUsers, setTopUsers] = useState<PublicProfile[]>([]);
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>(readLocalProgress);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>(readLocalLikes);
  const [favoriteItems, setFavoriteItems] = useState<Record<string, MediaItem>>(readLocalFavorites);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [seenNotifCount, setSeenNotifCount] = useState<number>(() => Number(localStorage.getItem(SEEN_NOTIFS_KEY) || '0'));

  const [oneTapVisible, setOneTapVisible] = useState(false);

  // Modals / drawers
  const [playerItem, setPlayerItem] = useState<{ item: MediaItem; autoPlay: boolean } | null>(null);
  const [plansModal, setPlansModal] = useState<{ open: boolean; focusAdult: boolean; mode?: 'plans' | 'redeem' }>({
    open: false,
    focusAdult: false,
    mode: 'plans',
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [shareState, setShareState] = useState<{ open: boolean; item: MediaItem | null }>({ open: false, item: null });
  const [helplineOpen, setHelplineOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocKey | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [authToast, setAuthToast] = useState('');
  const [actionToast, setActionToast] = useState('');

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
  }, []);

  useEffect(() => {
    if (!actionToast) return;
    const t = window.setTimeout(() => setActionToast(''), 3200);
    return () => window.clearTimeout(t);
  }, [actionToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('ugstream_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('ugstream_theme', 'light');
    }
  }, [darkMode]);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError('');
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch('/api/catalog');
        const data = (await res.json()) as CatalogResponse;
        if (res.ok && data.source === 'live') {
          setHotSlides(data.hot ?? []);
          setNewReleases(data.newReleases ?? []);
          setMoviesList(data.movies ?? []);
          setSeriesList(data.series ?? []);
          setKdramaList(data.kDrama ?? []);
          setTotals(data.totals ?? { movies: 0, series: 0 });
          setCatalogLoading(false);
          return;
        }
        if (res.status === 401 || attempt >= 2) {
          setCatalogError(data.error || 'Could not load live movies catalog.');
          setCatalogLoading(false);
          return;
        }
      } catch {
        if (attempt >= 2) {
          setCatalogError('Network error loading live movies catalog.');
          setCatalogLoading(false);
          return;
        }
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    setCatalogLoading(false);
  }, []);

  const loadOverrides = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'mediaOverrides'), limit(100)));
      setMediaOverrides(snap.docs.map((d) => d.data() as MediaOverride));
    } catch {
      // Non-blocking until rules are deployed / network available
    }
  }, []);

  const handleRemoveBrokenItem = useCallback((itemId: string) => {
    setHotSlides((prev) => prev.filter((m) => m.id !== itemId));
    setNewReleases((prev) => prev.filter((m) => m.id !== itemId));
    setMoviesList((prev) => prev.filter((m) => m.id !== itemId));
    setSearchResults((prev) =>
      prev
        ? {
            ...prev,
            movies: prev.movies.filter((m) => m.id !== itemId),
          }
        : null
    );
  }, []);

  useEffect(() => {
    loadCatalog();
    loadOverrides();
  }, [loadCatalog, loadOverrides]);

  useEffect(() => {
    setSelectedVj('all');
    setSelectedGenre('all');
  }, [activeTab]);

  // Debounced live search via /api/search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { movies?: MediaItem[]; series?: MediaItem[]; kDrama?: MediaItem[] };
        setSearchResults({
          movies: data.movies ?? [],
          series: data.series ?? [],
          kDrama: data.kDrama ?? [],
        });
      } catch {
        setSearchResults({ movies: [], series: [], kDrama: [] });
      } finally {
        setSearching(false);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleLoadMoreMovies = async () => {
    const nextPage = moviesPage + 1;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/catalog?category=movies&page=${nextPage}`);
      const data = (await res.json()) as { items?: MediaItem[] };
      if (data.items?.length) {
        setMoviesList((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...data.items!.filter((m) => !seen.has(m.id))];
        });
        setMoviesPage(nextPage);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleLoadMoreSeries = async (kind: 'series' | 'k-drama') => {
    const nextPage = seriesPage + 1;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/catalog?category=${kind}&page=${nextPage}`);
      const data = (await res.json()) as { items?: MediaItem[] };
      if (data.items?.length) {
        if (kind === 'k-drama') {
          setKdramaList((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...data.items!.filter((m) => !seen.has(m.id))];
          });
        } else {
          setSeriesList((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...data.items!.filter((m) => !seen.has(m.id))];
          });
        }
        setSeriesPage(nextPage);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  // Blurred Get Started Google sign-in menu when signed out
  useEffect(() => {
    if (!authReady || firebaseUser) {
      setOneTapVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!sessionStorage.getItem('ug_onetap_dismissed')) {
        setOneTapVisible(true);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [authReady, firebaseUser]);

  const loadUserProfile = async (user: User) => {
    const userRef = doc(db, 'users', user.uid);
    const pubRef = doc(db, 'publicProfiles', user.uid);
    try {
      let loadedProfile: UserProfile | null = null;
      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (err) {
        console.warn('Firestore offline or unreachable during profile load:', err);
        // Fall back to a default guest/local profile when offline so UI doesn't crash
        setUserProfile({
          uid: user.uid,
          displayName: (user.displayName || user.email?.split('@')[0] || 'UG Viewer').slice(0, 80),
          email: user.email || '',
          photoURL: (user.photoURL || '').slice(0, 500),
          subscriptionPlanId: 'free',
          downloadsRemaining: 0,
          downloadsUnlimited: false,
          adultAccess: false,
          badge: 'Founding Member',
          watchMinutes: 0,
          downloadsCount: 0,
          ratingsCount: 0,
          isSuspended: false,
          createdAt: serverTimestamp() as any,
          updatedAt: serverTimestamp() as any,
        });
        return;
      }

      if (snap.exists()) {
        loadedProfile = snap.data() as UserProfile;
      } else {
        const cleanName = (user.displayName || user.email?.split('@')[0] || 'UG Viewer').slice(0, 80);
        await setDoc(userRef, {
          uid: user.uid,
          displayName: cleanName,
          email: user.email || '',
          photoURL: (user.photoURL || '').slice(0, 500),
          subscriptionPlanId: 'free',
          downloadsRemaining: 0,
          downloadsUnlimited: false,
          adultAccess: false,
          badge: 'Founding Member',
          watchMinutes: 0,
          downloadsCount: 0,
          ratingsCount: 0,
          isSuspended: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await setDoc(pubRef, {
          uid: user.uid,
          displayName: cleanName,
          photoURL: (user.photoURL || '').slice(0, 500),
          badge: 'Founding Member',
          watchMinutes: 0,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        const refreshed = await getDoc(userRef).catch(() => null);
        if (refreshed && refreshed.exists()) {
          loadedProfile = refreshed.data() as UserProfile;
        }
      }

      if (loadedProfile) {
        const grantRes = await claimPendingGrantsForUser(loadedProfile).catch(() => ({
          claimedCount: 0,
          lastPlanName: '',
        }));
        if (grantRes.claimedCount > 0) {
          const afterGrant = await getDoc(userRef).catch(() => null);
          if (afterGrant && afterGrant.exists()) {
            loadedProfile = afterGrant.data() as UserProfile;
          }
          showToast(`Unlocked: ${grantRes.lastPlanName}!`);
        }
        setUserProfile(loadedProfile);
      }

      const [progSnap, dlSnap, likesSnap, favSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', user.uid, 'watchProgress'), limit(40))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'users', user.uid, 'downloads'), limit(40))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'users', user.uid, 'likes'), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'users', user.uid, 'favorites'), limit(100))).catch(() => null),
      ]);
      const nextProg: Record<string, WatchProgress> = {};
      progSnap.docs.forEach((d: any) => {
        const data = d.data() as WatchProgress;
        nextProg[data.itemId] = data;
      });
      setProgressMap((prev) => ({ ...prev, ...nextProg }));
      setDownloads(dlSnap.docs.map((d: any) => d.data() as DownloadRecord));

      if (likesSnap) {
        const remoteLikes: Record<string, boolean> = {};
        likesSnap.docs.forEach((d) => {
          const data = d.data() as SavedMediaRecord;
          remoteLikes[data.itemId] = true;
        });
        setLikedIds((prev) => {
          const merged = { ...prev, ...remoteLikes };
          try {
            localStorage.setItem(LOCAL_LIKES_KEY, JSON.stringify(merged));
          } catch {
            // Ignore quota
          }
          return merged;
        });
      }

      if (favSnap) {
        const remoteFavs: Record<string, MediaItem> = {};
        favSnap.docs.forEach((d) => {
          const data = d.data() as SavedMediaRecord;
          remoteFavs[data.itemId] = savedRecordToMediaItem(data);
        });
        setFavoriteItems((prev) => {
          const merged = { ...prev, ...remoteFavs };
          try {
            localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(merged));
          } catch {
            // Ignore quota
          }
          return merged;
        });
      }
    } catch (err) {
      console.warn('Profile load non-fatal network error:', err);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        await loadUserProfile(user);
      } else {
        setUserProfile(null);
        setDownloads([]);
      }
    });
    return unsub;
  }, []);

  // Automatically verify & unlock pass when returning from Card checkout (?payment_ref=...) or reopening app with pending ref
  useEffect(() => {
    if (!firebaseUser || !userProfile) return;
    const params = new URLSearchParams(window.location.search);
    const urlRef = params.get('payment_ref')?.trim() || '';
    const stored = readPendingPaymentRef();
    const pendingRef = urlRef || (stored && stored.uid === userProfile.uid ? stored.reference : '');
    if (!pendingRef) return;

    if (urlRef) {
      params.delete('payment_ref');
      const nextQs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`);
    }

    let active = true;
    fetch(`/api/payments/status/${encodeURIComponent(pendingRef)}`)
      .then((r) => r.json())
      .then(async (data: { status?: string }) => {
        if (!active) return;
        const st = (data.status || '').toLowerCase();
        if (st === 'completed' || st === 'success' || st === 'paid') {
          const unlocked = await activateVerifiedPaymentPass({
            uid: userProfile.uid,
            paymentRef: pendingRef,
            fallbackPlanId: stored?.planId,
          });
          await loadUserProfile(firebaseUser);
          showToast(`${unlocked.planName} unlocked! All movies & series are active.`);
        } else if (st === 'failed' || st === 'rejected' || st === 'cancelled') {
          clearPendingPaymentRef();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [firebaseUser?.uid, userProfile?.uid]);

  useEffect(() => {
    getDocs(query(collection(db, 'publicProfiles'), orderBy('watchMinutes', 'desc'), limit(15)))
      .then((snap) => setTopUsers(snap.docs.map((d) => d.data() as PublicProfile)))
      .catch(() => {});

    const notifQuery = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(25));
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        setNotifications(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) })));
      },
      (err) => console.error('Notifications listener error:', err)
    );
    return unsubNotifs;
  }, []);

  const unreadCount = Math.max(0, notifications.length - seenNotifCount);

  const handleSignIn = async () => {
    setAuthToast('');
    try {
      await signInWithPopup(auth, googleProvider);
      setOneTapVisible(false);
    } catch {
      setAuthToast('Sign-in was cancelled or blocked. Please try again.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('home');
  };

  const handleSaveProgress = async (item: MediaItem, currentTime: number, duration: number) => {
    const entry: WatchProgress = {
      uid: firebaseUser?.uid || 'guest',
      itemId: item.id,
      title: item.title,
      poster: item.poster,
      category: item.category,
      currentTime,
      duration,
    };
    setProgressMap((prev) => {
      const updated = { ...prev, [item.id]: entry };
      try {
        localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(updated));
      } catch {
        // Ignore quota
      }
      return updated;
    });

    if (!firebaseUser) return;
    const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '');
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'watchProgress', safeId), {
        uid: firebaseUser.uid,
        itemId: safeId,
        title: item.title.slice(0, 160),
        poster: item.poster.slice(0, 500),
        category: item.category,
        currentTime: Math.min(86400, Math.max(0, Math.floor(currentTime))),
        duration: Math.max(1, Math.min(86400, Math.floor(duration))),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        watchMinutes: increment(1),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
        watchMinutes: increment(1),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking progress save
    }
  };

  const handleToggleLike = useCallback(
    (item: MediaItem) => {
      const safeId = toSafeId(item.id);
      const nextVal = !(likedIds[item.id] || likedIds[safeId]);
      setLikedIds((prev) => {
        const next = { ...prev };
        if (nextVal) {
          next[item.id] = true;
        } else {
          delete next[item.id];
          delete next[safeId];
        }
        try {
          localStorage.setItem(LOCAL_LIKES_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota
        }
        return next;
      });
      showToast(nextVal ? `Liked "${item.title}"` : `Removed like from "${item.title}"`);

      if (firebaseUser) {
        const ref = doc(db, 'users', firebaseUser.uid, 'likes', safeId);
        if (nextVal) {
          setDoc(ref, buildSavedMediaPayload(firebaseUser.uid, item)).catch(() => {});
        } else {
          deleteDoc(ref).catch(() => {});
        }
      }
    },
    [firebaseUser, likedIds, showToast]
  );

  const handleToggleFavorite = useCallback(
    (item: MediaItem) => {
      const safeId = toSafeId(item.id);
      const exists = Boolean(favoriteItems[item.id] || favoriteItems[safeId]);
      setFavoriteItems((prev) => {
        const next = { ...prev };
        if (exists) {
          delete next[item.id];
          delete next[safeId];
        } else {
          next[item.id] = item;
        }
        try {
          localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota
        }
        return next;
      });
      showToast(exists ? `Removed "${item.title}" from Favorites` : `Saved "${item.title}" to Favorites`);

      if (firebaseUser) {
        const ref = doc(db, 'users', firebaseUser.uid, 'favorites', safeId);
        if (!exists) {
          setDoc(ref, buildSavedMediaPayload(firebaseUser.uid, item)).catch(() => {});
        } else {
          deleteDoc(ref).catch(() => {});
        }
      }
    },
    [favoriteItems, firebaseUser, showToast]
  );

  const overridesById = useMemo(() => {
    const map: Record<string, MediaOverride> = {};
    mediaOverrides.forEach((o) => {
      map[o.itemId] = o;
    });
    return map;
  }, [mediaOverrides]);

  const adultVaultItems = useMemo<MediaItem[]>(() => {
    return mediaOverrides
      .filter((o) => o.isAdult)
      .map((o) => ({
        id: o.itemId,
        title: o.title,
        kind: 'movie',
        category: 'adult',
        isNewRelease: false,
        isHot: false,
        year: o.year || new Date().getFullYear(),
        rating: 8.5,
        duration: 'HD',
        durationSeconds: 0,
        vj: o.vj || '18+ Vault',
        language: 'English',
        genres: ['18+ Adults'],
        description: o.description || 'Exclusive 18+ Vault title.',
        poster: o.poster || '',
        backdrop: o.poster || '',
        videoUrl: o.videoUrl,
        isAdult: true,
        source: 'vault',
      }));
  }, [mediaOverrides]);

  const passStatus = useMemo(() => getPassStatus(userProfile, ADMIN_EMAILS), [userProfile]);
  const canDownload = passStatus.canDownload;

  const handleDownload = async (item: MediaItem, downloadUrl?: string, ep?: MediaEpisode) => {
    if (!firebaseUser || !userProfile) {
      handleSignIn();
      return;
    }
    const rawId = ep ? `${item.id}_${ep.id}` : item.id;
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const titleLabel = ep ? `${item.title} · E${ep.number}` : item.title;
    const record: DownloadRecord = {
      uid: firebaseUser.uid,
      itemId: safeId,
      title: titleLabel.slice(0, 160),
      poster: item.poster,
      category: item.category,
      sizeLabel: ep || item.kind === 'series' ? 'Episode MP4' : '1080p MP4',
    };

    const alreadyRecorded = downloads.some((d) => d.itemId === safeId);
    if (!alreadyRecorded) {
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'downloads', safeId), {
          ...record,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          downloadsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        setDownloads((prev) => [record, ...prev.filter((d) => d.itemId !== safeId)]);
      } catch {
        // Ignore duplicate/rule race and still attempt download
      }
    }

    if (downloadUrl) {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      showToast(`Download started: ${titleLabel}`);
    }
  };

  const handleQuickDownload = async (item: MediaItem) => {
    if (!firebaseUser || !userProfile) {
      showToast('Sign in & pick a plan to download');
      handleSignIn();
      return;
    }
    if (!canDownload) {
      showToast(passStatus.isExpired ? 'Your pass expired. Renew to download.' : 'Active pass required to download.');
      setPlansModal({ open: true, focusAdult: Boolean(item.isAdult), mode: 'plans' });
      return;
    }
    if (item.isAdult && !passStatus.hasAdultAccess) {
      setPlansModal({ open: true, focusAdult: true, mode: 'plans' });
      return;
    }
    const directUrl = overridesById[item.id]?.videoUrl || (item.source === 'vault' ? item.videoUrl : '');
    if (directUrl) {
      await handleDownload(item, directUrl);
      return;
    }
    if (item.kind === 'series') {
      // Open player so user can pick specific episode with DL button
      setPlayerItem({ item, autoPlay: false });
      showToast('Pick an episode to download');
      return;
    }
    try {
      const qs = new URLSearchParams({ kind: 'download', title: item.title });
      if (item.year) qs.set('year', String(item.year));
      const res = await fetch(`/api/play/movie/${encodeURIComponent(item.id)}?${qs.toString()}`);
      const data = (await res.json()) as {
        downloadUrl?: string;
        playbackUrl?: string;
        upstreamError?: string;
        upstreamStatus?: number;
        error?: string;
      };
      if (data.upstreamStatus && data.upstreamStatus >= 400) {
        showToast(data.upstreamError || 'Download blocked by media source (device limit).');
        return;
      }
      const targetUrl = data.downloadUrl || data.playbackUrl;
      if (!res.ok || !targetUrl) {
        showToast(data.error || 'Download link unavailable right now.');
        return;
      }
      await handleDownload(item, targetUrl);
    } catch {
      showToast('Network error starting download.');
    }
  };
  const activePlanObj = userProfile ? getPlanById(userProfile.subscriptionPlanId) : undefined;
  const downloadsLabel = userProfile
    ? !passStatus.hasActivePass
      ? passStatus.isExpired
        ? 'Pass expired · Renew to download'
        : 'Subscribe to download'
      : userProfile.downloadsUnlimited
        ? `Unlimited downloads · ${activePlanObj?.name || 'Active pass'}`
        : `${userProfile.downloadsRemaining} downloads remaining`
    : 'Sign in & subscribe to download';

  const allLoadedItems = useMemo(() => {
    const map = new Map<string, MediaItem>();
    [...hotSlides, ...newReleases, ...moviesList, ...seriesList, ...kdramaList, ...adultVaultItems].forEach((m) => {
      map.set(m.id, m);
    });
    return map;
  }, [hotSlides, newReleases, moviesList, seriesList, kdramaList, adultVaultItems]);

  const continueWatching = useMemo(() => {
    return Object.values(progressMap)
      .filter((p) => p.currentTime > 5 && p.duration > 10 && p.currentTime / p.duration < 0.96)
      .map((p) => {
        const item = allLoadedItems.get(p.itemId);
        return item ? { item, progress: p } : null;
      })
      .filter((x): x is { item: MediaItem; progress: WatchProgress } => Boolean(x))
      .slice(0, 6);
  }, [progressMap, allLoadedItems]);

  const renderSkeletonGrid = (count = 6) => (
    <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-1.5 animate-pulse">
          <div className="aspect-[3/4] rounded-xl bg-neutral-200 dark:bg-[#171B24]" />
          <div className="h-3 w-3/4 rounded bg-neutral-200 dark:bg-[#171B24]" />
          <div className="h-2.5 w-1/2 rounded bg-neutral-200 dark:bg-[#171B24]" />
        </div>
      ))}
    </div>
  );

  const handleOpenItem = useCallback(
    (item: MediaItem) => {
      if (item.isAdult && !passStatus.hasAdultAccess) {
        showToast('18+ Vault is locked. Activate the 18+ Pass or enter a code to watch.');
        setPlansModal({ open: true, focusAdult: true, mode: 'plans' });
        return;
      }
      if (!item.isAdult && !passStatus.hasActivePass) {
        showToast(
          passStatus.isExpired
            ? 'Your pass expired. Renew to unlock all movies & series.'
            : 'Movies are locked. Pick a pass or redeem a code to unlock.'
        );
        setPlansModal({ open: true, focusAdult: false, mode: 'plans' });
        return;
      }
      setPlayerItem({ item, autoPlay: true });
    },
    [passStatus.hasActivePass, passStatus.hasAdultAccess, passStatus.isExpired]
  );

  const filterItemsByChips = useCallback(
    (items: MediaItem[]) => {
      return items.filter((item) => {
        if (selectedVj !== 'all' && (item.vj || '').trim() !== selectedVj) return false;
        if (selectedGenre !== 'all' && !(item.genres || []).some((g) => g.trim() === selectedGenre)) return false;
        return true;
      });
    },
    [selectedGenre, selectedVj]
  );

  const renderFilterChips = (items: MediaItem[]) => {
    const vjSet = new Set<string>();
    const genreSet = new Set<string>();
    items.forEach((it) => {
      if (it.vj && it.vj.trim()) vjSet.add(it.vj.trim());
      (it.genres || []).forEach((g) => {
        if (g && g.trim()) genreSet.add(g.trim());
      });
    });
    const vjs = Array.from(vjSet).sort((a, b) => a.localeCompare(b)).slice(0, 18);
    const genres = Array.from(genreSet).sort((a, b) => a.localeCompare(b)).slice(0, 18);
    if (vjs.length === 0 && genres.length === 0) return null;

    return (
      <div className="space-y-2 pb-1">
        {vjs.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 shrink-0 mr-1">
              VJ
            </span>
            <button
              type="button"
              onClick={() => setSelectedVj('all')}
              className={`px-3 h-7 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedVj === 'all'
                  ? 'bg-[#F5B324] text-[#0B0D11]'
                  : 'bg-neutral-200/70 dark:bg-[#171B24] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-300/70 dark:hover:bg-white/10'
              }`}
            >
              All VJs
            </button>
            {vjs.map((vj) => (
              <button
                key={vj}
                type="button"
                onClick={() => setSelectedVj(selectedVj === vj ? 'all' : vj)}
                className={`px-3 h-7 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedVj === vj
                    ? 'bg-[#F5B324] text-[#0B0D11]'
                    : 'bg-neutral-200/70 dark:bg-[#171B24] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-300/70 dark:hover:bg-white/10'
                }`}
              >
                {vj}
              </button>
            ))}
          </div>
        )}
        {genres.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 shrink-0 mr-1">
              Genre
            </span>
            <button
              type="button"
              onClick={() => setSelectedGenre('all')}
              className={`px-3 h-7 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedGenre === 'all'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-neutral-200/70 dark:bg-[#171B24] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-300/70 dark:hover:bg-white/10'
              }`}
            >
              All Genres
            </button>
            {genres.map((genre) => (
              <button
                key={genre}
                type="button"
                onClick={() => setSelectedGenre(selectedGenre === genre ? 'all' : genre)}
                className={`px-3 h-7 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedGenre === genre
                    ? 'bg-emerald-600 text-white'
                    : 'bg-neutral-200/70 dark:bg-[#171B24] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-300/70 dark:hover:bg-white/10'
                }`}
              >
                {genre}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderSection = (
    title: string,
    items: MediaItem[],
    keyId: string,
    opts?: { total?: number; onLoadMore?: () => void; lockedAdult?: boolean }
  ) => {
    if (items.length === 0) return null;
    return (
      <section key={keyId} id={`section-${keyId}`} className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg sm:text-2xl font-bold text-neutral-900 dark:text-white tracking-tight">
            {title}
          </h2>
          <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {opts?.total ? `${items.length} of ${opts.total.toLocaleString()}` : `${items.length} titles`}
          </span>
        </div>
        <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4">
          {items.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              progress={progressMap[item.id]}
              lockedAdult={opts?.lockedAdult}
              lockedPass={!passStatus.hasActivePass}
              isLiked={Boolean(likedIds[item.id] || likedIds[toSafeId(item.id)])}
              isFavorited={Boolean(favoriteItems[item.id] || favoriteItems[toSafeId(item.id)])}
              onSelect={handleOpenItem}
              onPlay={handleOpenItem}
              onDownload={handleQuickDownload}
              onToggleLike={handleToggleLike}
              onToggleFavorite={handleToggleFavorite}
              onShare={(it) => setShareState({ open: true, item: it })}
            />
          ))}
        </div>
        {opts?.onLoadMore && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={opts.onLoadMore}
              disabled={loadingMore}
              className="px-6 h-10 rounded-xl border border-neutral-300 dark:border-white/15 hover:border-[#F5B324] text-xs font-semibold text-neutral-800 dark:text-neutral-200 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Load More {title}
            </button>
          </div>
        )}
      </section>
    );
  };

  const renderAdultSection = () => (
    <section id="section-adult" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#E53946]" />
          <h2 className="font-display text-lg sm:text-2xl font-bold text-neutral-900 dark:text-white tracking-tight">
            18+ Adults Section
          </h2>
        </div>
        {passStatus.hasAdultAccess ? (
          <span className="text-xs font-semibold text-emerald-500">
            Unlocked · {passStatus.adultRemainingLabel}
          </span>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlansModal({ open: true, focusAdult: false, mode: 'redeem' })}
              className="px-3 h-8 rounded-lg border border-neutral-300 dark:border-white/15 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Ticket className="w-3 h-3" />
              Redeem Code
            </button>
            <button
              type="button"
              onClick={() => setPlansModal({ open: true, focusAdult: true, mode: 'plans' })}
              className="px-3.5 h-8 rounded-lg bg-[#E53946] hover:bg-rose-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Lock className="w-3 h-3" />
              Unlock (UGX 30K)
            </button>
          </div>
        )}
      </div>

      {adultVaultItems.length > 0 ? (
        <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4">
          {adultVaultItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              progress={progressMap[item.id]}
              lockedAdult={!passStatus.hasAdultAccess}
              isLiked={Boolean(likedIds[item.id] || likedIds[toSafeId(item.id)])}
              isFavorited={Boolean(favoriteItems[item.id] || favoriteItems[toSafeId(item.id)])}
              onSelect={handleOpenItem}
              onPlay={handleOpenItem}
              onDownload={handleQuickDownload}
              onToggleLike={handleToggleLike}
              onToggleFavorite={handleToggleFavorite}
              onShare={(it) => setShareState({ open: true, item: it })}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E53946]/25 bg-white dark:bg-[#13161E] p-6 text-center space-y-3">
          <div className="w-11 h-11 mx-auto rounded-full bg-[#E53946]/15 text-[#E53946] flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">
            {passStatus.hasAdultAccess ? 'No 18+ Vault titles added yet' : 'Dedicated 18+ Vault'}
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
            {passStatus.hasAdultAccess
              ? 'Your 18+ access is active. New exclusive titles will appear here as soon as they are published.'
              : 'Unlock private 18+ movies and streams for 30 days with the UGX 30,000 pass or an activation code.'}
          </p>
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-[#0B0D11] text-neutral-900 dark:text-neutral-100 pb-24">
      <TopBar
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((v) => !v)}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (q && activeTab === 'profile') setActiveTab('home');
        }}
        unreadCount={unreadCount}
        onOpenNotifications={() => {
          setNotifOpen(true);
          setSeenNotifCount(notifications.length);
          localStorage.setItem(SEEN_NOTIFS_KEY, String(notifications.length));
        }}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenPlans={() => setPlansModal({ open: true, focusAdult: false })}
        onGoHome={() => {
          setActiveTab('home');
          setHomeSectionFilter('all');
          setSearchQuery('');
        }}
      />

      {authToast && (
        <div className="max-w-7xl mx-auto w-full px-4 pt-2">
          <div className="text-xs text-amber-600 dark:text-amber-400 flex items-center justify-between py-2">
            <span>{authToast}</span>
            <button type="button" onClick={() => setAuthToast('')} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 pt-4 space-y-8">
        {activeTab === 'profile' ? (
          <ProfileView
            userProfile={userProfile}
            topUsers={topUsers}
            downloads={downloads}
            history={Object.values(progressMap)}
            favorites={Object.values(favoriteItems)}
            likesCount={Object.keys(likedIds).filter((k) => likedIds[k]).length}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onOpenPlans={(adultOnly) => setPlansModal({ open: true, focusAdult: Boolean(adultOnly), mode: 'plans' })}
            onOpenRedeemCode={() => setPlansModal({ open: true, focusAdult: false, mode: 'redeem' })}
            onOpenConsole={() => setConsoleOpen(true)}
            onPlayItem={handleOpenItem}
            onProfileUpdated={() => firebaseUser && loadUserProfile(firebaseUser)}
          />
        ) : searchQuery.trim() ? (
          <div className="space-y-6">
            <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
              {searching && <Loader2 className="w-4 h-4 animate-spin text-[#F5B324]" />}
              <span>
                {searching
                  ? `Searching live library for "${searchQuery}"...`
                  : `Results for "${searchQuery}"`}
              </span>
            </div>
            {!searching && searchResults && (
              <>
                {searchResults.movies.length === 0 &&
                searchResults.series.length === 0 &&
                searchResults.kDrama.length === 0 ? (
                  <p className="py-12 text-center text-sm text-neutral-500">
                    No matching movies or series found for &ldquo;{searchQuery}&rdquo;.
                  </p>
                ) : (
                  <>
                    {renderSection('Matching Movies', searchResults.movies, 's-movies')}
                    {renderSection('Matching Series', searchResults.series, 's-series')}
                    {renderSection('Matching K-Drama', searchResults.kDrama, 's-kdrama')}
                  </>
                )}
              </>
            )}
          </div>
        ) : catalogLoading ? (
          <div className="space-y-8">
            <div className="aspect-[16/8] max-h-[440px] w-full rounded-2xl bg-neutral-200 dark:bg-[#151922] animate-pulse" />
            {renderSkeletonGrid(10)}
          </div>
        ) : catalogError ? (
          <div className="py-16 text-center space-y-4">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">{catalogError}</p>
            <button
              type="button"
              onClick={loadCatalog}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#F5B324] text-[#0B0D11] text-sm font-bold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Retry Live Catalog
            </button>
          </div>
        ) : activeTab === 'movies' ? (
          <div className="space-y-4">
            {renderFilterChips(moviesList)}
            {filterItemsByChips(moviesList).length > 0 ? (
              renderSection('Movies', filterItemsByChips(moviesList), 'movies', {
                total: selectedVj === 'all' && selectedGenre === 'all' ? totals.movies : undefined,
                onLoadMore: moviesList.length < totals.movies ? handleLoadMoreMovies : undefined,
              })
            ) : (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-neutral-500">No movies match the selected filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVj('all');
                    setSelectedGenre('all');
                  }}
                  className="px-4 h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'series' ? (
          <div className="space-y-4">
            {renderFilterChips(seriesList)}
            {filterItemsByChips(seriesList).length > 0 ? (
              renderSection('Series', filterItemsByChips(seriesList), 'series', {
                total: selectedVj === 'all' && selectedGenre === 'all' ? totals.series : undefined,
                onLoadMore: handleLoadMoreSeries.bind(null, 'series'),
              })
            ) : (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-neutral-500">No series match the selected filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVj('all');
                    setSelectedGenre('all');
                  }}
                  className="px-4 h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'k-drama' ? (
          <div className="space-y-4">
            {renderFilterChips(kdramaList)}
            {filterItemsByChips(kdramaList).length > 0 ? (
              renderSection('K-Drama', filterItemsByChips(kdramaList), 'k-drama', {
                onLoadMore: handleLoadMoreSeries.bind(null, 'k-drama'),
              })
            ) : (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-neutral-500">No K-Dramas match the selected filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVj('all');
                    setSelectedGenre('all');
                  }}
                  className="px-4 h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Real-time 8-slide Hot New Movies Carousel (title on poster only) */}
            <HeroCarousel
              items={hotSlides}
              lockedPass={!passStatus.hasActivePass}
              onPlay={handleOpenItem}
            />

            {/* Resume Watching */}
            {continueWatching.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-[#E53946]" />
                  <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-900 dark:text-white">
                    Resume Watching
                  </h2>
                </div>
                <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-3">
                  {continueWatching.map(({ item, progress }) => (
                    <MediaCard
                      key={item.id}
                      item={item}
                      progress={progress}
                      lockedAdult={item.isAdult && !passStatus.hasAdultAccess}
                      lockedPass={!passStatus.hasActivePass}
                      isLiked={Boolean(likedIds[item.id])}
                      isFavorited={Boolean(favoriteItems[item.id])}
                      onSelect={handleOpenItem}
                      onPlay={handleOpenItem}
                      onDownload={handleQuickDownload}
                      onToggleLike={handleToggleLike}
                      onToggleFavorite={handleToggleFavorite}
                      onShare={(it) => setShareState({ open: true, item: it })}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Going-Down Category Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                { id: 'all', label: 'All Sections' },
                { id: 'new', label: 'New Releases' },
                { id: 'movies', label: 'Movies' },
                { id: 'series', label: 'Series' },
                { id: 'k-drama', label: 'K-Drama' },
                { id: 'adult', label: '18+ Adults' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setHomeSectionFilter(t.id as typeof homeSectionFilter)}
                  className={`px-4 h-9 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    homeSectionFilter === t.id
                      ? t.id === 'adult'
                        ? 'bg-[#E53946] text-white'
                        : 'bg-[#F5B324] text-[#0B0D11]'
                      : 'bg-neutral-200/70 dark:bg-[#171B24] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-300/70 dark:hover:bg-white/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {(homeSectionFilter === 'all' || homeSectionFilter === 'new') &&
              renderSection('New Releases', newReleases.slice(0, 6), 'new')}
            {(homeSectionFilter === 'all' || homeSectionFilter === 'movies') &&
              renderSection('Movies', moviesList.slice(0, 6), 'movies', {
                total: totals.movies,
                onLoadMore: () => setActiveTab('movies'),
              })}
            {(homeSectionFilter === 'all' || homeSectionFilter === 'series') &&
              renderSection('Series', seriesList.slice(0, 6), 'series', {
                total: totals.series,
                onLoadMore: () => setActiveTab('series'),
              })}
            {(homeSectionFilter === 'all' || homeSectionFilter === 'k-drama') &&
              renderSection('K-Drama', kdramaList.slice(0, 6), 'k-drama', {
                onLoadMore: () => setActiveTab('k-drama'),
              })}
            {(homeSectionFilter === 'all' || homeSectionFilter === 'adult') && renderAdultSection()}

            <PWAInstallSection />
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto w-full px-3.5 sm:px-6 mt-12 pt-6 pb-4 border-t border-neutral-200 dark:border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs text-neutral-500 dark:text-neutral-400">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {(['terms', 'conditions', 'privacy', 'refund', 'support'] as LegalDocKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLegalDoc(key)}
                  className="capitalize hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  {key === 'privacy' ? 'Privacy Policy' : key === 'refund' ? 'Refund Policy' : key}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShareState({ open: true, item: null })}
                className="inline-flex items-center gap-1 hover:text-[#D99100] dark:hover:text-[#F5B324] transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share App
              </button>
            </div>
            <p className="text-neutral-600 dark:text-neutral-400 font-medium">
              Created by <span className="text-neutral-900 dark:text-white font-semibold">KBR ENTERPRISE</span>
            </p>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setHelplineOpen(true)}
              className="inline-flex items-center gap-1.5 font-semibold text-[#D99100] dark:text-[#F5B324] hover:underline cursor-pointer"
            >
              <Headphones className="w-3.5 h-3.5" />
              Helpline
            </button>
            <span className="font-mono-nums text-neutral-500">{APP_VERSION}</span>
          </div>
        </div>
      </footer>

      {/* Pop-up Helpline word floating bottom right */}
      <button
        type="button"
        onClick={() => setHelplineOpen(true)}
        className="fixed bottom-20 right-3.5 z-30 inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-white/95 dark:bg-[#171B24]/95 border border-neutral-200 dark:border-white/15 shadow-lg text-xs font-bold text-[#D99100] dark:text-[#F5B324] hover:scale-[1.03] transition-transform cursor-pointer"
      >
        <Headphones className="w-3.5 h-3.5" />
        Helpline
      </button>

      {oneTapVisible && !firebaseUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
          onClick={() => {
            setOneTapVisible(false);
            sessionStorage.setItem('ug_onetap_dismissed', '1');
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="get-started-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white/92 dark:bg-[#121620]/88 backdrop-blur-xl border border-neutral-200/90 dark:border-white/15 shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <LogoMark compact />
              <button
                type="button"
                onClick={() => {
                  setOneTapVisible(false);
                  sessionStorage.setItem('ug_onetap_dismissed', '1');
                }}
                aria-label="Close get started sign in menu"
                className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-white/10 hover:bg-neutral-200 dark:hover:bg-white/20 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <h2
                id="get-started-title"
                className="font-display text-2xl font-bold text-neutral-900 dark:text-white tracking-tight"
              >
                Get Started
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                Sign in to unlock your pass, sync watch history, and stream Ugandan movies, series &amp; K-dramas across all your devices.
              </p>
            </div>

            <div className="space-y-2.5 text-xs text-neutral-700 dark:text-neutral-200">
              <div className="flex items-center gap-2.5">
                <Ticket className="w-4 h-4 text-[#F5B324] shrink-0" />
                <span>Instant Mobile Money, Card &amp; Code pass unlock</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Download className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Offline downloads &amp; synced resume playback</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#F5B324] shrink-0" />
                <span>One account across phone, tablet &amp; Smart TV</span>
              </div>
            </div>

            {authToast && (
              <p className="text-xs font-medium text-[#E53946]">{authToast}</p>
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handleSignIn}
                className="w-full h-12 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold shadow-lg inline-flex items-center justify-center gap-2.5 transition-transform active:scale-[0.99] cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                Get Started with Google
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOneTapVisible(false);
                    sessionStorage.setItem('ug_onetap_dismissed', '1');
                    setPlansModal({ open: true, focusAdult: false, mode: 'plans' });
                  }}
                  className="h-10 rounded-xl border border-neutral-300 dark:border-white/15 hover:border-[#F5B324] text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer"
                >
                  Plans &amp; Codes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOneTapVisible(false);
                    sessionStorage.setItem('ug_onetap_dismissed', '1');
                  }}
                  className="h-10 rounded-xl bg-neutral-100 dark:bg-white/10 hover:bg-neutral-200 dark:hover:bg-white/15 text-xs font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                >
                  Browse First
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      <BottomNav activeTab={activeTab} onChangeTab={setActiveTab} />

      {actionToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[65] max-w-[92vw] px-4 py-2 rounded-full bg-neutral-900/95 dark:bg-white/95 text-white dark:text-[#0B0D11] text-xs font-semibold shadow-xl flex items-center gap-2">
          <span className="truncate">{actionToast}</span>
        </div>
      )}

      {playerItem && (
        <VideoPlayerModal
          item={playerItem.item}
          autoPlay={playerItem.autoPlay}
          savedProgress={progressMap[playerItem.item.id]}
          hasActivePass={
            playerItem.item.isAdult ? passStatus.hasAdultAccess : passStatus.hasActivePass
          }
          canDownload={
            playerItem.item.isAdult
              ? passStatus.hasAdultAccess && passStatus.canDownload
              : canDownload
          }
          downloadsLabel={downloadsLabel}
          overrideUrl={overridesById[playerItem.item.id]?.videoUrl}
          isLiked={Boolean(likedIds[playerItem.item.id] || likedIds[toSafeId(playerItem.item.id)])}
          isFavorited={Boolean(
            favoriteItems[playerItem.item.id] || favoriteItems[toSafeId(playerItem.item.id)]
          )}
          onClose={() => setPlayerItem(null)}
          onSaveProgress={handleSaveProgress}
          onDownload={handleDownload}
          onToggleLike={handleToggleLike}
          onToggleFavorite={handleToggleFavorite}
          onOpenPlans={(adultOnly) => {
            setPlayerItem(null);
            setPlansModal({ open: true, focusAdult: Boolean(adultOnly), mode: 'plans' });
          }}
          onOpenRedeemCode={() => {
            setPlayerItem(null);
            setPlansModal({ open: true, focusAdult: false, mode: 'redeem' });
          }}
          onOpenHelpline={() => setHelplineOpen(true)}
          onShare={(it) => setShareState({ open: true, item: it })}
          onRemoveBrokenItem={handleRemoveBrokenItem}
        />
      )}

      {plansModal.open && (
        <SubscriptionModal
          userProfile={userProfile}
          focusAdult={plansModal.focusAdult}
          initialMode={plansModal.mode}
          onClose={() => setPlansModal({ open: false, focusAdult: false, mode: 'plans' })}
          onRequireSignIn={handleSignIn}
          onVoucherRedeemed={(planName) => {
            showToast(`Activated: ${planName}`);
            if (firebaseUser) loadUserProfile(firebaseUser);
          }}
          onPaymentActivated={(planName) => {
            showToast(`${planName} unlocked! All movies & series are active.`);
            if (firebaseUser) loadUserProfile(firebaseUser);
          }}
        />
      )}

      <MenuDrawer
        open={menuOpen}
        darkMode={darkMode}
        userProfile={userProfile}
        downloads={downloads}
        history={Object.values(progressMap)}
        favorites={Object.values(favoriteItems)}
        likesCount={Object.keys(likedIds).filter((k) => likedIds[k]).length}
        onClose={() => setMenuOpen(false)}
        onToggleTheme={() => setDarkMode((v) => !v)}
        onOpenEditProfile={() => setActiveTab('profile')}
        onOpenHelpline={() => setHelplineOpen(true)}
        onOpenShare={() => setShareState({ open: true, item: null })}
        onOpenPlans={() => setPlansModal({ open: true, focusAdult: false })}
        onPlayItem={handleOpenItem}
        onRequireSignIn={handleSignIn}
        onOpenGetStarted={() => {
          sessionStorage.removeItem('ug_onetap_dismissed');
          setOneTapVisible(true);
        }}
      />

      <NotificationsPanel
        open={notifOpen}
        notifications={notifications}
        unreadCount={unreadCount}
        onClose={() => setNotifOpen(false)}
        onMarkAllRead={() => {
          setSeenNotifCount(notifications.length);
          localStorage.setItem(SEEN_NOTIFS_KEY, String(notifications.length));
        }}
        onEnablePush={() => {
          if (typeof window !== 'undefined' && 'Notification' in window) {
            Notification.requestPermission().catch(() => {});
          }
        }}
      />

      <ShareModal
        open={shareState.open}
        item={shareState.item}
        onClose={() => setShareState({ open: false, item: null })}
      />

      <HelplineModal open={helplineOpen} onClose={() => setHelplineOpen(false)} />

      <LegalModal docKey={legalDoc} onClose={() => setLegalDoc(null)} />

      <AdminConsole
        open={consoleOpen}
        currentEmail={firebaseUser?.email || null}
        emailVerified={Boolean(firebaseUser?.emailVerified)}
        onClose={() => setConsoleOpen(false)}
        onRequireSignIn={handleSignIn}
        onOverridesChanged={loadOverrides}
        onCacheCleared={() => {
          loadCatalog();
          loadOverrides();
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <UGstreamApp />
    </ErrorBoundary>
  );
}
