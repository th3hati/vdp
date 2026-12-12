import React, { useEffect, useState } from 'react';
import {
  IconBookmark,
  IconBug,
  IconDeviceTv,
  IconDice5,
  IconFlame,
  IconHistory,
  IconHome,
  IconLayoutGrid,
  IconMicrophone,
  IconMoodSmile,
  IconMovie,
  IconSettings,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';

export interface MobileBottomNavProps {
  activeRoute: 'profile' | 'version' | 'not_found' | 'other';
  onGoHome: () => void;
  onNavigateCategory: (key: string) => void;
  onOpenTogether?: () => void;
  onOpenSettings: () => void;
  onOpenBugReport: () => void;
  onOpenRandom?: () => void;
  hasActiveRoom?: boolean;
  roomMembersCount?: number;
}

const SHEET_SECTIONS = [
  { key: 'cartoons', label: 'Мультфильмы', labelEn: 'Cartoons', labelPl: 'Kreskówki', labelUk: 'Мультфільми' },
  { key: 'anime', label: 'Аниме', labelEn: 'Anime', labelPl: 'Anime', labelUk: 'Аніме' },
  { key: 'shows', label: 'Шоу', labelEn: 'Shows', labelPl: 'Programy', labelUk: 'Шоу' },
] as const;

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeRoute,
  onGoHome,
  onNavigateCategory,
  onOpenTogether,
  onOpenSettings,
  onOpenBugReport,
  onOpenRandom,
  hasActiveRoom = false,
  roomMembersCount = 0,
}) => {
  const { tr, pick } = useI18n();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    if (!isMenuOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen]);

  return (
    <>
      <nav
        className="vdp-td-mobile-tabbar"
        aria-label={tr('Мобильная навигация', 'Mobile navigation')}
      >
        <a
          href="/"
          className={`vdp-td-mobile-tab${activeRoute === 'other' && !isMenuOpen ? ' active' : ''}`}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            setIsMenuOpen(false);
            onGoHome();
          }}
        >
          <IconHome size={20} stroke={1.85} />
          <span>{tr('Главная', 'Home')}</span>
        </a>

        <a
          href="/movies"
          className="vdp-td-mobile-tab"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            setIsMenuOpen(false);
            onNavigateCategory('movies');
          }}
        >
          <IconMovie size={20} stroke={1.85} />
          <span>{tr('Фильмы', 'Movies')}</span>
        </a>

        <a
          href="/series"
          className="vdp-td-mobile-tab"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            setIsMenuOpen(false);
            onNavigateCategory('series');
          }}
        >
          <IconDeviceTv size={20} stroke={1.85} />
          <span>{tr('Сериалы', 'Series')}</span>
        </a>

        <a
          href="/favorites"
          className="vdp-td-mobile-tab"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            setIsMenuOpen(false);
            onNavigateCategory('favorites');
          }}
        >
          <IconBookmark size={20} stroke={1.85} />
          <span>{tr('Списки', 'Lists')}</span>
        </a>

        <button
          type="button"
          className={`vdp-td-mobile-tab${isMenuOpen || activeRoute === 'version' ? ' active' : ''}`}
          onClick={() => setIsMenuOpen((v) => !v)}
          aria-expanded={isMenuOpen}
          aria-label={tr('Открыть меню разделов', 'Open menu')}
        >
          <IconLayoutGrid size={20} stroke={1.85} />
          <span>{tr('Меню', 'Menu')}</span>
        </button>
      </nav>

      {isMenuOpen && (
        <div
          className="vdp-td-mobile-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={tr('Разделы и настройки', 'Sections & Settings')}
          onClick={() => setIsMenuOpen(false)}
        >
          <div className="vdp-td-mobile-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="vdp-td-mobile-sheet-handle" aria-hidden="true" />
            <div className="vdp-td-mobile-sheet-head">
              <span className="vdp-td-mobile-sheet-title">{tr('Разделы', 'Sections')}</span>
              <button
                type="button"
                className="vdp-td-mobile-sheet-close"
                onClick={() => setIsMenuOpen(false)}
                aria-label={tr('Закрыть меню', 'Close menu')}
              >
                <IconX size={18} stroke={1.9} />
              </button>
            </div>

            <div className="vdp-td-mobile-sheet-grid">
              {SHEET_SECTIONS.map((sec) => {
                const IconComp =
                  sec.key === 'cartoons'
                    ? IconMoodSmile
                    : sec.key === 'shows'
                      ? IconMicrophone
                      : IconFlame;
                return (
                  <a
                    key={sec.key}
                    href={`/${sec.key}`}
                    className="vdp-td-mobile-sheet-tile"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setIsMenuOpen(false);
                      onNavigateCategory(sec.key);
                    }}
                  >
                    <IconComp size={20} stroke={1.85} />
                    <span>{pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk)}</span>
                  </a>
                );
              })}

              <button
                type="button"
                className="vdp-td-mobile-sheet-tile"
                onClick={() => {
                  setIsMenuOpen(false);
                  if (onOpenRandom) {
                    onOpenRandom();
                  } else {
                    onGoHome();
                  }
                }}
              >
                <IconDice5 size={20} stroke={1.85} />
                <span>{tr('Случайно', 'Random')}</span>
              </button>
            </div>

            <div className="vdp-td-mobile-sheet-list">
              {onOpenTogether && (
                <a
                  href="/together"
                  className="vdp-td-mobile-sheet-row"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    setIsMenuOpen(false);
                    onOpenTogether();
                  }}
                >
                  <IconUsers size={19} stroke={1.85} />
                  <span>{tr('Смотреть вместе', 'Watch Together')}</span>
                  {hasActiveRoom && (
                    <span className="vdp-sidebar-live-badge">
                      <span className="vdp-sidebar-live-dot" />
                      <span>{roomMembersCount}</span>
                    </span>
                  )}
                </a>
              )}

              <a
                href="/history"
                className="vdp-td-mobile-sheet-row"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  setIsMenuOpen(false);
                  onNavigateCategory('history');
                }}
              >
                <IconHistory size={19} stroke={1.85} />
                <span>{tr('История', 'History')}</span>
              </a>

              <button
                type="button"
                className="vdp-td-mobile-sheet-row"
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenBugReport();
                }}
              >
                <IconBug size={19} stroke={1.85} />
                <span>{tr('Обратная связь', 'Feedback')}</span>
              </button>

              <a
                href="/settings"
                className="vdp-td-mobile-sheet-row"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  setIsMenuOpen(false);
                  onOpenSettings();
                }}
              >
                <IconSettings size={19} stroke={1.85} />
                <span>{tr('Настройки', 'Settings')}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
