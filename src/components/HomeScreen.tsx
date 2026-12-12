import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconArrowUp,
  IconBan,
  IconBookmark,
  IconBookmarkFilled,
  IconBug,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconCrown,
  IconDeviceTv,
  IconDice5,
  IconEye,
  IconFlame,
  IconHistory,
  IconHome,
  IconLayoutGrid,
  IconMicrophone,
  IconMoodSad,
  IconMoodSmile,
  IconMovie,
  IconPlayerPlayFilled,
  IconPlus,
  IconSearch,
  IconSettings,
  IconStarFilled,
  IconStarHalfFilled,
  IconThumbDown,
  IconTrash,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { AccountMenuButton } from './AccountMenuButton';
import { type GlobalAppConfig, getCachedGlobalAppConfig } from '../utils/appConfig';
import {
  CubCatalogItem,
  DEFAULT_RANDOM_CONFIG,
  RandomFilterConfig,
  RecommendationSeed,
  SidebarSectionKey,
  fetchPersonalizedRecommendations,
  fetchRandomCatalogItem,
  fetchSectionHighlightRows,
} from '../utils/torrentResolver';
import { fetchFilteredDiscoverPage } from '../utils/catalogApi';
import { getTitleReleaseAvailability } from '../utils/episodeAvailability';
import {
  FavoriteCategory,
  WatchProgressEntry,
  getFavoriteCategories,
  getMediaKey,
  getUserRating,
  getWatchStatusKeyFromCategoryName,
} from '../utils/storage';
import {
  buildOptimizedImgUrl,
  formatTime,
  handleImageError,
  handleImageLoad,
  syncImageLoadedState,
} from '../utils/helpers';
import { SiteFooter } from './SiteFooter';
import { GlassSurface } from './GlassSurface';
import { isCreatorAccount } from '../utils/profileSync';
import {
  FriendRecord,
  FriendsFeedWatcher,
  buildFriendsWeeklyFeed,
  fetchUserFriends,
} from '../utils/friendsSync';
import { FriendAvatar } from './FriendsFeedCard';
import type { SettingsTab } from './SettingsPanel';
import { JutsuTopChrome } from './JutsuChrome';
import { NewYearGarland } from './NewYearOverlay';

const LazyAdminPanel = React.lazy(() =>
  import('./AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const LazySettingsPanel = React.lazy(() =>
  import('./SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
);
import { useLiquidGlass, useSiteDesign } from '../utils/testDesign';
import { getDateLocale, localizeBuiltInCategoryName, useI18n } from '../utils/i18n';
import {
  resolveLocalizedItemPoster,
  resolveLocalizedItemTitle,
  useLocalizedMedia,
  useLocalizedTitlesPrefetch,
} from '../utils/localizedTitles';
import { getRoomResolvingKey, useOptionalTogetherRoom } from '../together/TogetherRoomContext';

const GLASS_MENU_PARAMS = {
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

const V2_GLASS_MENU_PARAMS = {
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

const TEST_DESIGN_GLASS_MENU_PARAMS = {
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

export interface CubCategorySection {
  key: string;
  title: string;
  items: CubCatalogItem[];
}

interface HomeScreenProps {
  continueWatchingList: WatchProgressEntry[];
  favoritesList: CubCatalogItem[];
  favoriteCategories: FavoriteCategory[];
  historyList: WatchProgressEntry[];
  onDismissContinue: (mediaKey: string) => void;
  onRemoveHistoryEntry: (mediaKey: string) => void;
  onClearHistory: () => void;
  onToggleFavorite: (e: React.MouseEvent, item: CubCatalogItem) => void;
  isItemFavorite: (item: CubCatalogItem) => boolean;
  onOpenDetail: (item: CubCatalogItem) => void;
  onResumeMedia: (entry: WatchProgressEntry) => void;
  categories: CubCategorySection[];
  activeCategoryKey: string;
  setActiveCategoryKey: (key: string) => void;
  isSettingsView?: boolean;
  isTogetherView?: boolean;
  togetherContent?: React.ReactNode;
  settingsTab?: SettingsTab;
  onSelectSettingsTab?: (tab: SettingsTab) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenOwnProfile?: () => void;
  onOpenFriends?: () => void;
  onOpenTogether?: () => void;
  onUserUpdated?: (newUsernameOrUid?: string) => void;
  onAccountDeleted?: () => void;
  catalogLoading: boolean;
  catalogError: boolean;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchResults: CubCatalogItem[] | null;
  searchLoading: boolean;
  searchPage?: number;
  searchTotalPages?: number;
  searchCorrectedQuery?: string | null;
  onSearchPageChange?: (page: number) => void;
  sectionItems: CubCatalogItem[];
  sectionLoading: boolean;
  sectionLoadingMore?: boolean;
  sectionHasMore?: boolean;
  onLoadMoreSection?: () => void;
  isFilterSearchOpen: boolean;
  setIsFilterSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  searchFilters: SearchFilterState;
  setSearchFilters: React.Dispatch<React.SetStateAction<SearchFilterState>>;
  hasSearchOrigin?: boolean;
  onReturnToOrigin?: () => void;
  onClearSearchOrigin?: () => void;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  onOpenBugReport?: () => void;
  onOpenLegal?: () => void;
  currentVersion?: string | null;
  onNavigateVersion?: () => void;
  user?: User | null;
  authResolved?: boolean;
  onSignOut?: () => Promise<void> | void;
  globalConfig?: GlobalAppConfig;
}

const SIDEBAR_SECTIONS: Array<{
  key: SidebarSectionKey;
  label: string;
  labelEn: string;
  labelPl: string;
  labelUk: string;
}> = [
  { key: 'movies', label: 'Фильмы', labelEn: 'Movies', labelPl: 'Filmy', labelUk: 'Фільми' },
  { key: 'series', label: 'Сериалы', labelEn: 'Series', labelPl: 'Seriale', labelUk: 'Серіали' },
  { key: 'cartoons', label: 'Мультфильмы', labelEn: 'Cartoons', labelPl: 'Kreskówki', labelUk: 'Мультфільми' },
  { key: 'anime', label: 'Аниме', labelEn: 'Anime', labelPl: 'Anime', labelUk: 'Аніме' },
  { key: 'shows', label: 'Шоу', labelEn: 'Shows', labelPl: 'Programy', labelUk: 'Шоу' },
];

const RANDOM_GENRES: Array<{ id: number; label: string; labelEn: string; labelPl: string; labelUk: string }> = [
  { id: 28, label: 'Боевик', labelEn: 'Action', labelPl: 'Akcja', labelUk: 'Бойовик' },
  { id: 12, label: 'Приключения', labelEn: 'Adventure', labelPl: 'Przygodowy', labelUk: 'Пригоди' },
  { id: 35, label: 'Комедия', labelEn: 'Comedy', labelPl: 'Komedia', labelUk: 'Комедія' },
  { id: 18, label: 'Драма', labelEn: 'Drama', labelPl: 'Dramat', labelUk: 'Драма' },
  { id: 878, label: 'Фантастика', labelEn: 'Sci-Fi', labelPl: 'Sci-Fi', labelUk: 'Фантастика' },
  { id: 14, label: 'Фэнтези', labelEn: 'Fantasy', labelPl: 'Fantasy', labelUk: 'Фентезі' },
  { id: 27, label: 'Ужасы', labelEn: 'Horror', labelPl: 'Horror', labelUk: 'Жахи' },
  { id: 53, label: 'Триллер', labelEn: 'Thriller', labelPl: 'Thriller', labelUk: 'Трилер' },
  { id: 9648, label: 'Детектив', labelEn: 'Mystery', labelPl: 'Tajemnica', labelUk: 'Детектив' },
  { id: 10749, label: 'Мелодрама', labelEn: 'Romance', labelPl: 'Romans', labelUk: 'Мелодрама' },
  { id: 80, label: 'Криминал', labelEn: 'Crime', labelPl: 'Kryminał', labelUk: 'Кримінал' },
  { id: 10751, label: 'Семейный', labelEn: 'Family', labelPl: 'Familijny', labelUk: 'Сімейний' },
  { id: 99, label: 'Документальный', labelEn: 'Documentary', labelPl: 'Dokumentalny', labelUk: 'Документальний' },
];

const RANDOM_RATINGS: Array<{ value: number; label: string; labelEn: string; labelPl: string; labelUk: string }> = [
  { value: 0, label: 'Любой', labelEn: 'Any', labelPl: 'Dowolna', labelUk: 'Будь-який' },
  { value: 6, label: '6+', labelEn: '6+', labelPl: '6+', labelUk: '6+' },
  { value: 7, label: '7+', labelEn: '7+', labelPl: '7+', labelUk: '7+' },
  { value: 8, label: '8+', labelEn: '8+', labelPl: '8+', labelUk: '8+' },
];

const RANDOM_ERAS: Array<{ value: RandomFilterConfig['era']; label: string; labelEn: string; labelPl: string; labelUk: string }> = [
  { value: 'any', label: 'Любой', labelEn: 'Any', labelPl: 'Dowolny', labelUk: 'Будь-який' },
  { value: 'recent', label: '2022+', labelEn: '2022+', labelPl: '2022+', labelUk: '2022+' },
  { value: '2010s', label: '2010-е', labelEn: '2010s', labelPl: 'Lata 2010.', labelUk: '2010-ті' },
  { value: '2000s', label: '2000-е', labelEn: '2000s', labelPl: 'Lata 2000.', labelUk: '2000-ні' },
  { value: 'classic', label: 'До 2000', labelEn: 'Before 2000', labelPl: 'Przed 2000', labelUk: 'До 2000' },
];

export interface SearchFilterState {
  sortBy: 'relevance' | 'rating_desc' | 'year_desc' | 'year_asc' | 'popularity_desc';
  mediaType: 'all' | 'movie' | 'tv' | 'cartoon' | 'anime' | 'show';
  genres: number[];
  minRating: number;
  yearFrom: string;
  yearTo: string;
  quality: 'all' | '4K' | 'FHD' | 'HD';
  language: 'all' | 'ru' | 'en' | 'ja' | 'ko' | 'other';
  onlyWithPoster: boolean;
  onlyFavorites: boolean;
}

export const DEFAULT_SEARCH_FILTERS: SearchFilterState = {
  sortBy: 'relevance',
  mediaType: 'all',
  genres: [],
  minRating: 0,
  yearFrom: '',
  yearTo: '',
  quality: 'all',
  language: 'all',
  onlyWithPoster: false,
  onlyFavorites: false,
};

const SEARCH_GENRES: Array<{ id: number; label: string; labelEn: string; labelPl: string; labelUk: string }> = [
  ...RANDOM_GENRES,
  { id: 16, label: 'Анимация', labelEn: 'Animation', labelPl: 'Animacja', labelUk: 'Анімація' },
  { id: 36, label: 'История', labelEn: 'History', labelPl: 'Historyczny', labelUk: 'Історія' },
  { id: 10752, label: 'Военный', labelEn: 'War', labelPl: 'Wojenny', labelUk: 'Військовий' },
  { id: 37, label: 'Вестерн', labelEn: 'Western', labelPl: 'Western', labelUk: 'Вестерн' },
  { id: 10402, label: 'Музыка', labelEn: 'Music', labelPl: 'Muzyczny', labelUk: 'Музика' },
];

function useDragToScroll(
  externalRef?: React.RefObject<HTMLDivElement | null>
) {
  const suppressClickRef = useRef(false);
  const [rowEl, setRowEl] = useState<HTMLDivElement | null>(null);

  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      if (externalRef) {
        externalRef.current = node;
      }
      setRowEl(node);
    },
    [externalRef]
  );

  useEffect(() => {
    const el = rowEl;
    if (!el) return;

    let isDown = false;
    let hasMoved = false;
    let startX = 0;
    let startScrollLeft = 0;

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const dx = e.pageX - startX;
      if (!hasMoved && Math.abs(dx) > 5) {
        hasMoved = true;
        el.classList.add('is-dragging');
      }
      if (hasMoved) {
        e.preventDefault();
        el.scrollLeft = startScrollLeft - dx;
      }
    };

    const onMouseUp = () => {
      if (!isDown) return;
      isDown = false;
      el.classList.remove('is-dragging');
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (hasMoved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      isDown = true;
      hasMoved = false;
      suppressClickRef.current = false;
      startX = e.pageX;
      startScrollLeft = el.scrollLeft;
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    };

    const updateEdgeFade = () => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      el.classList.toggle('fade-left', el.scrollLeft > 4);
      el.classList.toggle('fade-right', maxScroll > 4 && el.scrollLeft < maxScroll - 4);
    };

    updateEdgeFade();
    el.addEventListener('scroll', updateEdgeFade, { passive: true });
    const resizeObserver = new ResizeObserver(updateEdgeFade);
    resizeObserver.observe(el);
    el.addEventListener('mousedown', onMouseDown);

    return () => {
      el.classList.remove('is-dragging', 'fade-left', 'fade-right');
      el.removeEventListener('scroll', updateEdgeFade);
      resizeObserver.disconnect();
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [rowEl]);

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  }, []);

  const onDragStart = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  return { ref, onClickCapture, onDragStart };
}

function matchesSidebarSection(item: CubCatalogItem, section: SidebarSectionKey): boolean {
  const isSeries = Boolean(item.media_type === 'tv' || (!item.title && item.name));
  const rawGenres = (item as any).genre_ids || (item as any).genres || [];
  const genres: number[] = Array.isArray(rawGenres)
    ? rawGenres.map((g: any) => (typeof g === 'number' ? g : g?.id)).filter(Boolean)
    : [];
  const isAnimation = genres.includes(16);
  const origLang = String((item as any).original_language || '').toLowerCase();

  if (section === 'movies') return !isSeries && !isAnimation;
  if (section === 'series') return isSeries && !isAnimation;
  if (section === 'cartoons') return isAnimation && origLang !== 'ja';
  if (section === 'anime') return isAnimation && origLang === 'ja';
  if (section === 'shows') return isSeries && !isAnimation && (genres.includes(10764) || genres.includes(10767));
  return true;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  continueWatchingList,
  favoritesList,
  favoriteCategories,
  historyList,
  onDismissContinue,
  onRemoveHistoryEntry,
  onClearHistory,
  onToggleFavorite,
  isItemFavorite,
  onOpenDetail,
  onResumeMedia,
  categories,
  activeCategoryKey,
  setActiveCategoryKey,
  isSettingsView = false,
  isTogetherView = false,
  togetherContent,
  settingsTab = 'main',
  onSelectSettingsTab,
  onOpenSettings,
  onOpenOwnProfile,
  onOpenFriends,
  onOpenTogether,
  onUserUpdated,
  onAccountDeleted,
  catalogLoading,
  catalogError,
  searchQuery,
  setSearchQuery,
  searchResults,
  searchLoading,
  searchPage = 1,
  searchTotalPages = 0,
  searchCorrectedQuery = null,
  onSearchPageChange,
  sectionItems,
  sectionLoading,
  sectionLoadingMore = false,
  sectionHasMore = false,
  onLoadMoreSection,
  isFilterSearchOpen,
  setIsFilterSearchOpen,
  searchFilters,
  setSearchFilters,
  hasSearchOrigin = false,
  onReturnToOrigin,
  onClearSearchOrigin,
  onOpenAuthPage,
  onOpenBugReport,
  onOpenLegal,
  currentVersion,
  onNavigateVersion,
  user = null,
  authResolved = true,
  onSignOut,
  globalConfig,
}) => {
  const { lang, tr, pick } = useI18n();
  const togetherRoom = useOptionalTogetherRoom();
  const hasActiveRoom = Boolean(togetherRoom?.activeRoomCode);
  const canRoomControl = Boolean(hasActiveRoom && togetherRoom?.canControl);
  const roomMembersCount = togetherRoom?.members.length || (hasActiveRoom ? 1 : 0);

  const handleQuickPlayInRoom = useCallback(
    (item: CubCatalogItem) => {
      const isTv = Boolean(item.media_type === 'tv' || (!item.title && item.name));
      if (isTv) {
        onOpenDetail(item);
        return;
      }
      void togetherRoom?.launchCatalogItemInRoom(item, { mode: 'play' });
    },
    [onOpenDetail, togetherRoom]
  );

  const handleQuickQueueInRoom = useCallback(
    (item: CubCatalogItem) => {
      void togetherRoom?.launchCatalogItemInRoom(item, { mode: 'queue' });
    },
    [togetherRoom]
  );
  const effectiveGlobalConfig = globalConfig ?? getCachedGlobalAppConfig();
  const hiddenIdsSet = useMemo(
    () => new Set(effectiveGlobalConfig.hiddenTmdbIds || []),
    [effectiveGlobalConfig.hiddenTmdbIds]
  );
  const pinnedShelfItems = useMemo<CubCatalogItem[]>(() => {
    const raw = effectiveGlobalConfig.pinnedCatalogItems || [];
    return raw
      .filter((p) => p && Number.isFinite(p.id) && p.id > 0 && !hiddenIdsSet.has(p.id))
      .map((p) => ({
        id: p.id,
        media_type: p.media_type,
        title: p.media_type === 'movie' ? p.title : undefined,
        name: p.media_type === 'tv' ? p.title : undefined,
        poster_path: p.poster_path,
      }));
  }, [effectiveGlobalConfig.pinnedCatalogItems, hiddenIdsSet]);
  const siteDesign = useSiteDesign();
  const testDesign = siteDesign === 'v2' || siteDesign === 'liquid-glass';
  const isLiquidGlass = siteDesign === 'liquid-glass';
  const isJutsuDesign = siteDesign === 'jutsu';
  const activeGlassMenuParams =
    siteDesign === 'liquid-glass'
      ? TEST_DESIGN_GLASS_MENU_PARAMS
      : siteDesign === 'v2'
      ? V2_GLASS_MENU_PARAMS
      : GLASS_MENU_PARAMS;

  const continueItemsForPrefetch = useMemo(
    () => continueWatchingList.map((e) => e.item),
    [continueWatchingList]
  );
  useLocalizedTitlesPrefetch(continueItemsForPrefetch, true);

  const [filterDiscoverItems, setFilterDiscoverItems] = useState<CubCatalogItem[]>([]);
  const [filterDiscoverLoading, setFilterDiscoverLoading] = useState(false);
  const [filterDiscoverPage, setFilterDiscoverPage] = useState(1);
  const [filterDiscoverTotalPages, setFilterDiscoverTotalPages] = useState(0);
  const prevFilterDiscoverSigRef = useRef<string>('');
  const [recommendedItems, setRecommendedItems] = useState<CubCatalogItem[]>([]);
  const [friendsList, setFriendsList] = useState<FriendRecord[]>([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const heroSlides = useMemo(() => {
    if (!testDesign) return [] as CubCatalogItem[];
    const seen = new Set<string>();
    const pool: CubCatalogItem[] = [
      ...recommendedItems,
      ...categories.flatMap((c) => c.items || []),
    ];
    const withBackdrop: CubCatalogItem[] = [];
    const withPosterOnly: CubCatalogItem[] = [];
    for (const item of pool) {
      if (!item?.id) continue;
      const title = (item.title || item.name || '').trim();
      if (!title) continue;
      const key = `${item.media_type || (item.name && !item.title ? 'tv' : 'movie')}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (item.backdrop_path) {
        withBackdrop.push(item);
      } else if (item.poster_path) {
        withPosterOnly.push(item);
      }
      if (withBackdrop.length >= 5) break;
    }
    return (withBackdrop.length > 0 ? withBackdrop : withPosterOnly).slice(0, 5);
  }, [testDesign, recommendedItems, categories]);

  useEffect(() => {
    if (heroIndex >= heroSlides.length && heroSlides.length > 0) {
      setHeroIndex(0);
    }
  }, [heroIndex, heroSlides.length]);

  useEffect(() => {
    if (!testDesign || heroSlides.length <= 1 || heroPaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [testDesign, heroSlides.length, heroPaused]);

  const visibleContinueWatchingList = useMemo(() => {
    if (!user) return [];
    if (!testDesign) return continueWatchingList;
    const filtered = continueWatchingList.filter((entry) => {
      const title = (entry.item.title || entry.item.name || '').trim();
      const isGenericPlaceholder =
        !entry.item.poster_path &&
        (!title || title.toLowerCase() === 'видео' || title.toLowerCase() === 'без названия');
      return !isGenericPlaceholder;
    });
    return filtered.length > 0 ? filtered : continueWatchingList;
  }, [user, testDesign, continueWatchingList]);

  useEffect(() => {
    if (!user?.uid) {
      setFriendsList([]);
      return;
    }
    let cancelled = false;
    fetchUserFriends(user.uid)
      .then((friends) => {
        if (!cancelled) {
          setFriendsList(friends);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFriendsList([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  const { friendsWatchingItems, friendsWatchersMap } = useMemo(() => {
    const feed = buildFriendsWeeklyFeed(friendsList);
    const items: CubCatalogItem[] = [];
    const watchersMap = new Map<string, FriendsFeedWatcher[]>();
    for (const entry of feed) {
      items.push(entry.item);
      watchersMap.set(getMediaKey(entry.item), entry.watchers);
    }
    return { friendsWatchingItems: items, friendsWatchersMap: watchersMap };
  }, [friendsList]);

  const { recommendationSeeds, watchedExcludeKeys, recommendationSignature } = useMemo(() => {
    const exclude = new Set<string>();
    const seedMap = new Map<string, RecommendationSeed>();

    // Collect seeds from watched history (most recent first)
    for (const entry of historyList) {
      if (!entry?.item?.id) continue;
      const key = getMediaKey(entry.item);
      exclude.add(key);
      const userRating = getUserRating(entry.item);
      if (userRating !== null && userRating <= 4) continue;
      const weight = userRating !== null && userRating >= 7 ? 1.5 : 1.0;
      if (!seedMap.has(key)) {
        seedMap.set(key, { item: entry.item, weight });
      }
    }

    // Also include movies explicitly marked as "Просмотрено" or "Смотрю", and exclude "Брошено"
    for (const cat of favoriteCategories) {
      const lower = cat.name.trim().toLowerCase();
      if (lower === 'брошено') {
        for (const item of cat.items) {
          if (!item?.id) continue;
          const key = getMediaKey(item);
          exclude.add(key);
          seedMap.delete(key);
        }
        continue;
      }
      if (lower !== 'просмотрено' && lower !== 'смотрю') continue;
      for (const item of cat.items) {
        if (!item?.id) continue;
        const key = getMediaKey(item);
        if (exclude.has(key) && !seedMap.has(key)) {
          // If it was dropped earlier, do not re-add as positive seed
          const isDropped = favoriteCategories.some(
            (c) =>
              c.name.trim().toLowerCase() === 'брошено' &&
              c.items.some((i) => getMediaKey(i) === key)
          );
          if (isDropped) continue;
        }
        exclude.add(key);
        const userRating = getUserRating(item);
        if (userRating !== null && userRating <= 4) continue;
        const baseWeight = lower === 'просмотрено' ? 1.25 : 1.05;
        const weight = userRating !== null && userRating >= 7 ? baseWeight + 0.4 : baseWeight;
        if (!seedMap.has(key)) {
          seedMap.set(key, { item, weight });
        }
      }
    }

    const seeds = Array.from(seedMap.values())
      .sort((a, b) => (b.weight || 1) - (a.weight || 1))
      .slice(0, 5);

    const signature = `${seeds.map((s) => getMediaKey(s.item)).join(',')}|ex:${exclude.size}`;
    return {
      recommendationSeeds: seeds,
      watchedExcludeKeys: exclude,
      recommendationSignature: signature,
    };
  }, [historyList, favoriteCategories]);

  useEffect(() => {
    if (!user || recommendationSeeds.length === 0) {
      setRecommendedItems([]);
      return;
    }
    let cancelled = false;
    fetchPersonalizedRecommendations(recommendationSeeds, watchedExcludeKeys, 20)
      .then((items) => {
        if (!cancelled) {
          setRecommendedItems(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRecommendedItems([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, recommendationSignature, recommendationSeeds, watchedExcludeKeys, lang]);

  const isAdmin = isCreatorAccount(user);
  const isSearchMode = searchQuery.trim().length > 0 || isFilterSearchOpen;
  const isSettingsPage = Boolean(isSettingsView && !isSearchMode);
  const isTogetherPage = Boolean(isTogetherView && !isSearchMode);
  const isFavoritesView =
    !isSettingsPage && !isTogetherPage && !isSearchMode && searchResults === null && activeCategoryKey === 'favorites';
  const isHistoryView =
    !isSettingsPage && !isTogetherPage && !isSearchMode && searchResults === null && activeCategoryKey === 'history';
  const isAdminView =
    !isSettingsPage &&
    !isTogetherPage &&
    isAdmin &&
    !isSearchMode &&
    searchResults === null &&
    activeCategoryKey === 'admin';
  const activeSidebarSection =
    !isSettingsPage && !isTogetherPage && !isSearchMode && searchResults === null
      ? SIDEBAR_SECTIONS.find((s) => s.key === activeCategoryKey) || null
      : null;
  const isSidebarSectionView = Boolean(activeSidebarSection);
  const isMainCatalogView =
    !isSettingsPage &&
    !isTogetherPage &&
    !isSearchMode &&
    searchResults === null &&
    !isFavoritesView &&
    !isHistoryView &&
    !isAdminView &&
    !isSidebarSectionView;

  const [sectionHighlight, setSectionHighlight] = useState<{
    watchingNow: CubCatalogItem[];
    recommended: CubCatalogItem[];
  }>({ watchingNow: [], recommended: [] });

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!isFilterSearchOpen) {
      setIsMobileFiltersOpen(false);
    }
  }, [isFilterSearchOpen]);

  useEffect(() => {
    if (!isMobileFiltersOpen) return;
    const isNarrow =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 820 || (window.innerWidth <= 960 && window.innerHeight <= 480));
    if (!isNarrow) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const homeEl = homeRef.current;
    const prevHomeOverflow = homeEl ? homeEl.style.overflow : '';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    if (homeEl) homeEl.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileFiltersOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (homeEl) homeEl.style.overflow = prevHomeOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobileFiltersOpen]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const homeEl = homeRef.current;
    const prevHomeOverflow = homeEl ? homeEl.style.overflow : '';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    if (homeEl) homeEl.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (homeEl) homeEl.style.overflow = prevHomeOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobileMenuOpen]);

  useEffect(() => {
    if (!activeSidebarSection) {
      setSectionHighlight({ watchingNow: [], recommended: [] });
      return;
    }
    let cancelled = false;
    const sectionKey = activeSidebarSection.key;

    const sectionSeeds: RecommendationSeed[] = [];
    const seenSeedKeys = new Set<string>();
    const collectSectionSeed = (item: CubCatalogItem, weight: number) => {
      if (!item?.id || !matchesSidebarSection(item, sectionKey)) return;
      const key = getMediaKey(item);
      if (seenSeedKeys.has(key)) return;
      const userRating = getUserRating(item);
      if (userRating !== null && userRating <= 4) return;
      seenSeedKeys.add(key);
      sectionSeeds.push({
        item,
        weight: userRating !== null && userRating >= 7 ? weight + 0.4 : weight,
      });
    };

    for (const entry of historyList) {
      if (entry?.item) collectSectionSeed(entry.item, 1.0);
    }
    for (const cat of favoriteCategories) {
      const lower = cat.name.trim().toLowerCase();
      if (lower !== 'просмотрено' && lower !== 'смотрю') continue;
      for (const item of cat.items) {
        collectSectionSeed(item, lower === 'просмотрено' ? 1.25 : 1.05);
      }
    }

    const topSectionSeeds = sectionSeeds
      .sort((a, b) => (b.weight || 1) - (a.weight || 1))
      .slice(0, 5);

    Promise.all([
      fetchSectionHighlightRows(sectionKey),
      user && topSectionSeeds.length > 0
        ? fetchPersonalizedRecommendations(topSectionSeeds, watchedExcludeKeys, 20)
        : Promise.resolve([] as CubCatalogItem[]),
    ])
      .then(([hl, personal]) => {
        if (cancelled) return;
        if (!user) {
          setSectionHighlight({
            watchingNow: hl.watchingNow,
            recommended: [],
          });
          return;
        }
        const filteredPersonal = personal.filter(
          (i) => matchesSidebarSection(i, sectionKey) && !watchedExcludeKeys.has(getMediaKey(i))
        );
        const filteredFallback = hl.recommended.filter(
          (i) => !watchedExcludeKeys.has(getMediaKey(i))
        );
        setSectionHighlight({
          watchingNow: hl.watchingNow,
          recommended: filteredPersonal.length > 0 ? filteredPersonal : filteredFallback,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setSectionHighlight({ watchingNow: [], recommended: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, activeSidebarSection, favoriteCategories, historyList, watchedExcludeKeys, lang]);

  const sectionRecommendedItems = sectionHighlight.recommended;

  const sectionWatchingNowItems = useMemo(() => {
    if (!activeSidebarSection) return [];
    const promo = (categories.find((c) => c.key === 'promo')?.items || []).filter((item) =>
      matchesSidebarSection(item, activeSidebarSection.key)
    );
    const merged: CubCatalogItem[] = [];
    const seen = new Set<string>();
    for (const item of [...promo, ...sectionHighlight.watchingNow]) {
      const key = `${item.media_type || 'movie'}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged.slice(0, 20);
  }, [activeSidebarSection, categories, sectionHighlight.watchingNow]);

  const headerSearchInputRef = useRef<HTMLInputElement | null>(null);
  const stageSearchInputRef = useRef<HTMLInputElement | null>(null);
  const wasSearchModeRef = useRef<boolean>(isSearchMode);

  useEffect(() => {
    if (!isFilterSearchOpen || searchQuery.trim().length > 0) {
      setFilterDiscoverLoading(false);
      return;
    }
    const filterSig = `${lang}::${JSON.stringify(searchFilters)}`;
    const filtersChanged = prevFilterDiscoverSigRef.current !== filterSig;
    if (filtersChanged) {
      prevFilterDiscoverSigRef.current = filterSig;
      if (filterDiscoverPage !== 1) {
        setFilterDiscoverPage(1);
        return;
      }
    }

    let cancelled = false;
    setFilterDiscoverLoading(true);
    const delayMs = filtersChanged ? 180 : 0;
    const timer = window.setTimeout(() => {
      fetchFilteredDiscoverPage(searchFilters, filterDiscoverPage)
        .then(({ items, totalPages }) => {
          if (!cancelled) {
            setFilterDiscoverItems(items);
            setFilterDiscoverTotalPages(totalPages);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFilterDiscoverItems([]);
            setFilterDiscoverTotalPages(0);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setFilterDiscoverLoading(false);
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isFilterSearchOpen, searchFilters, searchQuery, lang, filterDiscoverPage]);

  const isTextSearchActive = searchQuery.trim().length > 0;
  const activeSearchPage = isTextSearchActive ? searchPage : filterDiscoverPage;
  const activeSearchTotalPages = isTextSearchActive ? searchTotalPages : filterDiscoverTotalPages;

  const handleSearchPaginationChange = useCallback(
    (nextPage: number) => {
      if (activeSearchTotalPages <= 1) return;
      const clamped = Math.max(1, Math.min(activeSearchTotalPages, nextPage));
      if (clamped === activeSearchPage) return;
      if (isTextSearchActive) {
        onSearchPageChange?.(clamped);
      } else {
        setFilterDiscoverPage(clamped);
      }
      homeRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeSearchPage, activeSearchTotalPages, isTextSearchActive, onSearchPageChange]
  );

  const paginationTokens = useMemo<Array<number | 'ellipsis'>>(() => {
    const total = activeSearchTotalPages;
    const current = activeSearchPage;
    if (total <= 1) return [];
    if (total <= 7) {
      return Array.from({ length: total }, (_, idx) => idx + 1);
    }
    if (current <= 4) {
      return [1, 2, 3, 4, 5, 'ellipsis', total];
    }
    if (current >= total - 3) {
      return [1, 'ellipsis', total - 4, total - 3, total - 2, total - 1, total];
    }
    return [1, 'ellipsis', current - 1, current, current + 1, 'ellipsis', total];
  }, [activeSearchPage, activeSearchTotalPages]);

  useEffect(() => {
    if (isSearchMode && !wasSearchModeRef.current) {
      homeRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      window.scrollTo(0, 0);
      requestAnimationFrame(() => {
        const el = stageSearchInputRef.current;
        if (el) {
          el.focus({ preventScroll: true });
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      });
    } else if (!isSearchMode && wasSearchModeRef.current) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body || document.activeElement === null) {
          headerSearchInputRef.current?.focus();
        }
      });
    }
    wasSearchModeRef.current = isSearchMode;
  }, [isSearchMode]);

  const [isRandomSettingsOpen, setIsRandomSettingsOpen] = useState(false);

  useEffect(() => {
    if (!isRandomSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsRandomSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRandomSettingsOpen]);

  useEffect(() => {
    if (!isAdmin && activeCategoryKey === 'admin') {
      setActiveCategoryKey(categories[0]?.key || 'promo');
    }
  }, [isAdmin, activeCategoryKey, categories, setActiveCategoryKey]);
  const [hasOpenedRandom, setHasOpenedRandom] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('vdp_has_opened_random_v1') === 'true';
    } catch {}
    return false;
  });
  const [randomLoading, setRandomLoading] = useState(false);
  const [randomConfig, setRandomConfig] = useState<RandomFilterConfig>(() => {
    try {
      const saved = localStorage.getItem('vdp_random_config_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          source: parsed.source === 'want_to_watch' ? 'want_to_watch' : 'catalog',
          categories: Array.isArray(parsed.categories) ? parsed.categories : [],
          genres: Array.isArray(parsed.genres) ? parsed.genres : [],
          minRating: typeof parsed.minRating === 'number' ? parsed.minRating : 0,
          era: parsed.era || 'any',
        };
      }
    } catch {}
    return DEFAULT_RANDOM_CONFIG;
  });
  const lastRandomIdRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      localStorage.setItem('vdp_random_config_v1', JSON.stringify(randomConfig));
    } catch {}
  }, [randomConfig]);

  const handleOpenRandom = useCallback(async () => {
    if (randomLoading) return;
    setRandomLoading(true);
    try {
      if (randomConfig.source === 'want_to_watch') {
        const wantCat = getFavoriteCategories().find(
          (c) => c.name.trim().toLowerCase() === 'хочу посмотреть'
        );
        const wantItems = wantCat?.items ?? [];
        if (wantItems.length > 0) {
          const pool =
            wantItems.length > 1 && lastRandomIdRef.current !== undefined
              ? wantItems.filter((item) => item.id !== lastRandomIdRef.current)
              : wantItems;
          const picked = pool[Math.floor(Math.random() * pool.length)];
          if (picked) {
            lastRandomIdRef.current = picked.id;
            onOpenDetail(picked);
          }
        }
        return;
      }

      const fallbackPool = [...categories.flatMap((cat) => cat.items), ...sectionItems];
      const randomItem = await fetchRandomCatalogItem(
        fallbackPool,
        lastRandomIdRef.current,
        randomConfig
      );
      if (randomItem) {
        lastRandomIdRef.current = randomItem.id;
        setHasOpenedRandom(true);
        try {
          sessionStorage.setItem('vdp_has_opened_random_v1', 'true');
        } catch {}
        onOpenDetail(randomItem);
      }
    } finally {
      setRandomLoading(false);
    }
  }, [categories, onOpenDetail, randomConfig, randomLoading, sectionItems]);
  const [potatoMode, setPotatoMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vdp_potato_mode_v1') === 'true';
    } catch {}
    return false;
  });

  const [menuLayout, setMenuLayout] = useState<'attached' | 'floating'>(() => {
    try {
      const saved = localStorage.getItem('vdp_menu_layout_v1');
      if (saved === 'attached' || saved === 'floating') return saved;
    } catch {}
    return 'attached';
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vdp_sidebar_collapsed_v1') === 'true';
    } catch {}
    return false;
  });

  useEffect(() => {
    document.documentElement.dataset.vdpPotato = potatoMode ? 'true' : 'false';
  }, [potatoMode]);

  useEffect(() => {
    document.documentElement.dataset.vdpMenuLayout = menuLayout;
  }, [menuLayout]);

  useEffect(() => {
    document.documentElement.dataset.vdpSidebarCollapsed = isSidebarCollapsed ? 'true' : 'false';
  }, [isSidebarCollapsed]);

  const toggleSidebarCollapsed = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vdp_sidebar_collapsed_v1', String(next));
      } catch {}
      return next;
    });
  };

  const openBugReport = () => {
    onOpenBugReport?.();
  };

  const openSettings = () => {
    setSearchQuery('');
    setIsFilterSearchOpen(false);
    onOpenSettings?.('main');
  };

  const handleTogglePotatoMode = () => {
    setPotatoMode((prev) => {
      const next = !prev;
      document.documentElement.dataset.vdpPotato = next ? 'true' : 'false';
      try {
        localStorage.setItem('vdp_potato_mode_v1', String(next));
      } catch {}
      return next;
    });
  };

  const handleSelectMenuLayout = (layout: 'attached' | 'floating') => {
    setMenuLayout(layout);
    document.documentElement.dataset.vdpMenuLayout = layout;
    try {
      localStorage.setItem('vdp_menu_layout_v1', layout);
    } catch {}
  };

  const homeRef = useRef<HTMLElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const container = homeRef.current;
    if (!container) return;
    const onScroll = () => {
      setShowScrollTop(container.scrollTop > 600);
    };
    onScroll();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    if (!isSidebarSectionView || !sectionHasMore || !onLoadMoreSection) return;
    const sentinel = loadMoreRef.current;
    const container = homeRef.current;
    if (!sentinel || !container) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          onLoadMoreSection();
        }
      },
      { root: container, rootMargin: '400px' }
    );
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [isSidebarSectionView, sectionHasMore, onLoadMoreSection, sectionItems.length]);
  const continueRowRef = useRef<HTMLDivElement | null>(null);
  const continueDragHandlers = useDragToScroll(continueRowRef);

  const goToMainPage = () => {
    setSearchQuery('');
    setIsFilterSearchOpen(false);
    setSearchFilters(DEFAULT_SEARCH_FILTERS);
    onClearSearchOrigin?.();
    setIsRandomSettingsOpen(false);
    setActiveCategoryKey(categories[0]?.key || 'promo');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    homeRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollRow = useCallback((el: HTMLDivElement | null, direction: 'left' | 'right') => {
    if (!el) return;
    const offset = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy({
      left: direction === 'right' ? offset : -offset,
      behavior: 'smooth',
    });
  }, []);

  const favoriteKeysSet = useMemo(() => {
    const keys = new Set<string>();
    for (const cat of favoriteCategories) {
      if (getWatchStatusKeyFromCategoryName(cat.name)) continue;
      for (const item of cat.items) {
        keys.add(getMediaKey(item));
      }
    }
    return keys;
  }, [favoriteCategories]);

  const favoriteStatusMap = useMemo(() => {
    const map = new Map<string, WatchStatusKey>();
    for (const cat of favoriteCategories) {
      const lower = cat.name.trim().toLowerCase();
      const status: WatchStatusKey | null =
        lower === 'смотрю'
          ? 'watching'
          : lower === 'хочу посмотреть'
          ? 'planned'
          : lower === 'просмотрено'
          ? 'completed'
          : lower === 'брошено'
          ? 'dropped'
          : null;
      if (!status) continue;
      for (const item of cat.items) {
        const key = getMediaKey(item);
        if (!map.has(key)) {
          map.set(key, status);
        }
      }
    }
    return map;
  }, [favoriteCategories]);

  const activeSearchFiltersCount = useMemo(() => {
    let count = 0;
    if (searchFilters.sortBy !== 'relevance') count += 1;
    if (searchFilters.mediaType !== 'all') count += 1;
    count += searchFilters.genres.length;
    if (searchFilters.minRating > 0) count += 1;
    if (searchFilters.yearFrom !== '' || searchFilters.yearTo !== '') count += 1;
    if (searchFilters.quality !== 'all') count += 1;
    if (searchFilters.language !== 'all') count += 1;
    if (searchFilters.onlyWithPoster) count += 1;
    if (searchFilters.onlyFavorites) count += 1;
    return count;
  }, [searchFilters]);

  const hasActiveSearchFilters = activeSearchFiltersCount > 0;

  const isYearRangeInvalid = useMemo(() => {
    const fStr = searchFilters.yearFrom.trim();
    const tStr = searchFilters.yearTo.trim();
    if (fStr.length < 4 || tStr.length < 4) return false;
    const f = Number(fStr);
    const t = Number(tStr);
    return Number.isFinite(f) && Number.isFinite(t) && f > t;
  }, [searchFilters.yearFrom, searchFilters.yearTo]);

  const filteredSearchResults = useMemo(() => {
    const raw = searchQuery.trim().length > 0 ? searchResults || [] : filterDiscoverItems;
    const fromYear = searchFilters.yearFrom ? Number(searchFilters.yearFrom) : null;
    const toYear = searchFilters.yearTo ? Number(searchFilters.yearTo) : null;
    const applyYearFilter = !isYearRangeInvalid;

    const filtered = raw.filter((item) => {
      if (hiddenIdsSet.has(Number(item.id))) return false;
      if (item.media_type && item.media_type !== 'movie' && item.media_type !== 'tv') return false;
      const anyItem = item as any;
      const isSeries = Boolean(item.media_type === 'tv' || (!item.title && item.name));
      const genreIds: number[] = Array.isArray(anyItem.genre_ids) ? anyItem.genre_ids : [];
      const origLang = String(anyItem.original_language || '').toLowerCase();
      const isAnim = genreIds.includes(16);

      if (searchFilters.mediaType === 'movie' && (isSeries || isAnim)) return false;
      if (searchFilters.mediaType === 'tv' && (!isSeries || isAnim)) return false;
      if (searchFilters.mediaType === 'cartoon' && (!isAnim || origLang === 'ja')) return false;
      if (searchFilters.mediaType === 'anime' && (!isAnim || origLang !== 'ja')) return false;
      if (
        searchFilters.mediaType === 'show' &&
        (!isSeries || isAnim || (!genreIds.includes(10764) && !genreIds.includes(10767)))
      ) {
        return false;
      }

      if (searchFilters.genres.length > 0) {
        if (!searchFilters.genres.some((g) => genreIds.includes(g))) return false;
      }

      const rating = Number(item.vote_average || 0);
      if (searchFilters.minRating > 0 && rating < searchFilters.minRating) return false;

      const dateStr = item.release_date || item.first_air_date || '';
      const year = dateStr.length >= 4 ? Number(dateStr.slice(0, 4)) : 0;
      if (applyYearFilter) {
        if (fromYear && (!year || year < fromYear)) return false;
        if (toYear && (!year || year > toYear)) return false;
      }

      if (searchFilters.quality !== 'all') {
        const q = String(item.release_quality || '').toUpperCase();
        if (searchFilters.quality === '4K' && !q.includes('4K') && !q.includes('2160')) {
          return false;
        }
        if (searchFilters.quality === 'FHD' && !q.includes('1080') && !q.includes('FHD')) {
          return false;
        }
        if (searchFilters.quality === 'HD' && !q.includes('720') && !q.includes('HD')) {
          return false;
        }
      }

      if (searchFilters.language !== 'all') {
        if (searchFilters.language === 'other') {
          if (['ru', 'en', 'ja', 'ko'].includes(origLang)) return false;
        } else if (origLang !== searchFilters.language) {
          return false;
        }
      }

      if (searchFilters.onlyWithPoster && !item.poster_path) return false;
      if (searchFilters.onlyFavorites) {
        const fav =
          favoriteKeysSet.size > 0 ? favoriteKeysSet.has(getMediaKey(item)) : isItemFavorite(item);
        if (!fav) return false;
      }

      return true;
    });

    if (searchFilters.sortBy === 'relevance') return filtered;

    return [...filtered].sort((a, b) => {
      if (searchFilters.sortBy === 'rating_desc') {
        return Number(b.vote_average || 0) - Number(a.vote_average || 0);
      }
      if (searchFilters.sortBy === 'popularity_desc') {
        return Number((b as any).popularity || 0) - Number((a as any).popularity || 0);
      }
      const yearA = Number((a.release_date || a.first_air_date || '0').slice(0, 4)) || 0;
      const yearB = Number((b.release_date || b.first_air_date || '0').slice(0, 4)) || 0;
      return searchFilters.sortBy === 'year_desc' ? yearB - yearA : yearA - yearB;
    });
  }, [favoriteKeysSet, filterDiscoverItems, hiddenIdsSet, isItemFavorite, isYearRangeInvalid, searchFilters, searchQuery, searchResults]);

  const [activeFavCategoryId, setActiveFavCategoryId] = useState<string>('all');
  const [favSort, setFavSort] = useState<'added' | 'rating' | 'year'>('added');

  const historyEntryMap = useMemo(() => {
    const map = new Map<string, WatchProgressEntry>();
    for (const h of historyList) {
      map.set(getMediaKey(h.item), h);
    }
    return map;
  }, [historyList]);

  let displayedItems: CubCatalogItem[] = [];
  if (searchResults !== null) {
    displayedItems = searchResults;
  } else if (isFavoritesView) {
    if (activeFavCategoryId === 'all') {
      displayedItems = favoritesList;
    } else {
      const foundCat = favoriteCategories.find((c) => c.id === activeFavCategoryId);
      displayedItems = foundCat ? foundCat.items : favoritesList;
    }
    if (favSort === 'rating') {
      displayedItems = [...displayedItems].sort(
        (a, b) => (b.vote_average || 0) - (a.vote_average || 0)
      );
    } else if (favSort === 'year') {
      displayedItems = [...displayedItems].sort((a, b) => {
        const ya = Number((a.release_date || a.first_air_date || '0').slice(0, 4)) || 0;
        const yb = Number((b.release_date || b.first_air_date || '0').slice(0, 4)) || 0;
        return yb - ya;
      });
    }
  } else if (isHistoryView) {
    displayedItems = historyList.map((h) => h.item);
  } else if (isSidebarSectionView) {
    displayedItems = sectionItems;
  }

  const activeHeroItem = isLiquidGlass && heroSlides.length > 0 ? heroSlides[heroIndex] || heroSlides[0] : null;
  const activeHeroAmbientUrl =
    activeHeroItem && !potatoMode && isMainCatalogView
      ? buildOptimizedImgUrl(activeHeroItem.backdrop_path || activeHeroItem.poster_path || '', 500)
      : '';

  const jutsuFeaturedItem = useMemo(() => {
    const pool = categories.flatMap((c) => c.items || []);
    return pool.find((it) => Boolean(it.backdrop_path || it.poster_path)) || pool[0] || null;
  }, [categories]);

  const jutsuNotice = useMemo(() => {
    if (!isJutsuDesign) return null;
    const latestContinue = user ? continueWatchingList[0] : undefined;
    if (latestContinue) {
      const title =
        latestContinue.item.title ||
        latestContinue.item.name ||
        tr('Продолжить', 'Continue');
      const meta = latestContinue.season
        ? `S${latestContinue.season}:E${latestContinue.episode} • ${formatTime(latestContinue.currentTime)}`
        : formatTime(latestContinue.currentTime);
      return {
        label: tr('Продолжить просмотр', 'Continue watching'),
        title,
        meta,
        onClick: () => onResumeMedia(latestContinue),
      };
    }
    if (jutsuFeaturedItem) {
      const title = jutsuFeaturedItem.title || jutsuFeaturedItem.name || '';
      const year = (jutsuFeaturedItem.release_date || jutsuFeaturedItem.first_air_date || '').slice(0, 4);
      return {
        label: tr('Сейчас в тренде', 'Trending now'),
        title,
        meta: year || undefined,
        onClick: () => onOpenDetail(jutsuFeaturedItem),
      };
    }
    return null;
  }, [user, isJutsuDesign, continueWatchingList, jutsuFeaturedItem, onResumeMedia, onOpenDetail, tr]);

  const jutsuBackdropUrl =
    isJutsuDesign && jutsuFeaturedItem?.backdrop_path
      ? buildOptimizedImgUrl(jutsuFeaturedItem.backdrop_path, 1280)
      : '';

  return (
    <main className={`vdp-home${isSearchMode ? ' is-search-active' : ''}`} ref={homeRef}>
      {isJutsuDesign && (
        <div
          className="jutsu-page-backdrop"
          style={
            jutsuBackdropUrl
              ? { backgroundImage: `url("${jutsuBackdropUrl}")` }
              : undefined
          }
          aria-hidden="true"
        />
      )}
      {isLiquidGlass && activeHeroAmbientUrl && (
        <div
          className="vdp-td-ambient-glow"
          style={{ backgroundImage: `url("${activeHeroAmbientUrl}")` }}
          aria-hidden="true"
        />
      )}
      {isJutsuDesign && (
        <JutsuTopChrome
          navItems={[
            {
              key: 'home',
              label: tr('ГЛАВНАЯ', 'HOME'),
              href: '/',
              active: isMainCatalogView,
              onClick: () => {
                setSearchQuery('');
                setActiveCategoryKey(categories[0]?.key || 'promo');
              },
            },
            ...SIDEBAR_SECTIONS.map((sec) => ({
              key: sec.key,
              label: pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk).toUpperCase(),
              href: `/${sec.key}`,
              active: !isSettingsPage && searchResults === null && activeCategoryKey === sec.key,
              onClick: () => {
                setSearchQuery('');
                setActiveCategoryKey(sec.key);
              },
            })),
            {
              key: 'together',
              label: tr('ВМЕСТЕ', 'TOGETHER'),
              href: '/together',
              active: isTogetherPage,
              onClick: () => {
                if (onOpenTogether) {
                  onOpenTogether();
                } else {
                  setSearchQuery('');
                  setActiveCategoryKey('together');
                }
              },
            },
            {
              key: 'random',
              label: tr('СЛУЧАЙНО', 'RANDOM'),
              onClick: () => {
                if (!hasOpenedRandom) {
                  setIsRandomSettingsOpen(true);
                } else {
                  void handleOpenRandom();
                }
              },
            },
          ]}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onOpenFilterSearch={() => setIsFilterSearchOpen(true)}
          onGoHome={goToMainPage}
          onOpenAuthPage={onOpenAuthPage}
          user={user}
          onSignOut={onSignOut}
          searchInputRef={headerSearchInputRef}
          noticeItem={jutsuNotice}
          onOpenFavorites={() => {
            setSearchQuery('');
            setActiveCategoryKey('favorites');
          }}
          onOpenHistory={() => {
            setSearchQuery('');
            setActiveCategoryKey('history');
          }}
          onOpenSettings={() => openSettings()}
        />
      )}
      <div className="vdp-home-layout">
        <aside
          className="vdp-sidebar"
          aria-label={tr('Меню навигации', 'Navigation menu')}
          aria-hidden={isSearchMode}
        >
          {isJutsuDesign ? (
            <div className="jutsu-sidebar-widgets">
              {/* Widget 1: Навигация по сайту */}
              <div className="jutsu-widget">
                <h2 className="jutsu-widget-title">
                  {tr('Навигация', 'Site')}{' '}
                  <span>{tr('по сайту', 'navigation')}</span>
                </h2>
                <nav className="jutsu-site-nav">
                  <a
                    href="/"
                    className={`jutsu-nav-item${isMainCatalogView ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey(categories[0]?.key || 'promo');
                    }}
                  >
                    {tr('Главная', 'Home')}
                  </a>
                  {SIDEBAR_SECTIONS.map((sec) => {
                    const isActive =
                      !isSettingsPage && !isTogetherPage && searchResults === null && activeCategoryKey === sec.key;
                    const secLabel = pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk);
                    return (
                      <a
                        key={sec.key}
                        href={`/${sec.key}`}
                        className={`jutsu-nav-item${isActive ? ' active' : ''}`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                          e.preventDefault();
                          setSearchQuery('');
                          setActiveCategoryKey(sec.key);
                        }}
                      >
                        {secLabel}
                      </a>
                    );
                  })}
                  <div className="jutsu-nav-divider" />
                  <button
                    type="button"
                    className="jutsu-nav-item"
                    disabled={randomLoading}
                    onClick={() => {
                      if (!hasOpenedRandom) {
                        setIsRandomSettingsOpen(true);
                      } else {
                        void handleOpenRandom();
                      }
                    }}
                  >
                    {randomLoading ? tr('Поиск...', 'Searching...') : tr('Случайный выбор', 'Random pick')}
                  </button>
                  <a
                    href="/favorites"
                    className={`jutsu-nav-item${isFavoritesView ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey('favorites');
                    }}
                  >
                    {tr('Мои списки', 'My lists')}
                    {favoritesList.length > 0 ? ` (${favoritesList.length})` : ''}
                  </a>
                  <a
                    href="/history"
                    className={`jutsu-nav-item${isHistoryView ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey('history');
                    }}
                  >
                    {tr('История просмотров', 'Watch history')}
                  </a>
                  <a
                    href="/together"
                    className={`jutsu-nav-item${isTogetherPage ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (onOpenTogether) {
                        onOpenTogether();
                      } else {
                        setSearchQuery('');
                        setActiveCategoryKey('together');
                      }
                    }}
                  >
                    {tr('Смотреть вместе', 'Watch together')}
                  </a>
                  <div className="jutsu-nav-divider" />
                  <button
                    type="button"
                    className="jutsu-nav-item"
                    onClick={openBugReport}
                  >
                    {tr('Сообщить об ошибке', 'Report a bug')}
                  </button>
                  <a
                    href="/settings"
                    className={`jutsu-nav-item${isSettingsPage ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      openSettings();
                    }}
                  >
                    {tr('Настройки', 'Settings')}
                  </a>
                </nav>
              </div>

              {/* Widget 2: Кстати, */}
              <div className="jutsu-widget jutsu-kstati-widget">
                <h2 className="jutsu-widget-title">
                  <span>{tr('Кстати,', 'By the way,')}</span>
                </h2>
                <p className="jutsu-kstati-text">
                  {tr(
                    'Вы можете переключить светлую и тёмную тему в любой момент, нажав на луну в верхней зелёной панели.',
                    'You can switch between dark and light themes anytime by clicking the moon icon in the top green bar.'
                  )}
                </p>
              </div>

              {/* Widget 3: Случайный тайтл (mirrors Случайная техника) */}
              {jutsuFeaturedItem && (
                <div className="jutsu-widget jutsu-rand-widget">
                  <h2 className="jutsu-widget-title">
                    {tr('Случайный', 'Featured')}{' '}
                    <span>{tr('тайтл', 'title')}</span>
                  </h2>
                  <button
                    type="button"
                    className="jutsu-rand-card"
                    onClick={() => onOpenDetail(jutsuFeaturedItem)}
                  >
                    <img
                      src={
                        buildOptimizedImgUrl(
                          jutsuFeaturedItem.backdrop_path || jutsuFeaturedItem.poster_path || '',
                          342
                        ) || undefined
                      }
                      alt={jutsuFeaturedItem.title || jutsuFeaturedItem.name || ''}
                      className="jutsu-rand-img"
                      loading="lazy"
                    />
                    <span className="jutsu-rand-caption">
                      {jutsuFeaturedItem.title || jutsuFeaturedItem.name}
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : (() => {
            const sidebarContent = (
              <>
                <nav className="vdp-sidebar-nav">
                  <a
                    href="/"
                    className={`vdp-sidebar-item ${isMainCatalogView ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey(categories[0]?.key || 'promo');
                    }}
                    title={tr('Главная', 'Home')}
                  >
                    <IconHome size={18} stroke={1.85} />
                    <span>{tr('Главная', 'Home')}</span>
                  </a>

                  {SIDEBAR_SECTIONS.map((sec) => {
                    const isActive =
                      !isSettingsPage && !isTogetherPage && searchResults === null && activeCategoryKey === sec.key;
                    const secLabel = pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk);
                    const IconComp =
                      sec.key === 'movies'
                        ? IconMovie
                        : sec.key === 'series'
                        ? IconDeviceTv
                        : sec.key === 'cartoons'
                        ? IconMoodSmile
                        : sec.key === 'shows'
                        ? IconMicrophone
                        : IconFlame;
                    return (
                      <a
                        key={sec.key}
                        href={`/${sec.key}`}
                        className={`vdp-sidebar-item ${isActive ? 'active' : ''}`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                          e.preventDefault();
                          setSearchQuery('');
                          setActiveCategoryKey(sec.key);
                        }}
                        title={secLabel}
                      >
                        <IconComp size={18} stroke={1.85} />
                        <span>{secLabel}</span>
                      </a>
                    );
                  })}

                  <div
                    className={`vdp-sidebar-random-wrap${hasOpenedRandom ? ' has-random-history' : ''}${isRandomSettingsOpen ? ' is-open' : ''}`}
                  >
                    <button
                      type="button"
                      className="vdp-sidebar-item vdp-sidebar-random-main"
                      disabled={randomLoading}
                      onClick={() => {
                        if (!hasOpenedRandom || isSidebarCollapsed) {
                          setIsRandomSettingsOpen(true);
                        } else {
                          void handleOpenRandom();
                        }
                      }}
                      title={tr('Случайно', 'Random')}
                    >
                      <IconDice5 size={18} stroke={1.85} />
                      <span>
                        {randomLoading
                          ? tr('Поиск...', 'Searching...')
                          : tr('Случайно', 'Random')}
                      </span>
                    </button>
                    {hasOpenedRandom && !isSidebarCollapsed && (
                      <button
                        type="button"
                        className="vdp-sidebar-random-settings-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsRandomSettingsOpen(true);
                        }}
                        title={tr('Настроить случайный выбор', 'Random picker settings')}
                        aria-label={tr('Настроить случайный выбор', 'Random picker settings')}
                      >
                        <IconAdjustmentsHorizontal size={16} stroke={1.85} />
                      </button>
                    )}
                  </div>

                  {onOpenTogether && (
                    <a
                      href="/together"
                      className={`vdp-sidebar-item ${isTogetherPage ? 'active' : ''}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onOpenTogether();
                      }}
                      title={tr('Смотреть вместе', 'Watch Together')}
                    >
                      <IconUsers size={18} stroke={1.85} />
                      <span>{tr('Смотреть вместе', 'Watch Together')}</span>
                      {hasActiveRoom && (
                        <span className="vdp-sidebar-live-badge" title={tr('Активная комната', 'Active room')}>
                          <span className="vdp-sidebar-live-dot" />
                          <span>{roomMembersCount}</span>
                        </span>
                      )}
                    </a>
                  )}
                </nav>

                <div className="vdp-sidebar-bottom">
                  <a
                    href="/favorites"
                    className={`vdp-sidebar-item ${isFavoritesView ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey('favorites');
                    }}
                    title={
                      favoritesList.length > 0
                        ? `${tr('Мои списки', 'My lists')} (${favoritesList.length})`
                        : tr('Мои списки', 'My lists')
                    }
                  >
                    <IconBookmark size={18} stroke={1.85} />
                    <span>{tr('Мои списки', 'My lists')}</span>
                  </a>

                  <a
                    href="/history"
                    className={`vdp-sidebar-item ${isHistoryView ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setSearchQuery('');
                      setActiveCategoryKey('history');
                    }}
                    title={
                      historyList.length > 0
                        ? `${tr('История', 'History')} (${historyList.length})`
                        : tr('История', 'History')
                    }
                  >
                    <IconHistory size={18} stroke={1.85} />
                    <span>{tr('История', 'History')}</span>
                  </a>

                  <button
                    type="button"
                    className="vdp-sidebar-item"
                    onClick={openBugReport}
                    title={tr('Сообщить об ошибке', 'Report a bug')}
                  >
                    <IconBug size={18} stroke={1.85} />
                    <span>
                      {testDesign
                        ? tr('Обратная связь', 'Feedback')
                        : tr('Сообщить об ошибке', 'Report a bug')}
                    </span>
                  </button>

                  <a
                    href="/settings"
                    className={`vdp-sidebar-item ${isSettingsPage ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      openSettings();
                    }}
                    title={tr('Настройки', 'Settings')}
                  >
                    <IconSettings size={18} stroke={1.85} />
                    <span>{tr('Настройки', 'Settings')}</span>
                  </a>
                </div>
              </>
            );

            const sidebarNode = (
              <GlassSurface
                className="vdp-sidebar-glass vdp-sidebar-glass-surface"
                width="100%"
                height="100%"
                disabled={potatoMode || siteDesign === 'v2'}
                {...activeGlassMenuParams}
                style={{
                  borderRadius:
                    menuLayout === 'floating'
                      ? `${activeGlassMenuParams.borderRadius}px`
                      : `0 ${activeGlassMenuParams.borderRadius}px ${activeGlassMenuParams.borderRadius}px 0`,
                }}
              >
                {sidebarContent}
              </GlassSurface>
            );

            return (
              <div
                className="vdp-sidebar-shell"
                onMouseMove={
                  isLiquidGlass && !potatoMode
                    ? (e) => {
                        const el = e.currentTarget;
                        const rect = el.getBoundingClientRect();
                        if (rect.width <= 0 || rect.height <= 0) return;
                        const x = e.clientX - rect.left;
                        const y = e.clientY - rect.top;
                        el.style.setProperty('--aside-glow-x', `${x.toFixed(1)}px`);
                        el.style.setProperty('--aside-glow-y', `${y.toFixed(1)}px`);
                        el.style.setProperty('--aside-glow-active', '1');

                        const buttons = el.querySelectorAll<HTMLElement>('.vdp-sidebar-item');
                        for (let i = 0; i < buttons.length; i++) {
                          const btn = buttons[i];
                          const bRect = btn.getBoundingClientRect();
                          const bx = e.clientX - bRect.left;
                          const by = e.clientY - bRect.top;
                          // Refracted focal point bent inward toward pill's optical axis
                          const rx = bx + (bRect.width * 0.5 - bx) * 0.28;
                          const ry = by + (bRect.height * 0.5 - by) * 0.36;
                          // Opposite-edge internal reflection caustic
                          const cx = bRect.width - bx;
                          const cy = bRect.height - by;
                          const dx = e.clientX - (bRect.left + bRect.width * 0.5);
                          const dy = e.clientY - (bRect.top + bRect.height * 0.5);
                          const dist = Math.hypot(dx * 0.52, dy);
                          // Sharp directional rim catch reaches immediate neighbors; interior fill stays focused on hovered pill
                          const rimProx = Math.pow(Math.max(0, Math.min(1, 1 - dist / 135)), 1.35);
                          const fillProx = Math.pow(Math.max(0, Math.min(1, 1 - dist / 95)), 2.4);
                          btn.style.setProperty('--btn-x', `${bx.toFixed(1)}px`);
                          btn.style.setProperty('--btn-y', `${by.toFixed(1)}px`);
                          btn.style.setProperty('--btn-rx', `${rx.toFixed(1)}px`);
                          btn.style.setProperty('--btn-ry', `${ry.toFixed(1)}px`);
                          btn.style.setProperty('--btn-cx', `${cx.toFixed(1)}px`);
                          btn.style.setProperty('--btn-cy', `${cy.toFixed(1)}px`);
                          btn.style.setProperty('--btn-rim', rimProx.toFixed(3));
                          btn.style.setProperty('--btn-fill', fillProx.toFixed(3));
                        }
                      }
                    : undefined
                }
                onMouseLeave={
                  isLiquidGlass && !potatoMode
                    ? (e) => {
                        const el = e.currentTarget;
                        el.style.setProperty('--aside-glow-active', '0');
                        const buttons = el.querySelectorAll<HTMLElement>('.vdp-sidebar-item');
                        for (let i = 0; i < buttons.length; i++) {
                          buttons[i].style.setProperty('--btn-rim', '0');
                          buttons[i].style.setProperty('--btn-fill', '0');
                        }
                      }
                    : undefined
                }
              >
                {isLiquidGlass && !potatoMode && (
                  <div className="vdp-td-aside-cursor-glow" aria-hidden="true" />
                )}
                {sidebarNode}
                <button
                  type="button"
                  className="vdp-sidebar-collapse-tab"
                  onClick={toggleSidebarCollapsed}
                  title={
                    isSidebarCollapsed
                      ? tr('Развернуть меню', 'Expand menu')
                      : tr('Свернуть меню', 'Collapse menu')
                  }
                  aria-label={
                    isSidebarCollapsed
                      ? tr('Развернуть меню', 'Expand menu')
                      : tr('Свернуть меню', 'Collapse menu')
                  }
                >
                  {isSidebarCollapsed ? (
                    <IconChevronRight size={15} stroke={2.2} />
                  ) : (
                    <IconChevronLeft size={15} stroke={2.2} />
                  )}
                </button>
              </div>
            );
          })()}
        </aside>

        <div className="vdp-home-main">
          {!isJutsuDesign && (
          <header className="vdp-home-header">
            <div className="vdp-home-header-inner">
              {(() => {
                const headerContent = (
                  <>
                    <div className="vdp-header-left">
                      <button
                        type="button"
                        className="vdp-sidebar-logo"
                        onClick={goToMainPage}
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
                        ref={headerSearchInputRef}
                        type="text"
                        className="vdp-search-input"
                        placeholder={tr('Поиск в каталоге...', 'Search catalog...')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          className="vdp-search-clear"
                          onClick={() => setSearchQuery('')}
                          aria-label={tr('Очистить поиск', 'Clear search')}
                        >
                          <IconX size={14} stroke={1.75} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="vdp-search-filter-trigger"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setIsFilterSearchOpen(true)}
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

                return (
                  <GlassSurface
                    className="vdp-glass-bar vdp-glass-bar-surface"
                    width="100%"
                    height="auto"
                    disabled={potatoMode || siteDesign === 'v2'}
                    {...activeGlassMenuParams}
                    style={{
                      borderRadius:
                        menuLayout === 'floating'
                          ? `${activeGlassMenuParams.borderRadius}px`
                          : `0 0 ${activeGlassMenuParams.borderRadius}px ${activeGlassMenuParams.borderRadius}px`,
                    }}
                  >
                    {headerContent}
                  </GlassSurface>
                );
              })()}
              <NewYearGarland />
            </div>
          </header>
          )}

      <div className="vdp-home-container">
        {isSearchMode && (
          <div className="vdp-search-stage">
            {hasSearchOrigin && onReturnToOrigin && (
              <div className="vdp-search-stage-back-row">
                <button
                  type="button"
                  className="vdp-detail-back-btn"
                  onClick={onReturnToOrigin}
                >
                  <IconArrowLeft size={16} stroke={1.85} />
                  <span>{tr('Назад к фильму', 'Back to title')}</span>
                </button>
              </div>
            )}
            <div className="vdp-search-box vdp-search-box-centered">
              <IconSearch size={17} stroke={1.85} color="rgba(255,255,255,0.72)" />
              <input
                ref={stageSearchInputRef}
                type="text"
                className="vdp-search-input"
                placeholder={tr('Поиск в каталоге...', 'Search catalog...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    if (hasSearchOrigin && onReturnToOrigin) {
                      onReturnToOrigin();
                    } else {
                      setSearchQuery('');
                      setIsFilterSearchOpen(false);
                    }
                  }
                }}
              />
              <button
                type="button"
                className="vdp-search-clear"
                onClick={() => {
                  if (hasSearchOrigin && onReturnToOrigin) {
                    onReturnToOrigin();
                  } else {
                    setSearchQuery('');
                    setIsFilterSearchOpen(false);
                  }
                }}
                aria-label={tr('Закрыть поиск', 'Close search')}
                title={
                  hasSearchOrigin
                    ? tr('Назад к фильму', 'Back to title')
                    : tr('Закрыть поиск', 'Close search')
                }
              >
                <IconX size={16} stroke={1.85} />
              </button>
            </div>
          </div>
        )}

        {isTogetherPage && togetherContent}

        {isSettingsPage && (
          <React.Suspense
            fallback={<div className="vdp-catalog-state">{tr('Загрузка...', 'Loading...')}</div>}
          >
            <LazySettingsPanel
              activeTab={settingsTab}
              onSelectTab={(tab) => onSelectSettingsTab?.(tab)}
              user={user}
              authResolved={authResolved}
              historyList={historyList}
              favoritesList={favoritesList}
              favoriteCategories={favoriteCategories}
              potatoMode={potatoMode}
              onTogglePotatoMode={handleTogglePotatoMode}
              menuLayout={menuLayout}
              onSelectMenuLayout={handleSelectMenuLayout}
              onOpenAuthPage={onOpenAuthPage}
              onOpenOwnProfile={() => onOpenOwnProfile?.()}
              onOpenFriends={() => onOpenFriends?.()}
              onUserUpdated={onUserUpdated}
              onSignOut={onSignOut}
              onAccountDeleted={onAccountDeleted}
            />
          </React.Suspense>
        )}

        {/* Test-Design Cinematic Hero Banner */}
        {testDesign &&
          isMainCatalogView &&
          heroSlides.length > 0 &&
          (() => {
            const heroItem = heroSlides[heroIndex] || heroSlides[0];
            const heroTitle = heroItem.title || heroItem.name || '';
            const heroYear = (heroItem.release_date || heroItem.first_air_date || '').slice(0, 4);
            const heroIsSeries = Boolean(
              heroItem.media_type === 'tv' || (!heroItem.title && heroItem.name)
            );
            const heroAvailability = getTitleReleaseAvailability(
              {
                releaseDate: heroItem.release_date || heroItem.first_air_date || null,
                isSeries: heroIsSeries,
              },
              lang
            );
            const heroRating =
              typeof heroItem.vote_average === 'number' && heroItem.vote_average > 0
                ? heroItem.vote_average.toFixed(1)
                : '';
            const heroImgPath = heroItem.backdrop_path || heroItem.poster_path;
            const heroBackdrop = heroImgPath ? buildOptimizedImgUrl(heroImgPath, 1280) : '';
            return (
              <section
                className="vdp-td-hero"
                onMouseEnter={() => setHeroPaused(true)}
                onMouseLeave={() => setHeroPaused(false)}
                aria-label={tr('Рекомендация дня', 'Featured')}
              >
                {heroBackdrop && (
                  <img
                    key={`hero-${heroItem.id}`}
                    src={heroBackdrop}
                    alt={heroTitle}
                    className="vdp-td-hero-img"
                    onLoad={handleImageLoad}
                    onError={(e) => handleImageError(e, 1280)}
                  />
                )}
                <div className="vdp-td-hero-scrim" />
                <div className="vdp-td-hero-content">
                  <div className="vdp-td-hero-meta">
                    {heroRating && (
                      <span className="vdp-td-hero-rating">
                        <IconStarFilled size={13} />
                        {heroRating}
                      </span>
                    )}
                    {heroYear && <span>{heroYear}</span>}
                    <span>{heroIsSeries ? tr('Сериал', 'Series') : tr('Фильм', 'Movie')}</span>
                    {!heroAvailability.released && (
                      <span
                        className="vdp-td-hero-upcoming"
                        title={heroAvailability.detailText}
                      >
                        <IconClock size={12} stroke={2} />
                        {heroAvailability.badgeText}
                      </span>
                    )}
                  </div>
                  <h1 className="vdp-td-hero-title">{heroTitle}</h1>
                  {heroItem.overview && (
                    <p className="vdp-td-hero-overview">{heroItem.overview}</p>
                  )}
                  <div className="vdp-td-hero-actions">
                    {canRoomControl ? (
                      <>
                        {(() => {
                          const heroBusy =
                            Boolean(togetherRoom?.resolvingItemKey) &&
                            togetherRoom?.resolvingItemKey === getRoomResolvingKey(heroItem);
                          return (
                            <>
                              <button
                                type="button"
                                className="vdp-td-hero-btn-primary"
                                disabled={heroBusy}
                                onClick={() => handleQuickPlayInRoom(heroItem)}
                              >
                                <IconPlayerPlayFilled size={15} />
                                <span>
                                  {heroBusy
                                    ? tr('Подготовка...', 'Loading...')
                                    : heroIsSeries
                                      ? tr('Выбрать серию', 'Pick episode')
                                      : tr('Смотреть в комнате', 'Watch in room')}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="vdp-td-hero-btn-secondary"
                                disabled={heroBusy}
                                onClick={() => handleQuickQueueInRoom(heroItem)}
                              >
                                <IconPlus size={15} />
                                <span>
                                  {heroBusy
                                    ? tr('Добавление...', 'Adding...')
                                    : tr('В очередь', 'Queue')}
                                </span>
                              </button>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          className="vdp-td-hero-btn-secondary"
                          onClick={() => onOpenDetail(heroItem)}
                        >
                          <span>{tr('Подробнее', 'Details')}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="vdp-td-hero-btn-primary"
                          onClick={() => onOpenDetail(heroItem)}
                        >
                          <IconPlayerPlayFilled size={15} />
                          <span>{tr('Смотреть', 'Watch')}</span>
                        </button>
                        <button
                          type="button"
                          className="vdp-td-hero-btn-secondary"
                          onClick={() => onOpenDetail(heroItem)}
                        >
                          <span>{tr('Подробнее', 'Details')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {heroSlides.length > 1 && (
                  <div
                    className="vdp-td-hero-dots"
                    role="tablist"
                    aria-label={tr('Слайды', 'Slides')}
                  >
                    {heroSlides.map((slide, idx) => (
                      <button
                        key={slide.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === heroIndex}
                        aria-label={
                          slide.title || slide.name || tr(`Слайд ${idx + 1}`, `Slide ${idx + 1}`)
                        }
                        className={`vdp-td-hero-dot${idx === heroIndex ? ' active' : ''}`}
                        onClick={() => setHeroIndex(idx)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })()}

        {/* Continue Watching Shelf */}
        {visibleContinueWatchingList.length > 0 && isMainCatalogView && (
          <section className="vdp-continue-section">
            <div className="vdp-row-header">
              <div className="vdp-continue-header">
                <span className="vdp-continue-title">
                  {tr('Продолжить просмотр', 'Continue watching')}
                </span>
              </div>
              <div className="vdp-row-arrows">
                <button
                  type="button"
                  className="vdp-row-arrow-btn"
                  onClick={() => scrollRow(continueRowRef.current, 'left')}
                  aria-label={tr('Листать влево', 'Scroll left')}
                >
                  <IconChevronLeft size={16} stroke={2} />
                </button>
                <button
                  type="button"
                  className="vdp-row-arrow-btn"
                  onClick={() => scrollRow(continueRowRef.current, 'right')}
                  aria-label={tr('Листать вправо', 'Scroll right')}
                >
                  <IconChevronRight size={16} stroke={2} />
                </button>
              </div>
            </div>
            <div
              className="vdp-continue-row"
              ref={continueDragHandlers.ref}
              onClickCapture={continueDragHandlers.onClickCapture}
              onDragStart={continueDragHandlers.onDragStart}
            >
                {visibleContinueWatchingList.map((entry) => {
                  const title = resolveLocalizedItemTitle(
                    entry.item,
                    lang,
                    tr('Без названия', 'Untitled')
                  );
                  const posterPath = resolveLocalizedItemPoster(entry.item, lang);
                  const percent =
                    entry.duration > 0
                      ? Math.min(100, Math.max(0, (entry.currentTime / entry.duration) * 100))
                      : entry.currentTime > 0
                        ? 15
                        : 0;

                  return (
                    <div
                      key={entry.mediaKey}
                      className="vdp-continue-card"
                      onClick={() => onResumeMedia(entry)}
                      title={tr(`Продолжить: ${title}`, `Continue: ${title}`)}
                    >
                      {isLiquidGlass && posterPath && (
                        <div
                          className="vdp-td-card-glow"
                          style={{
                            backgroundImage: `url("${buildOptimizedImgUrl(posterPath, 185)}")`,
                          }}
                          aria-hidden="true"
                        />
                      )}
                      <div className="vdp-continue-poster-wrap">
                        {posterPath ? (
                          <img
                            ref={syncImageLoadedState}
                            src={buildOptimizedImgUrl(posterPath, 342) || undefined}
                            alt={title}
                            className="vdp-continue-poster"
                            loading="lazy"
                            decoding="async"
                            onLoad={handleImageLoad}
                            onError={(e) => handleImageError(e, 342)}
                          />
                        ) : (
                          <div className="vdp-card-no-poster">
                            <IconMovie size={24} stroke={1.5} />
                          </div>
                        )}

                        <button
                          type="button"
                          className="vdp-card-dismiss-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDismissContinue(entry.mediaKey);
                          }}
                          title={tr('Убрать из списка', 'Remove from list')}
                          aria-label={tr('Убрать из списка', 'Remove from list')}
                        >
                          <IconX size={14} stroke={2} />
                        </button>

                        <div className="vdp-continue-play-overlay">
                          <IconPlayerPlayFilled size={20} />
                        </div>

                        {entry.isSeries && (
                          <span className="vdp-continue-ep-badge">
                            S{entry.season}:E{entry.episode}
                          </span>
                        )}

                        <div className="vdp-card-progress">
                          <div
                            className="vdp-card-progress-bar"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>

                      <div className="vdp-continue-info">
                        <div className="vdp-continue-card-title">{title}</div>
                        <div className="vdp-continue-card-sub">
                          {tr('Просмотрено:', 'Watched:')} {formatTime(entry.currentTime)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

        {/* CUB.RED Movie Catalog */}
        {!isSettingsPage && !isTogetherPage && (
        <section className="vdp-catalog">
          {/* Favorites / Lists Header & Filter/Sort Bar */}
          {Boolean(user) && isFavoritesView && (
            <div className="vdp-lists-toolbar" style={{ marginBottom: 16 }}>
              <div className="vdp-continue-header" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                <h1 className="vdp-continue-title vdp-page-h1">
                  {tr('Мои списки и избранное', 'My Lists & Favorites')}
                </h1>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {(
                    [
                      { key: 'added', label: tr('По порядку', 'Default') },
                      { key: 'rating', label: tr('По рейтингу', 'By rating') },
                      { key: 'year', label: tr('По году', 'By year') },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`vdp-random-chip${favSort === opt.key ? ' active' : ''}`}
                      onClick={() => setFavSort(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {favoriteCategories.some((c) => c.items.length > 0) && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`vdp-random-chip${activeFavCategoryId === 'all' ? ' active' : ''}`}
                    onClick={() => setActiveFavCategoryId('all')}
                  >
                    {tr('Все списки', 'All lists')}
                  </button>
                  {favoriteCategories
                    .filter((c) => c.items.length > 0)
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`vdp-random-chip${activeFavCategoryId === c.id ? ' active' : ''}`}
                        onClick={() => setActiveFavCategoryId(c.id)}
                      >
                        {localizeBuiltInCategoryName(c.name, lang)} ({c.items.length})
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* History Controls Bar when viewing History */}
          {Boolean(user) && isHistoryView && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                margin: '0 0 14px',
              }}
            >
              <h1 className="vdp-continue-title vdp-page-h1">
                {tr('История просмотров', 'Watch History')}
              </h1>
              {historyList.length > 0 && (
                <button
                  type="button"
                  className="vdp-btn-secondary"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={onClearHistory}
                  title={tr('Очистить всю историю просмотров', 'Clear all watch history')}
                >
                  <IconTrash size={14} stroke={1.75} />
                  <span>{tr('Очистить историю', 'Clear history')}</span>
                </button>
              )}
            </div>
          )}

          {isSearchMode ? (
            <div className="vdp-search-split">
              <div className="vdp-search-results-col">
                <div className="vdp-search-results-header">
                  <h2 className="vdp-continue-title">
                    {searchQuery.trim().length > 0 || hasActiveSearchFilters
                      ? tr('Результаты поиска', 'Search results')
                      : tr('Подбор по фильтрам', 'Filter browse')}
                  </h2>
                  {testDesign && (
                    <div className="vdp-td-mobile-filter-actions">
                      {hasActiveSearchFilters && (
                        <button
                          type="button"
                          className="vdp-td-mobile-filter-reset"
                          onClick={() => setSearchFilters(DEFAULT_SEARCH_FILTERS)}
                        >
                          {tr('Сбросить', 'Reset')}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`vdp-td-mobile-filter-toggle${isMobileFiltersOpen ? ' active' : ''}${hasActiveSearchFilters ? ' has-filters' : ''}`}
                        onClick={() => setIsMobileFiltersOpen((v) => !v)}
                        aria-expanded={isMobileFiltersOpen}
                      >
                        <IconAdjustmentsHorizontal size={16} stroke={1.85} />
                        <span>
                          {tr('Фильтры', 'Filters')}
                          {activeSearchFiltersCount > 0 ? ` (${activeSearchFiltersCount})` : ''}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
                {isTextSearchActive && searchCorrectedQuery && !searchLoading && (
                  <div className="vdp-search-corrected-banner">
                    {tr('Показаны результаты для:', 'Showing results for:')}{' '}
                    <strong>{searchCorrectedQuery}</strong>
                  </div>
                )}
                {searchLoading || (!isTextSearchActive && filterDiscoverLoading) ? (
                  <div className="vdp-catalog-state">
                    {searchQuery.trim().length > 0
                      ? tr('Поиск...', 'Searching...')
                      : tr('Загрузка подборки...', 'Loading catalog...')}
                  </div>
                ) : filteredSearchResults.length === 0 ? (
                  <div className="vdp-catalog-state">
                    <div>{tr('Ничего не найдено', 'Nothing found')}</div>
                    {isYearRangeInvalid && (
                      <div style={{ marginTop: 8, fontSize: 13, opacity: 0.78 }}>
                        {tr(
                          'Указан некорректный диапазон лет: год «от» больше года «до».',
                          'Invalid year range: "from" year exceeds "to" year.'
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                  <div className="vdp-grid">
                    {filteredSearchResults.map((item) => {
                      const title = item.title || item.name || tr('Без названия', 'Untitled');
                      return (
                        <MovieCard
                          key={`${item.id}-${title}`}
                          item={item}
                          isFavorite={
                            favoriteKeysSet.size > 0
                              ? favoriteKeysSet.has(getMediaKey(item))
                              : isItemFavorite(item)
                          }
                          watchStatus={favoriteStatusMap.get(getMediaKey(item))}
                          showMediaTypeBadge
                          isHistoryView={false}
                          onOpenDetail={onOpenDetail}
                          onToggleFavorite={onToggleFavorite}
                          onRemoveHistoryEntry={onRemoveHistoryEntry}
                          canQuickRoomAction={canRoomControl}
                          onQuickPlayInRoom={handleQuickPlayInRoom}
                          onQuickQueueInRoom={handleQuickQueueInRoom}
                        />
                      );
                    })}
                  </div>
                  {activeSearchTotalPages > 1 && (
                    <nav
                      className="vdp-pagination"
                      aria-label={tr('Страницы результатов поиска', 'Search results pages')}
                    >
                      <button
                        type="button"
                        className="vdp-pagination-btn vdp-pagination-nav"
                        disabled={activeSearchPage <= 1}
                        onClick={() => handleSearchPaginationChange(activeSearchPage - 1)}
                        aria-label={tr('Предыдущая страница', 'Previous page')}
                      >
                        <IconChevronLeft size={16} stroke={2} />
                      </button>
                      {paginationTokens.map((token, idx) =>
                        token === 'ellipsis' ? (
                          <span key={`ellipsis-${idx}`} className="vdp-pagination-ellipsis">
                            …
                          </span>
                        ) : (
                          <button
                            key={token}
                            type="button"
                            className={`vdp-pagination-btn${token === activeSearchPage ? ' is-active' : ''}`}
                            aria-current={token === activeSearchPage ? 'page' : undefined}
                            onClick={() => handleSearchPaginationChange(token)}
                          >
                            {token}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        className="vdp-pagination-btn vdp-pagination-nav"
                        disabled={activeSearchPage >= activeSearchTotalPages}
                        onClick={() => handleSearchPaginationChange(activeSearchPage + 1)}
                        aria-label={tr('Следующая страница', 'Next page')}
                      >
                        <IconChevronRight size={16} stroke={2} />
                      </button>
                    </nav>
                  )}
                </>
                )}
              </div>

              <aside
                className={`vdp-search-filters-col${isMobileFiltersOpen ? ' is-mobile-open' : ''}`}
                aria-label={tr('Фильтры поиска', 'Search filters')}
              >
                <div className="vdp-search-filters-header">
                  <span className="vdp-search-filters-title">
                    {tr('Фильтры поиска', 'Search filters')}
                  </span>
                  <div className="vdp-search-filters-header-actions">
                    {hasActiveSearchFilters && (
                      <button
                        type="button"
                        className="vdp-search-filters-reset"
                        onClick={() => setSearchFilters(DEFAULT_SEARCH_FILTERS)}
                      >
                        {tr('Сбросить', 'Reset')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="vdp-search-filters-close"
                      onClick={() => setIsMobileFiltersOpen(false)}
                      aria-label={tr('Закрыть фильтры', 'Close filters')}
                    >
                      <IconX size={18} stroke={2} />
                    </button>
                  </div>
                </div>
                <div className="vdp-search-filters-scroll">

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">{tr('Сортировка', 'Sort by')}</span>
                  <div className="vdp-random-chips">
                    {[
                      { value: 'relevance', label: tr('По релевантности', 'Relevance') },
                      { value: 'rating_desc', label: tr('По рейтингу', 'Top rated') },
                      { value: 'year_desc', label: tr('Сначала новые', 'Newest first') },
                      { value: 'year_asc', label: tr('Сначала старые', 'Oldest first') },
                      { value: 'popularity_desc', label: tr('Популярные', 'Popular') },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`vdp-random-chip ${
                          searchFilters.sortBy === opt.value ? 'active' : ''
                        }`}
                        onClick={() =>
                          setSearchFilters((prev) => ({
                            ...prev,
                            sortBy: opt.value as SearchFilterState['sortBy'],
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">
                    {tr('Тип контента', 'Content type')}
                  </span>
                  <div className="vdp-random-chips">
                    {[
                      { value: 'all', label: tr('Все', 'All') },
                      { value: 'movie', label: tr('Фильмы', 'Movies') },
                      { value: 'tv', label: tr('Сериалы', 'Series') },
                      { value: 'cartoon', label: tr('Мультфильмы', 'Cartoons') },
                      { value: 'anime', label: tr('Аниме', 'Anime') },
                      { value: 'show', label: tr('Шоу', 'Shows') },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`vdp-random-chip ${
                          searchFilters.mediaType === opt.value ? 'active' : ''
                        }`}
                        onClick={() =>
                          setSearchFilters((prev) => ({
                            ...prev,
                            mediaType: opt.value as SearchFilterState['mediaType'],
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">{tr('Жанры', 'Genres')}</span>
                  <div className="vdp-random-chips">
                    <button
                      type="button"
                      className={`vdp-random-chip ${searchFilters.genres.length === 0 ? 'active' : ''}`}
                      onClick={() => setSearchFilters((prev) => ({ ...prev, genres: [] }))}
                    >
                      {tr('Любой', 'Any')}
                    </button>
                    {SEARCH_GENRES.map((genre) => {
                      const active = searchFilters.genres.includes(genre.id);
                      return (
                        <button
                          key={genre.id}
                          type="button"
                          className={`vdp-random-chip ${active ? 'active' : ''}`}
                          onClick={() =>
                            setSearchFilters((prev) => ({
                              ...prev,
                              genres: prev.genres.includes(genre.id)
                                ? prev.genres.filter((id) => id !== genre.id)
                                : [...prev.genres, genre.id],
                            }))
                          }
                        >
                          {pick(genre.label, genre.labelEn, genre.labelPl, genre.labelUk)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">
                    {tr('Минимальный рейтинг', 'Minimum rating')}
                  </span>
                  <div className="vdp-random-chips">
                    {[
                      { value: 0, label: tr('Любой', 'Any') },
                      { value: 5, label: '5+' },
                      { value: 6, label: '6+' },
                      { value: 7, label: '7+' },
                      { value: 8, label: '8+' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`vdp-random-chip ${
                          searchFilters.minRating === opt.value ? 'active' : ''
                        }`}
                        onClick={() =>
                          setSearchFilters((prev) => ({ ...prev, minRating: opt.value }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">
                    {tr('Год выхода', 'Release year')}
                  </span>
                  <div className="vdp-search-year-row">
                    <input
                      type="number"
                      className="vdp-search-year-input"
                      placeholder={tr('От (2015)', 'From (2015)')}
                      min={1900}
                      max={2030}
                      value={searchFilters.yearFrom}
                      onChange={(e) =>
                        setSearchFilters((prev) => ({ ...prev, yearFrom: e.target.value }))
                      }
                    />
                    <span className="vdp-search-year-sep">—</span>
                    <input
                      type="number"
                      className="vdp-search-year-input"
                      placeholder={tr('До (2026)', 'To (2026)')}
                      min={1900}
                      max={2030}
                      value={searchFilters.yearTo}
                      onChange={(e) =>
                        setSearchFilters((prev) => ({ ...prev, yearTo: e.target.value }))
                      }
                    />
                  </div>
                  {isYearRangeInvalid && (
                    <div
                      role="alert"
                      style={{
                        marginTop: 6,
                        fontSize: 12,
                        color: '#f87171',
                      }}
                    >
                      {tr(
                        'Год «от» больше года «до»',
                        'Year "from" is greater than "to"'
                      )}
                    </div>
                  )}
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">{tr('Качество', 'Quality')}</span>
                  <div className="vdp-random-chips">
                    {[
                      { value: 'all', label: tr('Любое', 'Any') },
                      { value: '4K', label: '4K' },
                      { value: 'FHD', label: '1080p' },
                      { value: 'HD', label: '720p' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`vdp-random-chip ${
                          searchFilters.quality === opt.value ? 'active' : ''
                        }`}
                        onClick={() =>
                          setSearchFilters((prev) => ({
                            ...prev,
                            quality: opt.value as SearchFilterState['quality'],
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">
                    {tr('Язык оригинала', 'Original language')}
                  </span>
                  <div className="vdp-random-chips">
                    {[
                      { value: 'all', label: tr('Любой', 'Any') },
                      { value: 'ru', label: tr('Русский', 'Russian') },
                      { value: 'en', label: tr('Английский', 'English') },
                      { value: 'ja', label: tr('Японский', 'Japanese') },
                      { value: 'ko', label: tr('Корейский', 'Korean') },
                      { value: 'other', label: tr('Другой', 'Other') },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`vdp-random-chip ${
                          searchFilters.language === opt.value ? 'active' : ''
                        }`}
                        onClick={() =>
                          setSearchFilters((prev) => ({
                            ...prev,
                            language: opt.value as SearchFilterState['language'],
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vdp-search-filter-group">
                  <span className="vdp-settings-modal-label">
                    {tr('Дополнительно', 'More')}
                  </span>
                  <div className="vdp-random-chips">
                    <button
                      type="button"
                      className={`vdp-random-chip ${searchFilters.onlyWithPoster ? 'active' : ''}`}
                      onClick={() =>
                        setSearchFilters((prev) => ({
                          ...prev,
                          onlyWithPoster: !prev.onlyWithPoster,
                        }))
                      }
                    >
                      {tr('Только с постером', 'With poster only')}
                    </button>
                    <button
                      type="button"
                      className={`vdp-random-chip ${searchFilters.onlyFavorites ? 'active' : ''}`}
                      onClick={() => {
                        if (!user) {
                          onOpenAuthPage('login');
                          return;
                        }
                        setSearchFilters((prev) => ({
                          ...prev,
                          onlyFavorites: !prev.onlyFavorites,
                        }));
                      }}
                    >
                      {tr('Только в избранном', 'Favorites only')}
                    </button>
                  </div>
                </div>
                </div>
                <div className="vdp-search-filters-footer">
                  <button
                    type="button"
                    className="vdp-btn-secondary vdp-search-filters-footer-reset"
                    disabled={!hasActiveSearchFilters}
                    onClick={() => setSearchFilters(DEFAULT_SEARCH_FILTERS)}
                  >
                    {tr('Сбросить', 'Reset')}
                  </button>
                  <button
                    type="button"
                    className="vdp-btn-primary vdp-search-filters-footer-apply"
                    onClick={() => setIsMobileFiltersOpen(false)}
                  >
                    {tr('Показать', 'Show')}
                  </button>
                </div>
              </aside>
            </div>
          ) : isMainCatalogView ? (
            catalogLoading && categories.length === 0 ? (
              <div className="vdp-catalog-state">
                {tr('Загрузка каталога...', 'Loading catalog...')}
              </div>
            ) : catalogError && categories.length === 0 ? (
              <div className="vdp-catalog-state">
                {tr('Не удалось загрузить каталог с cub.red', 'Failed to load catalog')}
              </div>
            ) : categories.length === 0 ? (
              <div className="vdp-catalog-state">{tr('Ничего не найдено', 'Nothing found')}</div>
            ) : (
              <div className="vdp-category-rows">
                {(!testDesign || heroSlides.length === 0) && (
                  <h1 className="vdp-sr-only">
                    {tr('Каталог фильмов и сериалов', 'Movies & Series Catalog')}
                  </h1>
                )}
                {pinnedShelfItems.length > 0 && (
                  <CategoryRow
                    key="admin-pinned-items"
                    title={tr('Выбор редакции', 'Featured picks')}
                    items={pinnedShelfItems}
                    favoriteKeysSet={favoriteKeysSet}
                    favoriteStatusMap={favoriteStatusMap}
                    onOpenDetail={onOpenDetail}
                    onToggleFavorite={onToggleFavorite}
                    onScrollRow={scrollRow}
                    canQuickRoomAction={canRoomControl}
                    onQuickPlayInRoom={handleQuickPlayInRoom}
                    onQuickQueueInRoom={handleQuickQueueInRoom}
                  />
                )}
                {user && recommendedItems.length > 0 && (
                  <CategoryRow
                    key="personalized-recommendations"
                    title={tr('Рекомендуем вам', 'Recommended for you')}
                    items={recommendedItems}
                    favoriteKeysSet={favoriteKeysSet}
                    favoriteStatusMap={favoriteStatusMap}
                    onOpenDetail={onOpenDetail}
                    onToggleFavorite={onToggleFavorite}
                    onScrollRow={scrollRow}
                    canQuickRoomAction={canRoomControl}
                    onQuickPlayInRoom={handleQuickPlayInRoom}
                    onQuickQueueInRoom={handleQuickQueueInRoom}
                  />
                )}
                {friendsWatchingItems.length > 0 && (
                  <CategoryRow
                    key="friends-weekly-watching"
                    title={tr('Что смотрят друзья', 'Friends are watching')}
                    items={friendsWatchingItems}
                    watchersByMediaKey={friendsWatchersMap}
                    favoriteKeysSet={favoriteKeysSet}
                    favoriteStatusMap={favoriteStatusMap}
                    onOpenDetail={onOpenDetail}
                    onToggleFavorite={onToggleFavorite}
                    onScrollRow={scrollRow}
                    canQuickRoomAction={canRoomControl}
                    onQuickPlayInRoom={handleQuickPlayInRoom}
                    onQuickQueueInRoom={handleQuickQueueInRoom}
                  />
                )}
                {categories
                  .filter((cat) => cat.items.length > 0)
                  .map((cat) => (
                    <CategoryRow
                      key={cat.key}
                      title={cat.title}
                      items={cat.items}
                      favoriteKeysSet={favoriteKeysSet}
                      favoriteStatusMap={favoriteStatusMap}
                      onOpenDetail={onOpenDetail}
                      onToggleFavorite={onToggleFavorite}
                      onScrollRow={scrollRow}
                      canQuickRoomAction={canRoomControl}
                      onQuickPlayInRoom={handleQuickPlayInRoom}
                      onQuickQueueInRoom={handleQuickQueueInRoom}
                    />
                  ))}
              </div>
            )
          ) : isAdminView && user ? (
            <React.Suspense
              fallback={<div className="vdp-catalog-state">{tr('Загрузка...', 'Loading...')}</div>}
            >
              <LazyAdminPanel
                user={user}
                globalConfig={effectiveGlobalConfig}
                embedded
                onBack={() => setActiveCategoryKey(categories[0]?.key || 'promo')}
              />
            </React.Suspense>
          ) : !user && (isFavoritesView || isHistoryView) ? (
            <div className="vdp-catalog-state" style={{ maxWidth: 460, margin: '48px auto' }}>
              <div style={{ fontSize: 18, fontWeight: 600, color: '#fff', marginBottom: 8 }}>
                {isFavoritesView
                  ? tr('Списки доступны после входа', 'Sign in to use My Lists')
                  : tr('История просмотров доступна после входа', 'Sign in to view Watch History')}
              </div>
              <div style={{ fontSize: 14, opacity: 0.75, marginBottom: 18 }}>
                {tr(
                  'Авторизуйтесь, чтобы сохранять историю просмотров, отмечать статусы фильмов и получать персональные рекомендации.',
                  'Sign in to save your watch history, organize lists, and receive personalized recommendations.'
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="vdp-btn-primary"
                  onClick={() => onOpenAuthPage('login')}
                >
                  <span>{tr('Войти', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  className="vdp-btn-secondary"
                  onClick={() => onOpenAuthPage('register')}
                >
                  <span>{tr('Создать аккаунт', 'Create account')}</span>
                </button>
              </div>
            </div>
          ) : searchLoading || (isSidebarSectionView && sectionLoading) ? (
            <div className="vdp-catalog-state">{tr('Загрузка...', 'Loading...')}</div>
          ) : isFavoritesView && activeFavCategoryId === 'all' && favSort === 'added' ? (
            favoriteCategories.every((c) => c.items.length === 0) ? (
              <div className="vdp-catalog-state">
                {tr('В ваших списках пока ничего нет', 'Your lists are empty')}
              </div>
            ) : (
              favoriteCategories
                .filter((cat) => cat.items.length > 0)
                .map((cat) => {
                  const hasMore = cat.items.length >= 7;
                  const visibleItems = hasMore ? cat.items.slice(0, 6) : cat.items;
                  const displayCatName = localizeBuiltInCategoryName(cat.name, lang);
                  const sectionStatus = getWatchStatusKeyFromCategoryName(cat.name);
                  return (
                    <div key={cat.id} className="vdp-category-section">
                      <div className="vdp-row-header">
                        <div className="vdp-continue-header">
                          <button
                            type="button"
                            className="vdp-category-title-btn"
                            onClick={() => setActiveFavCategoryId(cat.id)}
                          >
                            <h2 className="vdp-continue-title">
                              {displayCatName} ({cat.items.length})
                            </h2>
                          </button>
                        </div>
                      </div>
                      <div className="vdp-category-row vdp-category-row-static">
                        {visibleItems.map((item) => {
                          const cardTitle = item.title || item.name || tr('Без названия', 'Untitled');
                          return (
                            <MovieCard
                              key={`${item.id}-${cardTitle}`}
                              item={item}
                              isFavorite={favoriteKeysSet.has(getMediaKey(item))}
                              watchStatus={sectionStatus ?? favoriteStatusMap.get(getMediaKey(item))}
                              localizePoster
                              onOpenDetail={onOpenDetail}
                              onToggleFavorite={onToggleFavorite}
                              canQuickRoomAction={canRoomControl}
                              onQuickPlayInRoom={handleQuickPlayInRoom}
                              onQuickQueueInRoom={handleQuickQueueInRoom}
                            />
                          );
                        })}
                        {hasMore && (
                          <div
                            className="vdp-card vdp-more-card"
                            role="button"
                            tabIndex={0}
                            onClick={() => setActiveFavCategoryId(cat.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveFavCategoryId(cat.id);
                              }
                            }}
                          >
                            <div className="vdp-poster-wrap vdp-more-poster">
                              <IconChevronRight size={30} stroke={1.85} />
                              <span className="vdp-more-card-count">
                                +{cat.items.length - 6}
                              </span>
                            </div>
                            <div className="vdp-card-info">
                              <div className="vdp-card-title">{tr('Еще', 'More')}</div>
                              <div className="vdp-card-meta">
                                {tr('Все', 'All')} ({cat.items.length})
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
            )
          ) : displayedItems.length === 0 ? (
            <div className="vdp-catalog-state">
              {isFavoritesView
                ? tr('В этом списке пока ничего нет', 'This list is empty')
                : isHistoryView
                ? tr('История просмотров пуста', 'Watch history is empty')
                : tr('Ничего не найдено', 'Nothing found')}
            </div>
          ) : (
            <>
              {isFavoritesView && activeFavCategoryId !== 'all' && (
                <div className="vdp-continue-header" style={{ marginBottom: 16, gap: 12 }}>
                  <button
                    type="button"
                    className="vdp-wip-back-btn"
                    style={{ marginBottom: 0 }}
                    onClick={() => setActiveFavCategoryId('all')}
                  >
                    <IconArrowLeft size={15} stroke={1.85} />
                    <span>{tr('Все списки', 'All lists')}</span>
                  </button>
                  <h2 className="vdp-continue-title">
                    {(() => {
                      const found = favoriteCategories.find((c) => c.id === activeFavCategoryId);
                      return found
                        ? localizeBuiltInCategoryName(found.name, lang)
                        : tr('Список', 'List');
                    })()}
                  </h2>
                </div>
              )}
              {activeSidebarSection &&
                (sectionRecommendedItems.length > 0 || sectionWatchingNowItems.length > 0) && (
                  <div className="vdp-category-rows" style={{ marginBottom: 28 }}>
                    {sectionRecommendedItems.length > 0 && (
                      <CategoryRow
                        key={`rec-${activeSidebarSection.key}`}
                        title={tr('Рекомендуем вам', 'Recommended for you')}
                        items={sectionRecommendedItems}
                        favoriteKeysSet={favoriteKeysSet}
                        favoriteStatusMap={favoriteStatusMap}
                        onOpenDetail={onOpenDetail}
                        onToggleFavorite={onToggleFavorite}
                        onScrollRow={scrollRow}
                        canQuickRoomAction={canRoomControl}
                        onQuickPlayInRoom={handleQuickPlayInRoom}
                        onQuickQueueInRoom={handleQuickQueueInRoom}
                      />
                    )}
                    {sectionWatchingNowItems.length > 0 && (
                      <CategoryRow
                        key={`now-${activeSidebarSection.key}`}
                        title={tr('Сейчас смотрят', 'Trending now')}
                        items={sectionWatchingNowItems}
                        favoriteKeysSet={favoriteKeysSet}
                        favoriteStatusMap={favoriteStatusMap}
                        onOpenDetail={onOpenDetail}
                        onToggleFavorite={onToggleFavorite}
                        onScrollRow={scrollRow}
                        canQuickRoomAction={canRoomControl}
                        onQuickPlayInRoom={handleQuickPlayInRoom}
                        onQuickQueueInRoom={handleQuickQueueInRoom}
                      />
                    )}
                  </div>
                )}
              {activeSidebarSection && (
                <div className="vdp-continue-header" style={{ marginBottom: 16 }}>
                  <h1 className="vdp-continue-title vdp-page-h1">
                    {pick(
                      activeSidebarSection.label,
                      activeSidebarSection.labelEn,
                      activeSidebarSection.labelPl,
                      activeSidebarSection.labelUk
                    )}
                  </h1>
                </div>
              )}
              <div className="vdp-grid">
                {displayedItems.map((item) => {
                  const title = item.title || item.name || tr('Без названия', 'Untitled');
                  const mediaKey = getMediaKey(item);
                  const activeFavCat =
                    isFavoritesView && activeFavCategoryId !== 'all'
                      ? favoriteCategories.find((c) => c.id === activeFavCategoryId)
                      : undefined;
                  const activeSectionStatus = activeFavCat
                    ? getWatchStatusKeyFromCategoryName(activeFavCat.name)
                    : null;
                  return (
                    <MovieCard
                      key={`${item.id}-${title}`}
                      item={item}
                      isFavorite={
                        favoriteKeysSet.size > 0
                          ? favoriteKeysSet.has(mediaKey)
                          : isItemFavorite(item)
                      }
                      watchStatus={activeSectionStatus ?? favoriteStatusMap.get(mediaKey)}
                      isHistoryView={isHistoryView}
                      historyEntry={isHistoryView ? historyEntryMap.get(mediaKey) : undefined}
                      localizePoster={isHistoryView || isFavoritesView}
                      onOpenDetail={onOpenDetail}
                      onToggleFavorite={onToggleFavorite}
                      onRemoveHistoryEntry={onRemoveHistoryEntry}
                      canQuickRoomAction={canRoomControl}
                      onQuickPlayInRoom={handleQuickPlayInRoom}
                      onQuickQueueInRoom={handleQuickQueueInRoom}
                    />
                  );
                })}
              </div>
              {isSidebarSectionView && sectionHasMore && (
                <div ref={loadMoreRef} className="vdp-load-more-sentinel">
                  {sectionLoadingMore ? tr('Загрузка...', 'Loading...') : ''}
                </div>
              )}
            </>
          )}
        </section>
        )}

        {showScrollTop && !isMobileFiltersOpen && !isMobileMenuOpen && (
          <button
            type="button"
            className={`vdp-scroll-top-btn${isLiquidGlass ? ' is-liquid-glass' : ''}`}
            onClick={() => {
              homeRef.current?.scrollTo({
                top: 0,
                behavior: potatoMode ? 'auto' : 'smooth',
              });
            }}
            aria-label={tr('Вернуться наверх', 'Back to top')}
            title={tr('Вернуться наверх', 'Back to top')}
          >
            {isLiquidGlass ? (
              <GlassSurface
                className="vdp-scroll-top-glass"
                width="auto"
                height="auto"
                disabled={potatoMode}
                {...activeGlassMenuParams}
                borderRadius={999}
              >
                <span className="vdp-scroll-top-glass-inner">
                  <IconArrowUp size={17} stroke={2} />
                  <span>{tr('Наверх', 'Top')}</span>
                </span>
              </GlassSurface>
            ) : (
              <>
                <IconArrowUp size={18} stroke={2} />
                <span>{tr('Наверх', 'Top')}</span>
              </>
            )}
          </button>
        )}

        {/* Legal Disclaimer Footer (non-Jut.su inside main column) */}
        {!isJutsuDesign && (
          <SiteFooter
            variant="inline"
            onOpenLegal={() => onOpenLegal?.()}
            onOpenBugReport={openBugReport}
            currentVersion={currentVersion}
            onNavigateVersion={onNavigateVersion}
          />
        )}
          </div>
        </div>
      </div>

      {/* Full-width Jut.su Footer below the 2-column main wrapper */}
      {isJutsuDesign && (
        <SiteFooter
          variant="jutsu-full"
          onOpenLegal={() => onOpenLegal?.()}
          onOpenBugReport={openBugReport}
          currentVersion={currentVersion}
          onNavigateVersion={onNavigateVersion}
          jutsuNav={{
            onGoHome: goToMainPage,
            onNavigateCategory: (key) => {
              setSearchQuery('');
              setActiveCategoryKey(key);
            },
            onOpenSettings: () => openSettings(),
          }}
        />
      )}

      {isRandomSettingsOpen && (
        <div
          className="vdp-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsRandomSettingsOpen(false);
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={tr('Настройка случайного выбора', 'Random picker settings')}
        >
          <div className="vdp-modal-card vdp-random-modal-card">
            <div className="vdp-modal-header">
              <div className="vdp-modal-header-left">
                <div className="vdp-modal-title-wrap">
                  <h2 className="vdp-modal-title">
                    {tr('Настройки случайного выбора', 'Random picker settings')}
                  </h2>
                  <div className="vdp-modal-subtitle">
                    {tr(
                      'Выберите категории, жанры и параметры того, что может выпасть',
                      'Choose categories, genres, and criteria for random picks'
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="vdp-modal-icon-btn"
                onClick={() => setIsRandomSettingsOpen(false)}
                aria-label={tr('Закрыть', 'Close')}
              >
                <IconX size={18} stroke={1.85} />
              </button>
            </div>

            <div className="vdp-modal-body">
              <div className="vdp-settings-modal-field">
                <span className="vdp-settings-modal-label">{tr('Источник', 'Source')}</span>
                <div className="vdp-random-chips">
                  <button
                    type="button"
                    className={`vdp-random-chip ${
                      randomConfig.source !== 'want_to_watch' ? 'active' : ''
                    }`}
                    onClick={() => setRandomConfig((prev) => ({ ...prev, source: 'catalog' }))}
                  >
                    {tr('Весь каталог', 'Full catalog')}
                  </button>
                  {(() => {
                    const wantCount = user
                      ? getFavoriteCategories().find(
                          (c) => c.name.trim().toLowerCase() === 'хочу посмотреть'
                        )?.items.length ?? 0
                      : 0;
                    return (
                      <button
                        type="button"
                        className={`vdp-random-chip ${
                          randomConfig.source === 'want_to_watch' ? 'active' : ''
                        }`}
                        disabled={Boolean(user) && wantCount === 0}
                        onClick={() => {
                          if (!user) {
                            setIsRandomSettingsOpen(false);
                            onOpenAuthPage('login');
                            return;
                          }
                          setRandomConfig((prev) => ({ ...prev, source: 'want_to_watch' }));
                        }}
                      >
                        {tr('Хочу посмотреть', 'Plan to watch')}
                        {user ? ` (${wantCount})` : ''}
                      </button>
                    );
                  })()}
                </div>
              </div>

              <div className="vdp-settings-modal-field">
                <span className="vdp-settings-modal-label">{tr('Категории', 'Categories')}</span>
                <div className="vdp-random-chips">
                  <button
                    type="button"
                    className={`vdp-random-chip ${
                      randomConfig.categories.length === 0 ? 'active' : ''
                    }`}
                    onClick={() => setRandomConfig((prev) => ({ ...prev, categories: [] }))}
                  >
                    {tr('Любая', 'Any')}
                  </button>
                  {SIDEBAR_SECTIONS.map((sec) => {
                    const active = randomConfig.categories.includes(sec.key as SidebarSectionKey);
                    return (
                      <button
                        key={sec.key}
                        type="button"
                        className={`vdp-random-chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setRandomConfig((prev) => {
                            const exists = prev.categories.includes(sec.key);
                            const next = exists
                              ? prev.categories.filter((c) => c !== sec.key)
                              : [...prev.categories, sec.key];
                            return { ...prev, categories: next.length === SIDEBAR_SECTIONS.length ? [] : next };
                          })
                        }
                      >
                        {pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="vdp-settings-modal-field">
                <span className="vdp-settings-modal-label">{tr('Жанры', 'Genres')}</span>
                <div className="vdp-random-chips">
                  <button
                    type="button"
                    className={`vdp-random-chip ${randomConfig.genres.length === 0 ? 'active' : ''}`}
                    onClick={() => setRandomConfig((prev) => ({ ...prev, genres: [] }))}
                  >
                    {tr('Любой', 'Any')}
                  </button>
                  {RANDOM_GENRES.map((genre) => {
                    const active = randomConfig.genres.includes(genre.id);
                    return (
                      <button
                        key={genre.id}
                        type="button"
                        className={`vdp-random-chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setRandomConfig((prev) => ({
                            ...prev,
                            genres: prev.genres.includes(genre.id)
                              ? prev.genres.filter((id) => id !== genre.id)
                              : [...prev.genres, genre.id],
                          }))
                        }
                      >
                        {pick(genre.label, genre.labelEn, genre.labelPl, genre.labelUk)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="vdp-settings-modal-field">
                <span className="vdp-settings-modal-label">
                  {tr('Минимальный рейтинг', 'Minimum rating')}
                </span>
                <div className="vdp-random-chips">
                  {RANDOM_RATINGS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`vdp-random-chip ${
                        randomConfig.minRating === opt.value ? 'active' : ''
                      }`}
                      onClick={() =>
                        setRandomConfig((prev) => ({ ...prev, minRating: opt.value }))
                      }
                    >
                      {pick(opt.label, opt.labelEn, opt.labelPl, opt.labelUk)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vdp-settings-modal-field">
                <span className="vdp-settings-modal-label">
                  {tr('Год выхода', 'Release year')}
                </span>
                <div className="vdp-random-chips">
                  {RANDOM_ERAS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`vdp-random-chip ${randomConfig.era === opt.value ? 'active' : ''}`}
                      onClick={() => setRandomConfig((prev) => ({ ...prev, era: opt.value }))}
                    >
                      {pick(opt.label, opt.labelEn, opt.labelPl, opt.labelUk)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vdp-random-modal-actions">
                <button
                  type="button"
                  className="vdp-random-action-btn secondary"
                  onClick={() => setRandomConfig(DEFAULT_RANDOM_CONFIG)}
                >
                  {tr('Сбросить', 'Reset')}
                </button>
                <button
                  type="button"
                  className="vdp-random-action-btn primary"
                  disabled={randomLoading}
                  onClick={() => {
                    setIsRandomSettingsOpen(false);
                    handleOpenRandom();
                  }}
                >
                  <IconDice5 size={16} stroke={1.85} />
                  <span>
                    {randomLoading
                      ? tr('Поиск...', 'Searching...')
                      : tr('Открыть случайное', 'Open random')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar & Menu Sheet (v2 & Liquid Glass only) */}
      {testDesign && (
        <>
          <nav
            className="vdp-td-mobile-tabbar"
            aria-label={tr('Мобильная навигация', 'Mobile navigation')}
          >
            <a
              href="/"
              className={`vdp-td-mobile-tab${isMainCatalogView && !isMobileMenuOpen ? ' active' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setIsMobileMenuOpen(false);
                setSearchQuery('');
                setActiveCategoryKey(categories[0]?.key || 'promo');
              }}
            >
              <IconHome size={20} stroke={1.85} />
              <span>{tr('Главная', 'Home')}</span>
            </a>

            <a
              href="/movies"
              className={`vdp-td-mobile-tab${!isSettingsPage && !isTogetherPage && searchResults === null && activeCategoryKey === 'movies' && !isMobileMenuOpen ? ' active' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setIsMobileMenuOpen(false);
                setSearchQuery('');
                setActiveCategoryKey('movies');
              }}
            >
              <IconMovie size={20} stroke={1.85} />
              <span>{tr('Фильмы', 'Movies')}</span>
            </a>

            <a
              href="/series"
              className={`vdp-td-mobile-tab${!isSettingsPage && !isTogetherPage && searchResults === null && activeCategoryKey === 'series' && !isMobileMenuOpen ? ' active' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setIsMobileMenuOpen(false);
                setSearchQuery('');
                setActiveCategoryKey('series');
              }}
            >
              <IconDeviceTv size={20} stroke={1.85} />
              <span>{tr('Сериалы', 'Series')}</span>
            </a>

            <a
              href="/favorites"
              className={`vdp-td-mobile-tab${isFavoritesView && !isMobileMenuOpen ? ' active' : ''}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                setIsMobileMenuOpen(false);
                setSearchQuery('');
                setActiveCategoryKey('favorites');
              }}
            >
              <IconBookmark size={20} stroke={1.85} />
              <span>{tr('Списки', 'Lists')}</span>
            </a>

            <button
              type="button"
              className={`vdp-td-mobile-tab${
                isMobileMenuOpen ||
                isSettingsPage ||
                isTogetherPage ||
                isHistoryView ||
                (!isSettingsPage &&
                  !isTogetherPage &&
                  searchResults === null &&
                  (activeCategoryKey === 'cartoons' ||
                    activeCategoryKey === 'anime' ||
                    activeCategoryKey === 'shows'))
                  ? ' active'
                  : ''
              }`}
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              aria-expanded={isMobileMenuOpen}
              aria-label={tr('Открыть меню разделов', 'Open menu')}
            >
              <IconLayoutGrid size={20} stroke={1.85} />
              <span>{tr('Меню', 'Menu')}</span>
            </button>
          </nav>

          {isMobileMenuOpen && (
            <div
              className="vdp-td-mobile-sheet-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={tr('Разделы и настройки', 'Sections & Settings')}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <div
                className="vdp-td-mobile-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="vdp-td-mobile-sheet-handle" aria-hidden="true" />
                <div className="vdp-td-mobile-sheet-head">
                  <span className="vdp-td-mobile-sheet-title">
                    {tr('Разделы', 'Sections')}
                  </span>
                  <button
                    type="button"
                    className="vdp-td-mobile-sheet-close"
                    onClick={() => setIsMobileMenuOpen(false)}
                    aria-label={tr('Закрыть меню', 'Close menu')}
                  >
                    <IconX size={18} stroke={1.9} />
                  </button>
                </div>

                <div className="vdp-td-mobile-sheet-grid">
                  {SIDEBAR_SECTIONS.filter(
                    (sec) => sec.key !== 'movies' && sec.key !== 'series'
                  ).map((sec) => {
                    const isActive =
                      !isSettingsPage && searchResults === null && activeCategoryKey === sec.key;
                    const secLabel = pick(sec.label, sec.labelEn, sec.labelPl, sec.labelUk);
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
                        className={`vdp-td-mobile-sheet-tile${isActive ? ' active' : ''}`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                          e.preventDefault();
                          setIsMobileMenuOpen(false);
                          setSearchQuery('');
                          setActiveCategoryKey(sec.key);
                        }}
                      >
                        <IconComp size={20} stroke={1.85} />
                        <span>{secLabel}</span>
                      </a>
                    );
                  })}

                  <button
                    type="button"
                    className="vdp-td-mobile-sheet-tile"
                    disabled={randomLoading}
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      if (!hasOpenedRandom) {
                        setIsRandomSettingsOpen(true);
                      } else {
                        void handleOpenRandom();
                      }
                    }}
                  >
                    <IconDice5 size={20} stroke={1.85} />
                    <span>
                      {randomLoading ? tr('Поиск...', 'Searching...') : tr('Случайно', 'Random')}
                    </span>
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
                        setIsMobileMenuOpen(false);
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
                    className={`vdp-td-mobile-sheet-row${isHistoryView ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setIsMobileMenuOpen(false);
                      setSearchQuery('');
                      setActiveCategoryKey('history');
                    }}
                  >
                    <IconHistory size={19} stroke={1.85} />
                    <span>{tr('История', 'History')}</span>
                  </a>

                  <button
                    type="button"
                    className="vdp-td-mobile-sheet-row"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      openBugReport();
                    }}
                  >
                    <IconBug size={19} stroke={1.85} />
                    <span>{tr('Обратная связь', 'Feedback')}</span>
                  </button>

                  <a
                    href="/settings"
                    className={`vdp-td-mobile-sheet-row${isSettingsPage ? ' active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setIsMobileMenuOpen(false);
                      openSettings();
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
      )}
    </main>
  );
};

type WatchStatusKey = 'watching' | 'planned' | 'completed' | 'dropped';

interface MovieCardProps {
  item: CubCatalogItem;
  isFavorite: boolean;
  watchStatus?: WatchStatusKey;
  showMediaTypeBadge?: boolean;
  watchers?: FriendsFeedWatcher[];
  isHistoryView?: boolean;
  historyEntry?: WatchProgressEntry;
  localizePoster?: boolean;
  onOpenDetail: (item: CubCatalogItem) => void;
  onToggleFavorite: (e: React.MouseEvent, item: CubCatalogItem) => void;
  onRemoveHistoryEntry?: (mediaKey: string) => void;
  canQuickRoomAction?: boolean;
  onQuickPlayInRoom?: (item: CubCatalogItem) => void;
  onQuickQueueInRoom?: (item: CubCatalogItem) => void;
}

const MovieCard: React.FC<MovieCardProps> = React.memo(
  ({
    item,
    isFavorite,
    watchStatus,
    showMediaTypeBadge = false,
    watchers,
    isHistoryView = false,
    historyEntry,
    localizePoster = false,
    onOpenDetail,
    onToggleFavorite,
    onRemoveHistoryEntry,
    canQuickRoomAction = false,
    onQuickPlayInRoom,
    onQuickQueueInRoom,
  }) => {
    const { lang, tr } = useI18n();
    const { title, posterPath } = useLocalizedMedia(
      item,
      tr('Без названия', 'Untitled'),
      localizePoster || isHistoryView || Boolean(watchers?.length)
    );
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    const userRating = getUserRating(item);
    const cardLiquidGlass = useLiquidGlass();
    const cardAvailability = getTitleReleaseAvailability(
      {
        releaseDate: item.release_date || item.first_air_date || null,
        isSeries: Boolean(item.media_type === 'tv' || (!item.title && item.name)),
      },
      lang
    );

    return (
      <div
        className="vdp-card"
        onClick={() => onOpenDetail(item)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetail(item);
          }
        }}
        title={title}
      >
        {cardLiquidGlass && posterPath && (
          <div
            className="vdp-td-card-glow"
            style={{
              backgroundImage: `url("${buildOptimizedImgUrl(posterPath, 185)}")`,
            }}
            aria-hidden="true"
          />
        )}
        <div className="vdp-card-poster-wrap">
          {posterPath ? (
            <img
              ref={syncImageLoadedState}
              src={buildOptimizedImgUrl(posterPath, 342) || undefined}
              alt={title}
              className="vdp-card-poster"
              loading="lazy"
              decoding="async"
              onLoad={handleImageLoad}
              onError={(e) => handleImageError(e, 342)}
            />
          ) : (
            <div className="vdp-card-no-poster">
              <IconMovie size={28} stroke={1.5} />
            </div>
          )}

          {!cardAvailability.released && !isHistoryView && (
            <span
              className="vdp-card-upcoming-badge"
              title={cardAvailability.detailText}
            >
              <IconClock size={11} stroke={2.2} />
              <span>{cardAvailability.badgeText}</span>
            </span>
          )}

          {userRating !== null && (() => {
            const tier =
              userRating >= 9
                ? 'high'
                : userRating >= 7
                ? 'good'
                : userRating >= 5
                ? 'mid'
                : userRating >= 3
                ? 'low'
                : 'bad';
            const RatingIcon =
              userRating >= 9
                ? IconCrown
                : userRating >= 7
                ? IconStarFilled
                : userRating >= 5
                ? IconStarHalfFilled
                : userRating >= 3
                ? IconMoodSad
                : IconThumbDown;
            return (
              <div
                className={`vdp-card-user-rating tier-${tier}`}
                title={tr(`Ваша оценка: ${userRating}/10`, `Your rating: ${userRating}/10`)}
              >
                <RatingIcon size={12} stroke={2} />
                <span>{userRating}</span>
              </div>
            );
          })()}

          <button
            type="button"
            className={`vdp-card-fav-btn ${isFavorite || watchStatus ? 'active' : ''}`}
            onClick={(e) => onToggleFavorite(e, item)}
            title={
              watchStatus === 'watching'
                ? tr('Статус: Смотрю', 'Status: Watching')
                : watchStatus === 'planned'
                ? tr('Статус: Хочу посмотреть', 'Status: Plan to watch')
                : watchStatus === 'completed'
                ? tr('Статус: Просмотрено', 'Status: Completed')
                : watchStatus === 'dropped'
                ? tr('Статус: Брошено', 'Status: Dropped')
                : isFavorite
                ? tr('В списках', 'In lists')
                : tr('В списки', 'Add to lists')
            }
            aria-label={
              watchStatus === 'watching'
                ? tr('Статус: Смотрю', 'Status: Watching')
                : watchStatus === 'planned'
                ? tr('Статус: Хочу посмотреть', 'Status: Plan to watch')
                : watchStatus === 'completed'
                ? tr('Статус: Просмотрено', 'Status: Completed')
                : watchStatus === 'dropped'
                ? tr('Статус: Брошено', 'Status: Dropped')
                : isFavorite
                ? tr('В списках', 'In lists')
                : tr('В списки', 'Add to lists')
            }
          >
            {watchStatus === 'watching' ? (
              <IconEye size={15} stroke={2} />
            ) : watchStatus === 'planned' ? (
              <IconClock size={15} stroke={2} />
            ) : watchStatus === 'completed' ? (
              <IconCheck size={15} stroke={2.2} />
            ) : watchStatus === 'dropped' ? (
              <IconBan size={15} stroke={2} />
            ) : isFavorite ? (
              <IconBookmarkFilled size={15} />
            ) : (
              <IconBookmark size={15} stroke={2} />
            )}
          </button>

          {isHistoryView && onRemoveHistoryEntry && (
            <button
              type="button"
              className="vdp-card-dismiss-btn"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveHistoryEntry(getMediaKey(item));
              }}
              title={tr('Удалить из истории', 'Remove from history')}
              aria-label={tr('Удалить из истории', 'Remove from history')}
            >
              <IconX size={14} stroke={2} />
            </button>
          )}
          {watchers && watchers.length > 0 && (
            <>
              <div className="vdp-profile-feed-poster-grad" />
              <div
                className="vdp-profile-feed-watchers"
                style={{ zIndex: 2 }}
                title={watchers.map((w) => w.name).join(', ')}
              >
                {watchers.slice(0, 3).map((w) => (
                  <FriendAvatar
                    key={w.uid}
                    photoURL={w.photoURL}
                    name={w.name}
                    className="vdp-profile-feed-watcher-av"
                  />
                ))}
              </div>
            </>
          )}
          {canQuickRoomAction && onQuickPlayInRoom && onQuickQueueInRoom && (
            <div className="vdp-card-room-actions">
              <button
                type="button"
                className="vdp-card-room-btn vdp-card-room-btn-play"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickPlayInRoom(item);
                }}
              >
                <IconPlayerPlayFilled size={11} />
                <span>
                  {item.media_type === 'tv' || (!item.title && item.name)
                    ? tr('Серии', 'Episodes')
                    : tr('В комнату', 'To room')}
                </span>
              </button>
              <button
                type="button"
                className="vdp-card-room-btn vdp-card-room-btn-queue"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickQueueInRoom(item);
                }}
                title={tr('Добавить в очередь комнаты', 'Add to room queue')}
                aria-label={tr('Добавить в очередь комнаты', 'Add to room queue')}
              >
                <IconPlus size={13} />
              </button>
            </div>
          )}
          {historyEntry && historyEntry.isSeries && (
            <span className="vdp-continue-ep-badge">
              S{historyEntry.season}:E{historyEntry.episode}
            </span>
          )}
          {historyEntry && historyEntry.duration > 0 && (
            <div className="vdp-card-progress">
              <div
                className="vdp-card-progress-bar"
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(0, (historyEntry.currentTime / historyEntry.duration) * 100)
                  )}%`,
                }}
              />
            </div>
          )}
        </div>

        <div className="vdp-card-info">
          <div className="vdp-card-title">{title}</div>
          {watchers && watchers.length > 0 ? (
            <div
              className="vdp-card-meta"
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {watchers.map((w) => w.name).join(', ')}
            </div>
          ) : historyEntry ? (
            <div className="vdp-card-meta">
              {new Date(historyEntry.updatedAt).toLocaleDateString(getDateLocale(lang), {
                day: 'numeric',
                month: 'short',
              })}
              {historyEntry.currentTime > 0 ? ` · ${formatTime(historyEntry.currentTime)}` : ''}
            </div>
          ) : (
            (showMediaTypeBadge || year) && (
              <div className="vdp-card-meta">
                {showMediaTypeBadge && (
                  <span className="vdp-card-type-pill">
                    {item.media_type === 'tv' || (!item.title && item.name)
                      ? tr('Сериал', 'Series')
                      : tr('Фильм', 'Movie')}
                  </span>
                )}
                {year && <span>{year}</span>}
              </div>
            )
          )}
        </div>
      </div>
    );
  }
);

interface CategoryRowProps {
  title: string;
  items: CubCatalogItem[];
  watchersByMediaKey?: Map<string, FriendsFeedWatcher[]>;
  favoriteKeysSet: Set<string>;
  favoriteStatusMap: Map<string, WatchStatusKey>;
  onOpenDetail: (item: CubCatalogItem) => void;
  onToggleFavorite: (e: React.MouseEvent, item: CubCatalogItem) => void;
  onScrollRow: (el: HTMLDivElement | null, direction: 'left' | 'right') => void;
  canQuickRoomAction?: boolean;
  onQuickPlayInRoom?: (item: CubCatalogItem) => void;
  onQuickQueueInRoom?: (item: CubCatalogItem) => void;
}

const CategoryRow: React.FC<CategoryRowProps> = React.memo(
  ({
    title,
    items,
    watchersByMediaKey,
    favoriteKeysSet,
    favoriteStatusMap,
    onOpenDetail,
    onToggleFavorite,
    onScrollRow,
    canQuickRoomAction = false,
    onQuickPlayInRoom,
    onQuickQueueInRoom,
  }) => {
    const { tr } = useI18n();
    const rowRef = useRef<HTMLDivElement | null>(null);
    const dragHandlers = useDragToScroll(rowRef);

    return (
      <div className="vdp-category-section">
        <div className="vdp-row-header">
          <div className="vdp-continue-header">
            <h2 className="vdp-continue-title">{title}</h2>
          </div>
          <div className="vdp-row-arrows">
            <button
              type="button"
              className="vdp-row-arrow-btn"
              onClick={() => onScrollRow(rowRef.current, 'left')}
              aria-label={tr(`Листать ${title} влево`, `Scroll ${title} left`)}
            >
              <IconChevronLeft size={16} stroke={2} />
            </button>
            <button
              type="button"
              className="vdp-row-arrow-btn"
              onClick={() => onScrollRow(rowRef.current, 'right')}
              aria-label={tr(`Листать ${title} вправо`, `Scroll ${title} right`)}
            >
              <IconChevronRight size={16} stroke={2} />
            </button>
          </div>
        </div>

        <div
          className="vdp-category-row"
          ref={dragHandlers.ref}
          onClickCapture={dragHandlers.onClickCapture}
          onDragStart={dragHandlers.onDragStart}
        >
          {items.map((item) => {
            const cardTitle = item.title || item.name || tr('Без названия', 'Untitled');
            const mediaKey = getMediaKey(item);
            return (
              <MovieCard
                key={`${item.id}-${cardTitle}`}
                item={item}
                isFavorite={favoriteKeysSet.has(mediaKey)}
                watchStatus={favoriteStatusMap.get(mediaKey)}
                watchers={watchersByMediaKey?.get(mediaKey)}
                onOpenDetail={onOpenDetail}
                onToggleFavorite={onToggleFavorite}
                canQuickRoomAction={canQuickRoomAction}
                onQuickPlayInRoom={onQuickPlayInRoom}
                onQuickQueueInRoom={onQuickQueueInRoom}
              />
            );
          })}
        </div>
      </div>
    );
  }
);
