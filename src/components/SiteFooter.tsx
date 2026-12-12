import React from 'react';
import { IconBug, IconShieldLock } from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';
import { useSiteDesign } from '../utils/testDesign';

export interface SiteFooterJutsuNav {
  onGoHome?: () => void;
  onNavigateCategory?: (key: string) => void;
  onOpenSettings?: () => void;
}

export interface SiteFooterProps {
  /** 'auto' renders jutsu-full-footer when Jut.su theme is active, otherwise standard footer */
  variant?: 'auto' | 'inline' | 'jutsu-full';
  className?: string;
  onOpenLegal: () => void;
  onOpenBugReport: () => void;
  currentVersion?: string | null;
  onNavigateVersion?: () => void;
  jutsuNav?: SiteFooterJutsuNav;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({
  variant = 'auto',
  className = '',
  onOpenLegal,
  onOpenBugReport,
  currentVersion,
  onNavigateVersion,
  jutsuNav,
}) => {
  const { tr } = useI18n();
  const siteDesign = useSiteDesign();
  const isJutsuFull =
    variant === 'jutsu-full' || (variant === 'auto' && siteDesign === 'jutsu');

  const navigateFallback = (href: string, cb?: () => void) => {
    if (cb) {
      cb();
      return;
    }
    window.location.assign(href);
  };

  const handleVersionClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (onNavigateVersion) {
      e.preventDefault();
      onNavigateVersion();
    }
  };

  const versionBlock = (
    <span className="vdp-footer-version-meta">
      {currentVersion ? (
        <>
          <span>{tr('Текущая версия:', 'Current version:')} </span>
          <a
            href="/version"
            className="vdp-footer-version-anchor"
            onClick={handleVersionClick}
            title={tr('Открыть страницу всех версий', 'Open full version history')}
          >
            {currentVersion}
          </a>
        </>
      ) : (
        <a
          href="/version"
          className="vdp-footer-version-anchor"
          onClick={handleVersionClick}
          title={tr('Открыть страницу всех версий', 'Open full version history')}
        >
          {tr('История версий', 'Version history')}
        </a>
      )}
    </span>
  );

  const linksContent = (
    <div className="vdp-footer-links">
      <button
        type="button"
        className="vdp-footer-link"
        onClick={onOpenBugReport}
      >
        <IconBug size={14} />
        <span>{tr('Обратная связь', 'Feedback')}</span>
      </button>
      <button
        type="button"
        className="vdp-footer-link"
        onClick={onOpenLegal}
      >
        <IconShieldLock size={14} />
        <span>{tr('Правовая информация & DMCA', 'Legal & DMCA')}</span>
      </button>
    </div>
  );

  const innerContent = (
    <div className="vdp-footer-inner">
      <div className="vdp-footer-text">
        <div>
          <span className="vdp-footer-brand">VDP</span>{' '}
          {tr(
            '— интерфейс для навигации по открытым каталогам и P2P-сетям. Сервис не хранит медиафайлы на сервере и не распространяет контент.',
            '— an interface for browsing public catalogs and P2P networks. This service does not host media files or distribute content.'
          )}
        </div>
        {versionBlock}
      </div>
      {linksContent}
    </div>
  );

  if (isJutsuFull) {
    return (
      <footer className={`vdp-home-footer jutsu-full-footer${className ? ` ${className}` : ''}`}>
        <nav
          className="jutsu-footer-nav"
          aria-label={tr('Навигация в подвале', 'Footer navigation')}
        >
          <button
            type="button"
            onClick={() => navigateFallback('/', jutsuNav?.onGoHome)}
          >
            {tr('ГЛАВНАЯ', 'HOME')}
          </button>
          <button
            type="button"
            onClick={() =>
              navigateFallback(
                '/movies',
                jutsuNav?.onNavigateCategory ? () => jutsuNav.onNavigateCategory?.('movies') : undefined
              )
            }
          >
            {tr('ФИЛЬМЫ', 'MOVIES')}
          </button>
          <button
            type="button"
            onClick={() =>
              navigateFallback(
                '/series',
                jutsuNav?.onNavigateCategory ? () => jutsuNav.onNavigateCategory?.('series') : undefined
              )
            }
          >
            {tr('СЕРИАЛЫ', 'SERIES')}
          </button>
          <button
            type="button"
            onClick={() =>
              navigateFallback(
                '/anime',
                jutsuNav?.onNavigateCategory ? () => jutsuNav.onNavigateCategory?.('anime') : undefined
              )
            }
          >
            {tr('ВСЕ АНИМЕ', 'ALL ANIME')}
          </button>
          <button
            type="button"
            onClick={() =>
              navigateFallback(
                '/favorites',
                jutsuNav?.onNavigateCategory
                  ? () => jutsuNav.onNavigateCategory?.('favorites')
                  : undefined
              )
            }
          >
            {tr('МОИ СПИСКИ', 'MY LISTS')}
          </button>
          <button
            type="button"
            onClick={() =>
              navigateFallback(
                '/history',
                jutsuNav?.onNavigateCategory ? () => jutsuNav.onNavigateCategory?.('history') : undefined
              )
            }
          >
            {tr('ИСТОРИЯ', 'HISTORY')}
          </button>
          <button
            type="button"
            onClick={() => navigateFallback('/settings', jutsuNav?.onOpenSettings)}
          >
            {tr('НАСТРОЙКИ', 'SETTINGS')}
          </button>
          <button
            type="button"
            onClick={() => navigateFallback('/version', onNavigateVersion)}
          >
            {tr('ВЕРСИИ', 'VERSIONS')}
          </button>
          <button type="button" onClick={onOpenBugReport}>
            {tr('ОБРАТНАЯ СВЯЗЬ', 'FEEDBACK')}
          </button>
          <button type="button" onClick={onOpenLegal}>
            DMCA
          </button>
        </nav>
        {innerContent}
      </footer>
    );
  }

  return (
    <footer className={`vdp-home-footer${className ? ` ${className}` : ''}`}>
      {innerContent}
    </footer>
  );
};
