import type { SubscriptionTier } from '../types';

export const SUBSCRIPTION_TIERS: SubscriptionTier[] = [
  {
    id: 'pass_2h',
    name: '2 Hours Express',
    durationLabel: '2 Hours',
    durationHours: 2,
    priceUgx: 1000,
    shortPrice: '1K',
    downloadsLabel: '4 downloads',
    downloadLimit: 4,
    features: ['Full HD streaming', '4 offline downloads', 'Resume where you stopped'],
  },
  {
    id: 'pass_1d',
    name: '1 Full Day',
    durationLabel: '24 Hours',
    durationHours: 24,
    priceUgx: 2000,
    shortPrice: '2K',
    downloadsLabel: '15 downloads',
    downloadLimit: 15,
    highlight: 'Popular',
    features: ['Movies, Series & K-Drama', '15 offline downloads', 'Ad-free HD player'],
  },
  {
    id: 'pass_1w',
    name: '1 Week Pass',
    durationLabel: '7 Days',
    durationHours: 24 * 7,
    priceUgx: 5000,
    shortPrice: '5K',
    downloadsLabel: 'Unlimited downloads',
    downloadLimit: null,
    highlight: 'Best Value',
    features: ['All Movies, Series & K-Drama', 'Unlimited downloads', 'Priority streaming speed'],
  },
  {
    id: 'pass_2w',
    name: '2 Weeks Pass',
    durationLabel: '14 Days',
    durationHours: 24 * 14,
    priceUgx: 9000,
    shortPrice: '9K',
    downloadsLabel: 'Unlimited downloads',
    downloadLimit: null,
    features: ['14 full days access', 'Unlimited downloads', 'Top Watcher badge boost'],
  },
  {
    id: 'pass_1m',
    name: '1 Month Standard',
    durationLabel: '30 Days',
    durationHours: 24 * 30,
    priceUgx: 18000,
    shortPrice: '18K',
    downloadsLabel: 'Unlimited downloads',
    downloadLimit: null,
    features: ['Full month streaming', 'Unlimited downloads', 'Early release notifications'],
  },
  {
    id: 'pass_3m',
    name: '3 Months VIP',
    durationLabel: '90 Days',
    durationHours: 24 * 90,
    priceUgx: 52000,
    shortPrice: '52K',
    downloadsLabel: 'Unlimited downloads',
    downloadLimit: null,
    highlight: 'VIP',
    features: ['90 days non-stop access', 'Unlimited downloads', 'VIP Cinema profile badge'],
  },
  {
    id: 'pass_adult_1m',
    name: '18+ Adult Section',
    durationLabel: '30 Days · 18+',
    durationHours: 24 * 30,
    priceUgx: 30000,
    shortPrice: '30K',
    downloadsLabel: 'Unlimited downloads',
    downloadLimit: null,
    isAdult: true,
    features: ['Private 18+ section unlock', 'Verified age-gated access', 'Encrypted watch history'],
  },
];

export function formatUgx(amount: number): string {
  return `UGX ${amount.toLocaleString('en-UG')}`;
}

export function getPlanById(planId: string): SubscriptionTier | undefined {
  return SUBSCRIPTION_TIERS.find((p) => p.id === planId);
}
