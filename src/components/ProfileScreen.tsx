import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  IconBan,
  IconBolt,
  IconBookmark,
  IconBooks,
  IconCheck,
  IconClock,
  IconCompass,
  IconCrown,
  IconDiamond,
  IconFlame,
  IconFolderHeart,
  IconHeart,
  IconMoonStars,
  IconMovie,
  IconPalette,
  IconPlayerPlay,
  IconPlus,
  IconQuestionMark,
  IconRocket,
  IconSearch,
  IconShare,
  IconSparkles,
  IconStar,
  IconStarFilled,
  IconSun,
  IconTool,
  IconTrophy,
  IconUser,
  IconUserCheck,
  IconUserMinus,
  IconUserPlus,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { TopHeader } from './TopHeader';
import { SiteFooter, type SiteFooterJutsuNav } from './SiteFooter';
import {
  checkIsCurrentUserAdmin,
  getAdminPrivacyBypass,
  subscribeAdminPrivacyBypass,
} from '../utils/appConfig';
import {
  buildOptimizedImgUrl,
  formatTime,
  handleImageError,
  handleImageLoad,
} from '../utils/helpers';
import { CubCatalogItem } from '../utils/torrentResolver';
import { fetchCatalogItemByMediaKey } from '../utils/catalogApi';
import {
  FavoriteCategory,
  WatchProgressEntry,
  cacheUserRatedItem,
  getMediaKey,
  getMenuLayout,
  getPotatoMode,
  getUserRatedItemsSnapshot,
  getUserRatingsSnapshot,
  setUserRating,
  subscribeStorageChange,
} from '../utils/storage';
import {
  CREATOR_UID,
  DEFAULT_PRIVACY_SETTINGS,
  ProfileBestWorkData,
  ProfileHomeBlock,
  PublicUserProfile,
  buildPublicProfileStats,
  getProfileBadges,
  markVisitedCreatorAchievement,
  publishOwnProfileSnapshot,
  resolveProfileMediaUrl,
  resolveUserProfileBySlugOrUid,
  searchPublicProfiles,
  subscribeUserProfile,
} from '../utils/profileSync';
import { DEMO_QWERTY_UID } from '../utils/demoProfile';
import {
  FriendRecord,
  FriendRequestRecord,
  acceptFriendRequest,
  buildFriendsWeeklyFeed,
  deleteFriendRequest,
  fetchFriendRequests,
  fetchUserFriends,
  removeFriend,
  sendFriendRequest,
} from '../utils/friendsSync';
import { FriendAvatar, FriendsFeedCard, getFeedItemDisplayTitle } from './FriendsFeedCard';
import { ProfileBlocksGrid } from './ProfileBlocksGrid';
import { buildSafeBannerStyle } from '../utils/urlSafety';
import { useTestDesign } from '../utils/testDesign';
import { type SiteLanguage, getDateLocale, getSiteLanguage, tr as trStatic, useI18n } from '../utils/i18n';
import {
  resolveLocalizedItemPoster,
  resolveLocalizedItemTitle,
  useLocalizedTitlesPrefetch,
} from '../utils/localizedTitles';

export type ProfileTab = 'profile' | 'history' | 'ratings' | 'achievements' | 'friends';
type HistoryTypeFilter = 'all' | 'movie' | 'tv';
type RatingFilter = 'all' | 'high' | 'mid' | 'low';
type RatingSort = 'rating-desc' | 'rating-asc' | 'title';

export interface ProfileScreenProps {
  targetUserId: string;
  activeTab?: ProfileTab;
  onSelectTab?: (tab: ProfileTab) => void;
  currentUser: User | null;
  historyList: WatchProgressEntry[];
  favoritesList: CubCatalogItem[];
  favoriteCategories: FavoriteCategory[];
  onBack: () => void;
  onOpenDetail: (item: CubCatalogItem) => void;
  onRemoveHistoryEntry: (mediaKey: string) => void;
  onClearHistory: () => void;
  onSignOut: () => Promise<void> | void;
  onUserUpdated: (newUsernameOrUid?: string) => void;
  onOpenAuth: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenProfileSettings?: () => void;
  onSearchFromProfile?: (q: string) => void;
  onOpenFilterSearch?: () => void;
  onOpenBugReport?: () => void;
  onOpenLegal?: () => void;
  currentVersion?: string | null;
  onNavigateVersion?: () => void;
  jutsuNav?: SiteFooterJutsuNav;
}

const DEFAULT_BANNER_CSS = 'linear-gradient(135deg, #423107 0%, #16161a 100%)';

const WEEKDAY_LABELS_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAY_LABELS_UK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const WEEKDAY_LABELS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_LABELS_PL = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'];

function getWeekdayLabels(lang?: SiteLanguage): string[] {
  if (lang === 'en') return WEEKDAY_LABELS_EN;
  if (lang === 'pl') return WEEKDAY_LABELS_PL;
  if (lang === 'uk') return WEEKDAY_LABELS_UK;
  return WEEKDAY_LABELS_RU;
}

function formatNumberSpaced(n: number): string {
  return Math.max(0, Math.round(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatMinutesAsHoursMins(minutes: number, lang?: SiteLanguage): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0) return trStatic(`${h} ч ${m} мин`, `${h}h ${m}m`, lang);
  return trStatic(`${m} мин`, `${m}m`, lang);
}

function formatDateGroupLabel(ts: number, lang?: SiteLanguage): string {
  if (!ts) return trStatic('РАНЕЕ', 'EARLIER', lang);
  const d = new Date(ts);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;
  if (ts >= todayStart) return trStatic('СЕГОДНЯ', 'TODAY', lang);
  if (ts >= yesterdayStart) return trStatic('ВЧЕРА', 'YESTERDAY', lang);
  return d
    .toLocaleDateString(getDateLocale(lang), { day: 'numeric', month: 'long' })
    .toUpperCase();
}

function formatAchDate(ts?: number, lang?: SiteLanguage): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(getDateLocale(lang), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatLastSeen(ts?: number, isOnlineOwner?: boolean, lang?: SiteLanguage): string {
  if (isOnlineOwner) return trStatic('в сети', 'online', lang);
  if (!ts) return trStatic('недавно', 'recently', lang);
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 5) return trStatic('только что', 'just now', lang);
  if (mins < 60) return trStatic(`был(а) ${mins} мин назад`, `last seen ${mins}m ago`, lang);
  const hours = Math.floor(mins / 60);
  if (hours < 24) return trStatic(`был(а) ${hours} ч назад`, `last seen ${hours}h ago`, lang);
  const days = Math.floor(hours / 24);
  return trStatic(`был(а) ${days} дн. назад`, `last seen ${days}d ago`, lang);
}

function getItemDisplayTitle(item: CubCatalogItem, lang?: SiteLanguage): string {
  return resolveLocalizedItemTitle(item, lang ?? getSiteLanguage(), `ID ${item.id}`);
}

function getPluralDays(n: number, lang?: SiteLanguage): string {
  if (lang === 'en') {
    return Math.abs(n) === 1 ? 'day' : 'days';
  }
  if (lang === 'pl') {
    return Math.abs(n) === 1 ? 'dzień' : 'dni';
  }
  const abs = Math.abs(n) % 100;
  const n1 = abs % 10;
  if (lang === 'uk') {
    if (abs > 10 && abs < 20) return 'днів';
    if (n1 > 1 && n1 < 5) return 'дні';
    if (n1 === 1) return 'день';
    return 'днів';
  }
  if (abs > 10 && abs < 20) return 'дней';
  if (n1 > 1 && n1 < 5) return 'дня';
  if (n1 === 1) return 'день';
  return 'дней';
}

function formatFriendOfflineAgo(ts?: number, lang?: SiteLanguage): string {
  if (!ts) return trStatic('не в сети', 'offline', lang);
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return trStatic('только что', 'just now', lang);
  if (mins < 60) return trStatic(`${mins} мин назад`, `${mins}m ago`, lang);
  const hours = Math.floor(mins / 60);
  if (hours < 24) return trStatic(`${hours} ч назад`, `${hours}h ago`, lang);
  const days = Math.floor(hours / 24);
  if (days === 1) return trStatic('1 день назад', '1 day ago', lang);
  if (days >= 2 && days <= 4) return trStatic(`${days} дня назад`, `${days} days ago`, lang);
  return trStatic(`${days} дн. назад`, `${days}d ago`, lang);
}

function getAchievementTheme(
  id: string,
  kind: string,
  unlocked: boolean,
  streakTier?: number
): string {
  if (!unlocked) return 'locked';
  if (kind === 'beta') return 'beta';
  if (kind === 'creator') return 'creator';
  if (kind.startsWith('streak-')) return kind;
  switch (id) {
    case 'streak':
      return `streak-${streakTier && streakTier >= 1 && streakTier <= 5 ? streakTier : 1}`;
    case 'firstStep':
      return 'emerald';
    case 'marathon':
      return 'amber';
    case 'critic10':
      return 'critic';
    case 'cinephile50':
      return 'indigo';
    case 'masterpiece':
      return 'rose';
    case 'curator':
      return 'teal';
    case 'collector200':
      return 'collector';
    case 'someday30':
      return 'slate';
    case 'firstFriend':
      return 'pink';
    case 'social5':
      return 'violet';
    case 'nightOwl':
      return 'midnight';
    case 'earlyBird':
      return 'sunrise';
    case 'heavyTaste':
      return 'crimson';
    case 'ownStyle':
      return 'cyan';
    case 'visitedCreator':
      return 'gold';
    default:
      return 'creator';
  }
}

function renderAchievementIcon(
  id: string,
  kind: string,
  unlocked: boolean,
  size: number,
  streakTier?: number
) {
  if (!unlocked) return <IconQuestionMark size={size} stroke={2.2} />;
  if (kind === 'beta') return <IconTool size={size} stroke={2.1} />;
  if (kind === 'creator') return <IconCrown size={size} stroke={2.2} />;
  const resolvedTier = kind.startsWith('streak-')
    ? Number(kind.split('-')[1] || 1)
    : streakTier || 1;
  if (id === 'streak' || kind.startsWith('streak-')) {
    switch (resolvedTier) {
      case 5:
        return <IconTrophy size={size} stroke={2.1} />;
      case 4:
        return <IconDiamond size={size} stroke={2.1} />;
      case 3:
        return <IconRocket size={size} stroke={2.1} />;
      case 2:
        return <IconBolt size={size} stroke={2.1} />;
      default:
        return <IconFlame size={size} stroke={2.1} />;
    }
  }
  switch (id) {
    case 'firstStep':
      return <IconPlayerPlay size={size} stroke={2.1} />;
    case 'marathon':
      return <IconClock size={size} stroke={2.1} />;
    case 'critic10':
      return <IconStar size={size} stroke={2.1} />;
    case 'cinephile50':
      return <IconMovie size={size} stroke={2.1} />;
    case 'masterpiece':
      return <IconSparkles size={size} stroke={2.1} />;
    case 'curator':
      return <IconFolderHeart size={size} stroke={2.1} />;
    case 'collector200':
      return <IconBooks size={size} stroke={2.1} />;
    case 'someday30':
      return <IconBookmark size={size} stroke={2.1} />;
    case 'firstFriend':
      return <IconHeart size={size} stroke={2.1} />;
    case 'social5':
      return <IconUsers size={size} stroke={2.1} />;
    case 'nightOwl':
      return <IconMoonStars size={size} stroke={2.1} />;
    case 'earlyBird':
      return <IconSun size={size} stroke={2.1} />;
    case 'heavyTaste':
      return <IconBan size={size} stroke={2.1} />;
    case 'ownStyle':
      return <IconPalette size={size} stroke={2.1} />;
    case 'visitedCreator':
      return <IconCompass size={size} stroke={2.1} />;
    default:
      return <IconCrown size={size} stroke={2.2} />;
  }
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  targetUserId,
  activeTab: activeTabProp,
  onSelectTab,
  currentUser,
  historyList,
  favoritesList,
  favoriteCategories,
  onBack,
  onOpenDetail,
  onRemoveHistoryEntry,
  onClearHistory,
  onSignOut,
  onOpenAuth,
  onOpenProfile,
  onOpenProfileSettings,
  onSearchFromProfile,
  onOpenFilterSearch,
  onOpenBugReport,
  onOpenLegal,
  currentVersion,
  onNavigateVersion,
  jutsuNav,
}) => {
  const { lang, tr } = useI18n();
  const [internalTab, setInternalTab] = useState<ProfileTab>(activeTabProp || 'profile');
  const activeTab = activeTabProp ?? internalTab;
  const setActiveTab = useCallback(
    (tab: ProfileTab) => {
      setInternalTab(tab);
      onSelectTab?.(tab);
    },
    [onSelectTab]
  );
  const [loadedProfile, setLoadedProfile] = useState<PublicUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(true);
  const [profileNotFound, setProfileNotFound] = useState<boolean>(false);
  const [shareCopied, setShareCopied] = useState<boolean>(false);

  const [ratingsMap, setRatingsMap] = useState<Record<string, number>>(() =>
    getUserRatingsSnapshot()
  );
  const [ratedItemsMeta, setRatedItemsMeta] = useState<Record<string, CubCatalogItem>>(() =>
    getUserRatedItemsSnapshot()
  );
  const [hydratedRatedItems, setHydratedRatedItems] = useState<Record<string, CubCatalogItem>>({});

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState('');
  const [resolvedBannerUrl, setResolvedBannerUrl] = useState('');
  const [isAdminViewer, setIsAdminViewer] = useState(false);
  const [privacyBypass, setPrivacyBypass] = useState(() => getAdminPrivacyBypass());
  const [demoTestPanelOpen, setDemoTestPanelOpen] = useState(true);
  const [demoStreakDaysOverride, setDemoStreakDaysOverride] = useState<number | null>(null);
  const [demoAchOverrides, setDemoAchOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) {
      setIsAdminViewer(false);
      return;
    }
    void checkIsCurrentUserAdmin(currentUser).then((ok) => {
      if (!cancelled) setIsAdminViewer(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  useEffect(() => {
    return subscribeAdminPrivacyBypass((enabled) => {
      setPrivacyBypass(enabled);
    });
  }, []);

  // History & Ratings filters
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<HistoryTypeFilter>('all');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('all');
  const [ratingSort, setRatingSort] = useState<RatingSort>('rating-desc');
  const [hoverRatingTarget, setHoverRatingTarget] = useState<{
    mediaKey: string;
    score: number;
  } | null>(null);

  // Friends states
  const testDesign = useTestDesign();
  const [friendsList, setFriendsList] = useState<FriendRecord[]>([]);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestRecord[]>([]);
  const [friendQuery, setFriendQuery] = useState('');
  const [friendActionLoading, setFriendActionLoading] = useState(false);
  const [confirmRemoveFriendModal, setConfirmRemoveFriendModal] = useState(false);
  const [friendsSubTab, setFriendsSubTab] = useState<'all' | 'online' | 'incoming' | 'outgoing'>('all');
  const [friendsSearch, setFriendsSearch] = useState('');
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [friendSearchResults, setFriendSearchResults] = useState<PublicUserProfile[]>([]);
  const [friendSearchLoading, setFriendSearchLoading] = useState(false);
  const [friendToRemove, setFriendToRemove] = useState<{ uid: string; name: string } | null>(null);
  const [liveNowTick, setLiveNowTick] = useState<number>(() => Date.now());
  const [friendMessage, setFriendMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const potatoMode = getPotatoMode();
  const menuLayout = getMenuLayout();
  const PROFILE_REFRESH_INTERVAL_MS = 2 * 60 * 1000;
  const lastProfileRefreshAtRef = useRef<number>(0);
  const lastFriendsRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    return subscribeStorageChange((domain) => {
      if (domain === 'ratings') {
        setRatingsMap(getUserRatingsSnapshot());
        setRatedItemsMeta(getUserRatedItemsSnapshot());
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    const buildLocalFallbackProfile = (u: User): PublicUserProfile => {
      const creationMs = u.metadata?.creationTime ? Date.parse(u.metadata.creationTime) : NaN;
      return {
        uid: u.uid,
        username: null,
        displayName: u.displayName || u.email || trStatic('Пользователь', 'User'),
        photoURL: u.photoURL || '',
        bannerURL: '',
        bio: '',
        createdAt: Number.isFinite(creationMs) && creationMs > 0 ? creationMs : Date.now(),
        updatedAt: Date.now(),
        stats: buildPublicProfileStats(
          historyList,
          favoritesList,
          favoriteCategories,
          getUserRatingsSnapshot()
        ),
        recentHistory: [],
        recentRatings: [],
        privacy: DEFAULT_PRIVACY_SETTINGS,
      };
    };

    async function load() {
      setProfileLoading(true);
      setProfileNotFound(false);
      try {
        const found = await resolveUserProfileBySlugOrUid(targetUserId);
        if (cancelled) return;
        lastProfileRefreshAtRef.current = Date.now();
        if (found) {
          setLoadedProfile(found);
          setProfileNotFound(false);
        } else if (currentUser && targetUserId === currentUser.uid) {
          try {
            await publishOwnProfileSnapshot(
              currentUser,
              historyList,
              favoritesList,
              favoriteCategories,
              getUserRatingsSnapshot()
            );
            const created = await resolveUserProfileBySlugOrUid(currentUser.uid);
            if (!cancelled) {
              setLoadedProfile(created || buildLocalFallbackProfile(currentUser));
              setProfileNotFound(false);
            }
          } catch {
            if (!cancelled) {
              setLoadedProfile(buildLocalFallbackProfile(currentUser));
              setProfileNotFound(false);
            }
          }
        } else {
          setLoadedProfile(null);
          setProfileNotFound(true);
        }
      } catch {
        if (!cancelled) {
          if (currentUser && targetUserId === currentUser.uid) {
            setLoadedProfile(buildLocalFallbackProfile(currentUser));
            setProfileNotFound(false);
          } else {
            setLoadedProfile(null);
            setProfileNotFound(true);
          }
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetUserId, currentUser?.uid]);

  const isOwner = Boolean(
    currentUser &&
      ((loadedProfile && loadedProfile.uid === currentUser.uid) ||
        targetUserId === currentUser.uid)
  );

  // Unlock "В гостях у создателя" when an authenticated user visits @thehati
  useEffect(() => {
    if (!currentUser || !loadedProfile) return;
    const isCreatorPage =
      loadedProfile.uid === CREATOR_UID ||
      (loadedProfile.username && loadedProfile.username.trim().toLowerCase() === 'thehati');
    if (!isCreatorPage) return;
    markVisitedCreatorAchievement();
    void publishOwnProfileSnapshot(
      currentUser,
      historyList,
      favoritesList,
      favoriteCategories,
      getUserRatingsSnapshot()
    ).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid, loadedProfile?.uid, loadedProfile?.username]);

  const loadFriendsData = useCallback(async (profileUid: string, viewerUid?: string | null) => {
    try {
      const [friends, reqs] = await Promise.all([
        fetchUserFriends(profileUid),
        viewerUid
          ? fetchFriendRequests(viewerUid)
          : Promise.resolve({ incoming: [], outgoing: [] }),
      ]);
      lastFriendsRefreshAtRef.current = Date.now();
      setFriendsList(friends);
      setIncomingRequests(reqs.incoming);
      setOutgoingRequests(reqs.outgoing);
    } catch {
      // ignore
    } finally {
      setFriendsLoaded(true);
    }
  }, []);

  useEffect(() => {
    const profileUid = loadedProfile?.uid;
    setFriendsLoaded(false);
    if (!profileUid) return;
    void loadFriendsData(profileUid, currentUser?.uid);
  }, [loadedProfile?.uid, currentUser?.uid, loadFriendsData]);

  // Local 30s clock tick (0 network requests) so relative timestamps and presence timeouts update smoothly
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setLiveNowTick(Date.now());
      }
    }, 30 * 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  // Live Firestore subscription for the currently opened profile (only while ProfileScreen is mounted)
  const profileUidForLive = loadedProfile?.uid;
  const showFriendsPrivacy = loadedProfile?.privacy?.showFriends ?? true;

  useEffect(() => {
    if (!profileUidForLive) return;
    return subscribeUserProfile(profileUidForLive, (fresh) => {
      if (!fresh) return;
      lastProfileRefreshAtRef.current = Date.now();
      setLoadedProfile(fresh);
      setProfileNotFound(false);
    });
  }, [profileUidForLive]);

  // Live Firestore subscriptions for displayed friends ONLY while the Friends tab is active
  const friendUidsKey = useMemo(
    () =>
      friendsList
        .map((f) => f.uid)
        .sort()
        .join(','),
    [friendsList]
  );

  useEffect(() => {
    const canSeeFriends = Boolean(
      profileUidForLive &&
        (isOwner ||
          (isAdminViewer && privacyBypass && !isOwner) ||
          showFriendsPrivacy)
    );
    if (!profileUidForLive || activeTab !== 'friends' || !canSeeFriends || !friendUidsKey) {
      return;
    }

    const uids = friendUidsKey.split(',').filter(Boolean);
    const unsubs = uids.map((friendUid) =>
      subscribeUserProfile(friendUid, (fresh) => {
        if (!fresh) return;
        const applyFresh = (resolvedPhoto: string) => {
          setFriendsList((prev) =>
            prev.map((rec) =>
              rec.uid === friendUid
                ? {
                    ...rec,
                    profile: {
                      ...fresh,
                      photoURL: resolvedPhoto,
                    },
                  }
                : rec
            )
          );
        };
        if (fresh.photoURL && fresh.photoURL.startsWith('vdp-media://')) {
          void resolveProfileMediaUrl(friendUid, fresh.photoURL)
            .then((url) => applyFresh(url || ''))
            .catch(() => applyFresh(''));
        } else {
          applyFresh(fresh.photoURL || '');
        }
      })
    );

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [
    profileUidForLive,
    showFriendsPrivacy,
    isOwner,
    isAdminViewer,
    privacyBypass,
    activeTab,
    friendUidsKey,
  ]);

  // Dynamic 2-minute refresh for friend list & requests ONLY while the Friends tab is displayed & visible
  useEffect(() => {
    const canSeeFriends = Boolean(
      profileUidForLive &&
        (isOwner ||
          (isAdminViewer && privacyBypass && !isOwner) ||
          showFriendsPrivacy)
    );
    if (!profileUidForLive || activeTab !== 'friends' || !canSeeFriends) return;

    const refreshFriendsIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void loadFriendsData(profileUidForLive, currentUser?.uid);
    };

    if (Date.now() - lastFriendsRefreshAtRef.current >= PROFILE_REFRESH_INTERVAL_MS) {
      refreshFriendsIfVisible();
    }

    const intervalId = window.setInterval(refreshFriendsIfVisible, PROFILE_REFRESH_INTERVAL_MS);
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFriendsRefreshAtRef.current >= PROFILE_REFRESH_INTERVAL_MS
      ) {
        refreshFriendsIfVisible();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    profileUidForLive,
    showFriendsPrivacy,
    isOwner,
    isAdminViewer,
    privacyBypass,
    activeTab,
    currentUser?.uid,
    loadFriendsData,
    PROFILE_REFRESH_INTERVAL_MS,
  ]);

  // Live user search inside "Add friend" modal
  useEffect(() => {
    if (!showAddFriendModal || !isOwner || !currentUser?.uid) {
      return;
    }
    let cancelled = false;
    setFriendSearchLoading(true);
    const timer = window.setTimeout(() => {
      void searchPublicProfiles(friendQuery, currentUser.uid, 10)
        .then((results) => {
          if (!cancelled) {
            setFriendSearchResults(results);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFriendSearchResults([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setFriendSearchLoading(false);
          }
        });
    }, friendQuery.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showAddFriendModal, isOwner, currentUser?.uid, friendQuery]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [targetUserId, loadedProfile?.photoURL, resolvedAvatarUrl]);

  useEffect(() => {
    let cancelled = false;
    const rawAvatar = loadedProfile?.photoURL || '';
    const uid = loadedProfile?.uid;
    if (!rawAvatar) {
      setResolvedAvatarUrl('');
      return;
    }
    if (!rawAvatar.startsWith('vdp-media://') || !uid) {
      setResolvedAvatarUrl(rawAvatar);
      return;
    }
    void resolveProfileMediaUrl(uid, rawAvatar).then((url) => {
      if (!cancelled) setResolvedAvatarUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [loadedProfile?.photoURL, loadedProfile?.uid]);

  useEffect(() => {
    let cancelled = false;
    const rawBanner = loadedProfile?.bannerURL || '';
    const uid = loadedProfile?.uid;
    if (!rawBanner) {
      setResolvedBannerUrl('');
      return;
    }
    if (!rawBanner.startsWith('vdp-media://') || !uid) {
      setResolvedBannerUrl(rawBanner);
      return;
    }
    void resolveProfileMediaUrl(uid, rawBanner).then((url) => {
      if (!cancelled) setResolvedBannerUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [loadedProfile?.bannerURL, loadedProfile?.uid]);

  useEffect(() => {
    if (!isOwner && (friendsSubTab === 'incoming' || friendsSubTab === 'outgoing')) {
      setFriendsSubTab('all');
    }
  }, [isOwner, friendsSubTab]);

  const liveOwnerStats = useMemo(() => {
    if (!isOwner || loadedProfile?.uid === DEMO_QWERTY_UID) return null;
    return buildPublicProfileStats(historyList, favoritesList, favoriteCategories, ratingsMap);
  }, [isOwner, loadedProfile?.uid, historyList, favoritesList, favoriteCategories, ratingsMap]);

  const stats = liveOwnerStats || loadedProfile?.stats;

  const knownItemsByKey = useMemo(() => {
    const map = new Map<string, CubCatalogItem>();
    for (const [mediaKey, item] of Object.entries(ratedItemsMeta)) {
      if (item && item.id) map.set(mediaKey, item);
    }
    for (const entry of historyList) {
      if (entry.item && entry.mediaKey) map.set(entry.mediaKey, entry.item);
    }
    for (const item of favoritesList) {
      map.set(getMediaKey(item), item);
    }
    for (const cat of favoriteCategories) {
      for (const item of cat.items || []) {
        map.set(getMediaKey(item), item);
      }
    }
    return map;
  }, [ratedItemsMeta, historyList, favoritesList, favoriteCategories]);

  const prefetchItems = useMemo(() => {
    const arr: CubCatalogItem[] = [];
    for (const item of knownItemsByKey.values()) {
      arr.push(item);
    }
    for (const item of Object.values(hydratedRatedItems)) {
      arr.push(item);
    }
    for (const h of loadedProfile?.recentHistory || []) {
      if (h.item) arr.push(h.item);
    }
    for (const r of loadedProfile?.recentRatings || []) {
      if (r.item) arr.push(r.item);
    }
    return arr;
  }, [
    knownItemsByKey,
    hydratedRatedItems,
    loadedProfile?.recentHistory,
    loadedProfile?.recentRatings,
  ]);
  const localizedTitlesVersion = useLocalizedTitlesPrefetch(prefetchItems, true);

  const displayHistoryItems = useMemo(() => {
    const useOwnerHistory = isOwner && loadedProfile?.uid !== DEMO_QWERTY_UID;
    const source = useOwnerHistory
      ? historyList
      : (loadedProfile?.recentHistory || []).map((h) => ({
          ...h,
          episodesProgress: {},
        }));
    const q = historyQuery.trim().toLowerCase();
    return source.filter((entry) => {
      if (historyTypeFilter === 'movie' && entry.isSeries) return false;
      if (historyTypeFilter === 'tv' && !entry.isSeries) return false;
      if (!q) return true;
      return getItemDisplayTitle(entry.item, lang).toLowerCase().includes(q);
    });
  }, [
    isOwner,
    loadedProfile?.uid,
    historyList,
    loadedProfile?.recentHistory,
    historyQuery,
    historyTypeFilter,
    lang,
    localizedTitlesVersion,
  ]);

  const groupedHistory = useMemo(() => {
    const groups: { label: string; items: typeof displayHistoryItems }[] = [];
    for (const entry of displayHistoryItems) {
      const label = formatDateGroupLabel(entry.updatedAt || 0, lang);
      const last = groups[groups.length - 1];
      if (!last || last.label !== label) {
        groups.push({ label, items: [entry] });
      } else {
        last.items.push(entry);
      }
    }
    return groups;
  }, [displayHistoryItems, lang]);

  const friendsWeeklyFeed = useMemo(
    () => buildFriendsWeeklyFeed(friendsList),
    [friendsList]
  );

  const friendsWithStatus = useMemo(() => {
    const now = liveNowTick;
    const watchingWindowMs = 3 * 60 * 1000;
    const heartbeatFreshWindowMs = 3 * 60 * 1000;
    const fallbackOnlineWindowMs = 2 * 60 * 1000;

    return friendsList.map((friend) => {
      const p = friend.profile;
      const name = p?.displayName || friend.uid;
      const slug = p?.username || friend.uid;
      const lastHistory = p?.privacy?.showHistory !== false ? p?.recentHistory?.[0] : undefined;
      const lastHistoryAt = lastHistory?.updatedAt || 0;
      const lastActiveAt = Math.max(p?.updatedAt || 0, lastHistoryAt);

      const isExplicitOffline = p?.online === false;
      const isLiveOnline =
        !isExplicitOffline &&
        (p?.online === true
          ? lastActiveAt > 0 && now - lastActiveAt <= heartbeatFreshWindowMs
          : lastActiveAt > 0 && now - lastActiveAt <= fallbackOnlineWindowMs);

      let statusKind: 'watching' | 'online' | 'offline' = 'offline';
      let statusText = formatFriendOfflineAgo(lastActiveAt || undefined, lang);

      if (isLiveOnline && lastHistory && lastHistory.item && now - lastHistoryAt <= watchingWindowMs) {
        statusKind = 'watching';
        statusText = trStatic(
          `Смотрит ${getItemDisplayTitle(lastHistory.item)}`,
          `Watching ${getItemDisplayTitle(lastHistory.item)}`,
          lang
        );
      } else if (isLiveOnline) {
        statusKind = 'online';
        statusText = trStatic('В сети', 'Online', lang);
      }

      return {
        friend,
        name,
        slug,
        statusKind,
        statusText,
      };
    });
  }, [friendsList, liveNowTick, lang, localizedTitlesVersion]);

  const ownerRatedItems = useMemo(() => {
    if (!isOwner || loadedProfile?.uid === DEMO_QWERTY_UID) {
      return (loadedProfile?.recentRatings || []).map((entry) => {
        const resolvedItem = entry.item || hydratedRatedItems[entry.mediaKey] || null;
        if (!resolvedItem) return entry;
        return {
          ...entry,
          item: resolvedItem,
          title: getItemDisplayTitle(resolvedItem),
          isSeries: Boolean(
            resolvedItem.media_type === 'tv' || (!resolvedItem.title && resolvedItem.name)
          ),
        };
      });
    }
    return Object.entries(ratingsMap)
      .filter(([, score]) => typeof score === 'number' && score >= 1 && score <= 10)
      .map(([mediaKey, score]) => {
        const item = knownItemsByKey.get(mediaKey) || hydratedRatedItems[mediaKey] || null;
        const [rawType, rawId] = mediaKey.split(':');
        return {
          mediaKey,
          score,
          item,
          title: item
            ? getItemDisplayTitle(item)
            : rawType === 'tv'
            ? trStatic(`Сериал #${rawId || mediaKey}`, `Series #${rawId || mediaKey}`, lang)
            : trStatic(`Фильм #${rawId || mediaKey}`, `Movie #${rawId || mediaKey}`, lang),
          isSeries: item
            ? Boolean(item.media_type === 'tv' || (!item.title && item.name))
            : rawType === 'tv',
        };
      });
  }, [
    isOwner,
    loadedProfile?.uid,
    loadedProfile?.recentRatings,
    ratingsMap,
    knownItemsByKey,
    hydratedRatedItems,
    lang,
    localizedTitlesVersion,
  ]);

  const missingRatedKeysSignature = useMemo(() => {
    const keys: string[] = [];
    for (const entry of ownerRatedItems) {
      if (!entry.item && entry.mediaKey) {
        keys.push(entry.mediaKey);
      }
    }
    return keys.join('|');
  }, [ownerRatedItems]);

  useEffect(() => {
    if (!missingRatedKeysSignature) return;
    const keys = missingRatedKeysSignature.split('|').filter(Boolean);
    if (keys.length === 0) return;

    let cancelled = false;
    const CONCURRENCY = 4;

    const run = async () => {
      const resolvedBatch: Record<string, CubCatalogItem> = {};
      let cursor = 0;

      const worker = async () => {
        while (!cancelled && cursor < keys.length) {
          const mediaKey = keys[cursor++];
          const item = await fetchCatalogItemByMediaKey(mediaKey, lang);
          if (cancelled || !item) continue;
          resolvedBatch[mediaKey] = item;
          if (isOwner && loadedProfile?.uid !== DEMO_QWERTY_UID) {
            cacheUserRatedItem(item);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, keys.length) }, () => worker())
      );

      if (cancelled) return;
      if (Object.keys(resolvedBatch).length === 0) return;

      setHydratedRatedItems((prev) => ({ ...prev, ...resolvedBatch }));
      if (isOwner && currentUser && loadedProfile?.uid !== DEMO_QWERTY_UID) {
        setRatedItemsMeta(getUserRatedItemsSnapshot());
        void publishOwnProfileSnapshot(
          currentUser,
          historyList,
          favoritesList,
          favoriteCategories,
          ratingsMap
        ).catch(() => {});
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    missingRatedKeysSignature,
    lang,
    isOwner,
    loadedProfile?.uid,
    currentUser,
    historyList,
    favoritesList,
    favoriteCategories,
    ratingsMap,
  ]);

  const topTenRatedItems = useMemo(
    () =>
      [...ownerRatedItems]
        .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
        .filter((r) => r.score === 10)
        .slice(0, 4),
    [ownerRatedItems]
  );

  const ratingDistribution = useMemo(() => {
    const counts = Array.from({ length: 10 }, () => 0);
    for (const r of ownerRatedItems) {
      if (r.score >= 1 && r.score <= 10) {
        counts[r.score - 1] += 1;
      }
    }
    return counts;
  }, [ownerRatedItems]);

  const maxRatingCount = Math.max(1, ...ratingDistribution);

  const isDemoQwertyTester = Boolean(
    loadedProfile?.uid === DEMO_QWERTY_UID &&
      (currentUser?.uid === CREATOR_UID || currentUser?.uid === DEMO_QWERTY_UID)
  );

  const effectiveStreakDays =
    isDemoQwertyTester && demoStreakDaysOverride !== null
      ? demoStreakDaysOverride
      : stats?.streakDays || 0;

  const badges = useMemo(() => {
    if (!loadedProfile) return [];
    const list = getProfileBadges({
      ...loadedProfile,
      stats: { ...loadedProfile.stats, streakDays: effectiveStreakDays },
    }).map((b) => {
      if (b.id === 'creator') {
        return {
          ...b,
          label: trStatic('Создатель', 'Creator', lang),
          description: trStatic('Основатель и разработчик VDP.', 'Founder & developer of VDP.', lang),
        };
      }
      if (b.id === 'beta') {
        return {
          ...b,
          label: trStatic('Бета-тестер', 'Beta Tester', lang),
          description: trStatic(
            'Участник раннего тестирования платформы.',
            'Early platform beta tester.',
            lang
          ),
        };
      }
      if (b.kind.startsWith('streak-')) {
        const tierLabels: Record<number, { ru: string; en: string; descRu: string; descEn: string }> = {
          1: { ru: 'Серия 7 дней', en: '7-Day Streak', descRu: 'Смотрите 7 дней подряд', descEn: 'Watch 7 days in a row' },
          2: { ru: 'Серия 14 дней', en: '14-Day Streak', descRu: 'Смотрите 14 дней подряд', descEn: 'Watch 14 days in a row' },
          3: { ru: 'Серия 30 дней', en: '30-Day Streak', descRu: 'Смотрите 30 дней подряд', descEn: 'Watch 30 days in a row' },
          4: { ru: 'Серия 3 месяца', en: '3-Month Streak', descRu: 'Смотрите 90 дней подряд', descEn: 'Watch 90 days in a row' },
          5: { ru: 'Серия 1 год', en: '1-Year Streak', descRu: 'Смотрите 365 дней подряд', descEn: 'Watch 365 days in a row' },
        };
        const m = tierLabels[b.streakTier || 1] || tierLabels[1];
        return {
          ...b,
          label: trStatic(m.ru, m.en, lang),
          description: trStatic(m.descRu, m.descEn, lang),
        };
      }
      return b;
    });
    if (!isDemoQwertyTester) return list;
    return list.filter((b) => demoAchOverrides[b.id] !== false);
  }, [loadedProfile, effectiveStreakDays, lang, isDemoQwertyTester, demoAchOverrides]);

  const progressAchievements = useMemo(() => {
    const streak = effectiveStreakDays;
    const episodesWatched = stats?.episodesWatched || 0;
    const watchHours = stats?.watchHours || 0;
    const ratingsCount = stats?.ratingsCount || 0;
    const titlesCount = stats?.titlesCount || 0;
    const plannedCount = stats?.plannedCount || 0;
    const droppedCount = stats?.droppedCount || 0;
    const categoriesCount = (stats?.categoriesSummary || []).filter(
      (c) =>
        c.id !== 'default' &&
        !/^(избранное|смотрю|в планах|хочу посмотреть|просмотрено|брошено)$/i.test(
          (c.name || '').trim()
        )
    ).length;
    const friendsCount = friendsList.length;
    const firstFriendAt =
      friendsList.length > 0
        ? Math.min(
            ...friendsList.map((f) => (f.addedAt && f.addedAt > 0 ? f.addedAt : Date.now()))
          )
        : undefined;
    const fallbackUnlockedAt = loadedProfile?.updatedAt || Date.now();

    const streakTiers = [
      { target: 7, titleRu: 'Серия 7 дней', titleEn: '7-Day Streak', descRu: 'Смотрите 7 дней подряд', descEn: 'Watch 7 days in a row' },
      { target: 14, titleRu: 'Серия 14 дней', titleEn: '14-Day Streak', descRu: 'Смотрите 14 дней подряд', descEn: 'Watch 14 days in a row' },
      { target: 30, titleRu: 'Серия 30 дней', titleEn: '30-Day Streak', descRu: 'Смотрите 30 дней подряд', descEn: 'Watch 30 days in a row' },
      { target: 90, titleRu: 'Серия 3 месяца', titleEn: '3-Month Streak', descRu: 'Смотрите 90 дней подряд', descEn: 'Watch 90 days in a row' },
      { target: 365, titleRu: 'Серия 1 год', titleEn: '1-Year Streak', descRu: 'Смотрите 365 дней подряд', descEn: 'Watch 365 days in a row' },
    ];
    let unlockedStreakTierIdx = -1;
    for (let i = 0; i < streakTiers.length; i += 1) {
      if (streak >= streakTiers[i].target) unlockedStreakTierIdx = i;
    }
    const nextStreakTierIdx = Math.min(streakTiers.length - 1, unlockedStreakTierIdx + 1);
    const displayStreakTier =
      unlockedStreakTierIdx >= 0 ? streakTiers[unlockedStreakTierIdx] : streakTiers[0];
    const nextStreakTier = streakTiers[nextStreakTierIdx];
    const streakMaxed = unlockedStreakTierIdx === streakTiers.length - 1;
    const streakTierLabel =
      unlockedStreakTierIdx >= 0
        ? streakMaxed
          ? trStatic('Макс. этап 5/5', 'Max tier 5/5', lang)
          : trStatic(
              `Этап ${unlockedStreakTierIdx + 1}/5 • ${streak}/${nextStreakTier.target}`,
              `Tier ${unlockedStreakTierIdx + 1}/5 • ${streak}/${nextStreakTier.target}`,
              lang
            )
        : undefined;

    const hasTenRating = Boolean(
      stats?.hasTenRating ||
        (isOwner
          ? Object.values(ratingsMap).some((v) => v === 10)
          : (loadedProfile?.recentRatings || []).some((r) => r.score === 10))
    );
    const hasNightWatch = Boolean(stats?.hasNightWatch);
    const hasEarlyWatch = Boolean(stats?.hasEarlyWatch);
    const hasVisitedCreator = Boolean(stats?.visitedCreator);
    const rawPhoto = (loadedProfile?.photoURL || '').trim();
    const rawBanner = (loadedProfile?.bannerURL || '').trim();
    const isPresetAvatar =
      rawPhoto.startsWith('data:image/svg+xml') &&
      rawPhoto.includes('%3Crect%20width%3D%22120%22%20height%3D%22120%22%20fill%3D%22%23');
    const isCustomBanner =
      Boolean(rawBanner) && !rawBanner.toLowerCase().startsWith('linear-gradient');
    const hasOwnStyle = Boolean(rawPhoto && !isPresetAvatar && isCustomBanner);

    return [
      {
        id: 'streak',
        title: trStatic(displayStreakTier.titleRu, displayStreakTier.titleEn, lang),
        description: trStatic(displayStreakTier.descRu, displayStreakTier.descEn, lang),
        current: streakMaxed ? 365 : Math.min(nextStreakTier.target, streak),
        target: streakMaxed ? 365 : nextStreakTier.target,
        unlocked: unlockedStreakTierIdx >= 0,
        unlockedAt: unlockedStreakTierIdx >= 0 ? fallbackUnlockedAt : undefined,
        tierLabel: streakTierLabel,
        streakTier: unlockedStreakTierIdx >= 0 ? unlockedStreakTierIdx + 1 : 0,
        secret: false,
      },
      {
        id: 'firstStep',
        title: trStatic('Первый шаг', 'First Step', lang),
        description: trStatic('Посмотрите первую серию или фильм', 'Watch your first episode or movie', lang),
        current: Math.min(1, episodesWatched),
        target: 1,
        unlocked: episodesWatched >= 1,
        unlockedAt: episodesWatched >= 1 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'marathon',
        title: trStatic('Марафонец', 'Marathoner', lang),
        description: trStatic('Проведите 50 часов за просмотром', 'Watch for 50 hours', lang),
        current: Math.min(50, watchHours),
        target: 50,
        unlocked: watchHours >= 50,
        unlockedAt: watchHours >= 50 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'critic10',
        title: trStatic('Критик', 'Critic', lang),
        description: trStatic('Поставьте 10 оценок', 'Rate 10 titles', lang),
        current: Math.min(10, ratingsCount),
        target: 10,
        unlocked: ratingsCount >= 10,
        unlockedAt: ratingsCount >= 10 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'cinephile50',
        title: trStatic('Киновед', 'Cinephile', lang),
        description: trStatic('Поставьте 50 оценок', 'Rate 50 titles', lang),
        current: Math.min(50, ratingsCount),
        target: 50,
        unlocked: ratingsCount >= 50,
        unlockedAt: ratingsCount >= 50 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'masterpiece',
        title: trStatic('Шедевр!', 'Masterpiece!', lang),
        description: trStatic('Поставьте оценку 10/10 тайтлу', 'Give a title a 10/10 rating', lang),
        current: hasTenRating ? 1 : 0,
        target: 1,
        unlocked: hasTenRating,
        unlockedAt: hasTenRating ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'curator',
        title: trStatic('Куратор', 'Curator', lang),
        description: trStatic('Создайте свою категорию в избранном', 'Create a custom favorites list', lang),
        current: Math.min(1, categoriesCount),
        target: 1,
        unlocked: categoriesCount >= 1,
        unlockedAt: categoriesCount >= 1 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'collector200',
        title: trStatic('Коллекционер', 'Collector', lang),
        description: trStatic('200 тайтлов в библиотеке', '200 titles in your library', lang),
        current: Math.min(200, titlesCount),
        target: 200,
        unlocked: titlesCount >= 200,
        unlockedAt: titlesCount >= 200 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'someday30',
        title: trStatic('Когда-нибудь...', 'Someday...', lang),
        description: trStatic('30 тайтлов в «Хочу посмотреть»', '30 titles in Plan to Watch', lang),
        current: Math.min(30, plannedCount),
        target: 30,
        unlocked: plannedCount >= 30,
        unlockedAt: plannedCount >= 30 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'firstFriend',
        title: trStatic('Первый друг', 'First Friend', lang),
        description: trStatic('Добавьте друга', 'Add a friend', lang),
        current: Math.min(1, friendsCount),
        target: 1,
        unlocked: friendsCount >= 1,
        unlockedAt: friendsCount >= 1 ? firstFriendAt || fallbackUnlockedAt : undefined,
        secret: false,
      },
      {
        id: 'social5',
        title: trStatic('Душа компании', 'Life of the Party', lang),
        description: trStatic('Добавьте 5 друзей', 'Add 5 friends', lang),
        current: Math.min(5, friendsCount),
        target: 5,
        unlocked: friendsCount >= 5,
        unlockedAt: friendsCount >= 5 ? fallbackUnlockedAt : undefined,
        secret: false,
      },
      // Secret achievements
      {
        id: 'nightOwl',
        title: trStatic('Полуночник', 'Night Owl', lang),
        description: trStatic('Начните просмотр с 00:00 до 04:59', 'Start watching between 00:00 and 04:59', lang),
        current: hasNightWatch ? 1 : 0,
        target: 1,
        unlocked: hasNightWatch,
        unlockedAt: hasNightWatch ? fallbackUnlockedAt : undefined,
        secret: true,
      },
      {
        id: 'earlyBird',
        title: trStatic('Ранняя пташка', 'Early Bird', lang),
        description: trStatic('Включите просмотр с 05:00 до 07:59', 'Start watching between 05:00 and 07:59', lang),
        current: hasEarlyWatch ? 1 : 0,
        target: 1,
        unlocked: hasEarlyWatch,
        unlockedAt: hasEarlyWatch ? fallbackUnlockedAt : undefined,
        secret: true,
      },
      {
        id: 'heavyTaste',
        title: trStatic('Тяжелый вкус', 'Tough Critic', lang),
        description: trStatic('10 тайтлов в статусе «Брошено»', '10 titles marked as Dropped', lang),
        current: Math.min(10, droppedCount),
        target: 10,
        unlocked: droppedCount >= 10,
        unlockedAt: droppedCount >= 10 ? fallbackUnlockedAt : undefined,
        secret: true,
      },
      {
        id: 'ownStyle',
        title: trStatic('Свой стиль', 'Own Style', lang),
        description: trStatic('Установите свои аватар и баннер', 'Set a custom avatar and banner', lang),
        current: hasOwnStyle ? 1 : 0,
        target: 1,
        unlocked: hasOwnStyle,
        unlockedAt: hasOwnStyle ? fallbackUnlockedAt : undefined,
        secret: true,
      },
      {
        id: 'visitedCreator',
        title: trStatic('В гостях у создателя', "Creator's Guest", lang),
        description: trStatic('Загляните в профиль @thehati', 'Visit @thehati profile', lang),
        current: hasVisitedCreator ? 1 : 0,
        target: 1,
        unlocked: hasVisitedCreator,
        unlockedAt: hasVisitedCreator ? fallbackUnlockedAt : undefined,
        secret: true,
      },
    ];
  }, [
    stats,
    friendsList,
    loadedProfile?.updatedAt,
    loadedProfile?.photoURL,
    loadedProfile?.bannerURL,
    loadedProfile?.recentRatings,
    isOwner,
    ratingsMap,
    lang,
    isDemoQwertyTester,
    demoStreakDaysOverride,
  ]);

  const sortedAchievements = useMemo(() => {
    const badgeEntries = badges
      .filter((b) => !b.kind.startsWith('streak-'))
      .map((b) => {
        const hasOverride = isDemoQwertyTester && typeof demoAchOverrides[b.id] === 'boolean';
        const unlocked = hasOverride ? demoAchOverrides[b.id] : true;
        return {
          id: b.id,
          rawTitle: b.label,
          title: b.label,
          description: b.description,
          kind: b.kind as 'creator' | 'beta' | 'progress',
          unlocked,
          unlockedAt: unlocked ? loadedProfile?.createdAt || Date.now() : 0,
          current: unlocked ? 1 : 0,
          target: 1,
          hideProgress: true,
          secret: false,
          tierLabel: undefined as string | undefined,
          streakTier: undefined as number | undefined,
        };
      });
    const progEntries = progressAchievements.map((a) => {
      const hasOverride = isDemoQwertyTester && typeof demoAchOverrides[a.id] === 'boolean';
      const unlocked = hasOverride ? demoAchOverrides[a.id] : a.unlocked;
      const current = hasOverride
        ? unlocked
          ? a.target
          : a.target > 1
          ? Math.max(1, Math.floor(a.target * 0.4))
          : 0
        : a.current;
      const unlockedAt = unlocked ? a.unlockedAt || loadedProfile?.updatedAt || Date.now() : 0;
      return {
        id: a.id,
        rawTitle: a.title,
        title: !unlocked && a.secret ? trStatic('Секретное достижение', 'Secret Achievement', lang) : a.title,
        description:
          !unlocked && a.secret
            ? trStatic('Условие скрыто до получения', 'Condition hidden until unlocked', lang)
            : a.description,
        kind: 'progress' as const,
        unlocked,
        unlockedAt,
        current,
        target: a.target,
        hideProgress:
          a.secret ||
          a.id === 'firstFriend' ||
          a.id === 'firstStep' ||
          a.id === 'masterpiece' ||
          a.id === 'curator',
        secret: a.secret,
        tierLabel: unlocked || a.id === 'streak' ? a.tierLabel : undefined,
        streakTier: 'streakTier' in a ? (a.streakTier as number) : undefined,
      };
    });
    const combined = [...badgeEntries, ...progEntries];
    return combined.sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.unlocked && b.unlocked) {
        return (a.unlockedAt || 0) - (b.unlockedAt || 0);
      }
      if (a.secret !== b.secret) return a.secret ? 1 : -1;
      return 0;
    });
  }, [
    badges,
    progressAchievements,
    loadedProfile?.createdAt,
    loadedProfile?.updatedAt,
    lang,
    isDemoQwertyTester,
    demoAchOverrides,
  ]);

  const totalAchievementsUnlocked = sortedAchievements.filter((a) => a.unlocked).length;
  const totalAchievementsCount = sortedAchievements.length;

  const filteredRatings = useMemo(() => {
    const filtered = ownerRatedItems.filter((r) => {
      if (ratingFilter === 'high') return r.score >= 9;
      if (ratingFilter === 'mid') return r.score >= 7 && r.score <= 8;
      if (ratingFilter === 'low') return r.score <= 6;
      return true;
    });
    return filtered.sort((a, b) => {
      if (ratingSort === 'rating-desc') return b.score - a.score || a.title.localeCompare(b.title);
      if (ratingSort === 'rating-asc') return a.score - b.score || a.title.localeCompare(b.title);
      return a.title.localeCompare(b.title);
    });
  }, [ownerRatedItems, ratingFilter, ratingSort]);

  const computeStarRating = (
    e: React.MouseEvent<HTMLButtonElement>,
    starIndex: number
  ): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isLeftHalf = e.clientX - rect.left < rect.width / 2;
    return isLeftHalf ? starIndex * 2 - 1 : starIndex * 2;
  };

  const handleCopyShareLink = async () => {
    const slugOrUid = loadedProfile?.username || loadedProfile?.uid || targetUserId;
    const shareUrl = `${window.location.origin}/user/${encodeURIComponent(slugOrUid)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {}
  };

  const handleSendFriendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !friendQuery.trim()) return;
    setFriendMessage(null);
    setFriendActionLoading(true);
    try {
      await sendFriendRequest(currentUser.uid, friendQuery.trim());
      setFriendQuery('');
      setFriendMessage({
        type: 'success',
        text: tr('Заявка в друзья отправлена.', 'Friend request sent.'),
      });
      if (loadedProfile?.uid) {
        await loadFriendsData(loadedProfile.uid, currentUser.uid);
      }
    } catch (err) {
      setFriendMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tr('Не удалось отправить заявку.', 'Failed to send friend request.'),
      });
    } finally {
      setFriendActionLoading(false);
    }
  };

  const handleToggleFriendOnOtherProfile = async () => {
    if (!currentUser || !loadedProfile || isOwner) return;
    setFriendActionLoading(true);
    try {
      const targetUid = loadedProfile.uid;
      const isAlreadyFriend = friendsList.some((f) => f.uid === currentUser.uid);
      const hasIncoming = incomingRequests.some((r) => r.fromUid === targetUid);
      const hasOutgoing = outgoingRequests.some((r) => r.toUid === targetUid);

      if (isAlreadyFriend) {
        await removeFriend(currentUser.uid, targetUid);
      } else if (hasIncoming) {
        await acceptFriendRequest(targetUid, currentUser.uid);
      } else if (hasOutgoing) {
        await deleteFriendRequest(currentUser.uid, targetUid);
      } else {
        await sendFriendRequest(currentUser.uid, targetUid);
      }
      await loadFriendsData(targetUid, currentUser.uid);
    } catch {} finally {
      setFriendActionLoading(false);
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (profileNotFound) {
      document.title = `${tr('Профиль не найден', 'Profile not found')} — VDP`;
      return;
    }
    if (loadedProfile) {
      const name = loadedProfile.displayName || loadedProfile.username || tr('Профиль', 'Profile');
      const handle = loadedProfile.username ? ` (@${loadedProfile.username})` : '';
      document.title = `${name}${handle} — VDP`;
    }
  }, [loadedProfile, profileNotFound, tr]);

  const topHeaderNode = (
    <TopHeader
      menuLayout={menuLayout}
      potatoMode={potatoMode}
      searchQuery=""
      onSearchChange={(q) => onSearchFromProfile?.(q)}
      onOpenFilterSearch={() => onOpenFilterSearch?.()}
      onGoHome={onBack}
      onOpenAuthPage={() => onOpenAuth()}
      user={currentUser}
      onSignOut={onSignOut}
    />
  );

  if (profileLoading) {
    return (
      <div className="vdp-wip-page vdp-profile-page">
        {topHeaderNode}
        <div className="vdp-profile-shell">
          <div className="vdp-profile-card vdp-profile-empty">
            {tr('Загрузка профиля...', 'Loading profile...')}
          </div>
        </div>
      </div>
    );
  }

  if (profileNotFound || !loadedProfile) {
    return (
      <div className="vdp-wip-page vdp-profile-page">
        {topHeaderNode}
        <div className="vdp-profile-shell">
          <div className="vdp-profile-card vdp-profile-empty">
            <div style={{ fontSize: '18px', fontWeight: 600, color: '#fff', marginBottom: 6 }}>
              {tr('Профиль не найден', 'Profile not found')}
            </div>
            <div style={{ marginBottom: 16 }}>
              {tr(
                `Пользователь «${targetUserId}» не существует или ещё не создал публичный профиль.`,
                `User "${targetUserId}" does not exist or has not created a public profile yet.`
              )}
            </div>
            <button type="button" className="vdp-profile-gold-btn" onClick={onBack}>
              {tr('Назад в каталог', 'Back to catalog')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayName = loadedProfile.displayName || tr('Пользователь', 'User');
  const effectiveAvatar = resolvedAvatarUrl;
  const effectiveBanner = resolvedBannerUrl;
  const bannerStyle: React.CSSProperties = buildSafeBannerStyle(
    effectiveBanner,
    DEFAULT_BANNER_CSS
  );

  const totalListItems =
    (stats?.watchingCount || 0) +
    (stats?.plannedCount || 0) +
    (stats?.completedCount || 0) +
    (stats?.droppedCount || 0);
  const watchingPct =
    totalListItems > 0 ? Math.round(((stats?.watchingCount || 0) / totalListItems) * 100) : 0;
  const plannedPct =
    totalListItems > 0 ? Math.round(((stats?.plannedCount || 0) / totalListItems) * 100) : 0;
  const completedPct =
    totalListItems > 0 ? Math.round(((stats?.completedCount || 0) / totalListItems) * 100) : 0;
  const droppedPct =
    totalListItems > 0 && (stats?.droppedCount || 0) > 0
      ? Math.max(0, 100 - watchingPct - plannedPct - completedPct)
      : 0;

  const weeklyActivity = stats?.weeklyActivity || [0, 0, 0, 0, 0, 0, 0];
  const maxWeeklyMinutes = Math.max(1, ...weeklyActivity);

  const privacy = loadedProfile.privacy || DEFAULT_PRIVACY_SETTINGS;
  const canBypassPrivacy = Boolean(isAdminViewer && privacyBypass && !isOwner);
  const canViewHistory = isOwner || canBypassPrivacy || privacy.showHistory;
  const canViewRatings = isOwner || canBypassPrivacy || privacy.showRatings;
  const canViewFriends = isOwner || canBypassPrivacy || privacy.showFriends;
  const slugOrUid = loadedProfile.username || loadedProfile.uid;

  const hasCustomBanner = Boolean(effectiveBanner || (loadedProfile.bannerURL || '').trim());

  return (
    <div
      className="vdp-wip-page vdp-profile-page"
      onScroll={(e) => {
        if (e.currentTarget.scrollLeft !== 0) {
          e.currentTarget.scrollLeft = 0;
        }
      }}
    >
      {(!testDesign || hasCustomBanner) && (
        <div className="vdp-profile-ambient-bg" style={bannerStyle} aria-hidden="true" />
      )}
      {topHeaderNode}

      <div className="vdp-profile-shell">
        {/* Banner + Left-aligned Avatar + Name + Meta + Actions + Bio */}
        <section
          className={`vdp-profile-header-block${testDesign && !hasCustomBanner ? ' is-no-banner' : ''}`}
        >
          {(!testDesign || hasCustomBanner) && (
            <div className="vdp-profile-banner" style={bannerStyle} />
          )}

          <div className="vdp-profile-identity-row">
            <div className="vdp-profile-avatar-ring">
              {effectiveAvatar && !avatarLoadError ? (
                <img
                  src={effectiveAvatar}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
                />
              ) : (
                <IconUser size={40} stroke={1.6} />
              )}
            </div>

            <div className="vdp-profile-identity-main">
              <h1 className="vdp-profile-name">{displayName}</h1>
              <div className="vdp-profile-meta-line">
                {loadedProfile.username && (
                  <>
                    <span className="vdp-profile-meta-handle">@{loadedProfile.username}</span>
                    <span className="vdp-profile-meta-sep">•</span>
                  </>
                )}
                <span className="vdp-profile-meta-seen">
                  {formatLastSeen(
                    loadedProfile.updatedAt,
                    isOwner ||
                      (loadedProfile.online === true &&
                        liveNowTick - (loadedProfile.updatedAt || 0) <= 3 * 60 * 1000),
                    lang
                  )}
                </span>
                <span className="vdp-profile-meta-sep">•</span>
                <span className="vdp-profile-meta-streak">
                  {tr(
                    `серия ${stats?.streakDays || 0} ${getPluralDays(stats?.streakDays || 0, 'ru')}`,
                    `${stats?.streakDays || 0} ${getPluralDays(stats?.streakDays || 0, 'en')} streak`
                  )}
                </span>
                {badges.length > 0 && (
                  <>
                    {!testDesign && <span className="vdp-profile-meta-sep">•</span>}
                    <div
                      className="vdp-profile-badges-tray"
                      aria-label={tr('Значки профиля', 'Profile badges')}
                    >
                      {badges.slice(0, 6).map((badge) => (
                        <span
                          key={badge.id}
                          className={`vdp-profile-badge-icon ${badge.kind}`}
                          title={badge.label}
                          aria-label={badge.label}
                        >
                          {renderAchievementIcon(badge.id, badge.kind, true, 12, badge.streakTier)}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="vdp-profile-header-actions">
              <button
                type="button"
                className="vdp-profile-share-btn"
                onClick={() => void handleCopyShareLink()}
                title={
                  shareCopied
                    ? tr('Ссылка скопирована', 'Link copied')
                    : tr('Поделиться профилем', 'Share profile')
                }
              >
                {shareCopied ? <IconCheck size={16} stroke={2} /> : <IconShare size={16} stroke={1.85} />}
              </button>

              {isOwner ? (
                <a
                  href="/settings?tab=profile"
                  className="vdp-profile-gold-btn"
                  style={{ textDecoration: 'none' }}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    onOpenProfileSettings?.();
                  }}
                >
                  {tr('Редактировать', 'Edit')}
                </a>
              ) : (
                currentUser &&
                (() => {
                  const targetUid = loadedProfile.uid;
                  const isFriend = friendsList.some((f) => f.uid === currentUser.uid);
                  const hasIncoming = incomingRequests.some((r) => r.fromUid === targetUid);
                  const hasOutgoing = outgoingRequests.some((r) => r.toUid === targetUid);
                  return (
                    <button
                      type="button"
                      disabled={friendActionLoading || !friendsLoaded}
                      className={`vdp-profile-gold-btn${isFriend && friendsLoaded ? ' secondary is-friend' : ''}`}
                      onClick={() => {
                        if (!friendsLoaded) return;
                        if (isFriend) {
                          setConfirmRemoveFriendModal(true);
                        } else {
                          void handleToggleFriendOnOtherProfile();
                        }
                      }}
                    >
                      {!friendsLoaded ? (
                        tr('Загрузка...', 'Loading...')
                      ) : isFriend ? (
                        <>
                          <span className="vdp-friend-label-default">
                            {tr('В друзьях', 'Friends')}
                          </span>
                          <span className="vdp-friend-label-hover">
                            {tr('Удалить из друзей', 'Remove friend')}
                          </span>
                        </>
                      ) : hasIncoming ? (
                        tr('Принять заявку', 'Accept request')
                      ) : hasOutgoing ? (
                        tr('Отменить заявку', 'Cancel request')
                      ) : (
                        tr('Добавить в друзья', 'Add friend')
                      )}
                    </button>
                  );
                })()
              )}
            </div>
          </div>

          {loadedProfile.bio && <p className="vdp-profile-bio">{loadedProfile.bio}</p>}
        </section>

        {/* Left-aligned tab bar */}
        <nav
          className="vdp-profile-tabbar"
          role="tablist"
          aria-label={tr('Разделы профиля', 'Profile sections')}
        >
          {(
            [
              ['profile', tr('Профиль', 'Profile')],
              ['history', tr('История', 'History')],
              ['ratings', tr('Оценки', 'Ratings')],
              ['achievements', tr('Достижения', 'Achievements')],
              ['friends', tr('Друзья', 'Friends')],
            ] as const
          ).map(([tabKey, label]) => {
            const tabHref =
              tabKey === 'profile'
                ? `/user/${encodeURIComponent(slugOrUid)}`
                : `/user/${encodeURIComponent(slugOrUid)}/${tabKey}`;
            return (
              <a
                key={tabKey}
                href={tabHref}
                role="tab"
                aria-selected={activeTab === tabKey}
                className={`vdp-profile-tabbar-item${activeTab === tabKey ? ' active' : ''}`}
                style={{ textDecoration: 'none' }}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  const bar = e.currentTarget.parentElement;
                  const targetLeft = bar
                    ? e.currentTarget.offsetLeft - (bar.clientWidth - e.currentTarget.offsetWidth) / 2
                    : 0;
                  setActiveTab(tabKey);
                  requestAnimationFrame(() => {
                    if (bar) {
                      bar.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
                    }
                    const page = bar?.closest('.vdp-profile-page') as HTMLElement | null;
                    if (page && page.scrollLeft !== 0) page.scrollLeft = 0;
                    if (window.scrollX !== 0) window.scrollTo(0, window.scrollY);
                  });
                }}
              >
                {label}
              </a>
            );
          })}
        </nav>

        {/* TAB 1: Профиль */}
        {activeTab === 'profile' && (
          <div className="vdp-profile-content">
            <section
              className="vdp-profile-stats-strip"
              aria-label={tr('Сводка статистики', 'Statistics summary')}
            >
              <div className="vdp-profile-strip-cell">
                <div className="vdp-profile-strip-value">
                  {formatNumberSpaced(stats?.titlesCount || 0)}
                </div>
                <div className="vdp-profile-strip-label">{tr('в библиотеке', 'in library')}</div>
              </div>
              <div className="vdp-profile-strip-cell">
                <div className="vdp-profile-strip-value">
                  {formatNumberSpaced(stats?.watchHours || 0)} {tr('ч', 'h')}
                </div>
                <div className="vdp-profile-strip-label">{tr('за просмотром', 'watched')}</div>
              </div>
              <div className="vdp-profile-strip-cell">
                <div className="vdp-profile-strip-value">
                  {formatNumberSpaced(stats?.ratingsCount || 0)}
                </div>
                <div className="vdp-profile-strip-label">{tr('оценки', 'ratings')}</div>
              </div>
              <button
                type="button"
                className="vdp-profile-strip-cell clickable"
                onClick={() => setActiveTab('achievements')}
              >
                <div className="vdp-profile-strip-value">
                  {formatNumberSpaced(totalAchievementsUnlocked)}
                </div>
                <div className="vdp-profile-strip-label">{tr('достижения', 'achievements')}</div>
              </button>
              <button
                type="button"
                className="vdp-profile-strip-cell clickable"
                onClick={() => setActiveTab('friends')}
              >
                <div className="vdp-profile-strip-value">
                  {testDesign && !friendsLoaded ? '—' : formatNumberSpaced(friendsList.length)}
                </div>
                <div className="vdp-profile-strip-label">{tr('друзей', 'friends')}</div>
              </button>
            </section>

            <ProfileBlocksGrid
              isOwner={isOwner}
              currentUser={currentUser}
              savedBlocks={loadedProfile.homeBlocks}
              onBlocksSaved={(nextBlocks: ProfileHomeBlock[]) => {
                setLoadedProfile((prev) => (prev ? { ...prev, homeBlocks: nextBlocks } : prev));
              }}
              stats={stats}
              weeklyActivity={weeklyActivity}
              maxWeeklyMinutes={maxWeeklyMinutes}
              topTenRatedItems={topTenRatedItems}
              ownerRatedItems={ownerRatedItems}
              ratingDistribution={ratingDistribution}
              maxRatingCount={maxRatingCount}
              viewerRatingsMap={ratingsMap}
              recentHistory={
                isOwner
                  ? historyList.slice(0, 12).map((h) => ({
                      mediaKey: h.mediaKey,
                      item: h.item,
                      isSeries: h.isSeries,
                      season: h.season,
                      episode: h.episode,
                      currentTime: h.currentTime,
                      duration: h.duration,
                      updatedAt: h.updatedAt,
                    }))
                  : loadedProfile.recentHistory || []
              }
              watchingNowItems={stats?.watchingNowItems || []}
              wantToWatchItems={stats?.wantToWatchItems || []}
              topGenres={stats?.topGenres || []}
              friendsWeeklyFeed={friendsWeeklyFeed}
              friendsWithStatus={friendsWithStatus}
              friendsLoaded={friendsLoaded}
              canViewHistory={canViewHistory}
              canViewRatings={canViewRatings}
              canViewFriends={canViewFriends}
              testDesign={testDesign}
              bestWorkCandidates={(() => {
                const seen = new Set<string>();
                const list: ProfileBestWorkData[] = [];
                const sortedRatings = [...ownerRatedItems].sort((a, b) => b.score - a.score);
                for (const r of sortedRatings) {
                  if (seen.has(r.mediaKey)) continue;
                  seen.add(r.mediaKey);
                  list.push({
                    mediaKey: r.mediaKey,
                    title: r.title,
                    posterPath: r.item?.poster_path,
                    year: (r.item?.release_date || r.item?.first_air_date || '').slice(0, 4) || undefined,
                    score: r.score,
                    item: r.item || undefined,
                  });
                }
                const histPool = isOwner ? historyList : loadedProfile.recentHistory || [];
                for (const h of histPool) {
                  if (!h.item || seen.has(h.mediaKey)) continue;
                  seen.add(h.mediaKey);
                  list.push({
                    mediaKey: h.mediaKey,
                    title: getFeedItemDisplayTitle(h.item),
                    posterPath: h.item.poster_path,
                    year: (h.item.release_date || h.item.first_air_date || '').slice(0, 4) || undefined,
                    score: ratingsMap[h.mediaKey] ?? null,
                    item: h.item,
                  });
                }
                for (const fav of favoritesList) {
                  const mk = getMediaKey(fav);
                  if (seen.has(mk)) continue;
                  seen.add(mk);
                  list.push({
                    mediaKey: mk,
                    title: getFeedItemDisplayTitle(fav),
                    posterPath: fav.poster_path,
                    year: (fav.release_date || fav.first_air_date || '').slice(0, 4) || undefined,
                    score: ratingsMap[mk] ?? null,
                    item: fav,
                  });
                }
                return list;
              })()}
              formatMinutes={(mins) => formatMinutesAsHoursMins(mins, lang)}
              getPluralDaysLabel={(n) => getPluralDays(n, lang)}
              weekdayLabels={getWeekdayLabels(lang)}
              onOpenDetail={onOpenDetail}
              onOpenProfile={onOpenProfile}
              onSelectTab={(tab) => setActiveTab(tab)}
              renderAchievementsContent={() => (
                <div className="vdp-profile-ach-mini-list">
                  {badges.map((badge) => (
                    <div key={badge.id} className="vdp-profile-ach-mini-row">
                      <div className={`vdp-profile-badge-icon md ${badge.kind}`}>
                        {renderAchievementIcon(badge.id, badge.kind, true, 15, badge.streakTier)}
                      </div>
                      <div className="vdp-profile-ach-mini-info">
                        <div className="vdp-profile-ach-mini-title">{badge.label}</div>
                        <div className="vdp-profile-ach-mini-desc">{badge.description}</div>
                      </div>
                    </div>
                  ))}
                  {progressAchievements
                    .filter((a) => a.id !== 'streak' || !badges.some((b) => b.id === 'streak'))
                    .slice(0, 3)
                    .map((ach) => {
                      const pct = Math.min(100, Math.round((ach.current / ach.target) * 100));
                      const themeClass = getAchievementTheme(
                        ach.id,
                        'progress',
                        ach.unlocked,
                        'streakTier' in ach ? (ach.streakTier as number) : undefined
                      );
                      return (
                        <div key={ach.id} className="vdp-profile-ach-mini-row">
                          <div className={`vdp-profile-badge-icon md ${themeClass}`}>
                            {renderAchievementIcon(
                              ach.id,
                              'progress',
                              ach.unlocked,
                              15,
                              'streakTier' in ach ? (ach.streakTier as number) : undefined
                            )}
                          </div>
                          <div className="vdp-profile-ach-mini-info">
                            <div className="vdp-profile-ach-mini-title">{ach.title}</div>
                            <div className="vdp-profile-ach-mini-desc">
                              {tr(`${ach.current} из ${ach.target}`, `${ach.current} of ${ach.target}`)}
                            </div>
                            <div className="vdp-profile-ach-progress">
                              <div
                                className="vdp-profile-ach-progress-fill"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            />
          </div>
        )}

        {/* TAB 2: История */}
        {activeTab === 'history' && (
          <div className="vdp-profile-content">
            {!canViewHistory ? (
              <section className="vdp-profile-card vdp-profile-empty">
                {tr(
                  'Пользователь скрыл историю просмотров в настройках приватности.',
                  'This user hid their watch history in privacy settings.'
                )}
              </section>
            ) : (
              <>
                <div className="vdp-profile-toolbar">
                  <input
                    type="search"
                    className="vdp-profile-search-box"
                    placeholder={tr('Поиск по истории...', 'Search history...')}
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                  />

                  <div
                    className="vdp-profile-filter-group"
                    role="group"
                    aria-label={tr('Тип контента', 'Content type')}
                  >
                    {(
                      [
                        ['all', tr('Все', 'All')],
                        ['movie', tr('Фильмы', 'Movies')],
                        ['tv', tr('Сериалы', 'Series')],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`vdp-profile-filter-btn${
                          historyTypeFilter === key ? ' active' : ''
                        }`}
                        onClick={() => setHistoryTypeFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {isOwner && historyList.length > 0 && (
                    <div className="vdp-profile-clear-wrap">
                      {!confirmClearHistory ? (
                        <button
                          type="button"
                          className="vdp-profile-danger-outline-btn"
                          onClick={() => setConfirmClearHistory(true)}
                        >
                          {tr('Очистить историю', 'Clear history')}
                        </button>
                      ) : (
                        <div className="vdp-profile-confirm-row">
                          <button
                            type="button"
                            className="vdp-profile-danger-outline-btn solid"
                            onClick={() => {
                              onClearHistory();
                              setConfirmClearHistory(false);
                            }}
                          >
                            {tr('Подтвердить', 'Confirm')}
                          </button>
                          <button
                            type="button"
                            className="vdp-profile-filter-btn"
                            onClick={() => setConfirmClearHistory(false)}
                          >
                            {tr('Отмена', 'Cancel')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {groupedHistory.length === 0 ? (
                  <section className="vdp-profile-card vdp-profile-empty">
                    {tr('История просмотра пуста.', 'Watch history is empty.')}
                  </section>
                ) : (
                  groupedHistory.map((group) => (
                    <div key={group.label} className="vdp-profile-date-group">
                      <div className="vdp-profile-date-label">{group.label}</div>
                      <div className="vdp-profile-rows-stack">
                        {group.items.map((entry) => {
                          const title = getItemDisplayTitle(entry.item);
                          const pct =
                            entry.duration > 0
                              ? Math.min(100, Math.round((entry.currentTime / entry.duration) * 100))
                              : 0;
                          const statusLabel =
                            pct >= 90
                              ? tr('Почти досмотрено', 'Almost finished')
                              : pct <= 5
                              ? tr('Начато', 'Started')
                              : `${pct}%`;
                          const localizedPoster = resolveLocalizedItemPoster(entry.item, lang);
                          const posterUrl = localizedPoster
                            ? buildOptimizedImgUrl(localizedPoster, 185)
                            : null;
                          return (
                            <div key={entry.mediaKey} className="vdp-profile-item-row">
                              <div className="vdp-profile-mini-poster lg">
                                {posterUrl ? (
                                  <img
                                    src={posterUrl}
                                    alt={title}
                                    onLoad={handleImageLoad}
                                    onError={handleImageError}
                                  />
                                ) : (
                                  <IconMovie size={20} stroke={1.7} />
                                )}
                              </div>

                              <div className="vdp-profile-item-body">
                                <div className="vdp-profile-item-title">{title}</div>
                                <div className="vdp-profile-item-sub">
                                  {entry.isSeries
                                    ? tr(
                                        `Сериал · С${entry.season} Э${entry.episode}`,
                                        `Series · S${entry.season} E${entry.episode}`
                                      )
                                    : tr('Фильм', 'Movie')}
                                  {entry.duration > 0
                                    ? tr(
                                        ` · ${formatTime(entry.currentTime)} из ${formatTime(entry.duration)}`,
                                        ` · ${formatTime(entry.currentTime)} of ${formatTime(entry.duration)}`
                                      )
                                    : ''}
                                </div>
                                <div className="vdp-profile-gold-progress">
                                  <div
                                    className="vdp-profile-gold-progress-fill"
                                    style={{ width: `${Math.max(2, pct)}%` }}
                                  />
                                </div>
                              </div>

                              <div className="vdp-profile-item-right">
                                <span className="vdp-profile-item-pct">{statusLabel}</span>
                                <button
                                  type="button"
                                  className="vdp-profile-gold-btn sm"
                                  onClick={() =>
                                    onOpenDetail({
                                      ...entry.item,
                                      media_type: entry.isSeries ? 'tv' : 'movie',
                                    })
                                  }
                                >
                                  {tr('Продолжить', 'Continue')}
                                </button>
                                {isOwner && (
                                  <button
                                    type="button"
                                    className="vdp-profile-circle-del"
                                    onClick={() => onRemoveHistoryEntry(entry.mediaKey)}
                                    title={tr('Удалить из истории', 'Remove from history')}
                                    aria-label={tr(`Удалить ${title}`, `Remove ${title}`)}
                                  >
                                    <IconX size={14} stroke={2} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 3: Оценки */}
        {activeTab === 'ratings' && (
          <div className="vdp-profile-content">
            {!canViewRatings ? (
              <section className="vdp-profile-card vdp-profile-empty">
                {tr(
                  'Пользователь скрыл оценки в настройках приватности.',
                  'This user hid their ratings in privacy settings.'
                )}
              </section>
            ) : (
              <>
                <div className="vdp-profile-toolbar">
                  <div
                    className="vdp-profile-filter-group"
                    role="group"
                    aria-label={tr('Фильтр оценок', 'Ratings filter')}
                  >
                    {(
                      [
                        ['all', tr('Все', 'All')],
                        ['high', '9–10'],
                        ['mid', '7–8'],
                        ['low', '1–6'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`vdp-profile-filter-btn${ratingFilter === key ? ' active' : ''}`}
                        onClick={() => setRatingFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="vdp-profile-sort-wrap">
                    <span className="vdp-profile-sort-label">{tr('Сортировка', 'Sort')}</span>
                    <select
                      aria-label={tr('Сортировка оценок', 'Sort ratings')}
                      className="vdp-profile-select"
                      value={ratingSort}
                      onChange={(e) => setRatingSort(e.target.value as RatingSort)}
                    >
                      <option value="rating-desc">{tr('Сначала высокие', 'Highest first')}</option>
                      <option value="rating-asc">{tr('Сначала низкие', 'Lowest first')}</option>
                      <option value="title">{tr('По названию', 'By title')}</option>
                    </select>
                  </div>
                </div>

                {filteredRatings.length === 0 ? (
                  <section className="vdp-profile-card vdp-profile-empty">
                    {tr('Оценок пока нет.', 'No ratings yet.')}
                  </section>
                ) : (
                  <div className="vdp-profile-rows-stack">
                    {filteredRatings.map((entry) => {
                      const localizedPoster = resolveLocalizedItemPoster(entry.item, lang);
                      const posterUrl = localizedPoster
                        ? buildOptimizedImgUrl(localizedPoster, 185)
                        : null;
                      return (
                        <div key={entry.mediaKey} className="vdp-profile-item-row">
                          <button
                            type="button"
                            className="vdp-profile-list-main"
                            disabled={!entry.item}
                            onClick={() => entry.item && onOpenDetail(entry.item)}
                          >
                            <div className="vdp-profile-mini-poster lg">
                              {posterUrl ? (
                                <img
                                  src={posterUrl}
                                  alt={entry.title}
                                  onLoad={handleImageLoad}
                                  onError={handleImageError}
                                />
                              ) : (
                                <IconMovie size={20} stroke={1.7} />
                              )}
                            </div>
                            <div className="vdp-profile-item-body">
                              <div className="vdp-profile-item-title">{entry.title}</div>
                              <div className="vdp-profile-item-sub">
                                {entry.isSeries ? tr('Сериал', 'Series') : tr('Фильм', 'Movie')}
                              </div>
                            </div>
                          </button>

                          <div className="vdp-profile-item-right">
                            {isOwner && entry.item ? (
                              <>
                                <div
                                  className="vdp-user-stars"
                                  onMouseLeave={() => setHoverRatingTarget(null)}
                                  aria-label={tr(
                                    `Оценка для ${entry.title}`,
                                    `Rating for ${entry.title}`
                                  )}
                                >
                                  {[1, 2, 3, 4, 5].map((star) => {
                                    const activeHover =
                                      hoverRatingTarget?.mediaKey === entry.mediaKey
                                        ? hoverRatingTarget.score
                                        : null;
                                    const activeVal = activeHover ?? entry.score;
                                    const fillPercent =
                                      activeVal >= star * 2
                                        ? 100
                                        : activeVal >= star * 2 - 1
                                        ? 50
                                        : 0;
                                    return (
                                      <button
                                        key={star}
                                        type="button"
                                        className="vdp-user-star-btn"
                                        onMouseMove={(e) =>
                                          setHoverRatingTarget({
                                            mediaKey: entry.mediaKey,
                                            score: computeStarRating(e, star),
                                          })
                                        }
                                        onClick={(e) => {
                                          if (!entry.item) return;
                                          const clicked = computeStarRating(e, star);
                                          const next = entry.score === clicked ? null : clicked;
                                          setUserRating(entry.item, next);
                                        }}
                                        title={
                                          activeHover
                                            ? tr(
                                                `Оценить на ${activeHover} из 10`,
                                                `Rate ${activeHover} out of 10`
                                              )
                                            : tr(
                                                `Ваша оценка: ${entry.score} из 10`,
                                                `Your rating: ${entry.score} out of 10`
                                              )
                                        }
                                        aria-label={tr(
                                          `Оценить на ${star * 2} из 10`,
                                          `Rate ${star * 2} out of 10`
                                        )}
                                      >
                                        <span className="vdp-user-star-empty">
                                          <IconStar size={17} stroke={1.75} />
                                        </span>
                                        <span
                                          className="vdp-user-star-fill"
                                          style={{ width: `${fillPercent}%` }}
                                        >
                                          <IconStarFilled size={17} />
                                        </span>
                                      </button>
                                    );
                                  })}
                                  <span className="vdp-user-stars-value">
                                    {(hoverRatingTarget?.mediaKey === entry.mediaKey
                                      ? hoverRatingTarget.score
                                      : entry.score)}
                                    /10
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  className="vdp-profile-circle-del"
                                  onClick={() => entry.item && setUserRating(entry.item, null)}
                                  title={tr('Удалить оценку', 'Remove rating')}
                                  aria-label={tr(
                                    `Удалить оценку для ${entry.title}`,
                                    `Remove rating for ${entry.title}`
                                  )}
                                >
                                  <IconX size={14} stroke={2} />
                                </button>
                              </>
                            ) : (
                              <span className="vdp-profile-rating-badge">★ {entry.score}/10</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {ownerRatedItems.length < 10 ? (
                  <section className="vdp-profile-card vdp-profile-empty">
                    {tr(
                      'Распределение оценок появится после 10 оценок.',
                      'Rating distribution will appear after 10 ratings.'
                    )}
                    <br />
                    {tr(
                      `Сейчас оценено ${ownerRatedItems.length}, осталось ${10 - ownerRatedItems.length}.`,
                      `Currently rated ${ownerRatedItems.length}, ${10 - ownerRatedItems.length} left.`
                    )}
                  </section>
                ) : (
                  <section className="vdp-profile-card">
                    <h2 className="vdp-profile-card-title">
                      {tr('Распределение оценок', 'Rating distribution')}
                    </h2>
                    <div className="vdp-profile-ratings-chart">
                      {ratingDistribution.map((count, idx) => {
                        const score = idx + 1;
                        const heightPct =
                          count > 0 ? Math.max(8, Math.round((count / maxRatingCount) * 100)) : 0;
                        return (
                          <div key={score} className="vdp-profile-rating-col">
                            <div className="vdp-profile-rating-bar-wrap">
                              {count > 0 && <span className="vdp-profile-rating-count">{count}</span>}
                              <div
                                className={`vdp-profile-rating-bar${count === 0 ? ' zero' : ''}`}
                                style={count > 0 ? { height: `${heightPct}%` } : undefined}
                              />
                            </div>
                            <span className="vdp-profile-rating-axis">{score}</span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 4: Достижения */}
        {activeTab === 'achievements' && (
          <div className="vdp-profile-content">
            {isDemoQwertyTester && (
              <section className="vdp-profile-card vdp-profile-demo-test-card">
                <div className="vdp-profile-demo-test-head">
                  <div>
                    <h2 className="vdp-profile-card-title">Тест-меню достижений (qwerty)</h2>
                    <div className="vdp-profile-demo-test-sub">
                      Открыто {totalAchievementsUnlocked} из {totalAchievementsCount} • Нажимайте на
                      достижения для переключения
                    </div>
                  </div>
                  <div className="vdp-profile-demo-test-actions">
                    <button
                      type="button"
                      className="vdp-profile-gold-btn sm"
                      onClick={() => {
                        setDemoStreakDaysOverride(365);
                        const allOpen: Record<string, boolean> = {};
                        sortedAchievements.forEach((a) => {
                          allOpen[a.id] = true;
                        });
                        setDemoAchOverrides(allOpen);
                      }}
                    >
                      Открыть все
                    </button>
                    <button
                      type="button"
                      className="vdp-profile-dark-btn sm"
                      onClick={() => {
                        setDemoStreakDaysOverride(3);
                        const allClosed: Record<string, boolean> = {};
                        sortedAchievements.forEach((a) => {
                          if (a.id !== 'streak') allClosed[a.id] = false;
                        });
                        setDemoAchOverrides(allClosed);
                      }}
                    >
                      Сбросить все
                    </button>
                    <button
                      type="button"
                      className="vdp-profile-dark-btn sm"
                      onClick={() => setDemoTestPanelOpen((v) => !v)}
                    >
                      {demoTestPanelOpen ? 'Свернуть' : 'Развернуть'}
                    </button>
                  </div>
                </div>

                {demoTestPanelOpen && (
                  <div className="vdp-profile-demo-test-body">
                    <div className="vdp-profile-demo-streak-row">
                      <span className="vdp-profile-demo-label">Градация серии:</span>
                      {[
                        { days: 3, label: '3 дн. (закрыто)' },
                        { days: 7, label: '7 дн.' },
                        { days: 14, label: '14 дн.' },
                        { days: 30, label: '30 дн.' },
                        { days: 90, label: '3 мес.' },
                        { days: 365, label: '1 год' },
                      ].map((opt) => {
                        const activeStreak =
                          demoStreakDaysOverride !== null
                            ? demoStreakDaysOverride
                            : stats?.streakDays || 0;
                        const isActive = activeStreak === opt.days;
                        return (
                          <button
                            key={opt.days}
                            type="button"
                            className={`vdp-profile-demo-chip${isActive ? ' active' : ''}`}
                            onClick={() => {
                              setDemoStreakDaysOverride(opt.days);
                              setDemoAchOverrides((prev) => {
                                const copy = { ...prev };
                                delete copy.streak;
                                return copy;
                              });
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="vdp-profile-demo-chips">
                      {sortedAchievements
                        .filter((a) => a.id !== 'streak')
                        .map((ach) => (
                          <button
                            key={ach.id}
                            type="button"
                            className={`vdp-profile-demo-chip${ach.unlocked ? ' active' : ''}`}
                            onClick={() =>
                              setDemoAchOverrides((prev) => ({
                                ...prev,
                                [ach.id]: !ach.unlocked,
                              }))
                            }
                          >
                            <span>{ach.rawTitle}</span>
                            {ach.secret && <span className="vdp-profile-demo-secret">секрет</span>}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            <div className="vdp-profile-achievements-grid">
              {sortedAchievements.map((ach) => {
                const pct = Math.min(100, Math.round((ach.current / ach.target) * 100));
                const theme = getAchievementTheme(
                  ach.id,
                  ach.kind,
                  ach.unlocked,
                  ach.streakTier
                );
                return (
                  <div
                    key={ach.id}
                    className={`vdp-profile-achievement-card ${theme}`}
                  >
                    {ach.unlocked ? (
                      <div className={`vdp-profile-badge-icon xl ${theme}`}>
                        {renderAchievementIcon(ach.id, ach.kind, true, 24, ach.streakTier)}
                      </div>
                    ) : (
                      <div
                        className="vdp-profile-ach-ring"
                        style={
                          !ach.hideProgress
                            ? {
                                background: `conic-gradient(#f5b400 ${pct}%, rgba(255, 255, 255, 0.12) 0)`,
                              }
                            : undefined
                        }
                      >
                        <div className="vdp-profile-ach-ring-inner">
                          <IconQuestionMark size={20} stroke={2.2} />
                        </div>
                      </div>
                    )}

                    <div className="vdp-profile-achievement-title">{ach.title}</div>
                    <div className="vdp-profile-achievement-desc">{ach.description}</div>

                    {ach.tierLabel ? (
                      <span className="vdp-profile-ach-pill">{ach.tierLabel}</span>
                    ) : ach.unlocked && ach.unlockedAt > 0 ? (
                      <span className="vdp-profile-ach-pill">
                        {formatAchDate(ach.unlockedAt, lang)}
                      </span>
                    ) : (
                      !ach.hideProgress && (
                        <span className="vdp-profile-ach-pill">
                          {ach.current} / {ach.target}
                        </span>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 5: Друзья */}
        {activeTab === 'friends' && (
          <div className="vdp-profile-content">
            {!canViewFriends ? (
              <section className="vdp-profile-card vdp-profile-empty">
                {tr(
                  'Пользователь скрыл список друзей в настройках приватности.',
                  'This user hid their friends list in privacy settings.'
                )}
              </section>
            ) : (
              <>
                <section className="vdp-profile-card">
                  <div className="vdp-profile-card-head">
                    <h2 className="vdp-profile-card-title">
                      {tr('Что смотрят друзья', 'What friends are watching')}
                    </h2>
                    <span className="vdp-profile-muted-right">{tr('за неделю', 'this week')}</span>
                  </div>
                  {(() => {
                    const visibleFeed = testDesign
                      ? friendsWeeklyFeed.filter((entry) => {
                          const t = getFeedItemDisplayTitle(entry.item).trim().toLowerCase();
                          return (
                            Boolean(entry.item.poster_path) ||
                            (t !== 'видео' &&
                              t !== 'без названия' &&
                              t !== 'video' &&
                              t !== 'untitled')
                          );
                        })
                      : friendsWeeklyFeed;
                    return visibleFeed.length === 0 ? (
                      <div className="vdp-profile-dashed-empty">
                        {tr(
                          'За последнюю неделю друзья ещё ничего не смотрели.',
                          'Friends have not watched anything in the past week.'
                        )}
                      </div>
                    ) : (
                      <div className="vdp-category-row">
                        {visibleFeed.map((entry) => (
                          <FriendsFeedCard
                            key={entry.mediaKey}
                            entry={entry}
                            onOpenDetail={onOpenDetail}
                          />
                        ))}
                      </div>
                    );
                  })()}
                </section>

                <section className="vdp-profile-card">
                  {(() => {
                    const q = friendsSearch.trim().toLowerCase();
                    const onlineFriends = friendsWithStatus.filter(
                      (f) => f.statusKind === 'online' || f.statusKind === 'watching'
                    );
                    const matchesSearch = (name: string, username?: string | null) => {
                      if (!q) return true;
                      return (
                        name.toLowerCase().includes(q) ||
                        (username ? username.toLowerCase().includes(q) : false)
                      );
                    };

                    const visibleFriends = (
                      friendsSubTab === 'online' ? onlineFriends : friendsWithStatus
                    ).filter((f) => matchesSearch(f.name, f.friend.profile?.username));

                    const visibleIncoming = incomingRequests.filter((req) =>
                      matchesSearch(
                        req.profile?.displayName || req.profile?.username || tr('Пользователь', 'User'),
                        req.profile?.username
                      )
                    );

                    const visibleOutgoing = outgoingRequests.filter((req) =>
                      matchesSearch(
                        req.profile?.displayName || req.profile?.username || tr('Пользователь', 'User'),
                        req.profile?.username
                      )
                    );

                    return (
                      <>
                        <div className="vdp-profile-friends-toolbar">
                          <div className="vdp-profile-pill-tabs" role="tablist">
                            <button
                              type="button"
                              role="tab"
                              aria-selected={friendsSubTab === 'all'}
                              className={`vdp-profile-pill-tab vdp-profile-friends-tab-btn${
                                friendsSubTab === 'all' ? ' active' : ''
                              }`}
                              onClick={() => setFriendsSubTab('all')}
                            >
                              {tr('Все', 'All')}
                              <span className="vdp-profile-friends-tab-count">
                                {friendsWithStatus.length}
                              </span>
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={friendsSubTab === 'online'}
                              className={`vdp-profile-pill-tab vdp-profile-friends-tab-btn${
                                friendsSubTab === 'online' ? ' active' : ''
                              }`}
                              onClick={() => setFriendsSubTab('online')}
                            >
                              {tr('Онлайн', 'Online')}
                              <span className="vdp-profile-friends-tab-count">
                                {onlineFriends.length}
                              </span>
                            </button>
                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={friendsSubTab === 'incoming'}
                                  className={`vdp-profile-pill-tab vdp-profile-friends-tab-btn${
                                    friendsSubTab === 'incoming' ? ' active' : ''
                                  }`}
                                  onClick={() => setFriendsSubTab('incoming')}
                                >
                                  {tr('Входящие', 'Incoming')}
                                  <span
                                    className={`vdp-profile-friends-tab-count${
                                      incomingRequests.length > 0 ? ' is-accent' : ''
                                    }`}
                                  >
                                    {incomingRequests.length}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  role="tab"
                                  aria-selected={friendsSubTab === 'outgoing'}
                                  className={`vdp-profile-pill-tab vdp-profile-friends-tab-btn${
                                    friendsSubTab === 'outgoing' ? ' active' : ''
                                  }`}
                                  onClick={() => setFriendsSubTab('outgoing')}
                                >
                                  {tr('Исходящие', 'Outgoing')}
                                  <span className="vdp-profile-friends-tab-count">
                                    {outgoingRequests.length}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>

                          <div className="vdp-profile-friends-toolbar-right">
                            <div className="vdp-profile-friends-search-wrap">
                              <IconSearch size={15} className="vdp-profile-friends-search-icon" />
                              <input
                                type="text"
                                className="vdp-profile-input vdp-profile-friends-search"
                                placeholder={tr('Поиск друзей', 'Search friends')}
                                value={friendsSearch}
                                onChange={(e) => setFriendsSearch(e.target.value)}
                              />
                            </div>
                            {isOwner && (
                              <button
                                type="button"
                                className="vdp-profile-gold-btn vdp-profile-friends-add-icon-btn"
                                title={tr('Добавить друга', 'Add friend')}
                                onClick={() => {
                                  setFriendMessage(null);
                                  setShowAddFriendModal(true);
                                }}
                              >
                                <IconPlus size={16} stroke={2.2} />
                                {testDesign && <span>{tr('Добавить друга', 'Add friend')}</span>}
                              </button>
                            )}
                          </div>
                        </div>

                        {(friendsSubTab === 'all' || friendsSubTab === 'online') && (
                          <div className="vdp-profile-friends-tiles">
                            {visibleFriends.map(({ friend, name, slug, statusKind, statusText }) => (
                              <div key={friend.uid} className="vdp-profile-friend-tile">
                                <button
                                  type="button"
                                  className="vdp-profile-friend-tile-main"
                                  onClick={() => onOpenProfile?.(slug)}
                                  title={`${name} — ${statusText}`}
                                >
                                  <div
                                    className={`vdp-profile-friend-av-wrap${
                                      statusKind === 'watching' ? ' is-watching' : ''
                                    }`}
                                  >
                                    <FriendAvatar photoURL={friend.profile?.photoURL} name={name} />
                                    <span
                                      className={`vdp-profile-friend-dot${
                                        statusKind === 'watching'
                                          ? ' watch'
                                          : statusKind === 'online'
                                          ? ' on'
                                          : ''
                                      }`}
                                    />
                                  </div>
                                  <div className="vdp-profile-friend-tile-name">{name}</div>
                                  <div
                                    className={`vdp-profile-friend-tile-status${
                                      statusKind === 'watching'
                                        ? ' is-watch'
                                        : statusKind === 'online'
                                        ? ' is-on'
                                        : ''
                                    }`}
                                  >
                                    {statusText}
                                  </div>
                                </button>
                                {isOwner && currentUser && (
                                  <button
                                    type="button"
                                    className="vdp-profile-friend-tile-remove"
                                    title={tr('Удалить из друзей', 'Remove friend')}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setFriendToRemove({ uid: friend.uid, name });
                                    }}
                                  >
                                    <IconX size={12} stroke={2.2} />
                                  </button>
                                )}
                              </div>
                            ))}

                            {isOwner && friendsSubTab === 'all' && !q && (
                              <button
                                type="button"
                                className="vdp-profile-friend-tile vdp-profile-friend-invite-tile"
                                onClick={() => {
                                  setFriendMessage(null);
                                  setShowAddFriendModal(true);
                                }}
                              >
                                <div className="vdp-profile-friend-invite-circle">
                                  <IconPlus size={20} stroke={2} />
                                </div>
                                <div className="vdp-profile-friend-tile-name">
                                  {tr('Пригласить', 'Invite')}
                                </div>
                              </button>
                            )}

                            {visibleFriends.length === 0 && (!isOwner || friendsSubTab === 'online' || Boolean(q)) && (
                              <div className="vdp-profile-dashed-empty vdp-profile-friends-empty-full">
                                {q
                                  ? tr('Друзья по запросу не найдены.', 'No matching friends found.')
                                  : friendsSubTab === 'online'
                                  ? tr(
                                      'Сейчас никто из друзей не в сети.',
                                      'No friends are online right now.'
                                    )
                                  : tr('Список друзей пока пуст.', 'Friends list is empty.')}
                              </div>
                            )}
                          </div>
                        )}

                        {isOwner && friendsSubTab === 'incoming' && (
                          <div className="vdp-profile-friends-tiles">
                            {visibleIncoming.length === 0 ? (
                              <div className="vdp-profile-dashed-empty vdp-profile-friends-empty-full">
                                {tr('Входящих заявок в друзья нет.', 'No incoming friend requests.')}
                              </div>
                            ) : (
                              visibleIncoming.map((req) => {
                                const p = req.profile;
                                const name = p?.displayName || req.fromUid;
                                const slug = p?.username || req.fromUid;
                                return (
                                  <div key={req.id} className="vdp-profile-friend-tile">
                                    <button
                                      type="button"
                                      className="vdp-profile-friend-tile-main"
                                      onClick={() => onOpenProfile?.(slug)}
                                    >
                                      <div className="vdp-profile-friend-av-wrap">
                                        <FriendAvatar photoURL={p?.photoURL} name={name} />
                                      </div>
                                      <div className="vdp-profile-friend-tile-name">{name}</div>
                                      <div className="vdp-profile-friend-tile-status is-watch">
                                        {tr('хочет в друзья', 'wants to be friends')}
                                      </div>
                                    </button>
                                    <div className="vdp-profile-friend-tile-actions">
                                      <button
                                        type="button"
                                        className="vdp-profile-gold-btn vdp-profile-friend-tile-circle-btn"
                                        title={tr('Принять', 'Accept')}
                                        onClick={async () => {
                                          if (!currentUser) return;
                                          await acceptFriendRequest(req.fromUid, currentUser.uid);
                                          await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                        }}
                                      >
                                        <IconCheck size={14} stroke={2.4} />
                                      </button>
                                      <button
                                        type="button"
                                        className="vdp-profile-dark-btn vdp-profile-friend-tile-circle-btn"
                                        title={tr('Отклонить', 'Decline')}
                                        onClick={async () => {
                                          if (!currentUser) return;
                                          await deleteFriendRequest(req.fromUid, currentUser.uid);
                                          await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                        }}
                                      >
                                        <IconX size={14} stroke={2.2} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}

                        {isOwner && friendsSubTab === 'outgoing' && (
                          <div className="vdp-profile-friends-tiles">
                            {visibleOutgoing.length === 0 ? (
                              <div className="vdp-profile-dashed-empty vdp-profile-friends-empty-full">
                                {tr('Исходящих заявок нет.', 'No outgoing friend requests.')}
                              </div>
                            ) : (
                              visibleOutgoing.map((req) => {
                                const p = req.profile;
                                const name = p?.displayName || req.toUid;
                                const slug = p?.username || req.toUid;
                                return (
                                  <div key={req.id} className="vdp-profile-friend-tile">
                                    <button
                                      type="button"
                                      className="vdp-profile-friend-tile-main"
                                      onClick={() => onOpenProfile?.(slug)}
                                    >
                                      <div className="vdp-profile-friend-av-wrap">
                                        <FriendAvatar photoURL={p?.photoURL} name={name} />
                                      </div>
                                      <div className="vdp-profile-friend-tile-name">{name}</div>
                                      <div className="vdp-profile-friend-tile-status">
                                        {tr('ожидает ответа', 'pending')}
                                      </div>
                                    </button>
                                    <div className="vdp-profile-friend-tile-actions">
                                      <button
                                        type="button"
                                        className="vdp-profile-dark-btn vdp-profile-friend-tile-cancel-btn"
                                        onClick={async () => {
                                          if (!currentUser) return;
                                          await deleteFriendRequest(currentUser.uid, req.toUid);
                                          await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                        }}
                                      >
                                        {tr('Отменить', 'Cancel')}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </section>
              </>
            )}
          </div>
        )}

        <SiteFooter
          onOpenLegal={() => onOpenLegal?.()}
          onOpenBugReport={() => onOpenBugReport?.()}
          currentVersion={currentVersion}
          onNavigateVersion={onNavigateVersion}
          jutsuNav={jutsuNav}
        />
      </div>

      {showAddFriendModal && isOwner && (
        <div
          className="vdp-profile-modal-backdrop"
          onClick={() => setShowAddFriendModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label={tr('Добавить в друзья', 'Add friend')}
        >
          <div
            className="vdp-profile-modal-card vdp-profile-add-friend-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="vdp-profile-modal-head">
              <h3 className="vdp-profile-modal-title">{tr('Добавить в друзья', 'Add friend')}</h3>
              <button
                type="button"
                className="vdp-profile-icon-btn"
                onClick={() => setShowAddFriendModal(false)}
                aria-label={tr('Закрыть', 'Close')}
              >
                <IconX size={16} />
              </button>
            </div>
            <form className="vdp-profile-friend-add-form" onSubmit={handleSendFriendRequest}>
              <input
                type="text"
                className="vdp-profile-input"
                placeholder={tr('Имя, @username, ID или ссылка', 'Name, @username, ID or link')}
                value={friendQuery}
                onChange={(e) => setFriendQuery(e.target.value)}
                autoFocus
              />
              <button
                type="submit"
                className="vdp-profile-gold-btn sm"
                disabled={friendActionLoading || !friendQuery.trim()}
              >
                {tr('Отправить', 'Send')}
              </button>
            </form>

            <div className="vdp-friend-search-section">
              <div className="vdp-friend-search-label">
                {friendQuery.trim()
                  ? tr('Найденные пользователи', 'Matching users')
                  : tr('Недавно активные пользователи', 'Recently active users')}
              </div>
              {friendSearchLoading ? (
                <div className="vdp-friend-search-empty">
                  {tr('Поиск пользователей...', 'Searching users...')}
                </div>
              ) : friendSearchResults.length === 0 ? (
                <div className="vdp-friend-search-empty">
                  {friendQuery.trim()
                    ? tr(
                        'Никого не найдено. Проверьте имя или @username.',
                        'No users found. Check the name or @username.'
                      )
                    : tr('Пользователи пока не найдены.', 'No users found yet.')}
                </div>
              ) : (
                <div className="vdp-friend-search-list">
                  {friendSearchResults.map((candidate) => {
                    const isAlreadyFriend = friendsList.some((f) => f.uid === candidate.uid);
                    const hasIncoming = incomingRequests.some((r) => r.fromUid === candidate.uid);
                    const hasOutgoing = outgoingRequests.some((r) => r.toUid === candidate.uid);
                    const candName = candidate.displayName || candidate.username || candidate.uid;
                    const candSlug = candidate.username || candidate.uid;

                    return (
                      <div key={candidate.uid} className="vdp-friend-search-row">
                        <button
                          type="button"
                          className="vdp-friend-search-user"
                          onClick={() => {
                            setShowAddFriendModal(false);
                            onOpenProfile?.(candSlug);
                          }}
                        >
                          <FriendAvatar photoURL={candidate.photoURL} name={candName} />
                          <div className="vdp-friend-search-meta">
                            <div className="vdp-friend-search-name">{candName}</div>
                            <div className="vdp-friend-search-sub">
                              {candidate.username ? `@${candidate.username}` : candidate.uid.slice(0, 10)}
                            </div>
                          </div>
                        </button>
                        <div className="vdp-friend-search-actions">
                          {isAlreadyFriend ? (
                            <span className="vdp-friend-status-pill is-friend">
                              <IconUserCheck size={13} stroke={2.1} />
                              <span>{tr('В друзьях', 'Friends')}</span>
                            </span>
                          ) : hasIncoming ? (
                            <button
                              type="button"
                              className="vdp-profile-gold-btn sm"
                              disabled={friendActionLoading}
                              onClick={async () => {
                                if (!currentUser) return;
                                setFriendActionLoading(true);
                                setFriendMessage(null);
                                try {
                                  await acceptFriendRequest(candidate.uid, currentUser.uid);
                                  if (loadedProfile?.uid) {
                                    await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                  }
                                } catch (err) {
                                  setFriendMessage({
                                    type: 'error',
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : tr('Не удалось принять заявку.', 'Failed to accept request.'),
                                  });
                                } finally {
                                  setFriendActionLoading(false);
                                }
                              }}
                            >
                              {tr('Принять', 'Accept')}
                            </button>
                          ) : hasOutgoing ? (
                            <button
                              type="button"
                              className="vdp-profile-dark-btn sm"
                              disabled={friendActionLoading}
                              onClick={async () => {
                                if (!currentUser) return;
                                setFriendActionLoading(true);
                                try {
                                  await deleteFriendRequest(currentUser.uid, candidate.uid);
                                  if (loadedProfile?.uid) {
                                    await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                  }
                                } finally {
                                  setFriendActionLoading(false);
                                }
                              }}
                            >
                              {tr('Отменить', 'Cancel')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="vdp-profile-gold-btn sm"
                              disabled={friendActionLoading}
                              onClick={async () => {
                                if (!currentUser) return;
                                setFriendActionLoading(true);
                                setFriendMessage(null);
                                try {
                                  await sendFriendRequest(currentUser.uid, candidate.uid);
                                  setFriendMessage({
                                    type: 'success',
                                    text: tr(
                                      `Заявка отправлена пользователю ${candName}.`,
                                      `Friend request sent to ${candName}.`
                                    ),
                                  });
                                  if (loadedProfile?.uid) {
                                    await loadFriendsData(loadedProfile.uid, currentUser.uid);
                                  }
                                } catch (err) {
                                  setFriendMessage({
                                    type: 'error',
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : tr('Не удалось отправить заявку.', 'Failed to send friend request.'),
                                  });
                                } finally {
                                  setFriendActionLoading(false);
                                }
                              }}
                            >
                              <IconUserPlus size={14} stroke={2.1} />
                              <span>{tr('Добавить', 'Add')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="vdp-profile-invite-box">
              <span>
                {tr('Ссылка-приглашение:', 'Invite link:')} vdp.thehati.com/user/{slugOrUid}
              </span>
              <button
                type="button"
                className="vdp-profile-dark-btn sm"
                onClick={() => void handleCopyShareLink()}
              >
                {shareCopied ? tr('Скопировано', 'Copied') : tr('Скопировать', 'Copy')}
              </button>
            </div>
            {friendMessage && (
              <div
                className={`vdp-auth-alert ${
                  friendMessage.type === 'success'
                    ? 'vdp-auth-alert-success'
                    : 'vdp-auth-alert-error'
                }`}
              >
                {friendMessage.text}
              </div>
            )}
          </div>
        </div>
      )}

      {friendToRemove && currentUser && loadedProfile && (
        <div
          className="vdp-profile-modal-backdrop"
          onClick={() => setFriendToRemove(null)}
          role="dialog"
          aria-modal="true"
          aria-label={tr('Подтверждение удаления из друзей', 'Confirm friend removal')}
        >
          <div className="vdp-profile-modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="vdp-profile-modal-title">{tr('Удалить из друзей?', 'Remove friend?')}</h3>
            <p className="vdp-profile-modal-desc">
              {lang === 'en' ? (
                <>
                  Are you sure you want to remove <strong>{friendToRemove.name}</strong> from your
                  friends list?
                </>
              ) : lang === 'pl' ? (
                <>
                  Czy na pewno chcesz usunąć <strong>{friendToRemove.name}</strong> z listy
                  znajomych?
                </>
              ) : lang === 'uk' ? (
                <>
                  Ви справді хочете видалити <strong>{friendToRemove.name}</strong> зі списку
                  друзів?
                </>
              ) : (
                <>
                  Вы действительно хотите удалить <strong>{friendToRemove.name}</strong> из списка
                  друзей?
                </>
              )}
            </p>
            <div className="vdp-profile-modal-actions">
              <button
                type="button"
                className="vdp-profile-dark-btn"
                disabled={friendActionLoading}
                onClick={() => setFriendToRemove(null)}
              >
                {tr('Отмена', 'Cancel')}
              </button>
              <button
                type="button"
                className="vdp-profile-danger-outline-btn solid"
                disabled={friendActionLoading}
                onClick={async () => {
                  setFriendActionLoading(true);
                  try {
                    await removeFriend(currentUser.uid, friendToRemove.uid);
                    await loadFriendsData(loadedProfile.uid, currentUser.uid);
                    setFriendToRemove(null);
                  } finally {
                    setFriendActionLoading(false);
                  }
                }}
              >
                {friendActionLoading ? tr('Удаление...', 'Removing...') : tr('Удалить', 'Remove')}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmRemoveFriendModal && currentUser && loadedProfile && (
        <div
          className="vdp-profile-modal-backdrop"
          onClick={() => setConfirmRemoveFriendModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label={tr('Подтверждение удаления из друзей', 'Confirm friend removal')}
        >
          <div className="vdp-profile-modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="vdp-profile-modal-title">{tr('Удалить из друзей?', 'Remove friend?')}</h3>
            <p className="vdp-profile-modal-desc">
              {lang === 'en' ? (
                <>
                  Are you sure you want to remove <strong>{displayName}</strong> from your friends
                  list?
                </>
              ) : lang === 'pl' ? (
                <>
                  Czy na pewno chcesz usunąć <strong>{displayName}</strong> z listy znajomych?
                </>
              ) : lang === 'uk' ? (
                <>
                  Ви справді хочете видалити <strong>{displayName}</strong> зі списку друзів?
                </>
              ) : (
                <>
                  Вы действительно хотите удалить <strong>{displayName}</strong> из списка друзей?
                </>
              )}
            </p>
            <div className="vdp-profile-modal-actions">
              <button
                type="button"
                className="vdp-profile-dark-btn"
                disabled={friendActionLoading}
                onClick={() => setConfirmRemoveFriendModal(false)}
              >
                {tr('Отмена', 'Cancel')}
              </button>
              <button
                type="button"
                className="vdp-profile-danger-outline-btn solid"
                disabled={friendActionLoading}
                onClick={async () => {
                  setFriendActionLoading(true);
                  try {
                    await removeFriend(currentUser.uid, loadedProfile.uid);
                    await loadFriendsData(loadedProfile.uid, currentUser.uid);
                    setConfirmRemoveFriendModal(false);
                  } finally {
                    setFriendActionLoading(false);
                  }
                }}
              >
                {friendActionLoading
                  ? tr('Удаление...', 'Removing...')
                  : tr('Удалить из друзей', 'Remove friend')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
