import React from 'react';
import { Bell, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { LogoMark } from './LogoMark';

interface TopBarProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  onOpenMenu: () => void;
  onOpenPlans: () => void;
  onGoHome: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  darkMode,
  onToggleTheme,
  searchQuery,
  onSearchChange,
  unreadCount,
  onOpenNotifications,
  onOpenMenu,
  onOpenPlans,
  onGoHome,
}) => {
  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B0D11]/95 backdrop-blur-md border-b border-neutral-200 dark:border-white/10">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6">
        {/* Top Row: Logo + stacked green PAY / to watch button on left, Theme + Menu on right */}
        <div className="flex items-center justify-between gap-3 h-14">
          <div className="flex items-center gap-2.5 min-w-0">
            <LogoMark onClick={onGoHome} />
            <button
              type="button"
              onClick={onOpenPlans}
              className="flex flex-col items-center justify-center leading-none px-2.5 py-1 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Pay to watch plans"
            >
              <span className="text-[13px] font-extrabold tracking-wide leading-none">PAY</span>
              <span className="text-[8px] font-medium tracking-tight opacity-90 leading-none mt-0.5">
                to watch
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Light mode' : 'Dark mode'}
              className="w-10 h-10 flex items-center justify-center rounded-xl text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-[19px] h-[19px]" /> : <Moon className="w-[19px] h-[19px]" />}
            </button>

            <button
              type="button"
              onClick={onOpenMenu}
              aria-label="Open menu"
              className="w-10 h-10 flex items-center justify-center rounded-xl text-neutral-800 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Menu className="w-[21px] h-[21px]" />
            </button>
          </div>
        </div>

        {/* Second Row: Search bar + Notifications bell directly under menu */}
        <div className="flex items-center gap-2 pb-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies, series, K-drama, VJ..."
              className="w-full h-10 pl-10 pr-9 rounded-xl text-sm bg-neutral-100 dark:bg-[#161A22] text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-500 dark:placeholder:text-neutral-500 border border-neutral-200/80 dark:border-white/10 focus:outline-none focus:border-[#F5B324] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="w-8 h-8 flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notifications"
            className="relative w-10 h-10 flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-[#161A22] border border-neutral-200/80 dark:border-white/10 text-neutral-700 dark:text-neutral-200 hover:border-[#F5B324]/60 transition-colors shrink-0 cursor-pointer"
          >
            <Bell className="w-[18px] h-[18px]" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E53946] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
