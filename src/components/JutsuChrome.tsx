import React from 'react';
import type { User } from 'firebase/auth';
import {
  IconAdjustmentsHorizontal,
  IconBookmark,
  IconHistory,
  IconSettings,
  IconX,
} from '@tabler/icons-react';
import {
  toggleJutsuColorMode,
  useJutsuColorMode,
} from '../utils/testDesign';
import { useI18n } from '../utils/i18n';
import { AccountMenuButton } from './AccountMenuButton';
import { NewYearGarland } from './NewYearOverlay';

export interface JutsuNavItem {
  key: string;
  label: string;
  href?: string;
  active?: boolean;
  onClick: () => void;
}

export interface JutsuNoticeItem {
  label: string;
  title: string;
  meta?: string;
  onClick: () => void;
}

interface JutsuTopChromeProps {
  navItems: JutsuNavItem[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenFilterSearch: () => void;
  onGoHome: () => void;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  user?: User | null;
  onSignOut?: () => Promise<void> | void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  noticeItem?: JutsuNoticeItem | null;
  onOpenFavorites?: () => void;
  onOpenHistory?: () => void;
  onOpenSettings?: () => void;
  compact?: boolean;
}

export const JutsuTopChrome: React.FC<JutsuTopChromeProps> = ({
  navItems,
  searchQuery,
  onSearchChange,
  onOpenFilterSearch,
  onGoHome,
  onOpenAuthPage,
  user = null,
  onSignOut,
  searchInputRef,
  noticeItem,
  onOpenFavorites,
  onOpenHistory,
  onOpenSettings,
  compact = false,
}) => {
  const { tr } = useI18n();
  const colorMode = useJutsuColorMode();

  return (
    <div className={`jutsu-chrome-top${compact ? ' is-compact' : ''}`}>
      {/* 1. Full-width Green Top Navigation Bar */}
      <div className="jutsu-top-bar">
        <div className="jutsu-top-bar-inner">
          <button
            type="button"
            className="jutsu-moon-btn"
            onClick={toggleJutsuColorMode}
            title={
              colorMode === 'dark'
                ? tr('Светлое оформление', 'Light theme')
                : tr('Тёмное оформление', 'Dark theme')
            }
            aria-label={
              colorMode === 'dark'
                ? tr('Светлое оформление', 'Light theme')
                : tr('Тёмное оформление', 'Dark theme')
            }
          >
            {colorMode === 'dark' ? (
              <svg viewBox="0 0 40 40" className="jutsu-moon-svg" aria-hidden="true">
                <defs>
                  <radialGradient id="jutsuMoonGrad" cx="35%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="55%" stopColor="#d8b4fe" />
                    <stop offset="100%" stopColor="#7c3aed" />
                  </radialGradient>
                </defs>
                <path
                  d="M24.5 5.5C15.6 5.5 8.5 12.6 8.5 21.5c0 8.9 7.1 16 16 16 4.7 0 8.9-2 11.8-5.2-1.8.6-3.8.9-5.8.9-8.3 0-15-6.7-15-15 0-5.1 2.5-9.6 6.4-12.3-.5-.2-.9-.4-1.4-.4z"
                  fill="url(#jutsuMoonGrad)"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 40 40" className="jutsu-moon-svg" aria-hidden="true">
                <path
                  d="M24.5 5.5C15.6 5.5 8.5 12.6 8.5 21.5c0 8.9 7.1 16 16 16 4.7 0 8.9-2 11.8-5.2-1.8.6-3.8.9-5.8.9-8.3 0-15-6.7-15-15 0-5.1 2.5-9.6 6.4-12.3-.5-.2-.9-.4-1.4-.4z"
                  fill="#3b5a22"
                />
              </svg>
            )}
          </button>

          <nav className="jutsu-top-nav" aria-label={tr('Разделы', 'Sections')}>
            {navItems.map((item) =>
              item.href ? (
                <a
                  key={item.key}
                  href={item.href}
                  className={`jutsu-top-nav-link${item.active ? ' active' : ''}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    item.onClick();
                  }}
                >
                  <span>{item.label}</span>
                </a>
              ) : (
                <button
                  key={item.key}
                  type="button"
                  className={`jutsu-top-nav-link${item.active ? ' active' : ''}`}
                  onClick={item.onClick}
                >
                  <span>{item.label}</span>
                </button>
              )
            )}
          </nav>
          <NewYearGarland className="is-jutsu" />
        </div>
      </div>

      {/* 2. Centered Logo Banner over Atmospheric Backdrop */}
      <div className="jutsu-logo-banner">
        <button
          type="button"
          className="jutsu-logo-wordmark-btn"
          onClick={onGoHome}
          title={tr('На главную', 'Home')}
          aria-label={tr('VDP — На главную', 'VDP — Home')}
        >
          <span className="jutsu-logo-row">
            <span className="jutsu-logo-letters" aria-hidden="true">
              <span className="jl-1">V</span>
              <span className="jl-2">D</span>
              <span className="jl-3">P</span>
              <span className="jl-dot">.</span>
              <span className="jl-4">S</span>
              <span className="jl-5">U</span>
            </span>
            <svg viewBox="0 0 44 48" className="jutsu-hand-seal" aria-hidden="true">
              <path
                d="M19 6c0-2 3-2 3 0v17m0-17c0-2 3-2 3 0v18m-6-1v-6c0-2-3-2-3 0v12c0 6 3 11 9 11h2c5 0 8-4 8-10v-7c0-2-3-2-3 0v5m-3-9v-3c0-2 3-2 3 0v7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M7 35c4-3 10-4 16-3m14 2c-3 2-7 3-12 3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                opacity="0.55"
              />
            </svg>
          </span>
          <span className="jutsu-logo-slogan">
            {tr('Используй свой плеер правильно', 'Use your player wisely')}
          </span>
        </button>

        {noticeItem && (
          <button
            type="button"
            className="jutsu-notice-card"
            onClick={noticeItem.onClick}
            title={noticeItem.title}
          >
            <span className="jutsu-notice-label">{noticeItem.label}</span>
            <span className="jutsu-notice-title">{noticeItem.title}</span>
            {noticeItem.meta && <span className="jutsu-notice-meta">{noticeItem.meta}</span>}
          </button>
        )}
      </div>

      {/* 3. Overhanging Green Info / Search Control Panel */}
      <div className="jutsu-info-panel">
        <div className="jutsu-info-left">
          {user ? (
            <div className="jutsu-account-wrap">
              <AccountMenuButton
                user={user}
                onOpenAuthPage={onOpenAuthPage}
                onSignOut={() => onSignOut?.()}
              />
            </div>
          ) : (
            <button
              type="button"
              className="jutsu-login-circle"
              onClick={() => onOpenAuthPage('login')}
              title={tr('Войти на сайт', 'Sign in')}
            >
              <span className="jutsu-login-main">{tr('Войти', 'Sign in')}</span>
              <span className="jutsu-login-sub">{tr('на сайт', 'to site')}</span>
            </button>
          )}
        </div>

        <form
          className="jutsu-search-form"
          onSubmit={(e) => {
            e.preventDefault();
            searchInputRef?.current?.focus();
          }}
        >
          <div className="jutsu-search-input-wrap">
            <input
              ref={searchInputRef}
              type="text"
              className="jutsu-search-input"
              placeholder={tr('Поиск по каталогу...', 'Search catalog...')}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="jutsu-search-clear"
                onClick={() => onSearchChange('')}
                aria-label={tr('Очистить поиск', 'Clear search')}
              >
                <IconX size={14} stroke={2} />
              </button>
            )}
          </div>
          <button type="submit" className="jutsu-search-submit">
            {tr('Найти', 'Search')}
          </button>
          <button
            type="button"
            className="jutsu-search-filter-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenFilterSearch}
            title={tr('Поиск по фильтрам', 'Filter search')}
            aria-label={tr('Поиск по фильтрам', 'Filter search')}
          >
            <IconAdjustmentsHorizontal size={16} stroke={1.85} />
          </button>
        </form>

        <div className="jutsu-info-right">
          {onOpenFavorites && (
            <button
              type="button"
              className="jutsu-circle-btn"
              onClick={onOpenFavorites}
              title={tr('Мои списки', 'My lists')}
              aria-label={tr('Мои списки', 'My lists')}
            >
              <IconBookmark size={18} stroke={1.9} />
            </button>
          )}
          {onOpenHistory && (
            <button
              type="button"
              className="jutsu-circle-btn"
              onClick={onOpenHistory}
              title={tr('История', 'History')}
              aria-label={tr('История', 'History')}
            >
              <IconHistory size={18} stroke={1.9} />
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="jutsu-circle-btn"
              onClick={onOpenSettings}
              title={tr('Настройки', 'Settings')}
              aria-label={tr('Настройки', 'Settings')}
            >
              <IconSettings size={18} stroke={1.9} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
