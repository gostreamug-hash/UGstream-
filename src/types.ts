export type MediaCategory = 'movies' | 'series' | 'k-drama' | 'adult';

export type NavTab = 'home' | 'movies' | 'series' | 'k-drama' | 'profile';

export type UserBadge =
  | 'Newcomer'
  | 'Founding Member'
  | 'Top Watcher'
  | 'Binge Champion'
  | 'VIP Cinema'
  | 'Verified Critic';

export type PlanId =
  | 'free'
  | 'pass_2h'
  | 'pass_1d'
  | 'pass_1w'
  | 'pass_2w'
  | 'pass_1m'
  | 'pass_3m';

export type CheckoutPlanId =
  | 'pass_2h'
  | 'pass_1d'
  | 'pass_1w'
  | 'pass_2w'
  | 'pass_1m'
  | 'pass_3m'
  | 'pass_adult_1m';

export interface SubscriptionTier {
  id: CheckoutPlanId;
  name: string;
  durationLabel: string;
  durationHours: number;
  priceUgx: number;
  shortPrice: string;
  downloadsLabel: string;
  downloadLimit: number | null;
  highlight?: string;
  isAdult?: boolean;
  features: string[];
}

export interface MediaEpisode {
  id: string;
  number: number;
  seasonNumber: number;
  title: string;
  duration: string;
  thumbnailUrl?: string;
  videoUrl?: string;
}

export interface MediaItem {
  id: string;
  title: string;
  kind: 'movie' | 'series';
  category: MediaCategory;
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
  downloadUrl?: string;
  episodes?: MediaEpisode[];
  isAdult?: boolean;
  source: 'live' | 'fallback' | 'vault';
}

export interface CatalogResponse {
  source: 'live' | 'unconfigured' | 'error';
  hot: MediaItem[];
  newReleases: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
  kDrama: MediaItem[];
  totals: {
    movies: number;
    series: number;
  };
  error?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  photoURL?: string;
  subscriptionPlanId: PlanId;
  subscriptionExpiresAt?: number;
  downloadsRemaining: number;
  downloadsUnlimited: boolean;
  adultAccess: boolean;
  adultExpiresAt?: number;
  badge: UserBadge;
  watchMinutes: number;
  downloadsCount: number;
  ratingsCount: number;
  isSuspended: boolean;
  lastVoucherCode?: string;
  lastPaymentRef?: string;
  lastGrantId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  badge: UserBadge;
  watchMinutes: number;
  updatedAt?: unknown;
}

export interface WatchProgress {
  uid: string;
  itemId: string;
  title: string;
  poster?: string;
  category: MediaCategory;
  currentTime: number;
  duration: number;
  updatedAt?: unknown;
}

export interface DownloadRecord {
  uid: string;
  itemId: string;
  title: string;
  poster?: string;
  category: MediaCategory;
  sizeLabel: string;
  createdAt?: unknown;
}

export interface SavedMediaRecord {
  uid: string;
  itemId: string;
  title: string;
  poster?: string;
  category: MediaCategory;
  kind?: 'movie' | 'series';
  year?: number;
  rating?: number;
  vj?: string;
  duration?: string;
  updatedAt?: unknown;
}

export interface VoucherRecord {
  code: string;
  planId: CheckoutPlanId;
  amountUgx: number;
  durationHours: number;
  downloadLimit: number | null;
  isAdult: boolean;
  isUsed: boolean;
  createdBy: string;
  redeemedBy?: string;
  redeemedEmail?: string;
  createdAt?: unknown;
  redeemedAt?: unknown;
}

export interface MediaOverride {
  itemId: string;
  title: string;
  videoUrl: string;
  poster?: string;
  category: MediaCategory;
  vj?: string;
  year?: number;
  description?: string;
  isAdult: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: 'release' | 'promo' | 'update' | 'alert';
  createdBy: string;
  createdAt?: { seconds?: number; toMillis?: () => number } | string;
}

export interface PaymentRecord {
  id: string;
  uid: string;
  email: string;
  planId: CheckoutPlanId;
  amountUgx: number;
  phone?: string;
  method: 'mtn' | 'airtel' | 'card';
  reference: string;
  status: 'pending' | 'pending_verification' | 'completed' | 'rejected';
  createdAt?: { seconds?: number; toMillis?: () => number } | string;
  updatedAt?: { seconds?: number; toMillis?: () => number } | string;
}

export interface AppRating {
  id: string;
  uid: string;
  displayName: string;
  stars: number;
  comment?: string;
  createdAt?: { seconds?: number; toMillis?: () => number } | string;
}

export interface PendingGrantRecord {
  grantId: string;
  targetType: 'email' | 'phone';
  targetValue: string;
  displayName?: string;
  planId: CheckoutPlanId;
  amountUgx: number;
  durationHours: number;
  downloadLimit: number | null;
  isAdult: boolean;
  badge?: UserBadge;
  claimed: boolean;
  claimedBy?: string;
  claimedEmail?: string;
  createdBy: string;
  createdAt?: unknown;
  claimedAt?: unknown;
}

export type LegalDocKey = 'terms' | 'conditions' | 'privacy' | 'refund' | 'support';
