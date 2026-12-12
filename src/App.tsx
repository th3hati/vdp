import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from './firebase';
import { IS_PROXIED_TMDB, TMDB_API_BASE } from './utils/tmdb';
import { searchCatalogPage } from './utils/smartSearch';
import type { ProfileTab } from './components/ProfileScreen';
import {
  type BanRecord,
  DEFAULT_GLOBAL_APP_CONFIG,
  type GlobalAppConfig,
  checkIsCurrentUserAdmin,
  checkIsUserBanned,
  subscribeGlobalAppConfig,
} from './utils/appConfig';
import {
  AudioLangCode,
  CubCatalogItem,
  ResolvedMediaMetadata,
  ResolvedTorrentStream,
  SeasonEpisodeItem,
  SeriesSeasonInfo,
  SidebarSectionKey,
  VideoQualityTier,
  fetchDiscoverCatalog,
  fetchSeasonEpisodes,
  fetchTorrentStreams,
  findTmdbGenreIdByName,
  parseCubContentPayload,
  pickBestStream,
  preloadTorrentInBackend,
  resolveMediaMetadata,
  shouldUseDebridForStream,
} from './utils/torrentResolver';
import {
  FavoriteCategory,
  WatchProgressEntry,
  clearWatchHistory,
  dismissContinueWatching,
  getContinueWatching,
  getDefaultAudioLang,
  getDefaultVideoQuality,
  getFavoriteCategories,
  getFavorites,
  getUserRatingsSnapshot,
  getWatchEntry,
  getWatchHistory,
  isExplicitFavorite,
  removeWatchHistoryEntry,
  saveWatchProgress,
  subscribeStorageChange,
} from './utils/storage';
import {
  publishOwnProfileSnapshot,
  resolveUserProfileBySlugOrUid,
  sendOfflinePresenceKeepalive,
  setOwnProfilePresence,
} from './utils/profileSync';
import { startUserCloudSync, stopUserCloudSync } from './utils/cloudSync';
import {
  CubCategorySection,
  DEFAULT_SEARCH_FILTERS,
  HomeScreen,
  SearchFilterState,
} from './components/HomeScreen';
import type { PrePlaySelection } from './components/PrePlayAudioModal';
import type { KodikTranslationOption } from './utils/kodik';
import type { SettingsTab } from './components/SettingsPanel';
import { useStreamSession } from './player/session/useStreamSession';
import { CUB_TMDB_KEY } from './utils/catalogApi';
import { getTmdbLanguage, useI18n } from './utils/i18n';
import { sanitizeDirectPlaybackUrl } from './utils/urlSafety';
import { parsePositiveIntId } from './utils/helpers';
import {
  type SiteVersionEntry,
  fetchSiteVersions,
  getCachedSiteVersionsState,
  getSeenSiteVersionKey,
  getVersionNotificationKey,
  markSiteVersionSeen,
  subscribeSiteVersionsChange,
} from './utils/versionsApi';
import { VersionUpdateBanner } from './components/VersionUpdateBanner';
import { isValidRoomCode, normalizeRoomCode } from './together/syncMath';
import { dismissRoomInvite, subscribeIncomingRoomInvites } from './together/invitesSync';
import type { RoomInvite } from './together/types';
import { RoomInviteToast } from './together/RoomInviteToast';
import { TogetherRoomProvider } from './together/TogetherRoomContext';
import { RoomFloatingDock } from './together/RoomFloatingDock';
import { MobileBottomNav } from './components/MobileBottomNav';
import { NewYearOverlay } from './components/NewYearOverlay';
import { useTestDesign } from './utils/testDesign';

const AuthScreen = React.lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const ProfileScreen = React.lazy(() =>
  import('./components/ProfileScreen').then((m) => ({ default: m.ProfileScreen }))
);
const AdminPanel = React.lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const VersionScreen = React.lazy(() =>
  import('./components/VersionScreen').then((m) => ({ default: m.VersionScreen }))
);
const DetailScreen = React.lazy(() =>
  import('./components/DetailScreen').then((m) => ({ default: m.DetailScreen }))
);
const FavoriteCategoryModal = React.lazy(() =>
  import('./components/FavoriteCategoryModal').then((m) => ({ default: m.FavoriteCategoryModal }))
);
const BugReportModal = React.lazy(() =>
  import('./components/BugReportModal').then((m) => ({ default: m.BugReportModal }))
);
const LegalModal = React.lazy(() =>
  import('./components/LegalModal').then((m) => ({ default: m.LegalModal }))
);
const PrePlayAudioModal = React.lazy(() =>
  import('./components/PrePlayAudioModal').then((m) => ({ default: m.PrePlayAudioModal }))
);
const Player = React.lazy(() =>
  import('./player/ui/Player').then((m) => ({ default: m.Player }))
);
const KodikPlayer = React.lazy(() =>
  import('./player/ui/KodikPlayer').then((m) => ({ default: m.KodikPlayer }))
);
const TogetherView = React.lazy(() =>
  import('./together/TogetherView').then((m) => ({ default: m.TogetherView }))
);

const PENDING_ROOM_SESSION_KEY = 'vdp_pending_room_code';

function checkIsAnime(
  meta?: ResolvedMediaMetadata | null,
  item?: CubCatalogItem | null
): boolean {
  const hasAnimeGenre = Boolean(meta?.genres?.some((g) => /аниме|anime/i.test(g)));
  const hasAnimGenre = Boolean(
    meta?.genres?.some((g) => /мультфильм|animation|аниме|anime/i.test(g)) ||
      item?.genre_ids?.includes(16)
  );
  const isJa = meta?.originalLanguage === 'ja' || item?.original_language === 'ja';
  return hasAnimeGenre || (hasAnimGenre && isJa);
}

type ScreenMode =
  | 'home'
  | 'detail'
  | 'player'
  | 'account'
  | 'profile'
  | 'admin'
  | 'settings'
  | 'version'
  | 'together'
  | 'not_found';
type AuthPageMode = 'login' | 'register';

const ACTIVE_ROOM_SESSION_KEY = 'vdp_active_together_room';

const CATEGORY_ROUTE_KEYS = [
  'movies',
  'series',
  'cartoons',
  'anime',
  'shows',
  'favorites',
  'history',
] as const;

const VALID_SETTINGS_TABS: readonly SettingsTab[] = ['main', 'profile', 'account', 'player', 'beta'];
const VALID_PROFILE_TABS: readonly ProfileTab[] = [
  'profile',
  'history',
  'ratings',
  'achievements',
  'friends',
];

function isCategoryRouteKey(key: string): boolean {
  return (CATEGORY_ROUTE_KEYS as readonly string[]).includes(key);
}

function parseSettingsTab(raw: string | null | undefined): SettingsTab {
  const normalized = (raw || '').trim().toLowerCase() as SettingsTab;
  return VALID_SETTINGS_TABS.includes(normalized) ? normalized : 'main';
}

function parseProfileTab(raw: string | null | undefined): ProfileTab {
  const normalized = (raw || '').trim().toLowerCase() as ProfileTab;
  return VALID_PROFILE_TABS.includes(normalized) ? normalized : 'profile';
}

function parseRouteFromLocation(): {
  mode: ScreenMode;
  directUrl: string | null;
  authMode: AuthPageMode;
  profileTargetId: string | null;
  profileTab: ProfileTab;
  categoryKey: string;
  settingsTab: SettingsTab;
  roomCode: string | null;
} {
  try {
    const rawPath = window.location.pathname.replace(/\/+$/, '') || '/';
    const lowerPath = rawPath.toLowerCase();
    const params = new URLSearchParams(window.location.search);

    const rawRoom = params.get('room');
    if (rawRoom || lowerPath === '/together') {
      const normalized = rawRoom ? normalizeRoomCode(rawRoom) : '';
      return {
        mode: 'together',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: normalized || null,
      };
    }

    if (lowerPath === '/admin') {
      return {
        mode: 'admin',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    if (lowerPath === '/version' || lowerPath === '/versions') {
      return {
        mode: 'version',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    const settingsMatch = lowerPath.match(/^\/settings?(?:\/([^/]+))?$/);
    if (settingsMatch) {
      const hashTab = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
      const tab = parseSettingsTab(params.get('tab') || settingsMatch[1] || hashTab);
      return {
        mode: 'settings',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: tab,
        roomCode: null,
      };
    }

    const uAliasMatch = rawPath.match(/^\/u\/([^/]+)(?:\/([^/]+))?$/i);
    if (uAliasMatch && uAliasMatch[1]) {
      const targetTab = uAliasMatch[2] ? `/${uAliasMatch[2]}` : '';
      const nextUrl = `/user/${encodeURIComponent(decodeURIComponent(uAliasMatch[1]))}${targetTab}${window.location.search}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
      return {
        mode: 'profile',
        directUrl: null,
        authMode: 'login',
        profileTargetId: decodeURIComponent(uAliasMatch[1]),
        profileTab: parseProfileTab(uAliasMatch[2]),
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    const userMatch = rawPath.match(/^\/user\/([^/]+)(?:\/([^/]+))?$/);
    if (userMatch && userMatch[1]) {
      return {
        mode: 'profile',
        directUrl: null,
        authMode: 'login',
        profileTargetId: decodeURIComponent(userMatch[1]),
        profileTab: parseProfileTab(userMatch[2]),
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    const directUrl = sanitizeDirectPlaybackUrl(params.get('url'));
    if (directUrl) {
      return {
        mode: 'player',
        directUrl,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    if (params.get('mode') === 'account') {
      const action = params.get('action') === 'register' ? 'register' : 'login';
      return {
        mode: 'account',
        directUrl: null,
        authMode: action,
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }

    const slug = lowerPath.slice(1);
    if (slug && isCategoryRouteKey(slug)) {
      return {
        mode: 'home',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: slug,
        settingsTab: 'main',
        roomCode: null,
      };
    }

    const isDetailQuery = params.get('mode') === 'detail' || params.get('detail') === '1';
    if (lowerPath !== '/' && !isDetailQuery && params.get('mode') !== 'player') {
      return {
        mode: 'not_found',
        directUrl: null,
        authMode: 'login',
        profileTargetId: null,
        profileTab: 'profile',
        categoryKey: 'promo',
        settingsTab: 'main',
        roomCode: null,
      };
    }
  } catch {}
  return {
    mode: 'home',
    directUrl: null,
    authMode: 'login',
    profileTargetId: null,
    profileTab: 'profile',
    categoryKey: 'promo',
    settingsTab: 'main',
    roomCode: null,
  };
}

function getInitialRoute() {
  return parseRouteFromLocation();
}

function enrichCatalogItemWithMeta(
  item: CubCatalogItem,
  meta: ResolvedMediaMetadata
): CubCatalogItem {
  const hasRealTitle = Boolean(item.title && item.title !== 'Видео');
  const hasRealName = Boolean(item.name && item.name !== 'Видео');
  const resolvedTitle = meta.title && meta.title !== 'Видео' ? meta.title : undefined;
  const resolvedOriginal =
    meta.originalTitle && meta.originalTitle !== 'Видео' ? meta.originalTitle : undefined;

  return {
    ...item,
    media_type: item.media_type || (meta.isSeries ? 'tv' : 'movie'),
    title: meta.isSeries
      ? hasRealTitle
        ? item.title
        : undefined
      : hasRealTitle
      ? item.title
      : resolvedTitle || item.title,
    name: meta.isSeries
      ? hasRealName
        ? item.name
        : resolvedTitle || item.name
      : hasRealName
      ? item.name
      : undefined,
    original_title: item.original_title || (!meta.isSeries ? resolvedOriginal : undefined),
    original_name: item.original_name || (meta.isSeries ? resolvedOriginal : undefined),
    poster_path: item.poster_path || meta.posterPath || undefined,
    release_date:
      item.release_date ||
      (!meta.isSeries && meta.releaseYear ? `${meta.releaseYear}-01-01` : undefined),
    first_air_date:
      item.first_air_date ||
      (meta.isSeries && meta.releaseYear ? `${meta.releaseYear}-01-01` : undefined),
    vote_average: item.vote_average ?? meta.ratingTmdb ?? undefined,
  };
}

export default function App() {
  const { lang: siteLang, tr } = useI18n();
  const testDesign = useTestDesign();
  const initialRoute = useRef(getInitialRoute()).current;

  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [screenMode, setScreenMode] = useState<ScreenMode>(initialRoute.mode);
  const [authMode, setAuthMode] = useState<AuthPageMode>(initialRoute.authMode);
  const [profileTargetId, setProfileTargetId] = useState<string | null>(
    initialRoute.profileTargetId
  );
  const [profileTab, setProfileTab] = useState<ProfileTab>(initialRoute.profileTab);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(initialRoute.settingsTab);
  const [isBugReportOpen, setIsBugReportOpen] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const [versionsHydrated, setVersionsHydrated] = useState(false);
  const [currentVersionEntry, setCurrentVersionEntry] = useState<SiteVersionEntry | null>(
    () => getCachedSiteVersionsState().currentVersion
  );
  const currentVersionTag = currentVersionEntry?.version || null;
  const [seenVersionKey, setSeenVersionKey] = useState<string | null>(() =>
    getSeenSiteVersionKey()
  );

  useEffect(() => {
    void fetchSiteVersions()
      .catch(() => {})
      .finally(() => {
        setVersionsHydrated(true);
      });
    return subscribeSiteVersionsChange((st) => {
      setCurrentVersionEntry(st.currentVersion);
      setVersionsHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (screenMode === 'version' && currentVersionEntry) {
      const key = markSiteVersionSeen(currentVersionEntry);
      if (key) setSeenVersionKey(key);
    }
  }, [screenMode, currentVersionEntry]);

  // Storage states
  const [continueWatchingList, setContinueWatchingList] = useState<WatchProgressEntry[]>([]);
  const [favoritesList, setFavoritesList] = useState<CubCatalogItem[]>([]);
  const [favoriteCategories, setFavoriteCategories] = useState<FavoriteCategory[]>([]);
  const [pendingFavoriteItem, setPendingFavoriteItem] = useState<CubCatalogItem | null>(null);
  const [historyList, setHistoryList] = useState<WatchProgressEntry[]>([]);

  const refreshStorageData = useCallback(() => {
    setContinueWatchingList(getContinueWatching());
    setFavoriteCategories(getFavoriteCategories());
    setFavoritesList(getFavorites());
    setHistoryList(getWatchHistory());
  }, []);

  useEffect(() => {
    refreshStorageData();
  }, [refreshStorageData]);

  useEffect(() => {
    try {
      const isPotato = localStorage.getItem('vdp_potato_mode_v1') === 'true';
      document.documentElement.dataset.vdpPotato = isPotato ? 'true' : 'false';
      const savedLayout = localStorage.getItem('vdp_menu_layout_v1');
      if (savedLayout === 'attached' || savedLayout === 'floating') {
        document.documentElement.dataset.vdpMenuLayout = savedLayout;
      } else {
        document.documentElement.dataset.vdpMenuLayout = 'attached';
      }
      document.documentElement.dataset.vdpSidebarCollapsed =
        localStorage.getItem('vdp_sidebar_collapsed_v1') === 'true' ? 'true' : 'false';
    } catch {}
  }, []);

  // Detail view state
  const [activeCatalogItem, setActiveCatalogItem] = useState<CubCatalogItem | null>(null);
  const [activeDetailMeta, setActiveDetailMeta] = useState<ResolvedMediaMetadata | null>(null);
  const [activeDetailEpisodes, setActiveDetailEpisodes] = useState<SeasonEpisodeItem[]>([]);
  const [detailSeason, setDetailSeason] = useState<number>(1);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailNotFound, setDetailNotFound] = useState<boolean>(false);
  const [pendingPlayRequest, setPendingPlayRequest] = useState<{
    item: CubCatalogItem;
    season: number;
    episode: number;
    startSec: number;
  } | null>(null);

  // Player media metadata state (catalog/episode context)
  const [activeImdbId, setActiveImdbId] = useState<string | null>(null);
  const [isSeriesMedia, setIsSeriesMedia] = useState<boolean>(false);
  const [seriesSeasons, setSeriesSeasons] = useState<SeriesSeasonInfo[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [activeKodikPlayback, setActiveKodikPlayback] = useState<{
    option: KodikTranslationOption;
    startSec: number;
  } | null>(null);

  const searchTitlesMemo = useMemo(() => {
    if (!activeDetailMeta && !activeCatalogItem) return undefined;
    return Array.from(
      new Set(
        [
          activeDetailMeta?.originalTitle,
          activeDetailMeta?.title,
          activeCatalogItem?.original_title,
          activeCatalogItem?.original_name,
          activeCatalogItem?.title,
          activeCatalogItem?.name,
        ].filter((t): t is string => Boolean(t && t.trim()))
      )
    );
  }, [activeCatalogItem, activeDetailMeta]);

  const session = useStreamSession(
    {
      active: screenMode === 'player' && !activeKodikPlayback,
      tmdbId: activeCatalogItem?.id ?? null,
      imdbId: activeImdbId,
      isSeries: isSeriesMedia,
      season: selectedSeason,
      episode: selectedEpisode,
      seasons: seriesSeasons,
      searchTitles: searchTitlesMemo,
      isAnime: checkIsAnime(activeDetailMeta, activeCatalogItem),
      releaseYear: (() => {
        const y = parseInt(
          (
            activeDetailMeta?.releaseYear ||
            activeCatalogItem?.release_date ||
            activeCatalogItem?.first_air_date ||
            ''
          ).slice(0, 4),
          10
        );
        return Number.isFinite(y) && y > 1900 ? y : undefined;
      })(),
    },
    initialRoute.directUrl
  );
  const sessionState = session.state;
  const activeUrl = sessionState.source?.url ?? null;

  // Catalog state
  const [categories, setCategories] = useState<CubCategorySection[]>([]);
  const [activeCategoryKey, setActiveCategoryKey] = useState<string>(initialRoute.categoryKey);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [catalogError, setCatalogError] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<CubCatalogItem[] | null>(null);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [searchPage, setSearchPage] = useState<number>(1);
  const [searchTotalPages, setSearchTotalPages] = useState<number>(0);
  const [searchCorrectedQuery, setSearchCorrectedQuery] = useState<string | null>(null);
  const searchEffectiveQueryRef = useRef<string | null>(null);
  const prevSearchSignatureRef = useRef<string>('');
  const [isFilterSearchOpen, setIsFilterSearchOpen] = useState<boolean>(false);
  const [searchFilters, setSearchFilters] = useState<SearchFilterState>(DEFAULT_SEARCH_FILTERS);
  const [searchOriginItem, setSearchOriginItem] = useState<CubCatalogItem | null>(null);
  const [detailBackStack, setDetailBackStack] = useState<CubCatalogItem[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckDone, setAdminCheckDone] = useState(false);
  const [banRecord, setBanRecord] = useState<BanRecord | null>(null);
  const [globalConfig, setGlobalConfig] = useState<GlobalAppConfig>(DEFAULT_GLOBAL_APP_CONFIG);
  const [ownProfileSlug, setOwnProfileSlug] = useState<string | null>(null);
  const [ownProfileMeta, setOwnProfileMeta] = useState<{
    displayName: string | null;
    photoURL: string | null;
  }>({ displayName: null, photoURL: null });
  const [togetherRoomCode, setTogetherRoomCode] = useState<string | null>(() => {
    if (initialRoute.roomCode) return initialRoute.roomCode;
    if (initialRoute.mode === 'together') return null;
    try {
      const saved = window.sessionStorage.getItem(ACTIVE_ROOM_SESSION_KEY);
      if (saved) {
        const normalized = normalizeRoomCode(saved);
        if (isValidRoomCode(normalized)) return normalized;
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    try {
      if (togetherRoomCode) {
        window.sessionStorage.setItem(ACTIVE_ROOM_SESSION_KEY, togetherRoomCode);
      } else {
        window.sessionStorage.removeItem(ACTIVE_ROOM_SESSION_KEY);
      }
    } catch {}
  }, [togetherRoomCode]);
  const [incomingRoomInvites, setIncomingRoomInvites] = useState<RoomInvite[]>([]);
  const [, setUserProfileVersion] = useState(0);
  const previousUidRef = useRef<string | null>(null);

  useEffect(() => {
    return subscribeGlobalAppConfig((cfg) => {
      setGlobalConfig(cfg);
    });
  }, []);

  useEffect(() => {
    const unsubStorage = subscribeStorageChange(() => {
      refreshStorageData();
    });
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setCurrentUser(firebaseUser);
      setAuthResolved(true);
      if (firebaseUser) {
        if (previousUidRef.current && previousUidRef.current !== firebaseUser.uid) {
          stopUserCloudSync(true);
        }
        previousUidRef.current = firebaseUser.uid;
        setAdminCheckDone(false);
        void checkIsCurrentUserAdmin(firebaseUser)
          .then((ok) => setIsAdmin(ok))
          .finally(() => setAdminCheckDone(true));
        void checkIsUserBanned(firebaseUser.uid).then((ban) => {
          setBanRecord(ban);
          if (!ban) {
            startUserCloudSync(firebaseUser.uid);
          } else {
            stopUserCloudSync(true);
          }
        });
        void resolveUserProfileBySlugOrUid(firebaseUser.uid)
          .then((prof) => {
            setOwnProfileSlug(prof?.username || firebaseUser.uid);
            setOwnProfileMeta({
              displayName: prof?.displayName || null,
              photoURL: prof?.photoURL || null,
            });
          })
          .catch(() => {
            setOwnProfileSlug(firebaseUser.uid);
            setOwnProfileMeta({ displayName: null, photoURL: null });
          });
      } else {
        if (previousUidRef.current !== null) {
          stopUserCloudSync(true);
          setTogetherRoomCode(null);
        }
        previousUidRef.current = null;
        setOwnProfileSlug(null);
        setOwnProfileMeta({ displayName: null, photoURL: null });
        setIsAdmin(false);
        setAdminCheckDone(true);
        setBanRecord(null);
      }
    });
    return () => {
      unsubscribe();
      unsubStorage();
      stopUserCloudSync(false);
    };
  }, [refreshStorageData]);

  // Keep publicProfiles/{uid} snapshot synced when user's data changes
  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setTimeout(() => {
      void publishOwnProfileSnapshot(
        currentUser,
        historyList,
        favoritesList,
        favoriteCategories,
        getUserRatingsSnapshot()
      ).catch(() => {});
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [currentUser, historyList, favoritesList, favoriteCategories]);

  // Live online/offline presence: set online immediately on visit, heartbeat while visible, offline on leave
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid || !currentUser) return;
    const HEARTBEAT_MS = 90 * 1000;
    let cachedIdToken: string | null = null;
    let offlineSent = false;

    const markOnline = () => {
      offlineSent = false;
      void setOwnProfilePresence(uid, true).catch(() => {});
      void currentUser
        .getIdToken()
        .then((token) => {
          cachedIdToken = token;
        })
        .catch(() => {});
    };

    const markOffline = () => {
      if (offlineSent) return;
      offlineSent = true;
      sendOfflinePresenceKeepalive(uid, cachedIdToken);
    };

    markOnline();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        markOnline();
      }
    }, HEARTBEAT_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        markOnline();
      }
    };

    window.addEventListener('pagehide', markOffline);
    window.addEventListener('beforeunload', markOffline);
    window.addEventListener('pageshow', markOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pagehide', markOffline);
      window.removeEventListener('beforeunload', markOffline);
      window.removeEventListener('pageshow', markOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser]);

  const handleSignOut = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (uid) {
      await setOwnProfilePresence(uid, false).catch(() => {});
    }
    await signOut(auth);
  }, []);

  const [sectionItems, setSectionItems] = useState<CubCatalogItem[]>([]);
  const [sectionLoading, setSectionLoading] = useState<boolean>(false);
  const [sectionBatch, setSectionBatch] = useState<number>(1);
  const [sectionLoadingMore, setSectionLoadingMore] = useState<boolean>(false);
  const [sectionHasMore, setSectionHasMore] = useState<boolean>(true);

  // Request tracking refs
  const detailRequestIdRef = useRef<number>(0);
  const activeDetailMetaIdRef = useRef<number | null>(null);

  // Browser History API synchronization
  const navigateTo = useCallback(
    (mode: ScreenMode, statePayload: any = null, replace = false) => {
      const signedInUser = currentUser || auth.currentUser;
      const effectiveMode: ScreenMode =
        mode === 'account' && signedInUser ? 'profile' : mode;
      setScreenMode(effectiveMode);
      if (statePayload?.profileTargetId) {
        setProfileTargetId(statePayload.profileTargetId);
      }
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.pathname = '/';
      const targetItem: CubCatalogItem | null = statePayload?.item || activeCatalogItem;
      const isTv =
        typeof statePayload?.isSeries === 'boolean'
          ? statePayload.isSeries
          : targetItem?.media_type === 'tv'
          ? true
          : targetItem?.media_type === 'movie'
          ? false
          : targetItem
          ? Boolean(!targetItem.title && targetItem.name)
          : isSeriesMedia;

      let resolvedCategoryKey = activeCategoryKey;
      let resolvedSettingsTab = settingsTab;
      let resolvedProfileTab = profileTab;

      if (effectiveMode === 'home') {
        if (typeof statePayload?.categoryKey === 'string') {
          resolvedCategoryKey = statePayload.categoryKey;
          setActiveCategoryKey(resolvedCategoryKey);
        }
        url.pathname = isCategoryRouteKey(resolvedCategoryKey)
          ? `/${resolvedCategoryKey}`
          : '/';
      } else if (effectiveMode === 'settings') {
        resolvedSettingsTab = parseSettingsTab(statePayload?.settingsTab ?? settingsTab);
        setSettingsTab(resolvedSettingsTab);
        url.pathname = '/settings';
        if (resolvedSettingsTab !== 'main') {
          url.searchParams.set('tab', resolvedSettingsTab);
        }
      } else if (effectiveMode === 'player' && activeUrl && !targetItem) {
        url.searchParams.set('url', activeUrl);
      } else if (effectiveMode === 'detail' && targetItem) {
        url.searchParams.set('mode', 'detail');
        url.searchParams.set('id', String(targetItem.id));
        url.searchParams.set('type', isTv ? 'tv' : 'movie');
      } else if (effectiveMode === 'player' && targetItem) {
        url.searchParams.set('mode', 'player');
        url.searchParams.set('id', String(targetItem.id));
        url.searchParams.set('type', isTv ? 'tv' : 'movie');
        if (isTv) {
          url.searchParams.set('s', String(statePayload?.season ?? selectedSeason));
          url.searchParams.set('e', String(statePayload?.episode ?? selectedEpisode));
        }
      } else if (effectiveMode === 'account') {
        url.searchParams.set('mode', 'account');
        url.searchParams.set('action', statePayload?.authMode || authMode);
      } else if (effectiveMode === 'admin') {
        url.pathname = '/admin';
      } else if (effectiveMode === 'version') {
        url.pathname = '/version';
      } else if (effectiveMode === 'together') {
        setSearchOriginItem(null);
        setIsFilterSearchOpen(false);
        setSearchQuery('');
        const nextRoomCode =
          statePayload && 'roomCode' in statePayload ? statePayload.roomCode : togetherRoomCode;
        setTogetherRoomCode(nextRoomCode || null);
        if (nextRoomCode) {
          url.pathname = '/';
          url.searchParams.set('room', nextRoomCode);
        } else {
          url.pathname = '/together';
        }
      } else if (effectiveMode === 'profile') {
        const target =
          statePayload?.profileTargetId ||
          (mode === 'account' ? null : profileTargetId) ||
          ownProfileSlug ||
          signedInUser?.uid ||
          '';
        resolvedProfileTab =
          statePayload?.profileTab !== undefined
            ? parseProfileTab(statePayload.profileTab)
            : statePayload?.profileTargetId && statePayload.profileTargetId !== profileTargetId
            ? 'profile'
            : profileTab;
        setProfileTab(resolvedProfileTab);
        if (target) {
          setProfileTargetId(target);
          url.pathname =
            resolvedProfileTab === 'profile'
              ? `/user/${encodeURIComponent(target)}`
              : `/user/${encodeURIComponent(target)}/${resolvedProfileTab}`;
        }
      }
      const method = replace ? 'replaceState' : 'pushState';
      window.history[method](
        {
          mode: effectiveMode,
          item: targetItem,
          categoryKey: resolvedCategoryKey,
          settingsTab: resolvedSettingsTab,
          profileTab: resolvedProfileTab,
          ...statePayload,
        },
        '',
        url.toString()
      );
    },
    [
      activeCatalogItem,
      activeCategoryKey,
      activeUrl,
      authMode,
      currentUser,
      isSeriesMedia,
      ownProfileSlug,
      profileTab,
      profileTargetId,
      selectedEpisode,
      selectedSeason,
      settingsTab,
      togetherRoomCode,
    ]
  );

  const handleSelectCategory = useCallback(
    (categoryKey: string) => {
      setSearchQuery('');
      setIsFilterSearchOpen(false);
      navigateTo('home', { categoryKey });
    },
    [navigateTo]
  );

  const handleOpenSettings = useCallback(
    (tab: SettingsTab = 'main') => {
      setSearchQuery('');
      setIsFilterSearchOpen(false);
      navigateTo('settings', { settingsTab: tab });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigateTo]
  );

  const handleSelectSettingsTab = useCallback(
    (tab: SettingsTab) => {
      navigateTo('settings', { settingsTab: tab }, true);
    },
    [navigateTo]
  );

  const openDetailInternalRef = useRef<(item: CubCatalogItem, pushHistory: boolean) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const state = e.state;
      const parsed = parseRouteFromLocation();
      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get('mode');
      const isDetailUrl = urlMode === 'detail' || params.get('detail') === '1';

      if (state?.mode === 'detail' || isDetailUrl) {
        session.reset();
        refreshStorageData();
        const urlId = parsePositiveIntId(params.get('id'));
        const urlType = params.get('type');
        const targetItem: CubCatalogItem | null =
          state?.item && parsePositiveIntId(state.item.id)
            ? state.item
            : urlId
            ? urlType === 'tv'
              ? { id: urlId, name: 'Видео', media_type: 'tv' }
              : { id: urlId, title: 'Видео', media_type: 'movie' }
            : null;
        if (!targetItem) {
          detailRequestIdRef.current += 1;
          setActiveDetailMeta(null);
          setActiveDetailEpisodes([]);
          setDetailNotFound(true);
          setDetailLoading(false);
          setActiveCatalogItem({ id: 0, title: '', media_type: 'movie' });
          setScreenMode('detail');
          return;
        }
        void openDetailInternalRef.current(targetItem, false);
        return;
      }
      if (state?.mode === 'player') {
        setScreenMode('player');
        return;
      }

      if (parsed.mode === 'settings') {
        setSettingsTab(parsed.settingsTab);
        setScreenMode('settings');
        session.reset();
        refreshStorageData();
      } else if (parsed.mode === 'account') {
        const nextAuthMode =
          state?.authMode === 'login' || state?.authMode === 'register'
            ? state.authMode
            : parsed.authMode;
        setAuthMode(nextAuthMode);
        setScreenMode('account');
      } else if (parsed.mode === 'admin') {
        setScreenMode('admin');
      } else if (parsed.mode === 'version') {
        setScreenMode('version');
      } else if (parsed.mode === 'together') {
        setTogetherRoomCode(parsed.roomCode);
        setScreenMode('together');
      } else if (parsed.mode === 'profile') {
        const nextProfileId = state?.profileTargetId || parsed.profileTargetId;
        if (nextProfileId) {
          setProfileTargetId(nextProfileId);
        }
        setProfileTab(parsed.profileTab);
        setScreenMode('profile');
      } else if (parsed.mode === 'not_found') {
        setScreenMode('not_found');
        session.reset();
      } else {
        setActiveCategoryKey(parsed.categoryKey);
        setScreenMode('home');
        session.reset();
        refreshStorageData();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [refreshStorageData, session.reset]);

  // Редирект гостей при попытке открыть раздел «Смотреть вместе» и возврат после входа
  useEffect(() => {
    if (!authResolved) return;
    if (screenMode === 'together' && !currentUser) {
      try {
        window.sessionStorage.setItem(
          PENDING_ROOM_SESSION_KEY,
          togetherRoomCode || '__LOBBY__'
        );
      } catch {}
      setAuthMode('login');
      navigateTo('account', { authMode: 'login' }, true);
      return;
    }

    if (currentUser) {
      let pendingRoom: string | null = null;
      try {
        pendingRoom = window.sessionStorage.getItem(PENDING_ROOM_SESSION_KEY);
        if (pendingRoom) {
          window.sessionStorage.removeItem(PENDING_ROOM_SESSION_KEY);
        }
      } catch {}

      if (pendingRoom) {
        const targetCode = pendingRoom === '__LOBBY__' ? null : normalizeRoomCode(pendingRoom);
        navigateTo('together', { roomCode: targetCode }, true);
        return;
      }

      if (screenMode === 'account') {
        navigateTo('profile', { profileTargetId: ownProfileSlug || currentUser.uid }, true);
      }
    }
  }, [authResolved, screenMode, currentUser, ownProfileSlug, togetherRoomCode, navigateTo]);

  // Подписка на входящие приглашения в комнаты от друзей VDP
  useEffect(() => {
    if (!currentUser?.uid) {
      setIncomingRoomInvites([]);
      return;
    }
    return subscribeIncomingRoomInvites(currentUser.uid, setIncomingRoomInvites);
  }, [currentUser?.uid]);

  // Load catalog sections from cub.red with robust parsing
  useEffect(() => {
    let cancelled = false;

    async function loadCubCatalog() {
      setCatalogLoading(true);
      setCatalogError(false);
      try {
        const loadTmdbFallbackCatalog = async () => {
          const tmdbLang = getTmdbLanguage(siteLang);
          const fetchTmdbShelf = async (url: string, forcedType?: 'movie' | 'tv') => {
            const res = await fetch(url);
            if (!res.ok) return [];
            const data = await res.json();
            const results = Array.isArray(data?.results) ? data.results : [];
            return results
              .filter((r: any) => r && r.id && r.poster_path && r.media_type !== 'person')
              .map((r: any) => ({
                ...r,
                media_type: forcedType || r.media_type || (r.first_air_date ? 'tv' : 'movie'),
              }));
          };

          const tmdbKeyPart = IS_PROXIED_TMDB ? '' : `api_key=${CUB_TMDB_KEY}&`;
          const [trending, popMovie, nowPlaying, popTv] = await Promise.all([
            fetchTmdbShelf(
              `${TMDB_API_BASE}/trending/all/week?${tmdbKeyPart}language=${tmdbLang}`
            ),
            fetchTmdbShelf(
              `${TMDB_API_BASE}/movie/popular?${tmdbKeyPart}language=${tmdbLang}&page=1`,
              'movie'
            ),
            fetchTmdbShelf(
              `${TMDB_API_BASE}/movie/now_playing?${tmdbKeyPart}language=${tmdbLang}&page=1`,
              'movie'
            ),
            fetchTmdbShelf(
              `${TMDB_API_BASE}/tv/popular?${tmdbKeyPart}language=${tmdbLang}&page=1`,
              'tv'
            ),
          ]);

          return [
            {
              key: 'promo',
              title:
                siteLang === 'pl'
                  ? 'Teraz popularne'
                  : siteLang === 'uk'
                  ? 'Зараз дивляться'
                  : siteLang === 'ru'
                  ? 'Сейчас смотрят'
                  : 'Trending Now',
              items: trending,
            },
            {
              key: 'popular_movie',
              title:
                siteLang === 'pl'
                  ? 'Popularne filmy'
                  : siteLang === 'uk'
                  ? 'Популярні фільми'
                  : siteLang === 'ru'
                  ? 'Популярные фильмы'
                  : 'Popular Movies',
              items: popMovie,
            },
            {
              key: 'relises',
              title:
                siteLang === 'pl'
                  ? 'Nowości'
                  : siteLang === 'uk'
                  ? 'Новинки'
                  : siteLang === 'ru'
                  ? 'Цифровые релизы'
                  : 'New Releases',
              items: nowPlaying,
            },
            {
              key: 'popular_tv',
              title:
                siteLang === 'pl'
                  ? 'Popularne seriale'
                  : siteLang === 'uk'
                  ? 'Популярні серіали'
                  : siteLang === 'ru'
                  ? 'Популярные сериалы'
                  : 'Popular Series',
              items: popTv,
            },
          ].filter((s) => s.items.length > 0);
        };

        const loaded = await loadTmdbFallbackCatalog();
        if (loaded.length === 0) {
          throw new Error('Failed to load TMDB catalog');
        }

        if (!cancelled) {
          setCategories(loaded);
          if (loaded.length > 0) {
            setActiveCategoryKey((prev) =>
              isCategoryRouteKey(prev) ? prev : loaded[0].key
            );
          }
          setCatalogLoading(false);
        }
      } catch (err) {
        console.error('[VDP][Catalog] Ошибка загрузки каталога cub.red:', err);
        if (!cancelled) {
          setCatalogError(true);
          setCatalogLoading(false);
        }
      }
    }

    loadCubCatalog();
    return () => {
      cancelled = true;
    };
  }, [siteLang]);

  // Load sidebar discover section (movies, series, cartoons, anime, shows)
  useEffect(() => {
    const sidebarKeys: SidebarSectionKey[] = ['movies', 'series', 'cartoons', 'anime', 'shows'];
    if (!sidebarKeys.includes(activeCategoryKey as SidebarSectionKey)) {
      return;
    }

    let cancelled = false;
    setSectionLoading(true);
    setSectionBatch(1);
    setSectionHasMore(true);
    setSectionLoadingMore(false);
    fetchDiscoverCatalog(activeCategoryKey as SidebarSectionKey, 1)
      .then((items) => {
        if (!cancelled) {
          setSectionItems(items);
          setSectionHasMore(items.length > 0);
          setSectionLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSectionItems([]);
          setSectionHasMore(false);
          setSectionLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeCategoryKey, siteLang]);

  const handleLoadMoreSection = useCallback(() => {
    const sidebarKeys: SidebarSectionKey[] = ['movies', 'series', 'cartoons', 'anime', 'shows'];
    if (!sidebarKeys.includes(activeCategoryKey as SidebarSectionKey)) return;
    if (sectionLoading || sectionLoadingMore || !sectionHasMore) return;

    const section = activeCategoryKey as SidebarSectionKey;
    const nextBatch = sectionBatch + 1;
    setSectionLoadingMore(true);
    fetchDiscoverCatalog(section, nextBatch)
      .then((moreItems) => {
        setSectionItems((prev) => {
          const seen = new Set(prev.map((i) => `${i.media_type || 'movie'}:${i.id}`));
          const fresh = moreItems.filter((i) => !seen.has(`${i.media_type || 'movie'}:${i.id}`));
          if (fresh.length === 0) {
            setSectionHasMore(false);
          }
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
        setSectionBatch(nextBatch);
        if (moreItems.length === 0) {
          setSectionHasMore(false);
        }
      })
      .catch(() => {})
      .finally(() => {
        setSectionLoadingMore(false);
      });
  }, [activeCategoryKey, sectionBatch, sectionHasMore, sectionLoading, sectionLoadingMore]);

  // Smart hybrid search (TMDB + cub.red) with typo/layout fallback & pagination (40 per page)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const signature = `${siteLang}::${trimmed}`;
    const queryChanged = prevSearchSignatureRef.current !== signature;
    if (queryChanged) {
      prevSearchSignatureRef.current = signature;
      searchEffectiveQueryRef.current = null;
      if (searchPage !== 1) {
        setSearchPage(1);
        return;
      }
    }

    if (trimmed.length < 2) {
      setSearchResults(null);
      setSearchTotalPages(0);
      setSearchCorrectedQuery(null);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setSearchLoading(true);

    const delayMs = queryChanged ? 320 : 0;
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchCatalogPage(trimmed, siteLang, searchPage, {
          effectiveQueryOverride:
            searchPage > 1 ? searchEffectiveQueryRef.current || undefined : undefined,
          signal: controller.signal,
        });
        if (!cancelled) {
          searchEffectiveQueryRef.current = res.effectiveQuery;
          setSearchResults(res.items);
          setSearchTotalPages(res.totalPages);
          setSearchCorrectedQuery(res.correctedQuery);
          setSearchLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.warn('[VDP][Search] Ошибка поиска:', err);
        if (!cancelled) {
          setSearchResults([]);
          setSearchTotalPages(0);
          setSearchCorrectedQuery(null);
          setSearchLoading(false);
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchQuery, siteLang, searchPage]);

  const openDetailInternal = useCallback(
    async (item: CubCatalogItem, pushHistory: boolean) => {
      const reqId = ++detailRequestIdRef.current;
      setActiveCatalogItem(item);
      activeDetailMetaIdRef.current = null;
      setActiveDetailMeta(null);
      setActiveDetailEpisodes([]);
      setIsSeriesMedia(false);
      setSeriesSeasons([]);
      setDetailSeason(1);
      setDetailNotFound(false);
      setDetailLoading(true);
      if (pushHistory) {
        navigateTo('detail', { item });
      } else {
        setScreenMode('detail');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });

      try {
        const meta = await resolveMediaMetadata(item);
        if (detailRequestIdRef.current !== reqId) return;

        if (meta.notFound) {
          setDetailNotFound(true);
          setActiveDetailMeta(meta);
          return;
        }

        activeDetailMetaIdRef.current = item.id;
        const enriched = enrichCatalogItemWithMeta(item, meta);
        setActiveCatalogItem(enriched);
        setActiveDetailMeta(meta);
        setIsSeriesMedia(meta.isSeries);
        setSeriesSeasons(meta.seasons);

        const saved = meta.imdbId || item.id ? getWatchEntry(item) : null;
        if (meta.isSeries) {
          const savedSeason =
            saved?.isSeries &&
            saved.season &&
            meta.seasons.some((s) => s.seasonNumber === saved.season)
              ? saved.season
              : null;
          const initialSeason = savedSeason ?? meta.seasons[0]?.seasonNumber ?? 1;
          setDetailSeason(initialSeason);
          const seasonObj = meta.seasons.find((s) => s.seasonNumber === initialSeason);
          const episodes = await fetchSeasonEpisodes(
            item.id,
            initialSeason,
            seasonObj?.episodeCount || 12,
            meta.imdbId || undefined
          );
          if (detailRequestIdRef.current !== reqId) return;
          setActiveDetailEpisodes(episodes);
        }

        if (meta.imdbId) {
          const targetSeason = meta.isSeries
            ? saved?.isSeries && saved.season
              ? saved.season
              : meta.seasons[0]?.seasonNumber || 1
            : 1;
          const targetEpisode = meta.isSeries
            ? saved?.isSeries && saved.episode
              ? saved.episode
              : 1
            : 1;
          const preloadTitles = Array.from(
            new Set(
              [meta.originalTitle, meta.title, item.original_title, item.original_name, item.title, item.name]
                .filter((t): t is string => Boolean(t && t.trim()))
            )
          );
          const animeFlag = checkIsAnime(meta, item);
          fetchTorrentStreams(meta.imdbId, meta.isSeries, targetSeason, targetEpisode, preloadTitles, animeFlag)
            .then((streams) => {
              if (streams.length > 0) {
                const prefHash = saved?.preferredStreamHash?.toLowerCase();
                const s0 =
                  (prefHash && streams.find((s) => s.infoHash === prefHash)) ||
                  pickBestStream(
                    streams,
                    saved?.preferredLang || getDefaultAudioLang(),
                    saved?.preferredQuality || getDefaultVideoQuality()
                  ) ||
                  streams[0];
                if (s0) {
                  preloadTorrentInBackend(
                    s0.infoHash,
                    s0.trackers,
                    shouldUseDebridForStream(s0) ? s0.debridUrl : undefined,
                    meta.isSeries ? targetSeason : undefined,
                    meta.isSeries ? targetEpisode : undefined,
                    s0.fileIdx,
                    s0.filename
                  );
                }
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        console.warn('[VDP][Detail] Error opening detail view:', err);
      } finally {
        if (detailRequestIdRef.current === reqId) {
          setDetailLoading(false);
        }
      }
    },
    [navigateTo]
  );
  openDetailInternalRef.current = openDetailInternal;

  const handleOpenDetail = useCallback(
    async (item: CubCatalogItem) => {
      await openDetailInternal(item, true);
    },
    [openDetailInternal]
  );

  const handleDismissContinue = useCallback(
    (key: string) => {
      dismissContinueWatching(key);
      refreshStorageData();
    },
    [refreshStorageData]
  );

  const handleRemoveHistoryEntry = useCallback(
    (key: string) => {
      removeWatchHistoryEntry(key);
      refreshStorageData();
    },
    [refreshStorageData]
  );

  const handleClearHistory = useCallback(() => {
    clearWatchHistory();
    refreshStorageData();
  }, [refreshStorageData]);

  const handleToggleFavorite = useCallback(
    (e: React.MouseEvent, item: CubCatalogItem) => {
      e.stopPropagation();
      if (!currentUser) {
        setAuthMode('login');
        navigateTo('account', { authMode: 'login' });
        return;
      }
      setPendingFavoriteItem(item);
    },
    [currentUser, navigateTo]
  );

  const handleResumeMedia = useCallback(
    (entry: WatchProgressEntry) => {
      handleOpenDetail(entry.item);
    },
    [handleOpenDetail]
  );

  const handleSelectDetailSeason = async (seasonNum: number) => {
    if (!activeCatalogItem) return;
    const reqId = ++detailRequestIdRef.current;
    setDetailSeason(seasonNum);
    const seasonObj = seriesSeasons.find((s) => s.seasonNumber === seasonNum);
    const fallbackCount = seasonObj?.episodeCount || 12;

    const episodes = await fetchSeasonEpisodes(
      activeCatalogItem.id,
      seasonNum,
      fallbackCount,
      activeDetailMeta?.imdbId || undefined
    );
    if (detailRequestIdRef.current !== reqId) return;
    setActiveDetailEpisodes(episodes);

    if (activeDetailMeta?.imdbId) {
      const preloadTitles = Array.from(
        new Set(
          [
            activeDetailMeta.originalTitle,
            activeDetailMeta.title,
            activeCatalogItem.original_title,
            activeCatalogItem.original_name,
            activeCatalogItem.title,
            activeCatalogItem.name,
          ].filter((t): t is string => Boolean(t && t.trim()))
        )
      );
      const animeFlag = checkIsAnime(activeDetailMeta, activeCatalogItem);
      fetchTorrentStreams(activeDetailMeta.imdbId, true, seasonNum, 1, preloadTitles, animeFlag)
        .then((streams) => {
          if (streams.length > 0) {
            const s0 = streams[0];
            preloadTorrentInBackend(
              s0.infoHash,
              s0.trackers,
              shouldUseDebridForStream(s0) ? s0.debridUrl : undefined,
              seasonNum,
              1,
              s0.fileIdx,
              s0.filename
            );
          }
        })
        .catch(() => {});
    }
  };

  const playRequestRef = useRef(0);

  const handlePlayKodik = (
    item: CubCatalogItem,
    option: KodikTranslationOption,
    season = 1,
    episode = 1,
    startSec = 0
  ) => {
    ++playRequestRef.current;
    session.reset();
    const title = activeDetailMeta?.title || item.title || item.name || 'Видео';
    const year = (
      item.release_date ||
      item.first_air_date ||
      activeDetailMeta?.releaseYear ||
      ''
    ).slice(0, 4);
    const label = year ? `${title} (${year})` : title;

    setActiveCatalogItem(item);
    setCustomTitle(label);
    setIsSeriesMedia(Boolean(activeDetailMeta?.isSeries ?? (item.media_type === 'tv' || !item.title)));
    if (activeDetailMeta?.seasons) {
      setSeriesSeasons(activeDetailMeta.seasons);
    }
    setSelectedSeason(season);
    setSelectedEpisode(episode);
    setActiveKodikPlayback({ option, startSec });
    navigateTo('player', { item, season, episode });
  };

  const handlePlayMedia = async (
    item: CubCatalogItem,
    season = 1,
    episode = 1,
    startSec = 0,
    preferredLang?: AudioLangCode,
    preferredQuality?: VideoQualityTier,
    preferredAudioIdx?: number,
    preferredStream?: ResolvedTorrentStream,
    voiceoverStreams?: ResolvedTorrentStream[],
    preferredVoiceover?: string,
    preferredStreamHash?: string
  ) => {
    const playRequest = ++playRequestRef.current;
    setActiveKodikPlayback(null);
    const title = item.title || item.name || 'Видео';
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    const label = year ? `${title} (${year})` : title;

    setActiveCatalogItem(item);
    setCustomTitle(label);

    const saved = getWatchEntry(item);
    let initDur = 0;
    const epSaved = saved?.episodesProgress?.[`${season}:${episode}`];
    if (epSaved && epSaved.duration > 0) {
      initDur = epSaved.duration;
    } else if (
      saved &&
      saved.duration > 0 &&
      (!saved.isSeries || (saved.season === season && saved.episode === episode))
    ) {
      initDur = saved.duration;
    } else if (activeDetailMetaIdRef.current === item.id && activeDetailMeta?.runtimeMinutes) {
      initDur = activeDetailMeta.runtimeMinutes * 60;
    }

    session.beginResolving(initDur);
    navigateTo('player', { item, season, episode });

    try {
      const meta =
        activeDetailMeta && activeDetailMetaIdRef.current === item.id
          ? activeDetailMeta
          : await resolveMediaMetadata(item);
      // A newer click started while metadata loaded; letting this one continue would start the wrong episode
      if (playRequest !== playRequestRef.current) return;
      activeDetailMetaIdRef.current = item.id;
      const enrichedItem = enrichCatalogItemWithMeta(item, meta);
      setActiveCatalogItem(enrichedItem);
      const enrichedTitle = enrichedItem.title || enrichedItem.name || 'Видео';
      const enrichedYear = (
        enrichedItem.release_date ||
        enrichedItem.first_air_date ||
        meta.releaseYear ||
        ''
      ).slice(0, 4);
      setCustomTitle(enrichedYear ? `${enrichedTitle} (${enrichedYear})` : enrichedTitle);
      setActiveDetailMeta(meta);
      const effectiveDur =
        initDur === 0 && meta.runtimeMinutes ? meta.runtimeMinutes * 60 : initDur;
      if (!meta.imdbId) {
        session.fail();
        return;
      }

      setActiveImdbId(meta.imdbId);
      setIsSeriesMedia(meta.isSeries);
      setSeriesSeasons(meta.seasons);
      setSelectedSeason(season);
      setSelectedEpisode(episode);

      const searchTitles = Array.from(
        new Set(
          [
            meta.originalTitle,
            meta.title,
            item.original_title,
            item.original_name,
            item.title,
            item.name,
          ].filter((t): t is string => Boolean(t && t.trim()))
        )
      );

      await session.loadEpisode({
        imdbId: meta.imdbId,
        isSeries: meta.isSeries,
        season,
        episode,
        preferredLang,
        preferredQuality,
        startSec,
        preferredAudioIdx,
        preferredStream,
        voiceoverPool: voiceoverStreams && voiceoverStreams.length > 0 ? voiceoverStreams : undefined,
        searchTitles,
        preferredVoiceover: preferredVoiceover || null,
        preferredStreamHash: preferredStreamHash || preferredStream?.infoHash,
        isAnime: checkIsAnime(meta, item),
        releaseYear: (() => {
          const y = parseInt(enrichedYear, 10);
          return Number.isFinite(y) && y > 1900 ? y : undefined;
        })(),
        durationHint: effectiveDur,
      });
    } catch {
      session.fail();
    }
  };

  // Auto-restore view from URL params (?mode=detail&id=... or ?mode=player&id=...) on initial load / refresh
  const urlRestoreExecutedRef = useRef(false);
  useEffect(() => {
    if (urlRestoreExecutedRef.current) return;
    urlRestoreExecutedRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const modeParam = params.get('mode') as ScreenMode | null;
      const isDetailParam = modeParam === 'detail' || params.get('detail') === '1';
      const idParam = params.get('id');
      const typeParam = params.get('type');
      const hasSeriesParams = params.has('s') || params.has('e');
      const sParam = parseInt(params.get('s') || '1', 10) || 1;
      const eParam = parseInt(params.get('e') || '1', 10) || 1;

      if (isDetailParam || (idParam && modeParam === 'player')) {
        const numId = parsePositiveIntId(idParam);
        if (!numId) {
          if (isDetailParam) {
            setActiveCatalogItem({
              id: 0,
              title: '',
              media_type: typeParam === 'tv' ? 'tv' : 'movie',
            });
            setActiveDetailMeta(null);
            setDetailNotFound(true);
            setDetailLoading(false);
            setScreenMode('detail');
          } else {
            session.fail();
            setScreenMode('player');
          }
          return;
        }
        const history = getWatchHistory();
        const favs = getFavorites();
        const inferTv = typeParam === 'tv' || (typeParam !== 'movie' && hasSeriesParams);
        const matchesItemType = (candidate?: CubCatalogItem | null, explicitSeries?: boolean) => {
          if (!candidate) return false;
          if (!typeParam && !hasSeriesParams) return true;
          const candIsTv =
            typeof explicitSeries === 'boolean'
              ? explicitSeries
              : Boolean(candidate.media_type === 'tv' || (!candidate.title && candidate.name));
          return inferTv ? candIsTv : !candIsTv;
        };
        const foundEntry = history.find(
          (h) => h.item.id === numId && matchesItemType(h.item, h.isSeries)
        );
        const foundFav = favs.find((f) => f.id === numId && matchesItemType(f));
        const item: CubCatalogItem =
          foundEntry?.item ||
          foundFav ||
          (inferTv
            ? { id: numId, name: 'Видео', media_type: 'tv' }
            : { id: numId, title: 'Видео', media_type: 'movie' });

        if (isDetailParam) {
          void openDetailInternal(item, false);
        } else if (modeParam === 'player') {
          handlePlayMedia(
            item,
            sParam,
            eParam,
            foundEntry?.currentTime || 0,
            foundEntry?.preferredLang,
            foundEntry?.preferredQuality,
            foundEntry?.preferredAudioIndex,
            undefined,
            undefined,
            foundEntry?.preferredVoiceover,
            foundEntry?.preferredStreamHash
          );
        }
      }
    } catch {}
  }, []);

  const getInitialEpisodeDuration = useCallback(
    (seasonNum: number, episodeNum: number) => {
      if (activeCatalogItem) {
        const saved = getWatchEntry(activeCatalogItem);
        const epProg = saved?.episodesProgress?.[`${seasonNum}:${episodeNum}`];
        if (epProg && epProg.duration > 0) return epProg.duration;
      }
      return activeDetailMeta?.runtimeMinutes ? activeDetailMeta.runtimeMinutes * 60 : 0;
    },
    [activeCatalogItem, activeDetailMeta]
  );

  const handleSwitchSeason = (seasonNum: number) => {
    setSelectedSeason(seasonNum);
    setSelectedEpisode(1);
    if (activeCatalogItem) {
      navigateTo('player', { item: activeCatalogItem, season: seasonNum, episode: 1, isSeries: true }, true);
    }
    if (!activeImdbId) {
      if (activeCatalogItem) {
        void handlePlayMedia(
          activeCatalogItem,
          seasonNum,
          1,
          getInitialEpisodeDuration(seasonNum, 1) > 0 ? 0 : 0,
          sessionState.lang,
          sessionState.quality,
          sessionState.audioIndex ?? undefined,
          undefined,
          sessionState.voiceoverPool,
          sessionState.voiceover || undefined
        );
      }
      return;
    }
    void session.switchEpisodeInSession(seasonNum, 1, {
      imdbId: activeImdbId,
      searchTitles: searchTitlesMemo,
      isAnime: checkIsAnime(activeDetailMeta, activeCatalogItem),
      durationHint: getInitialEpisodeDuration(seasonNum, 1),
    });
  };

  const handleSwitchEpisode = (episodeNum: number, seasonNum = selectedSeason) => {
    setSelectedSeason(seasonNum);
    setSelectedEpisode(episodeNum);
    if (activeCatalogItem) {
      navigateTo('player', { item: activeCatalogItem, season: seasonNum, episode: episodeNum, isSeries: true }, true);
    }
    if (!activeImdbId) {
      if (activeCatalogItem) {
        void handlePlayMedia(
          activeCatalogItem,
          seasonNum,
          episodeNum,
          0,
          sessionState.lang,
          sessionState.quality,
          sessionState.audioIndex ?? undefined,
          undefined,
          sessionState.voiceoverPool,
          sessionState.voiceover || undefined
        );
      }
      return;
    }
    void session.switchEpisodeInSession(seasonNum, episodeNum, {
      imdbId: activeImdbId,
      searchTitles: searchTitlesMemo,
      isAnime: checkIsAnime(activeDetailMeta, activeCatalogItem),
      durationHint: getInitialEpisodeDuration(seasonNum, episodeNum),
    });
  };

  const handleSaveProgress = useCallback(
    (curTime: number, dur: number) => {
      if (!currentUser || !activeCatalogItem || curTime < 5) return;
      saveWatchProgress({
        item: activeCatalogItem,
        isSeries: isSeriesMedia,
        season: selectedSeason,
        episode: selectedEpisode,
        currentTime: curTime,
        duration: dur,
        preferredLang: sessionState.lang,
        preferredQuality: sessionState.quality,
        preferredAudioIndex: sessionState.audioIndex ?? null,
        preferredVoiceover: sessionState.voiceover ?? null,
        preferredStreamHash: sessionState.active?.infoHash ?? null,
      });
    },
    [
      currentUser,
      activeCatalogItem,
      isSeriesMedia,
      selectedEpisode,
      selectedSeason,
      sessionState.active?.infoHash,
      sessionState.audioIndex,
      sessionState.lang,
      sessionState.quality,
      sessionState.voiceover,
    ]
  );

  const handleSaveKodikProgress = useCallback(
    (curTime: number, dur: number, episodeOverride?: number) => {
      if (!currentUser || !activeCatalogItem || !activeKodikPlayback || curTime < 5) return;
      saveWatchProgress({
        item: activeCatalogItem,
        isSeries: isSeriesMedia,
        season: selectedSeason,
        episode: episodeOverride ?? selectedEpisode,
        currentTime: curTime,
        duration: dur,
        preferredLang: 'ru',
        preferredVoiceover: activeKodikPlayback.option.normalizedLabel,
      });
    },
    [
      activeCatalogItem,
      activeKodikPlayback,
      currentUser,
      isSeriesMedia,
      selectedEpisode,
      selectedSeason,
    ]
  );

  const handleExitVideo = useCallback(() => {
    session.reset();
    setActiveKodikPlayback(null);
    setCustomTitle(null);
    refreshStorageData();

    if (activeCatalogItem) {
      navigateTo('detail', { item: activeCatalogItem });
    } else {
      navigateTo('home');
    }
  }, [activeCatalogItem, navigateTo, refreshStorageData, session.reset]);

  useEffect(() => {
    const onOpenAdmin = () => {
      if (currentUser && isAdmin) {
        navigateTo('admin');
      }
    };
    const onOpenProfile = (e: Event) => {
      const target = (e as CustomEvent<string>).detail;
      if (target) {
        navigateTo('profile', { profileTargetId: target });
      }
    };
    window.addEventListener('vdp:open-admin', onOpenAdmin);
    window.addEventListener('vdp:open-profile', onOpenProfile);
    return () => {
      window.removeEventListener('vdp:open-admin', onOpenAdmin);
      window.removeEventListener('vdp:open-profile', onOpenProfile);
    };
  }, [navigateTo, currentUser, isAdmin]);

  useEffect(() => {
    if (screenMode === 'admin' && adminCheckDone && (!currentUser || !isAdmin)) {
      navigateTo('home', null, true);
    }
  }, [screenMode, adminCheckDone, currentUser, isAdmin, navigateTo]);

  const hiddenIdsSet = useMemo(
    () => new Set(globalConfig.hiddenTmdbIds || []),
    [globalConfig.hiddenTmdbIds]
  );

  const visibleCategories = useMemo(() => {
    if (hiddenIdsSet.size === 0) return categories;
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((it) => !hiddenIdsSet.has(Number(it.id))),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, hiddenIdsSet]);

  const visibleSectionItems = useMemo(
    () =>
      hiddenIdsSet.size === 0
        ? sectionItems
        : sectionItems.filter((it) => !hiddenIdsSet.has(Number(it.id))),
    [sectionItems, hiddenIdsSet]
  );

  const visibleSearchResults = useMemo(() => {
    if (searchResults === null || hiddenIdsSet.size === 0) return searchResults;
    return searchResults.filter((it) => !hiddenIdsSet.has(Number(it.id)));
  }, [searchResults, hiddenIdsSet]);

  useEffect(() => {
    if (typeof document === 'undefined' || screenMode === 'profile') return;
    if (screenMode === 'detail') {
      if (detailNotFound || activeDetailMeta?.notFound) {
        document.title = `${tr('Контент не найден', 'Content not found')} — VDP`;
        return;
      }
      const title = activeDetailMeta?.title || activeCatalogItem?.title || activeCatalogItem?.name;
      document.title = title && title !== 'Видео' ? `${title} — VDP` : 'VDP';
      return;
    }
    if (screenMode === 'player') {
      document.title = customTitle
        ? `${customTitle} — ${tr('Плеер VDP', 'VDP Player')}`
        : tr('Плеер — VDP', 'Player — VDP');
      return;
    }
    if (screenMode === 'settings') {
      document.title = `${tr('Настройки', 'Settings')} — VDP`;
      return;
    }
    if (screenMode === 'together') {
      document.title = `${tr('Смотреть вместе', 'Watch Together')} — VDP`;
      return;
    }
    if (screenMode === 'version') {
      document.title = `${tr('Версии и обновления', 'Changelog')} — VDP`;
      return;
    }
    if (screenMode === 'admin') {
      document.title = `${tr('Админ-панель', 'Admin Panel')} — VDP`;
      return;
    }
    if (screenMode === 'account') {
      document.title = `${tr('Вход и регистрация', 'Account')} — VDP`;
      return;
    }
    if (screenMode === 'not_found') {
      document.title = `${tr('Страница не найдена (404)', 'Page not found (404)')} — VDP`;
      return;
    }
    const categoryTitles: Record<string, string> = {
      movies: tr('Фильмы', 'Movies'),
      series: tr('Сериалы', 'TV Series'),
      cartoons: tr('Мультфильмы', 'Cartoons'),
      anime: tr('Аниме', 'Anime'),
      shows: tr('Шоу', 'TV Shows'),
      favorites: tr('Мои списки', 'My Lists'),
      history: tr('История просмотра', 'Watch History'),
    };
    const catLabel = categoryTitles[activeCategoryKey];
    document.title = catLabel ? `${catLabel} — VDP` : 'VDP';
  }, [
    screenMode,
    activeCategoryKey,
    activeCatalogItem,
    activeDetailMeta,
    detailNotFound,
    customTitle,
    tr,
  ]);

  const currentVersionKey = getVersionNotificationKey(currentVersionEntry);
  const showVersionBanner = Boolean(
    versionsHydrated &&
      currentVersionEntry &&
      currentVersionKey &&
      seenVersionKey !== currentVersionKey &&
      !banRecord &&
      screenMode !== 'player' &&
      screenMode !== 'admin' &&
      screenMode !== 'version'
  );

  const handleDismissVersionBanner = useCallback(() => {
    if (!currentVersionEntry) return;
    const key = markSiteVersionSeen(currentVersionEntry);
    if (key) setSeenVersionKey(key);
  }, [currentVersionEntry]);

  const handleOpenVersionChangelog = useCallback(() => {
    if (currentVersionEntry) {
      const key = markSiteVersionSeen(currentVersionEntry);
      if (key) setSeenVersionKey(key);
    }
    navigateTo('version');
  }, [currentVersionEntry, navigateTo]);

  const routeFallback = (
    <div className="vdp-catalog-state" style={{ marginTop: 120 }}>
      <div className="vdp-spinner" style={{ margin: '0 auto 16px' }} />
      {tr('Загрузка...', 'Loading...')}
    </div>
  );

  return (
    <TogetherRoomProvider
      user={currentUser}
      profileDisplayName={ownProfileMeta.displayName}
      profilePhotoURL={ownProfileMeta.photoURL}
      activeRoomCode={togetherRoomCode}
      isRoomScreenVisible={screenMode === 'together'}
      onEnterRoom={(code) => navigateTo('together', { roomCode: code })}
      onLeaveToLobby={() => navigateTo('together', { roomCode: null })}
      onBrowseCatalog={() => navigateTo('home')}
    >
      <div className={showVersionBanner ? 'vdp-app has-version-banner' : 'vdp-app'}>
      {globalConfig.maintenanceMode && globalConfig.maintenanceBanner && (
        <div className="vdp-maintenance-banner" role="status">
          <span>{globalConfig.maintenanceBanner}</span>
        </div>
      )}
      {showVersionBanner && currentVersionEntry && (
        <VersionUpdateBanner
          version={currentVersionEntry}
          onViewChangelog={handleOpenVersionChangelog}
          onDismiss={handleDismissVersionBanner}
        />
      )}
      {banRecord && screenMode !== 'admin' && (
        <div className="vdp-banned-overlay">
          <div className="vdp-banned-card">
            <h2>{tr('Аккаунт заблокирован', 'Account suspended')}</h2>
            <p>
              {banRecord.reason ||
                tr('Доступ ограничен администратором.', 'Access has been restricted by an administrator.')}
            </p>
            <button type="button" className="vdp-admin-btn danger" onClick={() => void handleSignOut()}>
              {tr('Выйти из аккаунта', 'Sign out')}
            </button>
          </div>
        </div>
      )}
      {screenMode === 'admin' && currentUser && isAdmin && (
        <React.Suspense fallback={routeFallback}>
          <AdminPanel
            user={currentUser}
            globalConfig={globalConfig}
            onBack={() => navigateTo('home')}
            onOpenProfile={(slugOrUid) => navigateTo('profile', { profileTargetId: slugOrUid })}
          />
        </React.Suspense>
      )}
      {(screenMode === 'home' ||
        screenMode === 'settings' ||
        (screenMode === 'together' && Boolean(currentUser))) && (
        <HomeScreen
          continueWatchingList={currentUser ? continueWatchingList : []}
          favoritesList={currentUser ? favoritesList : []}
          favoriteCategories={currentUser ? favoriteCategories : []}
          historyList={currentUser ? historyList : []}
          onDismissContinue={handleDismissContinue}
          onRemoveHistoryEntry={handleRemoveHistoryEntry}
          onClearHistory={handleClearHistory}
          onToggleFavorite={handleToggleFavorite}
          isItemFavorite={(it) => (currentUser ? isExplicitFavorite(it) : false)}
          authResolved={authResolved}
          onOpenDetail={(item) => {
            setDetailBackStack([]);
            handleOpenDetail(item);
          }}
          onResumeMedia={handleResumeMedia}
          categories={visibleCategories}
          activeCategoryKey={activeCategoryKey}
          setActiveCategoryKey={handleSelectCategory}
          isSettingsView={screenMode === 'settings'}
          isTogetherView={screenMode === 'together'}
          togetherContent={
            screenMode === 'together' && currentUser ? (
              <React.Suspense fallback={routeFallback}>
                <TogetherView
                  incomingInvites={incomingRoomInvites}
                  favoritesList={favoritesList}
                  userHistoryList={historyList}
                  onDismissInvite={(inviteId) => {
                    void dismissRoomInvite(inviteId);
                  }}
                />
              </React.Suspense>
            ) : null
          }
          settingsTab={settingsTab}
          onSelectSettingsTab={handleSelectSettingsTab}
          onOpenSettings={handleOpenSettings}
          onOpenOwnProfile={() => {
            if (currentUser) {
              navigateTo('profile', { profileTargetId: ownProfileSlug || currentUser.uid });
            } else {
              setAuthMode('login');
              navigateTo('account', { authMode: 'login' });
            }
          }}
          onOpenFriends={() => {
            if (currentUser) {
              navigateTo('profile', {
                profileTargetId: ownProfileSlug || currentUser.uid,
                profileTab: 'friends',
              });
            } else {
              setAuthMode('login');
              navigateTo('account', { authMode: 'login' });
            }
          }}
          onOpenTogether={() => {
            if (currentUser) {
              navigateTo('together', { roomCode: togetherRoomCode || null });
            } else {
              try {
                window.sessionStorage.setItem(PENDING_ROOM_SESSION_KEY, '__LOBBY__');
              } catch {}
              setAuthMode('login');
              navigateTo('account', { authMode: 'login' });
            }
          }}
          onUserUpdated={(newUsernameOrUid) => {
            setUserProfileVersion((v) => v + 1);
            if (newUsernameOrUid) {
              setOwnProfileSlug(newUsernameOrUid);
            }
          }}
          onAccountDeleted={() => {
            navigateTo('home', { categoryKey: 'promo' }, true);
          }}
          catalogLoading={catalogLoading}
          catalogError={catalogError}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          searchResults={visibleSearchResults}
          searchLoading={searchLoading}
          searchPage={searchPage}
          searchTotalPages={searchTotalPages}
          searchCorrectedQuery={searchCorrectedQuery}
          onSearchPageChange={setSearchPage}
          sectionItems={visibleSectionItems}
          sectionLoading={sectionLoading}
          sectionLoadingMore={sectionLoadingMore}
          sectionHasMore={sectionHasMore}
          onLoadMoreSection={handleLoadMoreSection}
          isFilterSearchOpen={isFilterSearchOpen}
          setIsFilterSearchOpen={setIsFilterSearchOpen}
          searchFilters={searchFilters}
          setSearchFilters={setSearchFilters}
          hasSearchOrigin={Boolean(searchOriginItem)}
          onReturnToOrigin={() => {
            if (!searchOriginItem) return;
            const origin = searchOriginItem;
            setSearchOriginItem(null);
            setIsFilterSearchOpen(false);
            setSearchQuery('');
            setSearchFilters(DEFAULT_SEARCH_FILTERS);
            handleOpenDetail(origin);
          }}
          onClearSearchOrigin={() => setSearchOriginItem(null)}
          onOpenAuthPage={(mode) => {
            if (currentUser) {
              navigateTo('profile', { profileTargetId: ownProfileSlug || currentUser.uid });
              return;
            }
            setAuthMode(mode);
            navigateTo('account', { authMode: mode });
          }}
          onOpenBugReport={() => setIsBugReportOpen(true)}
          onOpenLegal={() => setIsLegalOpen(true)}
          currentVersion={currentVersionTag}
          onNavigateVersion={() => {
            navigateTo('version');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          user={currentUser}
          onSignOut={handleSignOut}
          globalConfig={globalConfig}
        />
      )}

      {(screenMode === 'profile' || (screenMode === 'account' && currentUser)) && (
        <React.Suspense fallback={routeFallback}>
          <ProfileScreen
            targetUserId={profileTargetId || ownProfileSlug || currentUser?.uid || ''}
            activeTab={profileTab}
            onSelectTab={(tab) => {
              navigateTo('profile', {
                profileTargetId: profileTargetId || ownProfileSlug || currentUser?.uid || '',
                profileTab: tab,
              });
            }}
            currentUser={currentUser}
            historyList={historyList}
            favoritesList={favoritesList}
            favoriteCategories={favoriteCategories}
            onBack={() => navigateTo('home', { categoryKey: 'promo' })}
            onOpenDetail={(item) => handleOpenDetail(item)}
            onRemoveHistoryEntry={(mediaKey) => {
              removeWatchHistoryEntry(mediaKey);
              refreshStorageData();
            }}
            onClearHistory={() => {
              clearWatchHistory();
              refreshStorageData();
            }}
            onSignOut={handleSignOut}
            onUserUpdated={(newUsernameOrUid) => {
              setUserProfileVersion((v) => v + 1);
              if (newUsernameOrUid) {
                setOwnProfileSlug(newUsernameOrUid);
                navigateTo('profile', { profileTargetId: newUsernameOrUid }, true);
              }
            }}
            onOpenAuth={() => {
              if (currentUser || auth.currentUser) {
                const u = currentUser || auth.currentUser;
                navigateTo('profile', { profileTargetId: ownProfileSlug || u?.uid });
                return;
              }
              setAuthMode('login');
              navigateTo('account', { authMode: 'login' });
            }}
            onOpenProfile={(userId) => {
              navigateTo('profile', { profileTargetId: userId });
            }}
            onOpenProfileSettings={() => {
              handleOpenSettings('profile');
            }}
            onSearchFromProfile={(q) => {
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery(q);
              navigateTo('home');
            }}
            onOpenFilterSearch={() => {
              setSearchOriginItem(null);
              setSearchQuery('');
              setIsFilterSearchOpen(true);
              navigateTo('home');
            }}
            onOpenBugReport={() => setIsBugReportOpen(true)}
            onOpenLegal={() => setIsLegalOpen(true)}
            currentVersion={currentVersionTag}
            onNavigateVersion={() => {
              navigateTo('version');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            jutsuNav={{
              onGoHome: () => {
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                setSearchFilters(DEFAULT_SEARCH_FILTERS);
                navigateTo('home', { categoryKey: 'promo' });
              },
              onNavigateCategory: (key) => {
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                navigateTo('home', { categoryKey: key });
              },
              onOpenSettings: () => handleOpenSettings('main'),
            }}
          />
        </React.Suspense>
      )}

      {screenMode === 'account' && !currentUser && (
        <React.Suspense fallback={routeFallback}>
          <AuthScreen
            initialMode={authMode}
            onBack={() => navigateTo('home')}
            onAuthSuccess={() => navigateTo('home')}
            onOpenBugReport={() => setIsBugReportOpen(true)}
            onOpenLegal={() => setIsLegalOpen(true)}
            currentVersion={currentVersionTag}
            onNavigateVersion={() => {
              navigateTo('version');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            jutsuNav={{
              onGoHome: () => navigateTo('home', { categoryKey: 'promo' }),
              onNavigateCategory: (key) => navigateTo('home', { categoryKey: key }),
              onOpenSettings: () => handleOpenSettings('main'),
            }}
          />
        </React.Suspense>
      )}

      {screenMode === 'detail' && activeCatalogItem && (
        <React.Suspense fallback={routeFallback}>
          <DetailScreen
            item={activeCatalogItem}
            meta={activeDetailMeta}
            loading={detailLoading}
            notFound={detailNotFound}
            episodes={activeDetailEpisodes}
            detailSeason={detailSeason}
            onSelectSeason={handleSelectDetailSeason}
            onBack={() => {
              setPendingPlayRequest(null);
              if (detailBackStack.length > 0) {
                const prevItem = detailBackStack[detailBackStack.length - 1];
                setDetailBackStack((prev) => prev.slice(0, -1));
                handleOpenDetail(prevItem);
              } else {
                navigateTo('home');
              }
            }}
            onPlay={(
              item,
              season = 1,
              episode = 1,
              startSec = 0,
              preferredLang,
              preferredQuality,
              preferredAudioIdx,
              preferredVoiceover,
              preferredStreamHash
            ) => {
              if (preferredLang) {
                handlePlayMedia(
                  item,
                  season,
                  episode,
                  startSec,
                  preferredLang,
                  preferredQuality,
                  preferredAudioIdx,
                  undefined,
                  undefined,
                  preferredVoiceover,
                  preferredStreamHash
                );
              } else {
                setPendingPlayRequest({ item, season, episode, startSec });
              }
            }}
            onToggleFavorite={(e, item) => {
              e.stopPropagation();
              if (!currentUser) {
                setAuthMode('login');
                navigateTo('account', { authMode: 'login' });
                return;
              }
              setPendingFavoriteItem(item);
            }}
            isItemFavorite={(it) => (currentUser ? isExplicitFavorite(it) : false)}
            savedProgress={currentUser ? getWatchEntry(activeCatalogItem) : null}
            onOpenSimilar={(sim) => {
              setPendingPlayRequest(null);
              setDetailBackStack((prev) => [...prev, activeCatalogItem]);
              handleOpenDetail(sim);
            }}
            onSelectGenreTag={(genreName) => {
              const genreId = findTmdbGenreIdByName(genreName);
              setSearchOriginItem(activeCatalogItem);
              setPendingPlayRequest(null);
              if (genreId !== null) {
                setSearchQuery('');
                setIsFilterSearchOpen(true);
                setSearchFilters({
                  ...DEFAULT_SEARCH_FILTERS,
                  genres: [genreId],
                });
              } else {
                setIsFilterSearchOpen(false);
                setSearchFilters(DEFAULT_SEARCH_FILTERS);
                setSearchQuery(genreName);
              }
              navigateTo('home');
            }}
            onSelectYearTag={(selectedYear) => {
              setSearchOriginItem(activeCatalogItem);
              setPendingPlayRequest(null);
              setSearchQuery('');
              setIsFilterSearchOpen(true);
              setSearchFilters({
                ...DEFAULT_SEARCH_FILTERS,
                yearFrom: selectedYear,
                yearTo: selectedYear,
              });
              navigateTo('home');
            }}
            onSearchFromDetail={(q) => {
              setPendingPlayRequest(null);
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery(q);
              navigateTo('home');
            }}
            onOpenFilterSearch={() => {
              setPendingPlayRequest(null);
              setSearchOriginItem(null);
              setSearchQuery('');
              setIsFilterSearchOpen(true);
              navigateTo('home');
            }}
            onGoHome={() => {
              setPendingPlayRequest(null);
              setDetailBackStack([]);
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery('');
              setSearchFilters(DEFAULT_SEARCH_FILTERS);
              navigateTo('home', { categoryKey: 'promo' });
            }}
            onOpenAuthPage={(mode) => {
              setPendingPlayRequest(null);
              if (currentUser) {
                navigateTo('profile', { profileTargetId: ownProfileSlug || currentUser.uid });
                return;
              }
              setAuthMode(mode);
              navigateTo('account', { authMode: mode });
            }}
            user={currentUser}
            onSignOut={handleSignOut}
            onOpenBugReport={() => setIsBugReportOpen(true)}
            onOpenLegal={() => setIsLegalOpen(true)}
            currentVersion={currentVersionTag}
            onNavigateVersion={() => {
              setPendingPlayRequest(null);
              navigateTo('version');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            jutsuNav={{
              onGoHome: () => {
                setPendingPlayRequest(null);
                setDetailBackStack([]);
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                setSearchFilters(DEFAULT_SEARCH_FILTERS);
                navigateTo('home', { categoryKey: 'promo' });
              },
              onNavigateCategory: (key) => {
                setPendingPlayRequest(null);
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                navigateTo('home', { categoryKey: key });
              },
              onOpenSettings: () => {
                setPendingPlayRequest(null);
                handleOpenSettings('main');
              },
            }}
          />

          {pendingPlayRequest && (
            <PrePlayAudioModal
              item={pendingPlayRequest.item}
              meta={activeDetailMeta}
              season={pendingPlayRequest.season}
              episode={pendingPlayRequest.episode}
              savedPreferredLang={
                (currentUser && getWatchEntry(pendingPlayRequest.item)?.preferredLang) ||
                getDefaultAudioLang()
              }
              savedPreferredAudioIndex={
                currentUser ? getWatchEntry(pendingPlayRequest.item)?.preferredAudioIndex : undefined
              }
              savedPreferredVoiceover={
                currentUser ? getWatchEntry(pendingPlayRequest.item)?.preferredVoiceover : undefined
              }
              onClose={() => setPendingPlayRequest(null)}
              onConfirm={(selection: PrePlaySelection) => {
                const req = pendingPlayRequest;
                setPendingPlayRequest(null);
                if (selection.kodikOption) {
                  handlePlayKodik(
                    req.item,
                    selection.kodikOption,
                    req.season,
                    req.episode,
                    req.startSec
                  );
                  return;
                }
                if (!selection.stream) return;
                handlePlayMedia(
                  req.item,
                  req.season,
                  req.episode,
                  req.startSec,
                  selection.lang,
                  selection.stream.quality,
                  selection.audioIndex,
                  selection.stream,
                  selection.voiceoverStreams,
                  selection.voiceover,
                  selection.stream.infoHash
                );
              }}
            />
          )}
        </React.Suspense>
      )}

      {screenMode === 'not_found' && (
        <main className="vdp-wip-page">
          <div className="vdp-wip-card" style={{ maxWidth: 480, margin: '80px auto', textAlign: 'center' }}>
            <h1 className="vdp-wip-title">404 — {tr('Страница не найдена', 'Page not found')}</h1>
            <p className="vdp-wip-desc" style={{ marginBottom: 20 }}>
              {tr(
                'Запрошенная страница не существует или была перемещена.',
                'The requested page does not exist or has been moved.'
              )}
            </p>
            <button
              type="button"
              className="vdp-btn-primary"
              style={{ margin: '0 auto' }}
              onClick={() => navigateTo('home', { categoryKey: 'promo' })}
            >
              <span>{tr('На главную', 'Go to Home')}</span>
            </button>
          </div>
        </main>
      )}

      {screenMode === 'version' && (
        <React.Suspense fallback={routeFallback}>
          <VersionScreen
            onBack={() => navigateTo('home', { categoryKey: 'promo' })}
            onGoHome={() => {
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery('');
              setSearchFilters(DEFAULT_SEARCH_FILTERS);
              navigateTo('home', { categoryKey: 'promo' });
            }}
            onSearch={(q) => {
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery(q);
              navigateTo('home');
            }}
            onOpenFilterSearch={() => {
              setSearchOriginItem(null);
              setSearchQuery('');
              setIsFilterSearchOpen(true);
              navigateTo('home');
            }}
            onOpenAuthPage={(mode) => {
              if (currentUser) {
                navigateTo('profile', { profileTargetId: ownProfileSlug || currentUser.uid });
                return;
              }
              setAuthMode(mode);
              navigateTo('account', { authMode: mode });
            }}
            onOpenAdmin={() => navigateTo('admin')}
            onOpenBugReport={() => setIsBugReportOpen(true)}
            onOpenLegal={() => setIsLegalOpen(true)}
            jutsuNav={{
              onGoHome: () => {
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                setSearchFilters(DEFAULT_SEARCH_FILTERS);
                navigateTo('home', { categoryKey: 'promo' });
              },
              onNavigateCategory: (key) => {
                setSearchOriginItem(null);
                setIsFilterSearchOpen(false);
                setSearchQuery('');
                navigateTo('home', { categoryKey: key });
              },
              onOpenSettings: () => handleOpenSettings('main'),
            }}
            user={currentUser}
            onSignOut={handleSignOut}
          />
        </React.Suspense>
      )}

      {screenMode === 'player' && (
        <React.Suspense fallback={routeFallback}>
          {activeKodikPlayback ? (
            <KodikPlayer
              option={activeKodikPlayback.option}
              startSec={activeKodikPlayback.startSec}
              title={customTitle}
              isSeries={isSeriesMedia}
              season={selectedSeason}
              episode={selectedEpisode}
              onExit={handleExitVideo}
              onSaveProgress={handleSaveKodikProgress}
            />
          ) : (
            <Player
              session={session}
              media={{
                title: customTitle,
                meta: activeDetailMeta,
                tmdbId: activeCatalogItem?.id ?? null,
                imdbId: activeDetailMeta?.imdbId ?? activeImdbId,
                isAnime: checkIsAnime(activeDetailMeta, activeCatalogItem),
                isSeries: isSeriesMedia,
              }}
              episodes={{
                seasons: seriesSeasons,
                season: selectedSeason,
                episode: selectedEpisode,
                onSwitchSeason: handleSwitchSeason,
                onSwitchEpisode: handleSwitchEpisode,
              }}
              onExit={handleExitVideo}
              onSaveProgress={handleSaveProgress}
            />
          )}
        </React.Suspense>
      )}
      {pendingFavoriteItem && (
        <React.Suspense fallback={null}>
          <FavoriteCategoryModal
            item={pendingFavoriteItem}
            onClose={() => setPendingFavoriteItem(null)}
            onChanged={refreshStorageData}
          />
        </React.Suspense>
      )}
      {isLegalOpen && (
        <React.Suspense fallback={null}>
          <LegalModal isOpen={isLegalOpen} onClose={() => setIsLegalOpen(false)} />
        </React.Suspense>
      )}
      {isBugReportOpen && (
        <React.Suspense fallback={null}>
          <BugReportModal
            isOpen={isBugReportOpen}
            onClose={() => setIsBugReportOpen(false)}
            user={currentUser}
          />
        </React.Suspense>
      )}
      {currentUser && (
        <RoomFloatingDock
          hidden={screenMode === 'together' || screenMode === 'player' || screenMode === 'account'}
        />
      )}
      {testDesign &&
        (screenMode === 'profile' ||
          screenMode === 'version' ||
          screenMode === 'not_found' ||
          (screenMode === 'account' && Boolean(currentUser))) && (
          <MobileBottomNav
            activeRoute={
              screenMode === 'version'
                ? 'version'
                : screenMode === 'not_found'
                  ? 'not_found'
                  : 'profile'
            }
            onGoHome={() => {
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery('');
              setSearchFilters(DEFAULT_SEARCH_FILTERS);
              navigateTo('home', { categoryKey: 'promo' });
            }}
            onNavigateCategory={(key) => {
              setSearchOriginItem(null);
              setIsFilterSearchOpen(false);
              setSearchQuery('');
              navigateTo('home', { categoryKey: key });
            }}
            onOpenTogether={() => {
              if (currentUser) {
                navigateTo('together', { roomCode: togetherRoomCode || null });
              } else {
                setAuthMode('login');
                navigateTo('account', { authMode: 'login' });
              }
            }}
            onOpenSettings={() => handleOpenSettings('main')}
            onOpenBugReport={() => setIsBugReportOpen(true)}
          />
        )}
      {currentUser && (
        <RoomInviteToast
          invites={incomingRoomInvites.filter(
            (inv) => !(screenMode === 'together' && togetherRoomCode === inv.roomCode)
          )}
          onAccept={(inv) => {
            void dismissRoomInvite(inv.id);
            navigateTo('together', { roomCode: inv.roomCode });
          }}
          onDismiss={(inviteId) => {
            void dismissRoomInvite(inviteId);
          }}
        />
      )}
      <NewYearOverlay hidden={screenMode === 'player'} />
    </div>
    </TogetherRoomProvider>
  );
}
