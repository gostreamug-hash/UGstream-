import { getPlanById } from '../data/plans';
import { isAdminEmail } from './firebase';
import type { UserProfile } from '../types';

export const FREE_PREVIEW_SECONDS = 0; // Movies are locked until an active pass is confirmed

export interface PassStatus {
  hasActivePass: boolean;
  hasAdultAccess: boolean;
  canDownload: boolean;
  isExpired: boolean;
  isAdmin: boolean;
  remainingLabel: string;
  adultRemainingLabel: string;
  planName: string;
}

export function formatTimeRemaining(expiresAt?: number): string {
  if (!expiresAt || expiresAt <= 0) return 'No expiry';
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Expired';
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function getPassStatus(
  userProfile: UserProfile | null,
  adminEmail?: string | readonly string[]
): PassStatus {
  const extraAdmins = Array.isArray(adminEmail)
    ? adminEmail
    : adminEmail
      ? [adminEmail]
      : [];
  const isAdmin = Boolean(
    userProfile &&
      (isAdminEmail(userProfile.email) ||
        extraAdmins.some((e) => e.toLowerCase() === userProfile.email.toLowerCase()))
  );

  if (!userProfile) {
    return {
      hasActivePass: false,
      hasAdultAccess: false,
      canDownload: false,
      isExpired: false,
      isAdmin: false,
      remainingLabel: 'Locked · Pass Required',
      adultRemainingLabel: 'Locked · 30K pass',
      planName: 'Guest',
    };
  }

  const now = Date.now();
  const planObj = getPlanById(userProfile.subscriptionPlanId);
  const hasPaidPlan = userProfile.subscriptionPlanId !== 'free';
  const isExpired = Boolean(hasPaidPlan && userProfile.subscriptionExpiresAt && userProfile.subscriptionExpiresAt <= now);
  const hasActivePass = isAdmin || (hasPaidPlan && !isExpired);

  const hasAdultAccess =
    isAdmin ||
    Boolean(userProfile.adultAccess && (!userProfile.adultExpiresAt || userProfile.adultExpiresAt > now));

  const canDownload =
    isAdmin ||
    Boolean(hasActivePass && (userProfile.downloadsUnlimited || userProfile.downloadsRemaining > 0));

  const remainingLabel = isAdmin
    ? 'Owner Access'
    : !hasPaidPlan
      ? 'Locked · Pass Required'
      : isExpired
        ? 'Expired'
        : formatTimeRemaining(userProfile.subscriptionExpiresAt);

  const adultRemainingLabel = isAdmin
    ? 'Unlocked'
    : hasAdultAccess
      ? formatTimeRemaining(userProfile.adultExpiresAt)
      : 'Locked · UGX 30K';

  return {
    hasActivePass,
    hasAdultAccess,
    canDownload,
    isExpired,
    isAdmin,
    remainingLabel,
    adultRemainingLabel,
    planName: hasActivePass && planObj ? planObj.name : isExpired ? 'Expired Pass' : 'Free',
  };
}
