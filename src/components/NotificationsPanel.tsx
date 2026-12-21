import React from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import type { AppNotification } from '../types';

interface NotificationsPanelProps {
  open: boolean;
  notifications: AppNotification[];
  unreadCount: number;
  onClose: () => void;
  onMarkAllRead: () => void;
  onEnablePush: () => void;
}

function formatNotifDate(val: AppNotification['createdAt']): string {
  if (!val) return 'Just now';
  if (typeof val === 'string') return val.slice(0, 10);
  if (typeof val.toMillis === 'function') {
    return new Date(val.toMillis()).toLocaleDateString('en-UG', { month: 'short', day: 'numeric' });
  }
  if (typeof val.seconds === 'number') {
    return new Date(val.seconds * 1000).toLocaleDateString('en-UG', { month: 'short', day: 'numeric' });
  }
  return 'Recent';
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({
  open,
  notifications,
  unreadCount,
  onClose,
  onMarkAllRead,
  onEnablePush,
}) => {
  if (!open) return null;

  const canAskPush = typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default';

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-end p-3 sm:p-5 bg-black/50 backdrop-blur-xs">
      <button type="button" className="fixed inset-0 cursor-default" aria-label="Close notifications backdrop" onClick={onClose} />
      <div className="relative w-full max-w-sm mt-20 rounded-2xl bg-white dark:bg-[#13161E] border border-neutral-200 dark:border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#F5B324]" />
            <h2 className="font-display text-base font-bold text-neutral-900 dark:text-white">
              Updates & Alerts
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-medium text-[#D99100] dark:text-[#F5B324] px-2 py-1 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {canAskPush && (
          <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-3">
            <span className="text-xs text-neutral-700 dark:text-neutral-200">
              Enable instant release alerts
            </span>
            <button
              type="button"
              onClick={onEnablePush}
              className="text-xs font-bold text-[#D99100] dark:text-[#F5B324] whitespace-nowrap cursor-pointer"
            >
              Allow
            </button>
          </div>
        )}

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-neutral-200 dark:divide-white/10">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
              You are all caught up. New movies, series drops, and promos will show up here.
            </div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="p-4">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span className="capitalize font-medium text-[#D99100] dark:text-[#F5B324]">
                    {n.type}
                  </span>
                  <span className="tabular-nums">{formatNotifDate(n.createdAt)}</span>
                </div>
                <h3 className="mt-1 text-sm font-semibold text-neutral-900 dark:text-white">
                  {n.title}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  {n.body}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
