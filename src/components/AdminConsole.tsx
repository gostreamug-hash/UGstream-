import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Film,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Star,
  Ticket,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ADMIN_EMAIL, ADMIN_EMAILS, db, handleFirestoreError, isAdminEmail, OperationType } from '../lib/firebase';
import { makeEmailGrantId, makePhoneGrantId } from '../lib/activatePass';
import { parseUgPhone } from '../lib/ugPhone';
import { formatTimeRemaining } from '../lib/passStatus';
import { SUBSCRIPTION_TIERS, formatUgx, getPlanById } from '../data/plans';
import type {
  AppNotification,
  AppRating,
  CheckoutPlanId,
  MediaCategory,
  MediaOverride,
  PaymentRecord,
  PendingGrantRecord,
  PlanId,
  UserBadge,
  UserProfile,
  VoucherRecord,
} from '../types';

interface AdminConsoleProps {
  open: boolean;
  currentEmail: string | null;
  emailVerified: boolean;
  onClose: () => void;
  onRequireSignIn: () => void;
  onOverridesChanged?: () => void;
  onCacheCleared?: () => void;
}

const BADGES: UserBadge[] = [
  'Newcomer',
  'Founding Member',
  'Top Watcher',
  'Binge Champion',
  'VIP Cinema',
  'Verified Critic',
];

const PLANS: PlanId[] = ['free', 'pass_2h', 'pass_1d', 'pass_1w', 'pass_2w', 'pass_1m', 'pass_3m'];

function generateVoucherCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (n: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(n)))
      .map((b) => chars[b % chars.length])
      .join('');
  return `UGS-${rand(4)}-${rand(4)}`;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  open,
  currentEmail,
  emailVerified,
  onClose,
  onRequireSignIn,
  onOverridesChanged,
  onCacheCleared,
}) => {
  const [enteredEmail, setEnteredEmail] = useState('');
  const [gateError, setGateError] = useState('');
  const [unlocked, setUnlocked] = useState(false);

  const [tab, setTab] = useState<'users' | 'payments' | 'vouchers' | 'streams' | 'notify' | 'ratings' | 'system'>('users');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [pendingGrants, setPendingGrants] = useState<PendingGrantRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [overrides, setOverrides] = useState<MediaOverride[]>([]);
  const [ratings, setRatings] = useState<AppRating[]>([]);
  const [notificationsList, setNotificationsList] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState<{
    catalogLiveConfigured: boolean;
    fallbackCatalogConfigured: boolean;
    paymentGatewayConfigured: boolean;
  } | null>(null);

  // Manual user activation by Email or Phone
  const [manualEmail, setManualEmail] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPlanId, setManualPlanId] = useState<CheckoutPlanId>('pass_1w');
  const [manualBadge, setManualBadge] = useState<UserBadge>('Founding Member');
  const [savingManual, setSavingManual] = useState(false);
  const [manualMsg, setManualMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // App transfer / export-import state
  const [transferMsg, setTransferMsg] = useState('');
  const [exportingBundle, setExportingBundle] = useState(false);
  const [importingBundle, setImportingBundle] = useState(false);

  // Notification broadcast state
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifType, setNotifType] = useState<'release' | 'promo' | 'update' | 'alert'>('release');
  const [broadcastMsg, setBroadcastMsg] = useState('');

  // Voucher generator state
  const [vPlanId, setVPlanId] = useState<CheckoutPlanId>('pass_1d');
  const [vCount, setVCount] = useState(1);
  const [generatingVouchers, setGeneratingVouchers] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Backup direct stream / 18+ Vault form
  const [ovId, setOvId] = useState('');
  const [ovTitle, setOvTitle] = useState('');
  const [ovVideoUrl, setOvVideoUrl] = useState('');
  const [ovPoster, setOvPoster] = useState('');
  const [ovCategory, setOvCategory] = useState<MediaCategory>('movies');
  const [ovAdult, setOvAdult] = useState(false);
  const [ovMsg, setOvMsg] = useState('');
  const [savingOv, setSavingOv] = useState(false);

  // Cache clear state
  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheMsg, setCacheMsg] = useState('');

  const isAuthorizedAdmin =
    Boolean(currentEmail) &&
    emailVerified &&
    isAdminEmail(currentEmail);

  useEffect(() => {
    if (!open) return;
    if (isAuthorizedAdmin && unlocked) {
      loadAdminData();
    }
  }, [open, isAuthorizedAdmin, unlocked]);

  const loadAdminData = async () => {
    setLoading(true);
    try {
      const [uSnap, pSnap, rSnap, vSnap, ovSnap, pgSnap, nSnap, healthRes] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(200))),
        getDocs(query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'ratings'), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'vouchers'), orderBy('createdAt', 'desc'), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'mediaOverrides'), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'pendingGrants'), orderBy('createdAt', 'desc'), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50))).catch(() => null),
        fetch('/api/health').then((r) => r.json()).catch(() => null),
      ]);
      setUsers(uSnap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
      setPayments(pSnap.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id })));
      setRatings(rSnap.docs.map((d) => ({ ...(d.data() as AppRating), id: d.id })));
      if (vSnap) setVouchers(vSnap.docs.map((d) => d.data() as VoucherRecord));
      if (ovSnap) setOverrides(ovSnap.docs.map((d) => d.data() as MediaOverride));
      if (pgSnap) setPendingGrants(pgSnap.docs.map((d) => d.data() as PendingGrantRecord));
      if (nSnap) setNotificationsList(nSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) })));
      if (healthRes) {
        setHealth({
          catalogLiveConfigured: Boolean(healthRes.catalogLiveConfigured),
          fallbackCatalogConfigured: Boolean(healthRes.fallbackCatalogConfigured),
          paymentGatewayConfigured: Boolean(healthRes.paymentGatewayConfigured),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin-console');
    } finally {
      setLoading(false);
    }
  };

  const revenueByPlan = useMemo(() => {
    const map = new Map<string, number>();
    for (const tier of SUBSCRIPTION_TIERS) map.set(tier.id, 0);
    for (const p of payments) {
      if (p.status === 'completed') {
        map.set(p.planId, (map.get(p.planId) || 0) + (p.amountUgx || 0));
      }
    }
    const entries = SUBSCRIPTION_TIERS.map((tier) => ({
      id: tier.id,
      label: tier.shortPrice,
      name: tier.name,
      amount: map.get(tier.id) || 0,
      isAdult: Boolean(tier.isAdult),
    }));
    const maxAmount = Math.max(1, ...entries.map((e) => e.amount));
    return { entries, maxAmount };
  }, [payments]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    const digits = q.replace(/\D/g, '');
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone && (u.phone.toLowerCase().includes(q) || (digits && u.phone.replace(/\D/g, '').includes(digits))))
    );
  }, [users, userSearch]);

  if (!open) return null;

  const handleGateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setGateError('');
    const clean = enteredEmail.trim().toLowerCase();
    if (!isAdminEmail(clean)) {
      setGateError('This email does not have console access.');
      return;
    }
    if (!currentEmail) {
      setGateError('Please sign in with Google using an authorized owner email to unlock the console.');
      onRequireSignIn();
      return;
    }
    if (!isAuthorizedAdmin) {
      setGateError('Signed-in Google account does not match an authorized owner email.');
      return;
    }
    setUnlocked(true);
  };

  const handleUpdateUser = async (user: UserProfile, changes: Partial<UserProfile>) => {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        ...changes,
        updatedAt: serverTimestamp(),
      });
      if (changes.badge) {
        await updateDoc(doc(db, 'publicProfiles', user.uid), {
          badge: changes.badge,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, ...changes } : u)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleExtendExpiry = (u: UserProfile, hoursDelta: number) => {
    const base = u.subscriptionExpiresAt && u.subscriptionExpiresAt > Date.now() ? u.subscriptionExpiresAt : Date.now();
    const nextExpiry = hoursDelta === 0 ? Date.now() - 1000 : base + hoursDelta * 3600 * 1000;
    const nextPlan: PlanId = u.subscriptionPlanId === 'free' && hoursDelta > 0 ? 'pass_1d' : u.subscriptionPlanId;
    handleUpdateUser(u, {
      subscriptionPlanId: nextPlan,
      subscriptionExpiresAt: nextExpiry,
    });
  };

  const handleApprovePayment = async (p: PaymentRecord, status: 'completed' | 'rejected') => {
    try {
      await updateDoc(doc(db, 'payments', p.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      if (status === 'completed') {
        const plan = getPlanById(p.planId);
        if (plan) {
          const expiresAt = Date.now() + plan.durationHours * 3600 * 1000;
          if (plan.isAdult) {
            await updateDoc(doc(db, 'users', p.uid), {
              adultAccess: true,
              adultExpiresAt: expiresAt,
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(doc(db, 'users', p.uid), {
              subscriptionPlanId: plan.id,
              subscriptionExpiresAt: expiresAt,
              downloadsUnlimited: plan.downloadLimit === null,
              downloadsRemaining: plan.downloadLimit ?? 9999,
              ...(plan.id === 'pass_3m' ? { badge: 'VIP Cinema' } : {}),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      setPayments((prev) => prev.map((x) => (x.id === p.id ? { ...x, status } : x)));
      await loadAdminData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${p.id}`);
    }
  };

  const handleGenerateVouchers = async () => {
    const plan = getPlanById(vPlanId);
    if (!plan) return;
    setGeneratingVouchers(true);
    try {
      const created: VoucherRecord[] = [];
      for (let i = 0; i < vCount; i++) {
        const code = generateVoucherCode();
        const record: VoucherRecord = {
          code,
          planId: plan.id,
          amountUgx: plan.priceUgx,
          durationHours: plan.durationHours,
          downloadLimit: plan.downloadLimit,
          isAdult: Boolean(plan.isAdult),
          isUsed: false,
          createdBy: currentEmail || ADMIN_EMAIL,
        };
        await setDoc(doc(db, 'vouchers', code), {
          ...record,
          createdAt: serverTimestamp(),
        });
        created.push(record);
      }
      setVouchers((prev) => [...created, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'vouchers');
    } finally {
      setGeneratingVouchers(false);
    }
  };

  const handleDeleteVoucher = async (code: string) => {
    try {
      await deleteDoc(doc(db, 'vouchers', code));
      setVouchers((prev) => prev.filter((v) => v.code !== code));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `vouchers/${code}`);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setOvMsg('');
    const cleanId = (ovId.trim() || `vault_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanUrl = ovVideoUrl.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setOvMsg('Enter a valid https:// video URL (MP4 or HLS).');
      return;
    }
    setSavingOv(true);
    try {
      const entry: MediaOverride = {
        itemId: cleanId,
        title: ovTitle.trim().slice(0, 160),
        videoUrl: cleanUrl.slice(0, 1200),
        ...(ovPoster.trim() ? { poster: ovPoster.trim().slice(0, 500) } : {}),
        category: ovAdult ? 'adult' : ovCategory,
        isAdult: ovAdult,
        updatedBy: currentEmail || ADMIN_EMAIL,
      };
      await setDoc(doc(db, 'mediaOverrides', cleanId), {
        ...entry,
        updatedAt: serverTimestamp(),
      });
      setOverrides((prev) => [entry, ...prev.filter((x) => x.itemId !== cleanId)]);
      setOvId('');
      setOvTitle('');
      setOvVideoUrl('');
      setOvPoster('');
      setOvMsg('Backup stream saved and active immediately.');
      onOverridesChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `mediaOverrides/${cleanId}`);
    } finally {
      setSavingOv(false);
    }
  };

  const handleDeleteOverride = async (itemId: string) => {
    try {
      await deleteDoc(doc(db, 'mediaOverrides', itemId));
      setOverrides((prev) => prev.filter((o) => o.itemId !== itemId));
      onOverridesChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `mediaOverrides/${itemId}`);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setBroadcastMsg('');
    if (!notifTitle.trim() || !notifBody.trim()) return;
    try {
      await addDoc(collection(db, 'notifications'), {
        title: notifTitle.trim().slice(0, 120),
        body: notifBody.trim().slice(0, 600),
        type: notifType,
        createdBy: currentEmail || ADMIN_EMAIL,
        createdAt: serverTimestamp(),
      });
      setNotifTitle('');
      setNotifBody('');
      setBroadcastMsg('Notification broadcast sent to all UGstream users.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    }
  };

  const handleClearCache = async () => {
    setCacheClearing(true);
    setCacheMsg('');
    try {
      await fetch('/api/cache/clear', { method: 'POST' }).catch(() => {});
      if (typeof window !== 'undefined' && 'caches' in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map((n) => window.caches.delete(n)));
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
      await loadAdminData();
      onCacheCleared?.();
      setCacheMsg('Server & browser caches cleared.');
      window.setTimeout(() => setCacheMsg(''), 4000);
    } catch {
      setCacheMsg('Could not clear all caches.');
    } finally {
      setCacheClearing(false);
    }
  };

  const handleManualAddOrActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualMsg(null);
    const cleanEmail = manualEmail.trim().toLowerCase();
    const phoneInput = manualPhone.trim();
    const phoneInfo = phoneInput ? parseUgPhone(phoneInput) : null;

    if (!cleanEmail && !phoneInput) {
      setManualMsg({ type: 'err', text: 'Enter an email address or Ugandan phone number.' });
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setManualMsg({ type: 'err', text: 'Enter a valid email address.' });
      return;
    }
    if (phoneInput && (!phoneInfo || !phoneInfo.isValid)) {
      setManualMsg({ type: 'err', text: 'Enter a valid 10-digit Ugandan number (e.g. 0772123456 or +256...).' });
      return;
    }

    const plan = getPlanById(manualPlanId);
    if (!plan) return;

    setSavingManual(true);
    try {
      // Check if this user already exists in Firestore users collection
      const matchedUser = users.find((u) => {
        if (cleanEmail && u.email.toLowerCase() === cleanEmail) return true;
        if (phoneInfo?.isValid && u.phone && parseUgPhone(u.phone).local === phoneInfo.local) return true;
        return false;
      });

      const expiresAt = Date.now() + plan.durationHours * 3600 * 1000;

      if (matchedUser) {
        const updates: Partial<UserProfile> = plan.isAdult
          ? {
              adultAccess: true,
              adultExpiresAt: expiresAt,
            }
          : {
              subscriptionPlanId: plan.id as PlanId,
              subscriptionExpiresAt: expiresAt,
              downloadsUnlimited: plan.downloadLimit === null,
              downloadsRemaining: plan.downloadLimit ?? 9999,
              badge: manualBadge,
            };
        if (phoneInfo?.isValid && !matchedUser.phone) {
          updates.phone = phoneInfo.local;
        }
        await handleUpdateUser(matchedUser, updates);
        setManualMsg({
          type: 'ok',
          text: `Unlocked "${plan.name}" immediately for ${matchedUser.displayName} (${matchedUser.email})!`,
        });
        setManualEmail('');
        setManualPhone('');
        setManualName('');
        return;
      }

      // User hasn't signed in yet — store deterministic grant(s) in pendingGrants
      const createdGrants: PendingGrantRecord[] = [];
      const targets: Array<{ grantId: string; targetType: 'email' | 'phone'; targetValue: string }> = [];
      if (cleanEmail) {
        targets.push({ grantId: makeEmailGrantId(cleanEmail), targetType: 'email', targetValue: cleanEmail });
      }
      if (phoneInfo?.isValid) {
        const pGrant = makePhoneGrantId(phoneInfo.local);
        if (pGrant) {
          targets.push({ grantId: pGrant.grantId, targetType: 'phone', targetValue: pGrant.local });
        }
      }

      for (const target of targets) {
        const grantEntry: PendingGrantRecord = {
          grantId: target.grantId,
          targetType: target.targetType,
          targetValue: target.targetValue,
          ...(manualName.trim() ? { displayName: manualName.trim().slice(0, 80) } : {}),
          planId: plan.id,
          amountUgx: plan.priceUgx,
          durationHours: plan.durationHours,
          downloadLimit: plan.downloadLimit,
          isAdult: Boolean(plan.isAdult),
          badge: manualBadge,
          claimed: false,
          createdBy: currentEmail || ADMIN_EMAIL,
        };
        await setDoc(doc(db, 'pendingGrants', target.grantId), {
          ...grantEntry,
          createdAt: serverTimestamp(),
        });
        createdGrants.push(grantEntry);
      }

      setPendingGrants((prev) => [
        ...createdGrants,
        ...prev.filter((x) => !createdGrants.some((c) => c.grantId === x.grantId)),
      ]);
      setManualMsg({
        type: 'ok',
        text: `Added! "${plan.name}" will unlock automatically as soon as ${cleanEmail || phoneInfo?.display} signs in.`,
      });
      setManualEmail('');
      setManualPhone('');
      setManualName('');
    } catch (err) {
      setManualMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save manual activation.',
      });
    } finally {
      setSavingManual(false);
    }
  };

  const handleDeletePendingGrant = async (grantId: string) => {
    try {
      await deleteDoc(doc(db, 'pendingGrants', grantId));
      setPendingGrants((prev) => prev.filter((g) => g.grantId !== grantId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pendingGrants/${grantId}`);
    }
  };

  const handleExportBundle = async () => {
    setExportingBundle(true);
    setTransferMsg('');
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        sourceApp: 'UGstream',
        authorizedOwners: ADMIN_EMAILS,
        counts: {
          users: users.length,
          payments: payments.length,
          vouchers: vouchers.length,
          pendingGrants: pendingGrants.length,
          mediaOverrides: overrides.length,
          notifications: notificationsList.length,
          ratings: ratings.length,
        },
        data: {
          users,
          payments,
          vouchers,
          pendingGrants,
          mediaOverrides: overrides,
          notifications: notificationsList,
          ratings,
        },
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ugstream-bundle-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setTransferMsg(
        `Exported ${users.length} users, ${overrides.length} streams/18+, ${vouchers.length} vouchers & ${pendingGrants.length} grants.`
      );
    } catch {
      setTransferMsg('Could not generate export bundle.');
    } finally {
      setExportingBundle(false);
    }
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingBundle(true);
    setTransferMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        data?: {
          mediaOverrides?: MediaOverride[];
          vouchers?: VoucherRecord[];
          pendingGrants?: PendingGrantRecord[];
          notifications?: AppNotification[];
          users?: UserProfile[];
        };
      };
      const bundle = parsed?.data || (parsed as unknown as NonNullable<typeof parsed.data>);
      let importedCount = 0;

      for (const ov of bundle.mediaOverrides || []) {
        if (!ov.itemId || !ov.videoUrl) continue;
        await setDoc(doc(db, 'mediaOverrides', ov.itemId), {
          ...ov,
          updatedBy: currentEmail || ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
        });
        importedCount++;
      }

      for (const v of bundle.vouchers || []) {
        if (!v.code || v.isUsed) continue;
        await setDoc(doc(db, 'vouchers', v.code), {
          code: v.code,
          planId: v.planId,
          amountUgx: v.amountUgx,
          durationHours: v.durationHours,
          downloadLimit: v.downloadLimit ?? null,
          isAdult: Boolean(v.isAdult),
          isUsed: false,
          createdBy: currentEmail || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
        importedCount++;
      }

      for (const g of bundle.pendingGrants || []) {
        if (!g.grantId || g.claimed) continue;
        await setDoc(doc(db, 'pendingGrants', g.grantId), {
          grantId: g.grantId,
          targetType: g.targetType,
          targetValue: g.targetValue,
          ...(g.displayName ? { displayName: g.displayName } : {}),
          planId: g.planId,
          amountUgx: g.amountUgx,
          durationHours: g.durationHours,
          downloadLimit: g.downloadLimit ?? null,
          isAdult: Boolean(g.isAdult),
          ...(g.badge ? { badge: g.badge } : {}),
          claimed: false,
          createdBy: currentEmail || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
        importedCount++;
      }

      // Also turn imported paid user records into claimable pendingGrants so they unlock seamlessly in the target app
      for (const u of bundle.users || []) {
        if (!u.email || u.subscriptionPlanId === 'free') continue;
        const plan = getPlanById(u.subscriptionPlanId);
        if (!plan) continue;
        const grantId = makeEmailGrantId(u.email);
        await setDoc(doc(db, 'pendingGrants', grantId), {
          grantId,
          targetType: 'email',
          targetValue: u.email.trim().toLowerCase(),
          displayName: u.displayName.slice(0, 80),
          planId: plan.id,
          amountUgx: plan.priceUgx,
          durationHours: plan.durationHours,
          downloadLimit: plan.downloadLimit,
          isAdult: false,
          badge: u.badge,
          claimed: false,
          createdBy: currentEmail || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
        importedCount++;
      }

      for (const n of bundle.notifications || []) {
        if (!n.title || !n.body) continue;
        await addDoc(collection(db, 'notifications'), {
          title: n.title.slice(0, 120),
          body: n.body.slice(0, 600),
          type: n.type || 'update',
          createdBy: currentEmail || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
        importedCount++;
      }

      await loadAdminData();
      onOverridesChanged?.();
      setTransferMsg(`Imported ${importedCount} records cleanly into this workspace.`);
    } catch (err) {
      setTransferMsg(
        err instanceof Error ? `Import error: ${err.message}` : 'Invalid bundle JSON file.'
      );
    } finally {
      setImportingBundle(false);
    }
  };

  const totalRevenue = payments
    .filter((p) => p.status === 'completed')
    .reduce((sum, p) => sum + (p.amountUgx || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-5">
      <div className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-[#F5B324]" />
            <h2 className="font-display text-lg font-bold text-neutral-900 dark:text-white">
              UGstream Owner Console
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {unlocked && isAuthorizedAdmin && (
              <button
                type="button"
                onClick={handleClearCache}
                disabled={cacheClearing}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-neutral-200 dark:border-white/15 hover:border-[#F5B324] text-xs font-semibold text-neutral-800 dark:text-neutral-100 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#F5B324] ${cacheClearing ? 'animate-spin' : ''}`} />
                {cacheClearing ? 'Clearing...' : 'Clear Cache'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close console"
              className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {cacheMsg && (
          <div className="px-5 py-2 bg-emerald-500/10 border-b border-emerald-500/20 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {cacheMsg}
          </div>
        )}

        {/* Email-only Gate */}
        {!unlocked || !isAuthorizedAdmin ? (
          <form onSubmit={handleGateSubmit} className="max-w-md mx-auto p-6 sm:p-10 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-xl bg-amber-500/15 text-[#F5B324] flex items-center justify-center">
              <Shield className="w-6 h-6" />
            </div>
            <h3 className="font-display text-xl font-bold text-neutral-900 dark:text-white">
              Owner Verification
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Enter your authorized admin email address and verify with your matching Google sign-in to manage users, passes, vouchers, backup streams, and payments.
            </p>
            <input
              type="email"
              value={enteredEmail}
              onChange={(e) => setEnteredEmail(e.target.value)}
              placeholder="Enter admin email"
              required
              className="w-full h-11 px-4 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#F5B324]"
            />
            {gateError && <p className="text-xs font-medium text-[#E53946]">{gateError}</p>}
            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold cursor-pointer"
            >
              Verify & Open Console
            </button>
            {!currentEmail && (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="w-full h-10 rounded-xl border border-neutral-300 dark:border-white/15 text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer"
              >
                Sign in with Google first
              </button>
            )}
          </form>
        ) : (
          <div className="p-4 sm:p-6 space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl bg-neutral-100 dark:bg-[#171B24]">
                <div className="text-xs text-neutral-500">Registered Users</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">{users.length}</div>
              </div>
              <div className="p-4 rounded-xl bg-neutral-100 dark:bg-[#171B24]">
                <div className="text-xs text-neutral-500">Active Passes</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {users.filter((u) => u.subscriptionPlanId !== 'free' && (!u.subscriptionExpiresAt || u.subscriptionExpiresAt > Date.now())).length}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-neutral-100 dark:bg-[#171B24]">
                <div className="text-xs text-neutral-500">Confirmed Revenue</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#D99100] dark:text-[#F5B324]">
                  {formatUgx(totalRevenue)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-neutral-100 dark:bg-[#171B24]">
                <div className="text-xs text-neutral-500">Unused Vouchers</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
                  {vouchers.filter((v) => !v.isUsed).length}
                </div>
              </div>
            </div>

            {/* Navigation tabs */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-[#171B24] overflow-x-auto no-scrollbar">
              {[
                { id: 'users', label: 'Users & Expiry', icon: Users },
                { id: 'payments', label: 'Revenue', icon: CreditCard },
                { id: 'vouchers', label: 'Vouchers', icon: Ticket },
                { id: 'streams', label: 'Streams & 18+', icon: Film },
                { id: 'notify', label: 'Notify All', icon: Bell },
                { id: 'ratings', label: 'Ratings', icon: Star },
                { id: 'system', label: 'Connections', icon: Link2 },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id as typeof tab)}
                  className={`flex items-center gap-1.5 px-3.5 h-9 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    tab === id
                      ? 'bg-white dark:bg-[#0B0D11] text-neutral-900 dark:text-white shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {loading && <p className="text-xs text-neutral-500">Loading records...</p>}

            {/* Users Management: Manual Add/Activate by Email or Phone + Active Users & Expiry */}
            {tab === 'users' && (
              <div className="space-y-5">
                {/* Manual Add / Activate User by Phone or Email */}
                <form
                  onSubmit={handleManualAddOrActivate}
                  className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171B24] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#F5B324]" />
                      <h3 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white">
                        Add or Activate User by Phone or Email
                      </h3>
                    </div>
                    <span className="text-[11px] text-neutral-500">Unlocks immediately or on sign-in</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    <input
                      type="email"
                      value={manualEmail}
                      onChange={(e) => setManualEmail(e.target.value)}
                      placeholder="User email (optional if phone set)"
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white"
                    />
                    <input
                      type="tel"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      placeholder="Phone (e.g. 0772123456)"
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white font-mono-nums"
                    />
                    <input
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="Name (optional)"
                      maxLength={80}
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white"
                    />
                    <select
                      value={manualPlanId}
                      onChange={(e) => setManualPlanId(e.target.value as CheckoutPlanId)}
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white"
                    >
                      {SUBSCRIPTION_TIERS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({formatUgx(t.priceUgx)})
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <select
                        value={manualBadge}
                        onChange={(e) => setManualBadge(e.target.value as UserBadge)}
                        className="flex-1 h-10 px-2.5 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white"
                      >
                        {BADGES.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={savingManual}
                        className="px-4 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {savingManual ? 'Saving...' : 'Unlock'}
                      </button>
                    </div>
                  </div>
                  {manualMsg && (
                    <p
                      className={`text-xs font-semibold ${
                        manualMsg.type === 'ok' ? 'text-emerald-500' : 'text-[#E53946]'
                      }`}
                    >
                      {manualMsg.text}
                    </p>
                  )}
                </form>

                {/* Pending Manual Grants waiting for user sign-in */}
                {pendingGrants.length > 0 && (
                  <div className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#151922] space-y-2.5">
                    <div className="text-xs font-bold text-neutral-900 dark:text-white">
                      Manual Pre-Activated Grants ({pendingGrants.filter((g) => !g.claimed).length} waiting)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {pendingGrants.slice(0, 20).map((g) => (
                        <div
                          key={g.grantId}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-neutral-900 dark:text-white truncate">
                              {g.targetValue}
                              {g.displayName ? ` · ${g.displayName}` : ''}
                            </div>
                            <div className="text-[11px] text-neutral-500 truncate">
                              {getPlanById(g.planId)?.name || g.planId} ·{' '}
                              <span className={g.claimed ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                                {g.claimed ? `Claimed (${g.claimedEmail || 'active'})` : 'Waiting for sign-in'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeletePendingGrant(g.grantId)}
                            aria-label="Delete grant"
                            className="w-7 h-7 rounded-md text-red-500 hover:bg-red-500/10 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users by name, email, or phone number..."
                    className="w-full max-w-sm h-9 px-3 rounded-xl bg-neutral-100 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 text-xs text-neutral-900 dark:text-white"
                  />
                  <span className="text-[11px] text-neutral-500 shrink-0">{filteredUsers.length} users</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-white/10 text-neutral-500">
                        <th className="py-2.5 pr-4">User</th>
                        <th className="py-2.5 pr-4">Pass</th>
                        <th className="py-2.5 pr-4">Expiry Controls</th>
                        <th className="py-2.5 pr-4">Badge</th>
                        <th className="py-2.5 pr-4">18+</th>
                        <th className="py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-white/10">
                      {filteredUsers.map((u) => (
                        <tr key={u.uid}>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-neutral-900 dark:text-white">{u.displayName}</div>
                            <div className="text-neutral-500">{u.email}</div>
                            {u.phone && (
                              <div className="text-[11px] font-mono-nums text-emerald-600 dark:text-emerald-400">
                                {u.phone}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <select
                              value={u.subscriptionPlanId}
                              onChange={(e) => {
                                const nextPlan = e.target.value as PlanId;
                                const meta = getPlanById(nextPlan);
                                handleUpdateUser(u, {
                                  subscriptionPlanId: nextPlan,
                                  subscriptionExpiresAt: nextPlan === 'free' ? 0 : Date.now() + (meta?.durationHours || 24) * 3600 * 1000,
                                  downloadsUnlimited: meta ? meta.downloadLimit === null : false,
                                  downloadsRemaining: meta ? (meta.downloadLimit ?? 9999) : 0,
                                });
                              }}
                              className="h-8 px-2 rounded-lg bg-neutral-100 dark:bg-[#1A1F29] border border-neutral-200 dark:border-white/10 text-xs"
                            >
                              {PLANS.map((pl) => (
                                <option key={pl} value={pl}>{pl}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            <div className="text-[11px] font-mono-nums text-neutral-500 mb-1">
                              {u.subscriptionPlanId === 'free' ? 'Free' : formatTimeRemaining(u.subscriptionExpiresAt)}
                            </div>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleExtendExpiry(u, 24)}
                                className="px-2 h-6 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold cursor-pointer"
                              >
                                +1d
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExtendExpiry(u, 24 * 7)}
                                className="px-2 h-6 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold cursor-pointer"
                              >
                                +7d
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExtendExpiry(u, 0)}
                                className="px-2 h-6 rounded bg-red-500/15 text-red-500 text-[10px] font-bold cursor-pointer"
                              >
                                Expire
                              </button>
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            <select
                              value={u.badge}
                              onChange={(e) => handleUpdateUser(u, { badge: e.target.value as UserBadge })}
                              className="h-8 px-2 rounded-lg bg-neutral-100 dark:bg-[#1A1F29] border border-neutral-200 dark:border-white/10 text-xs"
                            >
                              {BADGES.map((b) => (
                                <option key={b} value={b}>{b}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 pr-4">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUser(u, {
                                  adultAccess: !u.adultAccess,
                                  adultExpiresAt: !u.adultAccess ? Date.now() + 30 * 24 * 3600 * 1000 : 0,
                                })
                              }
                              className={`px-2.5 h-7 rounded-md font-semibold cursor-pointer ${
                                u.adultAccess ? 'bg-emerald-500/15 text-emerald-500' : 'bg-neutral-200 dark:bg-white/10 text-neutral-500'
                              }`}
                            >
                              {u.adultAccess ? 'On' : 'Off'}
                            </button>
                          </td>
                          <td className="py-3">
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u, { isSuspended: !u.isSuspended })}
                              className={`px-2.5 h-7 rounded-md font-semibold cursor-pointer ${
                                u.isSuspended ? 'bg-red-500/15 text-red-500' : 'bg-emerald-500/15 text-emerald-500'
                              }`}
                            >
                              {u.isSuspended ? 'Suspended' : 'Active'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Revenue Chart & Payments Reconciliation */}
            {tab === 'payments' && (
              <div className="space-y-5">
                <div className="p-4 sm:p-5 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171B24] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-neutral-900 dark:text-white">Confirmed Revenue by Plan</h3>
                    <span className="text-xs font-mono-nums font-bold text-emerald-600 dark:text-emerald-400">
                      {formatUgx(totalRevenue)}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-2 items-end h-32 pt-2">
                    {revenueByPlan.entries.map((entry) => {
                      const pct = Math.max(entry.amount > 0 ? 12 : 4, Math.round((entry.amount / revenueByPlan.maxAmount) * 100));
                      return (
                        <div key={entry.id} className="flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[9px] font-mono-nums text-neutral-500 truncate max-w-full">
                            {entry.amount > 0 ? `${Math.round(entry.amount / 1000)}K` : '0'}
                          </span>
                          <div
                            style={{ height: `${pct}%` }}
                            title={`${entry.name}: ${formatUgx(entry.amount)}`}
                            className={`w-full max-w-[38px] rounded-t-md transition-all ${
                              entry.isAdult
                                ? 'bg-[#E53946]'
                                : entry.amount > 0
                                  ? 'bg-[#F5B324]'
                                  : 'bg-neutral-300 dark:bg-white/10'
                            }`}
                          />
                          <span className="text-[10px] font-semibold text-neutral-700 dark:text-neutral-300">
                            {entry.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {payments.length === 0 ? (
                    <p className="text-sm text-neutral-500 py-6 text-center">No payment references recorded yet.</p>
                  ) : (
                    payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171B24]"
                      >
                        <div className="text-xs space-y-0.5">
                          <div className="font-semibold text-neutral-900 dark:text-white">
                            {p.email} · {formatUgx(p.amountUgx)} · {p.planId}
                          </div>
                          <div className="text-neutral-500 font-mono-nums">
                            Ref: {p.reference} · {p.method.toUpperCase()} {p.phone ? `· ${p.phone}` : ''} · Status: {p.status}
                          </div>
                        </div>
                        {p.status !== 'completed' && p.status !== 'rejected' && (
                          <div className="flex gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleApprovePayment(p, 'completed')}
                              className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovePayment(p, 'rejected')}
                              className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-red-600/15 text-red-500 text-xs font-semibold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Voucher / Activation Code Generator */}
            {tab === 'vouchers' && (
              <div className="space-y-5">
                <div className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171B24] flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-500 mb-1">Plan Tier</label>
                    <select
                      value={vPlanId}
                      onChange={(e) => setVPlanId(e.target.value as CheckoutPlanId)}
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    >
                      {SUBSCRIPTION_TIERS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({formatUgx(t.priceUgx)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-500 mb-1">Count</label>
                    <select
                      value={vCount}
                      onChange={(e) => setVCount(Number(e.target.value))}
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    >
                      <option value={1}>1 code</option>
                      <option value={5}>5 codes</option>
                      <option value={10}>10 codes</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateVouchers}
                    disabled={generatingVouchers}
                    className="inline-flex items-center gap-1.5 px-5 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    <Plus className="w-4 h-4" />
                    {generatingVouchers ? 'Generating...' : 'Generate Codes'}
                  </button>
                </div>

                <div className="space-y-2">
                  {vouchers.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-6 text-center">No activation codes generated yet.</p>
                  ) : (
                    vouchers.map((v) => (
                      <div
                        key={v.code}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#151922]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-nums text-sm font-bold text-neutral-900 dark:text-white">
                              {v.code}
                            </span>
                            <span
                              className={`text-[10px] font-bold ${
                                v.isUsed ? 'text-neutral-400' : 'text-emerald-500'
                              }`}
                            >
                              {v.isUsed ? `Used (${v.redeemedEmail || 'redeemed'})` : 'Unused'}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            {getPlanById(v.planId)?.name || v.planId} · {formatUgx(v.amountUgx)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(v.code).catch(() => {});
                              setCopiedCode(v.code);
                              window.setTimeout(() => setCopiedCode(null), 1800);
                            }}
                            className="px-2.5 h-8 rounded-lg bg-neutral-100 dark:bg-white/10 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCode === v.code ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            Copy
                          </button>
                          {!v.isUsed && (
                            <>
                              <a
                                href={`https://wa.me/?text=${encodeURIComponent(
                                  `Your UGstream activation code (${getPlanById(v.planId)?.name || v.planId}): ${v.code}\nOpen UGstream → PAY → Have a Code?`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 h-8 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center"
                              >
                                WhatsApp
                              </a>
                              <button
                                type="button"
                                onClick={() => handleDeleteVoucher(v.code)}
                                aria-label="Delete unused voucher"
                                className="w-8 h-8 rounded-lg text-red-500 hover:bg-red-500/10 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Backup Direct Streams & 18+ Vault Entries */}
            {tab === 'streams' && (
              <div className="space-y-5">
                <form
                  onSubmit={handleSaveOverride}
                  className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171B24] space-y-3"
                >
                  <p className="text-xs text-neutral-500">
                    Paste an existing MugoPlay movie ID to override its stream URL, or leave ID blank to add a new title (or <strong>18+ Vault</strong> video) with an authorized direct MP4/HLS link.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={ovId}
                      onChange={(e) => setOvId(e.target.value)}
                      placeholder="Movie ID (optional for new vault item)"
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    />
                    <input
                      type="text"
                      value={ovTitle}
                      onChange={(e) => setOvTitle(e.target.value)}
                      placeholder="Title *"
                      required
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    />
                    <input
                      type="url"
                      value={ovVideoUrl}
                      onChange={(e) => setOvVideoUrl(e.target.value)}
                      placeholder="Direct MP4 / HLS video URL (https://...) *"
                      required
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    />
                    <input
                      type="url"
                      value={ovPoster}
                      onChange={(e) => setOvPoster(e.target.value)}
                      placeholder="Poster image URL (optional)"
                      className="h-10 px-3 rounded-xl bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <select
                        value={ovCategory}
                        onChange={(e) => setOvCategory(e.target.value as MediaCategory)}
                        disabled={ovAdult}
                        className="h-9 px-3 rounded-lg bg-white dark:bg-[#0F1218] border border-neutral-200 dark:border-white/10 text-xs disabled:opacity-50"
                      >
                        <option value="movies">Movies</option>
                        <option value="series">Series</option>
                        <option value="k-drama">K-Drama</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E53946] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ovAdult}
                          onChange={(e) => setOvAdult(e.target.checked)}
                          className="accent-[#E53946]"
                        />
                        <Lock className="w-3.5 h-3.5" />
                        18+ Adult Vault (30K pass)
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={savingOv}
                      className="px-5 h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {savingOv ? 'Saving...' : 'Save Stream'}
                    </button>
                  </div>
                  {ovMsg && <p className="text-xs font-semibold text-emerald-500">{ovMsg}</p>}
                </form>

                <div className="space-y-2">
                  {overrides.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-4 text-center">No backup streams or 18+ vault items saved yet.</p>
                  ) : (
                    overrides.map((o) => (
                      <div
                        key={o.itemId}
                        className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#151922]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-bold text-neutral-900 dark:text-white">
                            {o.isAdult && <Lock className="w-3.5 h-3.5 text-[#E53946]" />}
                            <span className="truncate">{o.title}</span>
                            <span className="text-[10px] font-mono-nums text-neutral-400">({o.itemId})</span>
                          </div>
                          <div className="text-[11px] text-neutral-500 truncate">{o.videoUrl}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteOverride(o.itemId)}
                          aria-label="Delete stream override"
                          className="w-8 h-8 rounded-lg text-red-500 hover:bg-red-500/10 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Notify All Users */}
            {tab === 'notify' && (
              <form onSubmit={handleBroadcast} className="max-w-xl space-y-3.5">
                <p className="text-xs text-neutral-500">
                  Publish an instant update or movie release notification to every UGstream user’s notification bell.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={notifTitle}
                    onChange={(e) => setNotifTitle(e.target.value)}
                    placeholder="Headline (e.g. New Release!)"
                    maxLength={120}
                    required
                    className="sm:col-span-2 h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white"
                  />
                  <select
                    value={notifType}
                    onChange={(e) => setNotifType(e.target.value as typeof notifType)}
                    className="h-10 px-3 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm"
                  >
                    <option value="release">Release</option>
                    <option value="promo">Promo</option>
                    <option value="update">Update</option>
                    <option value="alert">Alert</option>
                  </select>
                </div>
                <textarea
                  value={notifBody}
                  onChange={(e) => setNotifBody(e.target.value)}
                  rows={3}
                  maxLength={600}
                  required
                  placeholder="Write the message shown to all users..."
                  className="w-full p-3.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="px-6 h-10 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold cursor-pointer"
                >
                  Send to All Users
                </button>
                {broadcastMsg && <p className="text-xs font-semibold text-emerald-500">{broadcastMsg}</p>}
              </form>
            )}

            {/* Ratings */}
            {tab === 'ratings' && (
              <div className="space-y-2.5">
                {ratings.length === 0 ? (
                  <p className="text-sm text-neutral-500 py-6 text-center">No ratings submitted yet.</p>
                ) : (
                  ratings.map((r) => (
                    <div key={r.id} className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-neutral-900 dark:text-white">{r.displayName}</span>
                        <span className="text-[#F5B324] font-mono-nums">{r.stars}/5 stars</span>
                      </div>
                      {r.comment && <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-300">{r.comment}</p>}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Connections & App Transfer (Admin Only) */}
            {tab === 'system' && (
              <div className="space-y-3 text-sm max-w-2xl">
                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 space-y-3">
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-white">
                      Authorized Owners & App Transfer (ugstream2.ai.studio)
                    </div>
                    <p className="text-xs text-neutral-500 mt-0.5 leading-relaxed">
                      Both <strong>gostreamug@gmail.com</strong> and <strong>lovins256@gmail.com</strong> are authorized Owner accounts.
                      Export all users, passes, 18+ Vault streams, vouchers, and notifications as a bundle to move everything cleanly into <strong>ugstream2.ai.studio</strong> (or Remix this app while signed in as <strong>lovins256@gmail.com</strong>).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportBundle}
                      disabled={exportingBundle}
                      className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {exportingBundle ? 'Exporting...' : 'Export Full Data Bundle (.json)'}
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg border border-neutral-300 dark:border-white/15 hover:border-[#F5B324] text-xs font-semibold text-neutral-800 dark:text-neutral-100 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-emerald-500" />
                      {importingBundle ? 'Importing...' : 'Import Data Bundle (.json)'}
                      <input
                        type="file"
                        accept="application/json,.json"
                        disabled={importingBundle}
                        onChange={handleImportBundle}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  {transferMsg && (
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{transferMsg}</p>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-white">Primary Movie Catalog API</div>
                    <div className="text-xs text-neutral-500">MUGOSTUDIO_API_KEY in Settings → Secrets</div>
                  </div>
                  <span className={`text-xs font-semibold ${health?.catalogLiveConfigured ? 'text-emerald-500' : 'text-amber-500'}`}>
                    {health?.catalogLiveConfigured ? 'Configured' : 'Awaiting Key'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-white">Second Movie API Fallback</div>
                    <div className="text-xs text-neutral-500">FALLBACK_MOVIE_API_URL & FALLBACK_MOVIE_API_KEY in Secrets</div>
                  </div>
                  <span className={`text-xs font-semibold ${health?.fallbackCatalogConfigured ? 'text-emerald-500' : 'text-amber-500'}`}>
                    {health?.fallbackCatalogConfigured ? 'Connected' : 'Optional / Not Set'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-white">Payment Gateway Credentials</div>
                    <div className="text-xs text-neutral-500">Server payment secrets in Settings → Secrets</div>
                  </div>
                  <span className={`text-xs font-semibold ${health?.paymentGatewayConfigured ? 'text-emerald-500' : 'text-amber-500'}`}>
                    {health?.paymentGatewayConfigured ? 'Set' : 'Pending Setup'}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171B24] border border-neutral-200 dark:border-white/10 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-neutral-900 dark:text-white">App & Stream Cache</div>
                    <div className="text-xs text-neutral-500">
                      {cacheMsg || 'Purge server catalog cache, stream links & offline browser caches'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearCache}
                    disabled={cacheClearing}
                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${cacheClearing ? 'animate-spin' : ''}`} />
                    {cacheClearing ? 'Clearing...' : 'Clear Cache'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
