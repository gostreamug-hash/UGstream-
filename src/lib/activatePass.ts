import { doc, getDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getPlanById } from '../data/plans';
import { db } from './firebase';
import { parseUgPhone } from './ugPhone';
import type { CheckoutPlanId, PaymentRecord, PendingGrantRecord, UserProfile } from '../types';

export const PENDING_PAYMENT_STORAGE_KEY = 'ugstream_pending_payment_v1';

export interface StoredPendingPayment {
  reference: string;
  planId: CheckoutPlanId;
  uid: string;
  method: 'mtn' | 'airtel' | 'card';
  createdAtMs: number;
}

export function savePendingPaymentRef(entry: StoredPendingPayment): void {
  try {
    localStorage.setItem(PENDING_PAYMENT_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota
  }
}

export function readPendingPaymentRef(): StoredPendingPayment | null {
  try {
    const raw = localStorage.getItem(PENDING_PAYMENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPendingPayment;
    if (!parsed?.reference || !parsed?.uid) return null;
    // Expire stored pending card payment after 12 hours
    if (Date.now() - (parsed.createdAtMs || 0) > 12 * 3600 * 1000) {
      localStorage.removeItem(PENDING_PAYMENT_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingPaymentRef(): void {
  try {
    localStorage.removeItem(PENDING_PAYMENT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

// Deterministic FNV-1a 64-bit safe ID for email pendingGrants
export function makeEmailGrantId(email: string): string {
  const clean = email.trim().toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  return `em_${part1}${part2}`;
}

export function makePhoneGrantId(phoneInput: string): { grantId: string; local: string } | null {
  const parsed = parseUgPhone(phoneInput);
  if (!parsed.isValid || !parsed.local) return null;
  return {
    grantId: `ph_${parsed.local}`,
    local: parsed.local,
  };
}

/**
 * Atomically marks a verified gateway payment as `completed` and unlocks all movies/series
 * (or 18+ Adult Vault) on `users/{uid}` in a single Firestore transaction.
 */
export async function activateVerifiedPaymentPass(params: {
  uid: string;
  paymentRef: string;
  fallbackPlanId?: CheckoutPlanId;
}): Promise<{ activated: boolean; alreadyCompleted?: boolean; planName: string }> {
  const { uid, paymentRef, fallbackPlanId } = params;
  const cleanRef = paymentRef.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanRef || !uid) {
    throw new Error('Missing payment reference or user account.');
  }

  let promotedBadge = false;
  const result = await runTransaction(db, async (tx) => {
    const payRef = doc(db, 'payments', cleanRef);
    const userRef = doc(db, 'users', uid);

    const paySnap = await tx.get(payRef);
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) {
      throw new Error('User profile not found.');
    }

    if (!paySnap.exists()) {
      throw new Error('Payment record not found in your account.');
    }

    const payData = paySnap.data() as PaymentRecord;
    const planId = (payData.planId || fallbackPlanId || 'pass_1w') as CheckoutPlanId;
    const plan = getPlanById(planId);
    const planName = plan?.name || planId;

    if (payData.status === 'completed') {
      return { activated: true, alreadyCompleted: true, planName };
    }
    if (payData.status !== 'pending') {
      return { activated: false, alreadyCompleted: false, planName };
    }

    const userData = userSnap.data() as UserProfile;
    const durationHours = plan?.durationHours || 24;
    const now = Date.now();

    tx.update(payRef, {
      status: 'completed',
      updatedAt: serverTimestamp(),
    });

    if (plan?.isAdult) {
      const currentExpiry =
        userData.adultAccess && userData.adultExpiresAt && userData.adultExpiresAt > now
          ? userData.adultExpiresAt
          : now;
      tx.update(userRef, {
        adultAccess: true,
        adultExpiresAt: currentExpiry + durationHours * 3600 * 1000,
        lastPaymentRef: cleanRef,
        updatedAt: serverTimestamp(),
      });
    } else {
      const nextExpiry = now + durationHours * 3600 * 1000;
      const updates: Record<string, unknown> = {
        subscriptionPlanId: planId,
        subscriptionExpiresAt: nextExpiry,
        downloadsUnlimited: plan ? plan.downloadLimit === null : true,
        downloadsRemaining: plan ? (plan.downloadLimit ?? 9999) : 9999,
        lastPaymentRef: cleanRef,
        updatedAt: serverTimestamp(),
      };
      if (planId === 'pass_3m' && userData.badge !== 'VIP Cinema') {
        updates.badge = 'VIP Cinema';
        promotedBadge = true;
      }
      tx.update(userRef, updates);
    }

    return { activated: true, alreadyCompleted: false, planName };
  });

  if (promotedBadge) {
    await updateDoc(doc(db, 'publicProfiles', uid), {
      badge: 'VIP Cinema',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  clearPendingPaymentRef();
  return result;
}

/**
 * Checks whether an admin pre-added a pass for this user's verified email or saved phone number
 * inside `pendingGrants/{grantId}`, and claims it atomically onto `users/{uid}`.
 */
export async function claimPendingGrantsForUser(
  userProfile: UserProfile,
  explicitPhone?: string
): Promise<{ claimedCount: number; lastPlanName: string }> {
  const candidateIds: string[] = [];
  if (userProfile.email) {
    candidateIds.push(makeEmailGrantId(userProfile.email));
  }
  const phoneSource = explicitPhone || userProfile.phone || '';
  const phoneGrant = makePhoneGrantId(phoneSource);
  if (phoneGrant) {
    candidateIds.push(phoneGrant.grantId);
  }

  let claimedCount = 0;
  let lastPlanName = '';

  for (const grantId of Array.from(new Set(candidateIds))) {
    try {
      const grantRef = doc(db, 'pendingGrants', grantId);
      const preSnap = await getDoc(grantRef);
      if (!preSnap.exists()) continue;
      const preData = preSnap.data() as PendingGrantRecord;
      if (preData.claimed) continue;

      let updatedBadge: string | null = null;
      const planName = await runTransaction(db, async (tx) => {
        const gSnap = await tx.get(grantRef);
        const uSnap = await tx.get(doc(db, 'users', userProfile.uid));
        if (!gSnap.exists() || !uSnap.exists()) return '';
        const gData = gSnap.data() as PendingGrantRecord;
        if (gData.claimed) return '';

        const uData = uSnap.data() as UserProfile;
        const plan = getPlanById(gData.planId);
        const now = Date.now();
        const durationHours = gData.durationHours || plan?.durationHours || 24;

        tx.update(grantRef, {
          claimed: true,
          claimedBy: userProfile.uid,
          claimedEmail: userProfile.email,
          claimedAt: serverTimestamp(),
        });

        if (gData.isAdult) {
          const base = uData.adultAccess && uData.adultExpiresAt && uData.adultExpiresAt > now ? uData.adultExpiresAt : now;
          const adultUpdates: Record<string, unknown> = {
            adultAccess: true,
            adultExpiresAt: base + durationHours * 3600 * 1000,
            lastGrantId: grantId,
            updatedAt: serverTimestamp(),
          };
          if (gData.targetType === 'phone' && uData.phone !== gData.targetValue) {
            adultUpdates.phone = gData.targetValue;
          }
          tx.update(doc(db, 'users', userProfile.uid), adultUpdates);
        } else {
          const nextUpdates: Record<string, unknown> = {
            subscriptionPlanId: gData.planId,
            subscriptionExpiresAt: now + durationHours * 3600 * 1000,
            downloadsUnlimited: gData.downloadLimit === null,
            downloadsRemaining: gData.downloadLimit ?? 9999,
            lastGrantId: grantId,
            updatedAt: serverTimestamp(),
          };
          if (gData.targetType === 'phone' && uData.phone !== gData.targetValue) {
            nextUpdates.phone = gData.targetValue;
          }
          if (gData.badge && gData.badge !== uData.badge) {
            nextUpdates.badge = gData.badge;
            updatedBadge = gData.badge;
          }
          tx.update(doc(db, 'users', userProfile.uid), nextUpdates);
        }

        return plan?.name || gData.planId;
      });

      if (planName) {
        claimedCount += 1;
        lastPlanName = planName;
        if (updatedBadge) {
          await updateDoc(doc(db, 'publicProfiles', userProfile.uid), {
            badge: updatedBadge,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    } catch {
      // Non-blocking per-grant check
    }
  }

  return { claimedCount, lastPlanName };
}
