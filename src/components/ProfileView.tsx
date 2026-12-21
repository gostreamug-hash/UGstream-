import React, { useState } from 'react';
import { Award, Bookmark, Crown, Download, Heart, History, Lock, LogOut, Ticket, UserCheck } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ADMIN_EMAILS, db, handleFirestoreError, isAdminEmail, OperationType } from '../lib/firebase';
import { claimPendingGrantsForUser } from '../lib/activatePass';
import { parseUgPhone } from '../lib/ugPhone';
import { getPassStatus } from '../lib/passStatus';
import type { DownloadRecord, MediaItem, PublicProfile, UserBadge, UserProfile, WatchProgress } from '../types';

interface ProfileViewProps {
  userProfile: UserProfile | null;
  topUsers: PublicProfile[];
  downloads: DownloadRecord[];
  history: WatchProgress[];
  favorites: MediaItem[];
  likesCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenPlans: (adultOnly?: boolean) => void;
  onOpenRedeemCode?: () => void;
  onOpenConsole: () => void;
  onPlayItem: (item: MediaItem) => void;
  onProfileUpdated: () => void;
}

const BADGE_DESC: Record<UserBadge, string> = {
  Newcomer: 'Welcome to UGstream',
  'Founding Member': 'Early UGstream supporter',
  'Top Watcher': 'Among the most active viewers',
  'Binge Champion': 'Completed marathon series sessions',
  'VIP Cinema': '3-Month VIP pass holder',
  'Verified Critic': 'Active community rater',
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  userProfile,
  topUsers,
  downloads,
  history,
  favorites,
  likesCount,
  onSignIn,
  onSignOut,
  onOpenPlans,
  onOpenRedeemCode,
  onOpenConsole,
  onPlayItem,
  onProfileUpdated,
}) => {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(userProfile?.displayName || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  // Discreet email input on Sign In — only exact admin email reveals the console
  const [emailEntry, setEmailEntry] = useState('');
  const [emailFeedback, setEmailFeedback] = useState('');

  const handleEmailSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = emailEntry.trim().toLowerCase();
    if (!cleaned) {
      onSignIn();
      return;
    }
    if (isAdminEmail(cleaned)) {
      setEmailFeedback('');
      onOpenConsole();
      return;
    }
    // Regular users continue through Google sign-in
    setEmailFeedback('Opening Google Sign-In...');
    onSignIn();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const cleanName = displayName.trim().slice(0, 80);
    if (!cleanName) return;

    const parsedPhone = parseUgPhone(phone.trim());
    const cleanPhone = (parsedPhone.isValid ? parsedPhone.local : phone.trim()).slice(0, 32);

    setSaving(true);
    setSavedMsg('');
    try {
      await updateDoc(doc(db, 'users', userProfile.uid), {
        displayName: cleanName,
        phone: cleanPhone,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'publicProfiles', userProfile.uid), {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
      const grantRes = await claimPendingGrantsForUser({ ...userProfile, phone: cleanPhone }, cleanPhone).catch(
        () => ({ claimedCount: 0, lastPlanName: '' })
      );
      setSavedMsg(
        grantRes.claimedCount > 0
          ? `Profile updated & "${grantRes.lastPlanName}" pass unlocked!`
          : 'Profile updated.'
      );
      setEditing(false);
      onProfileUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${userProfile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  if (!userProfile) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 py-4">
        <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-6 sm:p-8 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-amber-500/15 text-[#F5B324] flex items-center justify-center">
            <UserCheck className="w-7 h-7" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-bold text-neutral-900 dark:text-white">
            Sign in to UGstream
          </h2>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto">
            Sign in with Google or enter your email to sync watch progress, favorites, downloads, and badges.
          </p>

          <form onSubmit={handleEmailSignInSubmit} className="mt-5 max-w-sm mx-auto space-y-2.5">
            <input
              type="email"
              value={emailEntry}
              onChange={(e) => {
                setEmailEntry(e.target.value);
                setEmailFeedback('');
              }}
              placeholder="Enter your email address"
              className="w-full h-11 px-4 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#F5B324]"
            />
            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-[#0B0D11] text-sm font-bold cursor-pointer"
            >
              Continue with Email
            </button>
            {emailFeedback && <p className="text-xs text-neutral-500">{emailFeedback}</p>}
          </form>

          <div className="my-4 text-xs text-neutral-400">or</div>

          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center justify-center gap-2.5 px-6 h-12 rounded-xl bg-[#F5B324] hover:bg-amber-400 text-[#0B0D11] text-sm font-bold transition-colors cursor-pointer"
          >
            Continue with Google
          </button>
        </div>

        {/* Community Top Watcher Badges Leaderboard */}
        {topUsers.length > 0 && (
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <Crown className="w-5 h-5 text-[#F5B324]" />
              <h3 className="font-display text-lg font-bold text-neutral-900 dark:text-white">
                Top UGstream Watchers
              </h3>
            </div>
            <div className="divide-y divide-neutral-200 dark:divide-white/10">
              {topUsers.slice(0, 8).map((u, idx) => (
                <div key={u.uid} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-xs font-mono-nums text-neutral-400">{idx + 1}.</span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                        {u.displayName}
                      </div>
                      <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                        {u.badge}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-mono-nums text-neutral-500 dark:text-neutral-400 shrink-0">
                    {u.watchMinutes} min
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const passStatus = getPassStatus(userProfile, ADMIN_EMAILS);
  const subActive = passStatus.hasActivePass;
  const adultActive = passStatus.hasAdultAccess;

  return (
    <div className="max-w-4xl mx-auto space-y-6 py-2">
      {/* Header Card */}
      <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {userProfile.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={userProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-neutral-200 dark:border-white/15 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[#F5B324] text-[#0B0D11] font-bold text-xl flex items-center justify-center shrink-0">
                {userProfile.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold text-neutral-900 dark:text-white truncate">
                  {userProfile.displayName}
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-[#F5B324]">
                  <Award className="w-3.5 h-3.5" />
                  {userProfile.badge}
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                {userProfile.email} · {BADGE_DESC[userProfile.badge]}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDisplayName(userProfile.displayName);
                setPhone(userProfile.phone || '');
                setEditing((v) => !v);
              }}
              className="px-4 h-10 rounded-xl border border-neutral-300 dark:border-white/15 text-xs font-semibold text-neutral-800 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
            >
              Edit Profile
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="px-3.5 h-10 rounded-xl border border-neutral-300 dark:border-white/15 text-xs font-medium text-neutral-600 dark:text-neutral-300 inline-flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {savedMsg && <p className="mt-3 text-xs font-medium text-emerald-500">{savedMsg}</p>}

        {editing && (
          <form onSubmit={handleSaveProfile} className="mt-5 pt-5 border-t border-neutral-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                required
                className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Mobile Money Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={32}
                placeholder="0740523878"
                className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-[#191D26] border border-neutral-200 dark:border-white/10 text-sm text-neutral-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 h-9 rounded-lg text-xs font-medium text-neutral-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 h-9 rounded-lg bg-[#F5B324] text-[#0B0D11] text-xs font-bold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}

        {/* Stats Strip */}
        <div className="mt-6 pt-5 border-t border-neutral-200 dark:border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Active Pass</div>
            <div className="mt-0.5 text-sm font-bold text-neutral-900 dark:text-white">
              {passStatus.planName}
            </div>
            <div className={`text-[11px] font-medium ${passStatus.isExpired ? 'text-[#E53946]' : subActive ? 'text-emerald-500' : 'text-neutral-500'}`}>
              {passStatus.remainingLabel}
            </div>
          </div>
          <div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Downloads Left</div>
            <div className="mt-0.5 text-sm font-bold font-mono-nums text-neutral-900 dark:text-white">
              {userProfile.downloadsUnlimited ? 'Unlimited' : userProfile.downloadsRemaining}
            </div>
          </div>
          <div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Liked / Favorites</div>
            <div className="mt-0.5 text-sm font-bold font-mono-nums text-neutral-900 dark:text-white inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1"><Heart className="w-3.5 h-3.5 text-[#E53946]" />{likesCount}</span>
              <span className="inline-flex items-center gap-1"><Bookmark className="w-3.5 h-3.5 text-[#F5B324]" />{favorites.length}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">18+ Section</div>
            <div className="mt-0.5 text-sm font-bold text-neutral-900 dark:text-white">
              {adultActive ? 'Unlocked' : 'Locked'}
            </div>
            <div className="text-[11px] font-medium text-neutral-500">
              {passStatus.adultRemainingLabel}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => onOpenPlans(false)}
            className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
          >
            {subActive ? 'Renew / Upgrade Pass' : 'PAY to Watch'}
          </button>
          {onOpenRedeemCode && (
            <button
              type="button"
              onClick={onOpenRedeemCode}
              className="px-4 h-10 rounded-xl border border-neutral-300 dark:border-white/15 text-neutral-800 dark:text-neutral-100 hover:border-[#F5B324] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Ticket className="w-3.5 h-3.5 text-[#F5B324]" />
              Redeem Code
            </button>
          )}
          {!adultActive && (
            <button
              type="button"
              onClick={() => onOpenPlans(true)}
              className="px-4 h-10 rounded-xl border border-[#E53946]/40 text-[#E53946] hover:bg-[#E53946]/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Unlock 18+ (UGX 30K)
            </button>
          )}
        </div>
      </div>

      {/* Favorites, Downloads & History */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5">
          <div className="flex items-center gap-2 mb-3">
            <Bookmark className="w-4 h-4 text-[#F5B324]" />
            <h3 className="font-display text-base font-bold text-neutral-900 dark:text-white">
              Favorites ({favorites.length})
            </h3>
          </div>
          {favorites.length === 0 ? (
            <p className="text-xs text-neutral-500">Save movies with the bookmark icon.</p>
          ) : (
            <div className="space-y-2">
              {favorites.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onPlayItem(item)}
                  className="w-full text-left flex items-center justify-between text-sm hover:text-[#F5B324] cursor-pointer"
                >
                  <span className="font-medium truncate">{item.title}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5">
          <div className="flex items-center gap-2 mb-3">
            <Download className="w-4 h-4 text-[#F5B324]" />
            <h3 className="font-display text-base font-bold text-neutral-900 dark:text-white">
              Downloads ({downloads.length})
            </h3>
          </div>
          {downloads.length === 0 ? (
            <p className="text-xs text-neutral-500">No downloads saved yet.</p>
          ) : (
            <div className="space-y-2">
              {downloads.slice(0, 6).map((d) => (
                <div key={d.itemId} className="flex items-center justify-between text-sm">
                  <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">{d.title}</span>
                  <span className="text-xs text-neutral-500 shrink-0 ml-2">{d.sizeLabel}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5">
          <div className="flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-[#F5B324]" />
            <h3 className="font-display text-base font-bold text-neutral-900 dark:text-white">
              Watch History ({history.length})
            </h3>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-neutral-500">Start watching to save your progress.</p>
          ) : (
            <div className="space-y-2">
              {history.slice(0, 6).map((h) => {
                const pct = h.duration > 0 ? Math.min(100, Math.round((h.currentTime / h.duration) * 100)) : 0;
                return (
                  <div key={h.itemId} className="flex items-center justify-between text-sm">
                    <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">{h.title}</span>
                    <span className="text-xs font-mono-nums text-neutral-500 shrink-0 ml-2">{pct}%</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Discreet admin switch only visible when signed in with an authorized owner email */}
      {isAdminEmail(userProfile.email) && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onOpenConsole}
            className="text-xs font-semibold text-amber-600 dark:text-[#F5B324] hover:underline cursor-pointer"
          >
            Open Owner Console
          </button>
        </div>
      )}

      {/* Top Watchers Leaderboard */}
      {topUsers.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161E] p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-3">
            <Crown className="w-4 h-4 text-[#F5B324]" />
            <h3 className="font-display text-base font-bold text-neutral-900 dark:text-white">
              Top Users & Badges
            </h3>
          </div>
          <div className="divide-y divide-neutral-200 dark:divide-white/10">
            {topUsers.slice(0, 10).map((u, idx) => (
              <div key={u.uid} className="flex items-center justify-between py-2.5 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 text-xs font-mono-nums text-neutral-400">{idx + 1}.</span>
                  <span className="text-sm font-medium text-neutral-900 dark:text-white truncate">{u.displayName}</span>
                  <span className="text-xs font-semibold text-amber-600 dark:text-[#F5B324] whitespace-nowrap">
                    {u.badge}
                  </span>
                </div>
                <span className="text-xs font-mono-nums text-neutral-500 shrink-0">{u.watchMinutes} min</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
