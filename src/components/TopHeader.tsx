import React from 'react';
import type { User } from 'firebase/auth';
import {
  IconAdjustmentsHorizontal,
  IconPlayerPlayFilled,
  IconSearch,
  IconX,
} from '@tabler/icons-react';
import { GlassSurface } from './GlassSurface';
import { AccountMenuButton } from './AccountMenuButton';
import { JutsuTopChrome } from './JutsuChrome';
import { NewYearGarland } from './NewYearOverlay';
import { useSiteDesign } from '../utils/testDesign';
import { useI18n } from '../utils/i18n';

export const GLASS_HEADER_PARAMS = {
  borderRadius: 40,
  borderWidth: 0.135,
  brightness: 50,
  opacity: 0.93,
  blur: 17,
  displace: 3.5,
  backgroundOpacity: 0.76,
  saturation: 1,
  distortionScale: -250,
} as const;

export const V2_GLASS_HEADER_PARAMS = {
  borderRadius: 28,
  borderWidth: 0.09,
  brightness: 54,
  opacity: 0.9,
  blur: 20,
  displace: 2.2,
  backgroundOpacity: 0.56,
  saturation: 1.55,
  distortionScale: -140,
} as const;

export const TEST_DESIGN_GLASS_HEADER_PARAMS = {
  borderRadius: 28,
  borderWidth: 0.11,
  brightness: 56,
  opacity: 0.92,
  blur: 18,
  displace: 2.6,
  backgroundOpacity: 0.26,
  saturation: 1.95,
  distortionScale: -175,
} as const;

interface TopHeaderProps {
  menuLayout: 'attached' | 'floating';
  potatoMode?: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenFilterSearch: () => void;
  onGoHome: () => void;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  user?: User | null;
  onSignOut?: () => Promise<void> | void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  menuLayout,
  potatoMode = false,
  searchQuery,
  onSearchChange,
  onOpenFilterSearch,
  onGoHome,
  onOpenAuthPage,
  user = null,
  onSignOut,
  searchInputRef,
}) => {
  const { tr } = useI18n();
  const headerContent = (
    <>
      <div className="vdp-header-left">
        <button
          type="button"
          className="vdp-sidebar-logo"
          onClick={() => {
            onGoHome();
          }}
          title={tr('На главную', 'Home')}
          aria-label={tr('VDP — На главную', 'VDP — Home')}
        >
          <span className="vdp-sidebar-logo-mark">
            <IconPlayerPlayFilled size={16} />
          </span>
          <span className="vdp-sidebar-logo-text">VDP</span>
        </button>
      </div>

      <div className="vdp-search-box">
        <IconSearch size={15} stroke={1.75} color="rgba(255,255,255,0.65)" />
        <input
          ref={searchInputRef}
          type="text"
          className="vdp-search-input"
          placeholder={tr('Поиск в каталоге...', 'Search catalog...')}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        {searchQuery && (
          <button
            type="button"
            className="vdp-search-clear"
            onClick={() => onSearchChange('')}
            aria-label={tr('Очистить поиск', 'Clear search')}
          >
            <IconX size={14} stroke={1.75} />
          </button>
        )}
        <button
          type="button"
          className="vdp-search-filter-trigger"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onOpenFilterSearch}
          title={tr('Поиск по фильтрам', 'Filter search')}
          aria-label={tr('Поиск по фильтрам', 'Filter search')}
        >
          <IconAdjustmentsHorizontal size={16} stroke={1.85} />
        </button>
      </div>

      <div className="vdp-header-right">
        <AccountMenuButton
          user={user}
          onOpenAuthPage={onOpenAuthPage}
          onSignOut={() => onSignOut?.()}
        />
      </div>
    </>
  );

  const siteDesign = useSiteDesign();

  if (siteDesign === 'jutsu') {
    const navigateHomePath = (path: string) => {
      try {
        window.history.pushState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      } catch {
        onGoHome();
      }
    };
    return (
      <JutsuTopChrome
        compact
        navItems={[
          { key: 'home', label: tr('ГЛАВНАЯ', 'HOME'), href: '/', onClick: onGoHome },
          { key: 'movies', label: tr('ФИЛЬМЫ', 'MOVIES'), href: '/movies', onClick: () => navigateHomePath('/movies') },
          { key: 'series', label: tr('СЕРИАЛЫ', 'SERIES'), href: '/series', onClick: () => navigateHomePath('/series') },
          { key: 'cartoons', label: tr('МУЛЬТФИЛЬМЫ', 'CARTOONS'), href: '/cartoons', onClick: () => navigateHomePath('/cartoons') },
          { key: 'anime', label: tr('АНИМЕ', 'ANIME'), href: '/anime', onClick: () => navigateHomePath('/anime') },
          { key: 'shows', label: tr('ШОУ', 'SHOWS'), href: '/shows', onClick: () => navigateHomePath('/shows') },
        ]}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        onOpenFilterSearch={onOpenFilterSearch}
        onGoHome={onGoHome}
        onOpenAuthPage={onOpenAuthPage}
        user={user}
        onSignOut={onSignOut}
        searchInputRef={searchInputRef}
        onOpenFavorites={() => navigateHomePath('/favorites')}
        onOpenHistory={() => navigateHomePath('/history')}
        onOpenSettings={() => navigateHomePath('/settings')}
      />
    );
  }

  const glassParams =
    siteDesign === 'liquid-glass'
      ? TEST_DESIGN_GLASS_HEADER_PARAMS
      : siteDesign === 'v2'
      ? V2_GLASS_HEADER_PARAMS
      : GLASS_HEADER_PARAMS;

  return (
    <header className="vdp-home-header">
      <div className="vdp-home-header-inner">
        <GlassSurface
          className="vdp-glass-bar vdp-glass-bar-surface"
          width="100%"
          height="auto"
          disabled={potatoMode || siteDesign === 'v2'}
          {...glassParams}
          style={{
            borderRadius:
              menuLayout === 'floating'
                ? `${glassParams.borderRadius}px`
                : `0 0 ${glassParams.borderRadius}px ${glassParams.borderRadius}px`,
          }}
        >
          {headerContent}
        </GlassSurface>
        <NewYearGarland />
      </div>
    </header>
  );
};
