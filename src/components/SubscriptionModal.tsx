import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  Smartphone,
  Ticket,
  UserCheck,
  X,
} from 'lucide-react';
import { doc, runTransaction, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { SUBSCRIPTION_TIERS, formatUgx, getPlanById } from '../data/plans';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  activateVerifiedPaymentPass,
  claimPendingGrantsForUser,
  clearPendingPaymentRef,
  savePendingPaymentRef,
} from '../lib/activatePass';
import { parseUgPhone, type MobileNetwork } from '../lib/ugPhone';
import type { CheckoutPlanId, SubscriptionTier, UserProfile, VoucherRecord } from '../types';

const LAST_PHONE_KEY = 'ugstream_last_phone_v1';

interface SubscriptionModalProps {
  userProfile: UserProfile | null;
  focusAdult?: boolean;
  initialMode?: 'plans' | 'redeem';
  onClose: () => void;
  onRequireSignIn: () => void;
  onVoucherRedeemed?: (planName: string) => void;
  onPaymentActivated?: (planName: string) => void;
}

interface ReceiptState {
  reference: string;
  planId: CheckoutPlanId;
  message: string;
  amountUgx: number;
  planName: string;
  phoneUsed: string;
  networkLabel: string;
  configured: boolean;
  checkoutUrl?: string;
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ tel?: string[] }>>;
  };
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  userProfile,
  focusAdult = false,
  initialMode = 'plans',
  onClose,
  onRequireSignIn,
  onVoucherRedeemed,
  onPaymentActivated,
}) => {
  const [step, setStep] = useState<'plans' | 'phone' | 'waiting' | 'redeem'>(
    initialMode === 'redeem' ? 'redeem' : focusAdult ? 'phone' : 'plans'
  );
  const [selectedId, setSelectedId] = useState<CheckoutPlanId>(focusAdult ? 'pass_adult_1m' : 'pass_1w');
  const [payMode, setPayMode] = useState<'momo' | 'card'>('momo');
  const [manualNetwork, setManualNetwork] = useState<MobileNetwork | null>(null);
  const [phone, setPhone] = useState<string>(() => {
    const saved = userProfile?.phone || (typeof window !== 'undefined' ? localStorage.getItem(LAST_PHONE_KEY) || '' : '');
    return saved ? parseUgPhone(saved).display : '';
  });
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);
  const [pollStatus, setPollStatus] = useState<'waiting' | 'completed' | 'failed'>('waiting');
  const [checkingNow, setCheckingNow] = useState(false);
  const [unlockNote, setUnlockNote] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState('');

  const handleRedeemVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setRedeemSuccess('');
    if (!userProfile) {
      setErrorMsg('Please sign in with Google first to redeem your activation code.');
      return;
    }
    const cleanCode = voucherCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 4) {
      setErrorMsg('Enter a valid activation code (e.g. UGS-AB12-CD34).');
      return;
    }
    setRedeeming(true);
    try {
      const activatedLabel = await runTransaction(db, async (tx) => {
        const vRef = doc(db, 'vouchers', cleanCode);
        const uRef = doc(db, 'users', userProfile.uid);
        const vSnap = await tx.get(vRef);
        if (!vSnap.exists()) {
          throw new Error('Code not found. Please check the spelling and try again.');
        }
        const vData = vSnap.data() as VoucherRecord;
        if (vData.isUsed) {
          throw new Error('This activation code has already been redeemed.');
        }
        const planMeta = getPlanById(vData.planId);
        const expiresAt = Date.now() + (vData.durationHours || planMeta?.durationHours || 24) * 3600 * 1000;

        tx.update(vRef, {
          isUsed: true,
          redeemedBy: userProfile.uid,
          redeemedEmail: userProfile.email,
          redeemedAt: serverTimestamp(),
        });

        if (vData.isAdult) {
          tx.update(uRef, {
            adultAccess: true,
            adultExpiresAt: expiresAt,
            lastVoucherCode: cleanCode,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(uRef, {
            subscriptionPlanId: vData.planId,
            subscriptionExpiresAt: expiresAt,
            downloadsUnlimited: vData.downloadLimit === null,
            downloadsRemaining: vData.downloadLimit ?? 9999,
            lastVoucherCode: cleanCode,
            updatedAt: serverTimestamp(),
          });
        }
        return planMeta?.name || vData.planId;
      });
      setRedeemSuccess(`Activated! Your "${activatedLabel}" pass is now live.`);
      setVoucherCode('');
      onVoucherRedeemed?.(activatedLabel);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not redeem code right now.';
      setErrorMsg(msg.includes('permission') ? 'Could not verify this code right now. Please confirm it is unused or contact Helpline 0740523878.' : msg);
    } finally {
      setRedeeming(false);
    }
  };

  const canPickContact =
    typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithContacts).contacts?.select);

  // If user logs in while modal is open and profile has a saved phone, auto-fill it
  useEffect(() => {
    if (!phone && userProfile?.phone) {
      setPhone(parseUgPhone(userProfile.phone).display);
    }
  }, [userProfile?.phone, phone]);

  const parsedPhone = useMemo(() => parseUgPhone(phone), [phone]);
  const activeNetwork: MobileNetwork | null = manualNetwork || parsedPhone.network;
  const effectiveMethod: 'mtn' | 'airtel' | 'card' =
    payMode === 'card' ? 'card' : activeNetwork || 'mtn';

  const selectedPlan: SubscriptionTier =
    SUBSCRIPTION_TIERS.find((t) => t.id === selectedId) || SUBSCRIPTION_TIERS[2];

  const verifyAndUnlock = async (ref: string, planId: CheckoutPlanId, planLabel: string) => {
    if (!userProfile) return false;
    const res = await fetch(`/api/payments/status/${encodeURIComponent(ref)}`);
    const data = (await res.json()) as { status?: string };
    const st = (data.status || '').toLowerCase();
    if (st === 'completed' || st === 'success' || st === 'paid') {
      try {
        const result = await activateVerifiedPaymentPass({
          uid: userProfile.uid,
          paymentRef: ref,
          fallbackPlanId: planId,
        });
        setPollStatus('completed');
        setUnlockNote(`${result.planName || planLabel} unlocked! All movies & series are now open.`);
        onPaymentActivated?.(result.planName || planLabel);
        return true;
      } catch (err) {
        setUnlockNote(
          err instanceof Error
            ? `Payment confirmed (${err.message}). Refreshing your pass...`
            : 'Payment confirmed! Refreshing your pass...'
        );
        setPollStatus('completed');
        onPaymentActivated?.(planLabel);
        return true;
      }
    }
    if (st === 'failed' || st === 'rejected' || st === 'cancelled') {
      clearPendingPaymentRef();
      setPollStatus('failed');
      return true;
    }
    return false;
  };

  // Poll payment confirmation status ONLY when live gateway actually initiated a PIN prompt or Card checkout
  useEffect(() => {
    if (step !== 'waiting' || !receipt?.reference || !receipt.configured || !userProfile) return;
    let active = true;
    const interval = window.setInterval(async () => {
      try {
        const done = await verifyAndUnlock(receipt.reference, receipt.planId, receipt.planName);
        if (done && active) {
          window.clearInterval(interval);
        }
      } catch {
        // Keep waiting quietly
      }
    }, 4500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [step, receipt?.reference, receipt?.configured, userProfile?.uid]);

  const handleSelectPlan = (tier: SubscriptionTier) => {
    setSelectedId(tier.id);
    setErrorMsg('');
    setStep('phone');
  };

  const handlePhoneChange = (value: string) => {
    const next = parseUgPhone(value);
    setPhone(next.display);
    setManualNetwork(null); // Re-enable auto-detection as user edits number
    if (errorMsg) setErrorMsg('');
  };

  const handlePickFromPhone = async () => {
    const nav = navigator as NavigatorWithContacts;
    if (!nav.contacts?.select) return;
    try {
      const results = await nav.contacts.select(['tel'], { multiple: false });
      const chosen = results?.[0]?.tel?.[0];
      if (chosen) {
        handlePhoneChange(chosen);
      }
    } catch {
      // User dismissed picker
    }
  };

  const handleCopyRef = async (ref: string) => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setErrorCode('');

    if (!userProfile) {
      setErrorMsg('Please sign in with Google first to link this pass to your account.');
      return;
    }
    if (selectedPlan.isAdult && !ageConfirmed) {
      setErrorMsg('Please confirm that you are 18 years or older to unlock this pass.');
      return;
    }
    if (payMode === 'momo' && !parsedPhone.isValid) {
      setErrorMsg(
        'Enter a valid 10-digit Ugandan Mobile Money number (MTN: 077/078/076/079/039 · Airtel: 075/070/074).'
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          method: payMode === 'card' ? 'card' : manualNetwork || 'auto',
          phone: payMode === 'card' ? '' : parsedPhone.intl,
          userId: userProfile.uid,
          email: userProfile.email,
        }),
      });

      const data = (await response.json()) as {
        reference?: string;
        status?: string;
        method?: 'mtn' | 'airtel' | 'card';
        phoneLocal?: string;
        configured?: boolean;
        message?: string;
        error?: string;
        code?: string;
        checkoutUrl?: string;
      };

      if (!response.ok || !data.reference) {
        setErrorCode(data.code || '');
        setErrorMsg(data.error || 'Could not start payment right now. Please try again.');
        return;
      }

      // Remember phone only after the gateway accepts it (avoid saving a blocked number)
      if (payMode === 'momo' && parsedPhone.local) {
        try {
          localStorage.setItem(LAST_PHONE_KEY, parsedPhone.local);
        } catch {
          // Ignore quota
        }
        if (userProfile.phone !== parsedPhone.local) {
          await updateDoc(doc(db, 'users', userProfile.uid), {
            phone: parsedPhone.local,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        // Also auto-claim if owner pre-granted a pass to this phone number
        claimPendingGrantsForUser(userProfile, parsedPhone.local)
          .then((claimed) => {
            if (claimed.claimedCount > 0) {
              onPaymentActivated?.(claimed.lastPlanName || selectedPlan.name);
            }
          })
          .catch(() => {});
      }

      const resolvedMethod = data.method || effectiveMethod;
      const isLiveGateway = data.configured === true;

      try {
        await setDoc(doc(db, 'payments', data.reference), {
          uid: userProfile.uid,
          email: userProfile.email,
          planId: selectedPlan.id,
          amountUgx: selectedPlan.priceUgx,
          phone: payMode === 'card' ? '' : (data.phoneLocal || parsedPhone.local).slice(0, 32),
          method: resolvedMethod,
          reference: data.reference,
          status: isLiveGateway ? 'pending' : 'pending_verification',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `payments/${data.reference}`);
      }

      if (isLiveGateway) {
        savePendingPaymentRef({
          reference: data.reference,
          planId: selectedPlan.id,
          uid: userProfile.uid,
          method: resolvedMethod,
          createdAtMs: Date.now(),
        });
      }

      if (data.checkoutUrl) {
        const a = document.createElement('a');
        a.href = data.checkoutUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
      }

      const networkLabel =
        resolvedMethod === 'airtel' ? 'Airtel Money' : resolvedMethod === 'mtn' ? 'MTN MoMo' : 'Card';

      setReceipt({
        reference: data.reference,
        planId: selectedPlan.id,
        message:
          data.message ||
          (isLiveGateway
            ? 'Check your phone and enter your Mobile Money PIN to confirm payment.'
            : 'Automatic Mobile Money PIN prompts are not yet connected. Send your reference on WhatsApp to 0740523878 for instant activation.'),
        amountUgx: selectedPlan.priceUgx,
        planName: selectedPlan.name,
        phoneUsed: payMode === 'card' ? '' : parsedPhone.display,
        networkLabel,
        configured: isLiveGateway,
        checkoutUrl: data.checkoutUrl,
      });
      setPollStatus('waiting');
      setUnlockNote('');
      setStep('waiting');
    } catch {
      setErrorMsg('Network error starting checkout. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-5">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#11141B] border border-neutral-200 dark:border-white/10 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-neutral-200 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            {step === 'phone' && (
              <button
                type="button"
                onClick={() => setStep('plans')}
                aria-label="Back to plans"
                className="w-8 h-8 rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-neutral-900 dark:text-white truncate">
                {step === 'plans'
                  ? 'Choose a Plan to Watch'
                  : step === 'phone'
                    ? `Pay ${formatUgx(selectedPlan.priceUgx)}`
                    : receipt?.configured
                      ? 'Confirm on Your Phone'
                      : step === 'redeem'
                        ? 'Redeem Activation Code'
                        : 'Request Saved — Activate Now'}
              </h2>
              <p className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400 truncate">
                {step === 'plans'
                  ? 'Tap any plan to pay or redeem a voucher code'
                  : step === 'redeem'
                    ? 'Enter your UGstream voucher code to unlock immediately'
                    : `${selectedPlan.name} · ${selectedPlan.durationLabel} · ${selectedPlan.downloadsLabel}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {step === 'plans' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setRedeemSuccess('');
                  setStep('redeem');
                }}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-[#F5B324] text-[11px] font-bold cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5" />
                Have a Code?
              </button>
            )}
            {step === 'redeem' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setStep('plans');
                }}
                className="px-2.5 h-8 rounded-lg bg-neutral-100 dark:bg-white/10 text-xs font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer"
              >
                View Plans
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payment modal"
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Redeem Voucher / Activation Code Step */}
        {step === 'redeem' && (
          <form onSubmit={handleRedeemVoucher} className="p-5 sm:p-8 max-w-md mx-auto space-y-4">
            {!userProfile && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <p className="text-xs text-amber-800 dark:text-amber-200">
                  Sign in with Google to attach the unlocked pass to your account.
                </p>
                <button
                  type="button"
                  onClick={onRequireSignIn}
                  className="px-3 h-8 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            )}

            <div className="text-center space-y-1">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 text-[#F5B324] flex items-center justify-center">
                <Ticket className="w-6 h-6" />
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Bought a voucher on WhatsApp or from an agent? Enter the code below for instant access.
              </p>
            </div>

            <input
              type="text"
              autoFocus
              value={voucherCode}
              onChange={(e) => {
                setVoucherCode(e.target.value.toUpperCase());
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="UGS-XXXX-XXXX"
              required
              className="w-full h-12 px-4 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-300 dark:border-white/15 text-center text-base font-mono-nums tracking-wider uppercase text-neutral-900 dark:text-white focus:outline-none focus:border-[#F5B324]"
            />

            {errorMsg && (
              <p className="text-xs font-medium text-[#E53946] text-center">{errorMsg}</p>
            )}
            {redeemSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 text-center space-y-2">
                <p>{redeemSuccess}</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 h-8 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  Start Watching
                </button>
              </div>
            )}

            {!redeemSuccess && (
              <button
                type="submit"
                disabled={redeeming}
                className="w-full h-11 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {redeeming && <Loader2 className="w-4 h-4 animate-spin" />}
                {redeeming ? 'Activating...' : 'Activate Code'}
              </button>
            )}

            <div className="text-center pt-1">
              <a
                href={`https://wa.me/256740523878?text=${encodeURIComponent('Hello UGstream, I would like to buy an activation code.')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Need a code? Buy on WhatsApp (0740523878)
              </a>
            </div>
          </form>
        )}

        {/* Step 1: 2x3 compact mobile grid for 6 standard tiers + clean full-width 18+ pass */}
        {step === 'plans' && (
          <div className="p-3 sm:p-6 grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
            {SUBSCRIPTION_TIERS.map((tier) => (
              <button
                key={tier.id}
                type="button"
                onClick={() => handleSelectPlan(tier)}
                className={`text-left p-3 sm:p-4 rounded-xl border transition-colors flex justify-between cursor-pointer ${
                  tier.isAdult
                    ? 'col-span-2 lg:col-span-1 flex-row lg:flex-col items-center lg:items-stretch gap-3 border-[#E53946]/35 hover:border-[#E53946] bg-[#E53946]/[0.06] dark:bg-[#E53946]/10'
                    : 'flex-col border-neutral-200 dark:border-white/10 hover:border-emerald-500 dark:hover:border-emerald-400 bg-neutral-50/70 dark:bg-[#171B24]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-1 leading-tight">
                      {tier.isAdult && <Lock className="w-3.5 h-3.5 text-[#E53946] shrink-0" />}
                      <span className="truncate">{tier.name}</span>
                    </span>
                    {tier.highlight && (
                      <span className="text-[9px] sm:text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 leading-tight">
                        {tier.highlight}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[10px] sm:text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
                    {tier.durationLabel} · {tier.downloadsLabel}
                  </div>
                  <div className="mt-2 sm:mt-3 font-display text-lg sm:text-2xl font-bold tabular-nums text-neutral-900 dark:text-white leading-none">
                    {formatUgx(tier.priceUgx)}
                  </div>
                </div>
                <div
                  className={`rounded-lg text-white text-[11px] sm:text-xs font-bold flex items-center justify-center shrink-0 ${
                    tier.isAdult
                      ? 'px-4 lg:w-full h-9 lg:mt-4 bg-[#E53946] hover:bg-red-600'
                      : 'w-full h-8 sm:h-9 mt-3 sm:mt-4 bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  Select & Pay
                </div>
              </button>
            ))}
            <div className="col-span-2 lg:col-span-3 pt-1 flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setErrorCode('');
                  setRedeemSuccess('');
                  setStep('redeem');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-[#F5B324] hover:underline cursor-pointer py-1"
              >
                <Ticket className="w-3.5 h-3.5" />
                Have a voucher or activation code? Redeem here
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Single smart phone input with automatic MTN/Airtel detection */}
        {step === 'phone' && (
          <form onSubmit={handlePay} className="p-4 sm:p-7 space-y-4 max-w-lg mx-auto">
            {!userProfile && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <p className="text-xs text-amber-800 dark:text-amber-200">
                  Sign in so your paid pass stays linked to your account.
                </p>
                <button
                  type="button"
                  onClick={onRequireSignIn}
                  className="px-3 h-8 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* Mode switch: Mobile Money (auto-detect), Card, or Redeem Code */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPayMode('momo')}
                className={`h-10 rounded-xl border text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                  payMode === 'momo'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-300'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">MoMo</span>
              </button>
              <button
                type="button"
                onClick={() => setPayMode('card')}
                className={`h-10 rounded-xl border text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                  payMode === 'card'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-300'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span>Card</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setErrorCode('');
                  setRedeemSuccess('');
                  setStep('redeem');
                }}
                className="h-10 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-[#F5B324] text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Code</span>
              </button>
            </div>

            {payMode === 'momo' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ug-momo-phone"
                    className="text-sm font-semibold text-neutral-900 dark:text-white"
                  >
                    Phone Number
                  </label>
                  {canPickContact && (
                    <button
                      type="button"
                      onClick={handlePickFromPhone}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Pick from phone
                    </button>
                  )}
                </div>

                <div className="relative">
                  <input
                    id="ug-momo-phone"
                    name="tel"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    autoFocus
                    value={phone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="0772 123 456 or +256..."
                    required
                    className={`w-full h-12 pl-4 pr-28 rounded-xl bg-neutral-100 dark:bg-[#191D26] border text-base font-mono-nums text-neutral-900 dark:text-white focus:outline-none ${
                      parsedPhone.isValid
                        ? 'border-emerald-500'
                        : 'border-neutral-300 dark:border-white/15 focus:border-emerald-500'
                    }`}
                  />

                  {/* Live auto-detected network indicator */}
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                    {activeNetwork === 'mtn' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-400 text-[#0B0D11] text-[10px] font-extrabold">
                        MTN MoMo
                      </span>
                    ) : activeNetwork === 'airtel' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-600 text-white text-[10px] font-extrabold">
                        Airtel
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-neutral-400">
                        Auto-detect
                      </span>
                    )}
                  </div>
                </div>

                {/* Live feedback + optional manual override for ported numbers */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span>
                    {parsedPhone.isValid && activeNetwork
                      ? `Detected ${activeNetwork === 'mtn' ? 'MTN MoMo' : 'Airtel Money'} · Ready to pay`
                      : parsedPhone.local.length >= 3 && !parsedPhone.network
                        ? 'Check prefix (MTN: 077/078/076/079 · Airtel: 075/070/074)'
                        : 'Network is detected automatically as you type'}
                  </span>
                  {parsedPhone.local.length >= 3 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setManualNetwork('mtn')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          activeNetwork === 'mtn'
                            ? 'bg-amber-400 text-[#0B0D11]'
                            : 'bg-neutral-200 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        MTN
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualNetwork('airtel')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          activeNetwork === 'airtel'
                            ? 'bg-red-600 text-white'
                            : 'bg-neutral-200 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        Airtel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {selectedPlan.isAdult && (
              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#E53946]/10 border border-[#E53946]/30 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(e) => setAgeConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#E53946]"
                />
                <span className="text-xs text-neutral-800 dark:text-neutral-200">
                  I confirm I am at least <strong>18 years old</strong>.
                </span>
              </label>
            )}

            {errorMsg && (
              <div
                className={`p-3 rounded-xl border space-y-2.5 ${
                  errorCode === 'NUMBER_COOLDOWN'
                    ? 'bg-amber-500/10 border-amber-500/35'
                    : 'bg-[#E53946]/10 border-[#E53946]/25'
                }`}
              >
                <div
                  className={`flex items-start gap-2 text-xs font-medium ${
                    errorCode === 'NUMBER_COOLDOWN'
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-[#E53946]'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {errorCode === 'NUMBER_COOLDOWN' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPhone('');
                          setManualNetwork(null);
                          setErrorMsg('');
                          setErrorCode('');
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B0D11] bg-[#F5B324] hover:bg-amber-400 px-2.5 h-7 rounded-lg cursor-pointer"
                      >
                        Use Another Number
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPayMode('card');
                          setErrorMsg('');
                          setErrorCode('');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-800 dark:text-white bg-neutral-200 dark:bg-white/10 hover:bg-neutral-300 dark:hover:bg-white/20 px-2.5 h-7 rounded-lg cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Pay by Card
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setErrorCode('');
                          setStep('redeem');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-[#F5B324] hover:underline cursor-pointer"
                      >
                        <Ticket className="w-3.5 h-3.5" />
                        Redeem Code
                      </button>
                    </>
                  )}
                  <a
                    href={`https://wa.me/256740523878?text=${encodeURIComponent(
                      `Hello UGstream, I need help paying for ${selectedPlan.name} (${formatUgx(selectedPlan.priceUgx)}) using ${parsedPhone.display || 'Card'}.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    WhatsApp (0740523878)
                  </a>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting
                ? 'Starting Payment...'
                : `Pay ${formatUgx(selectedPlan.priceUgx)}${payMode === 'momo' && activeNetwork ? ` · ${activeNetwork === 'mtn' ? 'MTN' : 'Airtel'}` : ''}`}
            </button>
          </form>
        )}

        {/* Step 3: Honest waiting/activation screen */}
        {step === 'waiting' && receipt && (
          <div className="p-6 sm:p-9 text-center max-w-md mx-auto space-y-4">
            {!receipt.configured ? (
              <div className="w-16 h-16 mx-auto rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center">
                <AlertCircle className="w-8 h-8" />
              </div>
            ) : pollStatus === 'completed' ? (
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <Check className="w-9 h-9" />
              </div>
            ) : pollStatus === 'failed' ? (
              <div className="w-16 h-16 mx-auto rounded-full bg-red-500/15 text-red-500 flex items-center justify-center">
                <X className="w-9 h-9" />
              </div>
            ) : (
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            )}

            <h3 className="font-display text-xl font-bold text-neutral-900 dark:text-white">
              {!receipt.configured
                ? 'Automatic Prompt Not Connected'
                : pollStatus === 'completed'
                  ? 'All Movies Unlocked!'
                  : pollStatus === 'failed'
                    ? 'Payment Cancelled'
                    : receipt.checkoutUrl
                      ? 'Complete Card Payment'
                      : 'Waiting for Your PIN Prompt'}
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {!receipt.configured
                ? receipt.message
                : pollStatus === 'completed'
                  ? unlockNote || `Your ${receipt.planName} pass is active. Enjoy unlimited streaming!`
                  : receipt.phoneUsed
                    ? `We sent a ${receipt.networkLabel} prompt to ${receipt.phoneUsed}. Check your phone screen and enter your Mobile Money PIN to confirm ${formatUgx(receipt.amountUgx)}.`
                    : receipt.message}
            </p>
            {unlockNote && pollStatus !== 'completed' && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">{unlockNote}</p>
            )}

            <div className="rounded-xl bg-neutral-100 dark:bg-[#191D26] p-3.5 text-left space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Plan</span>
                <span className="font-semibold text-neutral-900 dark:text-white">{receipt.planName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Amount</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatUgx(receipt.amountUgx)}
                </span>
              </div>
              {receipt.phoneUsed && (
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-500">Number</span>
                  <span className="font-semibold text-neutral-900 dark:text-white font-mono-nums">
                    {receipt.phoneUsed} · {receipt.networkLabel}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Reference</span>
                <button
                  type="button"
                  onClick={() => handleCopyRef(receipt.reference)}
                  className="inline-flex items-center gap-1 font-mono-nums font-semibold text-neutral-900 dark:text-white hover:text-emerald-500 cursor-pointer"
                >
                  <span>{receipt.reference}</span>
                  {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 justify-center pt-1">
              {receipt.configured && pollStatus === 'waiting' && (
                <button
                  type="button"
                  disabled={checkingNow}
                  onClick={async () => {
                    setCheckingNow(true);
                    setUnlockNote('');
                    try {
                      const done = await verifyAndUnlock(receipt.reference, receipt.planId, receipt.planName);
                      if (!done) {
                        setUnlockNote('Still awaiting confirmation from mobile money. Approve the PIN prompt and tap Check again.');
                      }
                    } finally {
                      setCheckingNow(false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {checkingNow && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {checkingNow ? 'Checking...' : "I've Paid · Unlock Now"}
                </button>
              )}
              {receipt.checkoutUrl && pollStatus === 'waiting' && (
                <a
                  href={receipt.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-[#0B0D11] text-xs font-bold"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  Open Card Page
                </a>
              )}
              <a
                href={`https://wa.me/256740523878?text=${encodeURIComponent(
                  `Hello UGstream, please confirm my payment.\nPlan: ${receipt.planName} (${formatUgx(receipt.amountUgx)})\nNumber: ${receipt.phoneUsed || 'Card'} (${receipt.networkLabel})\nRef: ${receipt.reference}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                <Phone className="w-3.5 h-3.5" />
                {receipt.configured ? 'Need Help? WhatsApp' : 'Confirm on WhatsApp'}
              </a>
              <button
                type="button"
                onClick={onClose}
                className={`px-5 h-10 rounded-xl text-xs font-bold cursor-pointer ${
                  pollStatus === 'completed'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border border-neutral-300 dark:border-white/15 font-semibold text-neutral-800 dark:text-neutral-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                {pollStatus === 'completed' ? 'Start Watching' : 'Done'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
