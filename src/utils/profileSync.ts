import { updateProfile, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type UpdateData,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { CubCatalogItem } from './torrentResolver';
import {
  FavoriteCategory,
  WatchProgressEntry,
  getMediaKey,
  getUserRatedItemsSnapshot,
} from './storage';
import { sanitizeBannerOrImageValue, sanitizeUserImageUrl } from './urlSafety';
import {
  createTrustedBlobUrl,
  dataUrlToBlob,
  readCachedMediaBlobUrl,
  writeCachedMediaBlob,
} from './mediaCache';
import {
  DEMO_QWERTY_UID,
  DEMO_QWERTY_USERNAME,
  findDemoProfileByIdOrSlug,
  isDemoFriendUid,
  isDemoQwertyIdentifier,
} from './demoProfile';

export type ProfileBadgeKind =
  | 'creator'
  | 'beta'
  | 'streak-1'
  | 'streak-2'
  | 'streak-3'
  | 'streak-4'
  | 'streak-5';

export interface ProfileBadge {
  id: string;
  label: string;
  description: string;
  kind: ProfileBadgeKind;
  streakTier?: 1 | 2 | 3 | 4 | 5;
}

export const CREATOR_UID = 'TYgWuNdDFJZJCPV8law0HAcBWO12';

export function isCreatorAccount(user?: Pick<User, 'uid'> | null): boolean {
  return Boolean(user?.uid && user.uid === CREATOR_UID);
}

export function getStreakTier(streakDays?: number): 0 | 1 | 2 | 3 | 4 | 5 {
  const days = streakDays || 0;
  if (days >= 365) return 5;
  if (days >= 90) return 4;
  if (days >= 30) return 3;
  if (days >= 14) return 2;
  if (days >= 7) return 1;
  return 0;
}

export function getProfileBadges(
  profile: Pick<PublicUserProfile, 'uid' | 'username'> & { stats?: { streakDays?: number } }
): ProfileBadge[] {
  const badges: ProfileBadge[] = [];
  const uname = profile.username ? profile.username.trim().toLowerCase() : '';
  if (
    profile.uid === CREATOR_UID ||
    uname === 'thehati' ||
    profile.uid === DEMO_QWERTY_UID ||
    uname === DEMO_QWERTY_USERNAME
  ) {
    badges.push({
      id: 'creator',
      label: 'Создатель',
      description: 'Основатель и разработчик VDP.',
      kind: 'creator',
    });
  }
  badges.push({
    id: 'beta',
    label: 'Бета-тестер',
    description: 'Участник раннего тестирования платформы.',
    kind: 'beta',
  });
  const tier = getStreakTier(profile.stats?.streakDays);
  if (tier !== 0) {
    const tierMeta: Record<1 | 2 | 3 | 4 | 5, { label: string; description: string }> = {
      1: { label: 'Серия 7 дней', description: 'Смотрите 7 дней подряд.' },
      2: { label: 'Серия 14 дней', description: 'Смотрите 14 дней подряд.' },
      3: { label: 'Серия 30 дней', description: 'Смотрите 30 дней подряд.' },
      4: { label: 'Серия 3 месяца', description: 'Смотрите 90 дней подряд.' },
      5: { label: 'Серия 1 год', description: 'Смотрите 365 дней подряд.' },
    };
    badges.push({
      id: 'streak',
      label: tierMeta[tier].label,
      description: tierMeta[tier].description,
      kind: `streak-${tier}` as ProfileBadgeKind,
      streakTier: tier,
    });
  }
  return badges;
}

export function isBetaTesterAccount(
  user?: Pick<User, 'uid'> | null,
  profile?: Pick<PublicUserProfile, 'uid' | 'username'> | null
): boolean {
  const target = profile || (user?.uid ? { uid: user.uid, username: '' } : null);
  if (!target?.uid) return false;
  return getProfileBadges(target).some((b) => b.kind === 'beta');
}

export interface PublicCategorySummary {
  id: string;
  name: string;
  count: number;
  previewPosters?: string[];
}

export type ProfileBlockType =
  | 'weekly_activity'
  | 'lists'
  | 'favorites'
  | 'rating_distribution'
  | 'achievements'
  | 'streak'
  | 'history'
  | 'friends_watching'
  | 'friends_list'
  | 'quote'
  | 'best_work'
  | 'watching_now'
  | 'watching_latest'
  | 'want_to_watch'
  | 'custom_lists'
  | 'photo'
  | 'top_genres'
  | 'taste_match'
  | 'custom_note'
  | 'divider';

export interface ProfileBestWorkData {
  mediaKey: string;
  title: string;
  posterPath?: string;
  year?: string;
  score?: number | null;
  note?: string;
  item?: CubCatalogItem;
}

export interface ProfileHomeBlock {
  id: string;
  type: ProfileBlockType;
  span: 'half' | 'full';
  colSpan?: 1 | 2 | 3 | 4;
  rowSpan?: 1 | 2 | 3;
  colStart?: 1 | 2 | 3 | 4;
  rowStart?: number;
  quoteText?: string;
  quoteAuthor?: string;
  noteTitle?: string;
  noteBody?: string;
  photoUrl?: string;
  photoCaption?: string;
  bestWork?: ProfileBestWorkData | null;
}

export const DEFAULT_PROFILE_HOME_BLOCKS: ProfileHomeBlock[] = [
  { id: 'weekly_activity', type: 'weekly_activity', span: 'half', colSpan: 2, rowSpan: 2, colStart: 1, rowStart: 1 },
  { id: 'lists', type: 'lists', span: 'half', colSpan: 2, rowSpan: 2, colStart: 3, rowStart: 1 },
  { id: 'favorites', type: 'favorites', span: 'half', colSpan: 2, rowSpan: 2, colStart: 1, rowStart: 3 },
  { id: 'achievements', type: 'achievements', span: 'half', colSpan: 2, rowSpan: 2, colStart: 3, rowStart: 3 },
];

export interface PublicProfileGenreStat {
  id: number;
  count: number;
}

export interface PublicWatchingNowItem {
  mediaKey: string;
  title: string;
  posterPath?: string;
  isSeries?: boolean;
  item: CubCatalogItem;
}

export interface PublicProfileStats {
  episodesWatched: number;
  achievementsCount: number;
  watchHours: number;
  titlesCount: number;
  favoritesCount: number;
  ratingsCount: number;
  watchingCount: number;
  plannedCount: number;
  completedCount: number;
  droppedCount: number;
  activeDays: number;
  streakDays: number;
  weekMinutes: number;
  weeklyActivity?: number[];
  categoriesSummary: PublicCategorySummary[];
  topGenres?: PublicProfileGenreStat[];
  watchingNowItems?: PublicWatchingNowItem[];
  wantToWatchItems?: PublicWatchingNowItem[];
  hasTenRating?: boolean;
  hasNightWatch?: boolean;
  hasEarlyWatch?: boolean;
  visitedCreator?: boolean;
}

export interface ProfilePrivacySettings {
  showHistory: boolean;
  showRatings: boolean;
  showFriends: boolean;
}

export const DEFAULT_PRIVACY_SETTINGS: ProfilePrivacySettings = {
  showHistory: true,
  showRatings: true,
  showFriends: true,
};

export interface PublicHistorySummaryItem {
  mediaKey: string;
  item: CubCatalogItem;
  isSeries: boolean;
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export interface PublicRatingSummaryItem {
  mediaKey: string;
  score: number;
  item: CubCatalogItem | null;
  title: string;
  isSeries: boolean;
}

export interface PublicUserProfile {
  uid: string;
  username: string | null;
  displayName: string;
  photoURL: string;
  bannerURL: string;
  bio: string;
  createdAt: number;
  updatedAt: number;
  online?: boolean;
  stats: PublicProfileStats;
  recentHistory: PublicHistorySummaryItem[];
  recentRatings: PublicRatingSummaryItem[];
  privacy?: ProfilePrivacySettings;
  homeBlocks?: ProfileHomeBlock[];
}

export interface ProfileUpdatePayload {
  displayName: string;
  username: string;
  bio: string;
  photoURL: string;
  bannerURL: string;
  privacy?: ProfilePrivacySettings;
}

const USERNAME_REGEX = /^[a-z0-9_-]{3,24}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function isValidUsernameFormat(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function toDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeStreakDays(dayKeys: Set<string>): number {
  if (dayKeys.size === 0) return 0;
  const now = new Date();
  let streak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Allow streak to start today or yesterday
  if (!dayKeys.has(toDayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!dayKeys.has(toDayKey(cursor.getTime()))) {
      return 0;
    }
  }
  while (dayKeys.has(toDayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

const ACH_NIGHT_OWL_KEY = 'vdp_ach_night_owl';
const ACH_EARLY_BIRD_KEY = 'vdp_ach_early_bird';
const ACH_VISITED_CREATOR_KEY = 'vdp_ach_visited_creator';

function getAchievementFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function markAchievementFlag(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch {}
}

export function markVisitedCreatorAchievement(): void {
  markAchievementFlag(ACH_VISITED_CREATOR_KEY);
}

export function buildPublicProfileStats(
  historyList: WatchProgressEntry[],
  favoritesList: CubCatalogItem[],
  favoriteCategories: FavoriteCategory[],
  ratingsMap: Record<string, number>
): PublicProfileStats {
  let episodesWatched = 0;
  let totalWatchSeconds = 0;
  let weekSeconds = 0;

  const weekAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const weeklySeconds = [0, 0, 0, 0, 0, 0, 0]; // Пн..Вс
  const nowDate = new Date();
  const dayOfWeek = (nowDate.getDay() + 6) % 7; // 0 = Mon, 6 = Sun
  const mondayStart = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate() - dayOfWeek
  ).getTime();

  const recordWeekdaySeconds = (ts: number, sec: number) => {
    if (ts >= mondayStart && sec > 0) {
      const d = new Date(ts);
      const idx = (d.getDay() + 6) % 7;
      weeklySeconds[idx] += sec;
    }
  };

  const activeDayKeys = new Set<string>();
  const historyKeys = new Set<string>();
  const statusByKey = new Map<string, 'watching' | 'planned' | 'completed' | 'dropped'>();

  for (const entry of historyList) {
    if (!entry?.mediaKey) continue;
    historyKeys.add(entry.mediaKey);

    if (entry.updatedAt > 0) {
      activeDayKeys.add(toDayKey(entry.updatedAt));
    }

    const epList = Object.values(entry.episodesProgress || {});
    if (entry.isSeries) {
      let entrySeconds = 0;
      let completedEpisodes = 0;
      if (epList.length > 0) {
        for (const ep of epList) {
          const t = ep.currentTime || 0;
          const d = ep.duration || 0;
          entrySeconds += t;
          if (ep.updatedAt > 0) {
            activeDayKeys.add(toDayKey(ep.updatedAt));
            if (ep.updatedAt >= weekAgoMs) {
              weekSeconds += t;
            }
            recordWeekdaySeconds(ep.updatedAt, t);
          }
          if ((d > 0 && t / d >= 0.85) || t >= 600) {
            completedEpisodes += 1;
          }
        }
      } else {
        entrySeconds = entry.currentTime || 0;
        if (entry.updatedAt >= weekAgoMs) {
          weekSeconds += entrySeconds;
        }
        recordWeekdaySeconds(entry.updatedAt, entrySeconds);
        if (entrySeconds >= 600) {
          completedEpisodes = 1;
        }
      }
      episodesWatched += Math.max(completedEpisodes, epList.length > 0 ? 1 : 0);
      totalWatchSeconds += entrySeconds;

      // Consider series watching unless explicitly >= 94% on last episode without recent activity
      if (entry.duration > 0 && entry.currentTime / entry.duration >= 0.94 && epList.length <= 1) {
        statusByKey.set(entry.mediaKey, 'completed');
      } else {
        statusByKey.set(entry.mediaKey, 'watching');
      }
    } else {
      const t = entry.currentTime || 0;
      const d = entry.duration || 0;
      totalWatchSeconds += t;
      if (entry.updatedAt >= weekAgoMs) {
        weekSeconds += t;
      }
      recordWeekdaySeconds(entry.updatedAt, t);
      if (d > 0 && t / d >= 0.9) {
        statusByKey.set(entry.mediaKey, 'completed');
        episodesWatched += 1;
      } else {
        statusByKey.set(entry.mediaKey, 'watching');
      }
    }
  }

  const customFavoriteKeys = new Set<string>();
  const explicitStatusByKey = new Map<string, 'watching' | 'planned' | 'completed' | 'dropped'>();
  const statusPriority: Record<'watching' | 'planned' | 'completed' | 'dropped', number> = {
    planned: 1,
    dropped: 2,
    watching: 3,
    completed: 4,
  };

  for (const cat of favoriteCategories) {
    const name = (cat.name || '').trim().toLowerCase();
    const isCompletedCat = /просмотрен|watched|completed|finish/i.test(name);
    const isWatchingCat = /смотрю|watching|продолж/i.test(name);
    const isDroppedCat = /брошен|dropped|drop/i.test(name);
    const isPlannedCat = /в планах|хочу посмотреть|план|planned|plan/i.test(name);
    const isStatusCat = isCompletedCat || isWatchingCat || isDroppedCat || isPlannedCat;
    const isDefaultCat = cat.id === 'default' || name === 'избранное';

    const catStatus: 'watching' | 'planned' | 'completed' | 'dropped' | null = isCompletedCat
      ? 'completed'
      : isWatchingCat
      ? 'watching'
      : isDroppedCat
      ? 'dropped'
      : isPlannedCat
      ? 'planned'
      : null;

    for (const item of cat.items || []) {
      const key = getMediaKey(item);
      if (!isStatusCat && !isDefaultCat) {
        customFavoriteKeys.add(key);
      }
      if (catStatus) {
        const prev = explicitStatusByKey.get(key);
        if (!prev || statusPriority[catStatus] > statusPriority[prev]) {
          explicitStatusByKey.set(key, catStatus);
        }
      }
    }
  }

  for (const [key, st] of explicitStatusByKey.entries()) {
    statusByKey.set(key, st);
  }

  let watchingCount = 0;
  let plannedCount = 0;
  let completedCount = 0;
  let droppedCount = 0;
  for (const status of statusByKey.values()) {
    if (status === 'watching') watchingCount += 1;
    else if (status === 'planned') plannedCount += 1;
    else if (status === 'completed') completedCount += 1;
    else if (status === 'dropped') droppedCount += 1;
  }

  const ratingValues = Object.values(ratingsMap).filter(
    (v) => typeof v === 'number' && v >= 1 && v <= 10
  );
  const ratingsCount = ratingValues.length;
  const hasTenRating = ratingValues.some((v) => v === 10);

  let detectedNight = false;
  let detectedEarly = false;
  for (const entry of historyList) {
    if (!entry.updatedAt) continue;
    const hr = new Date(entry.updatedAt).getHours();
    if (hr >= 0 && hr < 5) detectedNight = true;
    else if (hr >= 5 && hr < 8) detectedEarly = true;
  }
  if (detectedNight) markAchievementFlag(ACH_NIGHT_OWL_KEY);
  if (detectedEarly) markAchievementFlag(ACH_EARLY_BIRD_KEY);

  const hasNightWatch = detectedNight || getAchievementFlag(ACH_NIGHT_OWL_KEY);
  const hasEarlyWatch = detectedEarly || getAchievementFlag(ACH_EARLY_BIRD_KEY);
  const visitedCreator = getAchievementFlag(ACH_VISITED_CREATOR_KEY);

  const uniqueTitleKeys = new Set<string>(historyKeys);
  for (const fav of favoritesList) {
    uniqueTitleKeys.add(getMediaKey(fav));
  }

  const categoriesSummary: PublicCategorySummary[] = favoriteCategories.map((cat) => ({
    id: cat.id,
    name: cat.name,
    count: Array.isArray(cat.items) ? cat.items.length : 0,
    previewPosters: (cat.items || [])
      .map((it) => it.poster_path)
      .filter((p): p is string => Boolean(p))
      .slice(0, 3),
  }));

  const watchHours = Math.round(totalWatchSeconds / 3600);
  const titlesCount = uniqueTitleKeys.size;
  const favoritesCount = customFavoriteKeys.size;
  const activeDays = activeDayKeys.size;
  const streakDays = computeStreakDays(activeDayKeys);

  // Top genres across history & favorites
  const genreCounts = new Map<number, number>();
  const countedGenreMedia = new Set<string>();
  const collectGenres = (it?: CubCatalogItem | null, weight = 1) => {
    if (!it || !Array.isArray(it.genre_ids) || it.genre_ids.length === 0) return;
    const mk = getMediaKey(it);
    if (countedGenreMedia.has(mk)) return;
    countedGenreMedia.add(mk);
    for (const gid of it.genre_ids) {
      if (typeof gid === 'number' && gid > 0) {
        genreCounts.set(gid, (genreCounts.get(gid) || 0) + weight);
      }
    }
  };
  for (const h of historyList) collectGenres(h.item, 1);
  for (const f of favoritesList) collectGenres(f, 1);
  for (const cat of favoriteCategories) {
    for (const it of cat.items || []) collectGenres(it, 1);
  }
  const topGenres: PublicProfileGenreStat[] = Array.from(genreCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, count]) => ({ id, count }));

  // Currently watching items (up to 6)
  const watchingCat = favoriteCategories.find((cat) => {
    const n = cat.name.trim().toLowerCase();
    return n === 'смотрю' || n === 'watching';
  });
  const watchingNowItems: PublicWatchingNowItem[] = (watchingCat?.items || [])
    .slice(0, 6)
    .map((it) => ({
      mediaKey: getMediaKey(it),
      title: getItemTitle(it),
      posterPath: it.poster_path,
      isSeries: Boolean(it.media_type === 'tv' || (!it.title && it.name)),
      item: compactCatalogItem(it),
    }));

  // Want to watch / Planned items (up to 6)
  const plannedCat = favoriteCategories.find((cat) => {
    const n = cat.name.trim().toLowerCase();
    return /в планах|хочу посмотреть|план|planned|plan/i.test(n);
  });
  const wantToWatchItems: PublicWatchingNowItem[] = (plannedCat?.items || [])
    .slice(0, 6)
    .map((it) => ({
      mediaKey: getMediaKey(it),
      title: getItemTitle(it),
      posterPath: it.poster_path,
      isSeries: Boolean(it.media_type === 'tv' || (!it.title && it.name)),
      item: compactCatalogItem(it),
    }));

  return {
    episodesWatched,
    achievementsCount: 0,
    watchHours,
    titlesCount,
    favoritesCount,
    ratingsCount,
    watchingCount,
    plannedCount,
    completedCount,
    droppedCount,
    activeDays,
    streakDays,
    weekMinutes: Math.round(weekSeconds / 60),
    weeklyActivity: weeklySeconds.map((s) => Math.round(s / 60)),
    categoriesSummary,
    topGenres,
    watchingNowItems,
    wantToWatchItems,
    hasTenRating,
    hasNightWatch,
    hasEarlyWatch,
    visitedCreator,
  };
}

function compactCatalogItem(item: CubCatalogItem): CubCatalogItem {
  return stripUndefined({
    id: item.id,
    title: item.title,
    name: item.name,
    original_title: item.original_title,
    original_name: item.original_name,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    overview: item.overview ? item.overview.slice(0, 280) : undefined,
    media_type: item.media_type,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
  });
}

function getItemTitle(item: CubCatalogItem): string {
  return item.title || item.name || item.original_title || item.original_name || `ID ${item.id}`;
}

export async function setOwnProfilePresence(uid: string, online: boolean): Promise<void> {
  if (!uid) return;
  await updateDoc(doc(db, 'publicProfiles', uid), {
    online,
    updatedAt: Date.now(),
  });
}

export function sendOfflinePresenceKeepalive(uid: string, idToken: string | null): void {
  if (!uid || !idToken) return;
  const projectId = db.app.options.projectId;
  if (!projectId) return;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/publicProfiles/${encodeURIComponent(
    uid
  )}?updateMask.fieldPaths=online&updateMask.fieldPaths=updatedAt`;
  try {
    void fetch(url, {
      method: 'PATCH',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        fields: {
          online: { booleanValue: false },
          updatedAt: { integerValue: String(Date.now()) },
        },
      }),
    }).catch(() => {});
  } catch {}
}

function canAccessDemoProfile(): boolean {
  return auth.currentUser?.uid === CREATOR_UID || auth.currentUser?.uid === DEMO_QWERTY_UID;
}

export function subscribeUserProfile(
  uid: string,
  onProfile: (profile: PublicUserProfile | null) => void
): () => void {
  if (!uid) return () => {};
  const demo = findDemoProfileByIdOrSlug(uid);
  if (demo) {
    onProfile(canAccessDemoProfile() ? demo : null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'publicProfiles', uid),
    (snap) => {
      if (!snap.exists()) {
        onProfile(null);
        return;
      }
      onProfile(snap.data() as PublicUserProfile);
    },
    () => {}
  );
}

export async function touchOwnProfilePresence(uid: string): Promise<void> {
  await setOwnProfilePresence(uid, true);
}

export function extractProfileHandleFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/user\/([^/?#]+)/i);
  if (urlMatch && urlMatch[1]) {
    try {
      return decodeURIComponent(urlMatch[1]).trim().replace(/^@+/, '');
    } catch {
      return urlMatch[1].trim().replace(/^@+/, '');
    }
  }
  return trimmed.replace(/^@+/, '');
}

export async function resolveUserProfileBySlugOrUid(
  idOrUsername: string
): Promise<PublicUserProfile | null> {
  const cleaned = extractProfileHandleFromInput(idOrUsername);
  if (!cleaned) return null;

  if (isDemoQwertyIdentifier(cleaned) || isDemoFriendUid(cleaned)) {
    return canAccessDemoProfile() ? findDemoProfileByIdOrSlug(cleaned) : null;
  }
  const demoBySlug = findDemoProfileByIdOrSlug(cleaned);
  if (demoBySlug) {
    return canAccessDemoProfile() ? demoBySlug : null;
  }

  const lower = normalizeUsername(cleaned);
  let targetUid: string | null = null;

  if (isValidUsernameFormat(lower)) {
    try {
      const unameSnap = await getDoc(doc(db, 'usernames', lower));
      if (unameSnap.exists()) {
        const data = unameSnap.data() as { uid?: string };
        if (typeof data?.uid === 'string' && data.uid) {
          targetUid = data.uid;
        }
      }
    } catch {
      // Fallback to direct UID lookup below
    }
  }

  const candidateUid = targetUid || cleaned;
  const profileSnap = await getDoc(doc(db, 'publicProfiles', candidateUid));
  if (!profileSnap.exists()) {
    return null;
  }
  return profileSnap.data() as PublicUserProfile;
}

const RECENT_PROFILES_CACHE_TTL_MS = 60 * 1000;
let recentProfilesCache: { list: PublicUserProfile[]; fetchedAt: number } | null = null;

async function fetchRecentPublicProfiles(): Promise<PublicUserProfile[]> {
  if (
    recentProfilesCache &&
    Date.now() - recentProfilesCache.fetchedAt < RECENT_PROFILES_CACHE_TTL_MS
  ) {
    return recentProfilesCache.list;
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'publicProfiles'), orderBy('updatedAt', 'desc'), limit(60))
    );
    const list = snap.docs.map((d) => d.data() as PublicUserProfile).filter((p) => Boolean(p?.uid));
    recentProfilesCache = { list, fetchedAt: Date.now() };
    return list;
  } catch {
    return recentProfilesCache?.list || [];
  }
}

export async function searchPublicProfiles(
  rawQuery: string,
  excludeUid?: string,
  maxResults = 12
): Promise<PublicUserProfile[]> {
  const cleaned = extractProfileHandleFromInput(rawQuery);
  const lower = cleaned.toLowerCase();
  const byUid = new Map<string, PublicUserProfile>();

  const addProfile = (p: PublicUserProfile | null | undefined) => {
    if (!p?.uid) return;
    if (excludeUid && p.uid === excludeUid) return;
    if (!byUid.has(p.uid)) {
      byUid.set(p.uid, p);
    }
  };

  if (!lower) {
    const recent = await fetchRecentPublicProfiles();
    for (const p of recent) {
      addProfile(p);
      if (byUid.size >= maxResults) break;
    }
  } else {
    const unamePrefixes = new Set<string>();
    if (/^[a-z0-9_-]{1,24}$/.test(lower)) {
      unamePrefixes.add(lower);
    }
    const namePrefixes = Array.from(
      new Set([
        cleaned,
        cleaned.charAt(0).toUpperCase() + cleaned.slice(1),
        cleaned.toLowerCase(),
      ])
    ).filter((s) => s.length >= 1);

    const [exactProf, recentList, usernameResults, displayNameResults] = await Promise.all([
      resolveUserProfileBySlugOrUid(cleaned).catch(() => null),
      fetchRecentPublicProfiles(),
      Promise.all(
        Array.from(unamePrefixes).map(async (pfx) => {
          try {
            const uSnap = await getDocs(
              query(
                collection(db, 'usernames'),
                where('username', '>=', pfx),
                where('username', '<=', `${pfx}\uf8ff`),
                limit(10)
              )
            );
            const uids = uSnap.docs
              .map((d) => String((d.data() as { uid?: string })?.uid || ''))
              .filter(Boolean);
            const profSnaps = await Promise.all(
              uids.map((uid) => getDoc(doc(db, 'publicProfiles', uid)).catch(() => null))
            );
            return profSnaps
              .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
              .map((s) => s.data() as PublicUserProfile);
          } catch {
            return [] as PublicUserProfile[];
          }
        })
      ),
      Promise.all(
        namePrefixes.map(async (pfx) => {
          try {
            const pSnap = await getDocs(
              query(
                collection(db, 'publicProfiles'),
                where('displayName', '>=', pfx),
                where('displayName', '<=', `${pfx}\uf8ff`),
                limit(10)
              )
            );
            return pSnap.docs.map((d) => d.data() as PublicUserProfile);
          } catch {
            return [] as PublicUserProfile[];
          }
        })
      ),
    ]);

    addProfile(exactProf);
    for (const batch of usernameResults) {
      for (const p of batch) addProfile(p);
    }
    for (const batch of displayNameResults) {
      for (const p of batch) addProfile(p);
    }
    for (const p of recentList) {
      const unameMatch = p.username ? p.username.toLowerCase().includes(lower) : false;
      const nameMatch = (p.displayName || '').toLowerCase().includes(lower);
      const uidMatch = p.uid.toLowerCase().startsWith(lower);
      if (unameMatch || nameMatch || uidMatch) {
        addProfile(p);
      }
    }
  }

  const ranked = Array.from(byUid.values()).sort((a, b) => {
    if (lower) {
      const scoreOf = (p: PublicUserProfile) => {
        const u = (p.username || '').toLowerCase();
        const d = (p.displayName || '').toLowerCase();
        if (u === lower || p.uid.toLowerCase() === lower) return 4;
        if (d === lower) return 3;
        if (u.startsWith(lower) || d.startsWith(lower)) return 2;
        return 1;
      };
      const diff = scoreOf(b) - scoreOf(a);
      if (diff !== 0) return diff;
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  const sliced = ranked.slice(0, maxResults);
  await Promise.all(
    sliced.map(async (p, idx) => {
      if (p.photoURL && p.photoURL.startsWith('vdp-media://')) {
        const resolved = await resolveProfileMediaUrl(p.uid, p.photoURL).catch(() => '');
        sliced[idx] = { ...p, photoURL: resolved || '' };
      }
    })
  );
  return sliced;
}

const PROFILE_SNAPSHOT_DEDUP_MS = 30_000;
const STICKY_PROFILE_STAT_KEYS = new Set<keyof PublicProfileStats>([
  'hasNightWatch',
  'hasEarlyWatch',
  'visitedCreator',
]);
const inFlightProfileSnapshots = new Map<string, Promise<void>>();
const pendingProfileSnapshots = new Map<string, () => Promise<void>>();
const lastPublishedSnapshotByUid = new Map<string, { signature: string; at: number }>();

export function resetProfileSnapshotSyncStateForTests(): void {
  inFlightProfileSnapshots.clear();
  pendingProfileSnapshots.clear();
  lastPublishedSnapshotByUid.clear();
}

export function buildProfileSnapshotUpdatePayload(
  rawStats: PublicProfileStats,
  recentHistory: PublicHistorySummaryItem[],
  recentRatings: PublicRatingSummaryItem[],
  now = Date.now()
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    updatedAt: now,
    online: true,
    recentHistory: stripUndefined(recentHistory),
    recentRatings: stripUndefined(recentRatings),
  };

  for (const [key, value] of Object.entries(rawStats) as Array<
    [keyof PublicProfileStats, PublicProfileStats[keyof PublicProfileStats]]
  >) {
    if (STICKY_PROFILE_STAT_KEYS.has(key)) {
      if (value) {
        payload[`stats.${key}`] = true;
      }
      continue;
    }
    if (value !== undefined) {
      payload[`stats.${key}`] = stripUndefined(value);
    }
  }

  return payload;
}

export async function publishOwnProfileSnapshot(
  user: User,
  historyList: WatchProgressEntry[],
  favoritesList: CubCatalogItem[],
  favoriteCategories: FavoriteCategory[],
  ratingsMap: Record<string, number>
): Promise<void> {
  if (user.uid === DEMO_QWERTY_UID) return;
  const ref = doc(db, 'publicProfiles', user.uid);

  const rawStats = buildPublicProfileStats(
    historyList,
    favoritesList,
    favoriteCategories,
    ratingsMap
  );

  const knownItems = new Map<string, CubCatalogItem>();
  for (const [mediaKey, item] of Object.entries(getUserRatedItemsSnapshot())) {
    if (item && item.id) knownItems.set(mediaKey, item);
  }
  for (const h of historyList) {
    if (h.item && h.mediaKey) knownItems.set(h.mediaKey, h.item);
  }
  for (const f of favoritesList) {
    knownItems.set(getMediaKey(f), f);
  }
  for (const cat of favoriteCategories) {
    for (const f of cat.items || []) {
      knownItems.set(getMediaKey(f), f);
    }
  }

  const recentHistory: PublicHistorySummaryItem[] = historyList.slice(0, 40).map((h) => ({
    mediaKey: h.mediaKey,
    item: compactCatalogItem(h.item),
    isSeries: h.isSeries,
    season: h.season,
    episode: h.episode,
    currentTime: Math.round(h.currentTime || 0),
    duration: Math.round(h.duration || 0),
    updatedAt: h.updatedAt || Date.now(),
  }));

  const recentRatings: PublicRatingSummaryItem[] = Object.entries(ratingsMap)
    .filter(([, score]) => typeof score === 'number' && score >= 1 && score <= 10)
    .slice(0, 80)
    .map(([mediaKey, score]) => {
      const found = knownItems.get(mediaKey) || null;
      const [rawType, rawId] = mediaKey.split(':');
      return {
        mediaKey,
        score,
        item: found ? compactCatalogItem(found) : null,
        title: found
          ? getItemTitle(found)
          : rawType === 'tv'
          ? `Сериал #${rawId || mediaKey}`
          : `Фильм #${rawId || mediaKey}`,
        isSeries: found
          ? Boolean(found.media_type === 'tv' || (!found.title && found.name))
          : rawType === 'tv',
      };
    });

  const signature = JSON.stringify({
    stats: rawStats,
    recentHistory,
    recentRatings,
  });

  if (!inFlightProfileSnapshots.has(user.uid)) {
    const cached = lastPublishedSnapshotByUid.get(user.uid);
    if (
      cached &&
      cached.signature === signature &&
      Date.now() - cached.at < PROFILE_SNAPSHOT_DEDUP_MS
    ) {
      return;
    }
  }

  const runWrite = async (): Promise<void> => {
    const cached = lastPublishedSnapshotByUid.get(user.uid);
    if (
      cached &&
      cached.signature === signature &&
      Date.now() - cached.at < PROFILE_SNAPSHOT_DEDUP_MS
    ) {
      return;
    }

    const now = Date.now();
    try {
      await updateDoc(
        ref,
        buildProfileSnapshotUpdatePayload(
          rawStats,
          recentHistory,
          recentRatings,
          now
        ) as UpdateData<DocumentData>
      );
    } catch (err) {
      if ((err as { code?: string })?.code !== 'not-found') {
        throw err;
      }

      // First-time creation fallback: use a server-side transaction so a stale/empty
      // client cache read can NEVER overwrite an existing profile created concurrently.
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) {
          tx.update(
            ref,
            buildProfileSnapshotUpdatePayload(
              rawStats,
              recentHistory,
              recentRatings,
              Date.now()
            ) as UpdateData<DocumentData>
          );
          return;
        }

        const stats: PublicProfileStats = {
          ...rawStats,
          hasNightWatch: Boolean(rawStats.hasNightWatch),
          hasEarlyWatch: Boolean(rawStats.hasEarlyWatch),
          visitedCreator: Boolean(rawStats.visitedCreator),
        };

        const creationMs = user.metadata?.creationTime
          ? Date.parse(user.metadata.creationTime)
          : NaN;
        const createdAt = Number.isFinite(creationMs) && creationMs > 0 ? creationMs : Date.now();

        const docPayload: PublicUserProfile = stripUndefined({
          uid: user.uid,
          username: null,
          displayName: (user.displayName || user.email || 'Пользователь').slice(0, 80),
          photoURL: (user.photoURL ?? '').slice(0, 450000),
          bannerURL: '',
          bio: '',
          createdAt,
          updatedAt: Date.now(),
          online: true,
          stats,
          recentHistory,
          recentRatings,
          privacy: DEFAULT_PRIVACY_SETTINGS,
        });

        tx.set(ref, docPayload, { merge: true });
      });
    }

    lastPublishedSnapshotByUid.set(user.uid, { signature, at: Date.now() });
  };

  const existingInFlight = inFlightProfileSnapshots.get(user.uid);
  if (existingInFlight) {
    pendingProfileSnapshots.set(user.uid, runWrite);
    return existingInFlight;
  }

  const loopPromise = (async () => {
    let nextTask: (() => Promise<void>) | undefined = runWrite;
    while (nextTask) {
      const current = nextTask;
      pendingProfileSnapshots.delete(user.uid);
      await current();
      nextTask = pendingProfileSnapshots.get(user.uid);
    }
  })().finally(() => {
    if (inFlightProfileSnapshots.get(user.uid) === loopPromise) {
      inFlightProfileSnapshots.delete(user.uid);
    }
    pendingProfileSnapshots.delete(user.uid);
  });

  inFlightProfileSnapshots.set(user.uid, loopPromise);
  return loopPromise;
}

const VALID_BLOCK_TYPES = new Set<ProfileBlockType>([
  'weekly_activity',
  'lists',
  'favorites',
  'rating_distribution',
  'achievements',
  'streak',
  'history',
  'friends_watching',
  'friends_list',
  'quote',
  'best_work',
  'watching_now',
  'watching_latest',
  'want_to_watch',
  'custom_lists',
  'photo',
  'top_genres',
  'taste_match',
  'custom_note',
  'divider',
]);

export function sanitizeProfileHomeBlocks(blocks: ProfileHomeBlock[]): ProfileHomeBlock[] {
  const out: ProfileHomeBlock[] = [];
  const seenIds = new Set<string>();
  for (const raw of blocks) {
    if (!raw || !VALID_BLOCK_TYPES.has(raw.type)) continue;
    const id = (raw.id || `${raw.type}-${out.length}`).slice(0, 64);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const rawCol = typeof raw.colSpan === 'number' ? Math.round(raw.colSpan) : raw.span === 'full' ? 4 : 2;
    const colSpan = Math.max(1, Math.min(4, rawCol)) as 1 | 2 | 3 | 4;
    const rawRow = typeof raw.rowSpan === 'number' ? Math.round(raw.rowSpan) : 1;
    const rowSpan = Math.max(1, Math.min(3, rawRow)) as 1 | 2 | 3;
    const rawColStart = typeof raw.colStart === 'number' ? Math.round(raw.colStart) : undefined;
    const colStart =
      rawColStart !== undefined
        ? (Math.max(1, Math.min(5 - colSpan, rawColStart)) as 1 | 2 | 3 | 4)
        : undefined;
    const rawRowStart = typeof raw.rowStart === 'number' ? Math.round(raw.rowStart) : undefined;
    const rowStart =
      rawRowStart !== undefined ? Math.max(1, Math.min(40, rawRowStart)) : undefined;
    const cleaned: ProfileHomeBlock = {
      id,
      type: raw.type,
      span: colSpan >= 3 ? 'full' : 'half',
      colSpan,
      rowSpan,
      colStart,
      rowStart,
    };
    if (raw.type === 'quote') {
      if (raw.quoteText) cleaned.quoteText = raw.quoteText.slice(0, 280);
      if (raw.quoteAuthor) cleaned.quoteAuthor = raw.quoteAuthor.slice(0, 80);
    } else if (raw.type === 'custom_note') {
      if (raw.noteTitle) cleaned.noteTitle = raw.noteTitle.slice(0, 80);
      if (raw.noteBody) cleaned.noteBody = raw.noteBody.slice(0, 600);
    } else if (raw.type === 'photo') {
      const safePhoto = sanitizeUserImageUrl(raw.photoUrl);
      if (safePhoto) cleaned.photoUrl = safePhoto.slice(0, 160000);
      if (raw.photoCaption) cleaned.photoCaption = raw.photoCaption.slice(0, 120);
    } else if (raw.type === 'best_work' && raw.bestWork && raw.bestWork.mediaKey) {
      cleaned.bestWork = stripUndefined({
        mediaKey: raw.bestWork.mediaKey.slice(0, 64),
        title: (raw.bestWork.title || '').slice(0, 140),
        posterPath: raw.bestWork.posterPath ? raw.bestWork.posterPath.slice(0, 300) : undefined,
        year: raw.bestWork.year ? raw.bestWork.year.slice(0, 8) : undefined,
        score: typeof raw.bestWork.score === 'number' ? raw.bestWork.score : null,
        note: raw.bestWork.note ? raw.bestWork.note.slice(0, 240) : undefined,
        item: raw.bestWork.item ? compactCatalogItem(raw.bestWork.item) : undefined,
      });
    }
    out.push(stripUndefined(cleaned));
    if (out.length >= 20) break;
  }
  return out;
}

export async function saveProfileHomeBlocks(
  user: User,
  blocks: ProfileHomeBlock[]
): Promise<ProfileHomeBlock[]> {
  const sanitized = sanitizeProfileHomeBlocks(blocks);
  const ref = doc(db, 'publicProfiles', user.uid);
  let existingName = user.displayName || user.email || 'Пользователь';
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<PublicUserProfile>;
      if (data.displayName) existingName = data.displayName;
    }
  } catch {}
  await setDoc(
    ref,
    {
      uid: user.uid,
      displayName: existingName.slice(0, 80),
      updatedAt: Date.now(),
      homeBlocks: sanitized,
    },
    { merge: true }
  );
  return sanitized;
}

export async function claimUsernameAndUpdateProfile(
  user: User,
  payload: ProfileUpdatePayload,
  onMediaUploadProgress?: (uploadedChunks: number, totalChunks: number) => void
): Promise<{ username: string | null }> {
  const trimmedName = payload.displayName.trim().slice(0, 80);
  if (!trimmedName) {
    throw new Error('Введите отображаемое имя.');
  }

  const nextUsernameRaw = normalizeUsername(payload.username);
  if (nextUsernameRaw && !isValidUsernameFormat(nextUsernameRaw)) {
    throw new Error(
      'Никнейм может содержать только латинские буквы, цифры, _ и - (от 3 до 24 символов).'
    );
  }
  const nextUsername: string | null = nextUsernameRaw || null;

  let finalPhotoUrl = sanitizeUserImageUrl(payload.photoURL);
  if (payload.photoURL.trim() && !finalPhotoUrl) {
    throw new Error('Некорректная ссылка на аватар (разрешены только https:// или загруженные изображения).');
  }
  if (
    finalPhotoUrl.startsWith('data:') &&
    (finalPhotoUrl.startsWith('data:image/gif') || finalPhotoUrl.length > 60000)
  ) {
    finalPhotoUrl = await uploadChunkedProfileMedia(
      user.uid,
      'avatar',
      finalPhotoUrl,
      onMediaUploadProgress
    );
  }

  let finalBannerUrl = sanitizeBannerOrImageValue(payload.bannerURL);
  if (payload.bannerURL.trim() && !finalBannerUrl) {
    throw new Error('Некорректная ссылка на баннер (разрешены только https://, градиенты или загруженные изображения).');
  }
  if (
    finalBannerUrl.startsWith('data:') &&
    (finalBannerUrl.startsWith('data:image/gif') || finalBannerUrl.length > 60000)
  ) {
    finalBannerUrl = await uploadChunkedProfileMedia(
      user.uid,
      'banner',
      finalBannerUrl,
      onMediaUploadProgress
    );
  }

  const profileRef = doc(db, 'publicProfiles', user.uid);

  await runTransaction(db, async (tx) => {
    const profileSnap = await tx.get(profileRef);
    const existingData = profileSnap.exists()
      ? (profileSnap.data() as Partial<PublicUserProfile>)
      : {};
    const prevUsername =
      typeof existingData.username === 'string' && existingData.username
        ? existingData.username
        : null;

    let shouldCreateNextUsername = false;
    if (nextUsername && nextUsername !== prevUsername) {
      const nextUnameRef = doc(db, 'usernames', nextUsername);
      const nextUnameSnap = await tx.get(nextUnameRef);
      if (nextUnameSnap.exists()) {
        const ownerUid = (nextUnameSnap.data() as { uid?: string })?.uid;
        if (ownerUid !== user.uid) {
          throw new Error(`Никнейм @${nextUsername} уже занят.`);
        }
        // Already owned by this user; skip tx.set() because Firestore rules forbid updates on usernames/*
      } else {
        shouldCreateNextUsername = true;
      }
    }

    let shouldDeletePrevUsername = false;
    if (prevUsername && prevUsername !== nextUsername) {
      const prevUnameRef = doc(db, 'usernames', prevUsername);
      const prevUnameSnap = await tx.get(prevUnameRef);
      if (prevUnameSnap.exists()) {
        const prevOwnerUid = (prevUnameSnap.data() as { uid?: string })?.uid;
        if (prevOwnerUid === user.uid) {
          shouldDeletePrevUsername = true;
        }
      }
    }

    if (shouldDeletePrevUsername && prevUsername) {
      tx.delete(doc(db, 'usernames', prevUsername));
    }

    if (shouldCreateNextUsername && nextUsername) {
      tx.set(doc(db, 'usernames', nextUsername), {
        uid: user.uid,
        username: nextUsername,
        updatedAt: Date.now(),
      });
    }

    const creationMs = user.metadata?.creationTime
      ? Date.parse(user.metadata.creationTime)
      : NaN;
    const createdAt =
      typeof existingData.createdAt === 'number' && existingData.createdAt > 0
        ? existingData.createdAt
        : Number.isFinite(creationMs) && creationMs > 0
        ? creationMs
        : Date.now();

    tx.set(
      profileRef,
      stripUndefined({
        uid: user.uid,
        username: nextUsername,
        displayName: trimmedName,
        photoURL: finalPhotoUrl.slice(0, 450000),
        bannerURL: finalBannerUrl.slice(0, 450000),
        bio: payload.bio.trim().slice(0, 600),
        privacy: payload.privacy || existingData.privacy || DEFAULT_PRIVACY_SETTINGS,
        createdAt,
        updatedAt: Date.now(),
      }),
      { merge: true }
    );
  });

  const trimmedPhoto = finalPhotoUrl;
  const authPhotoUpdate =
    !trimmedPhoto ||
    (!trimmedPhoto.startsWith('data:') &&
      !trimmedPhoto.startsWith('vdp-media://') &&
      trimmedPhoto.length <= 2000)
      ? { photoURL: trimmedPhoto }
      : {};

  await updateProfile(user, {
    displayName: trimmedName,
    ...authPhotoUpdate,
  });

  const resolved = await resolveProfileMediaUrl(user.uid, finalPhotoUrl);
  notifyProfileAvatarChanged(user.uid, resolved);

  return { username: nextUsername };
}

const MEDIA_CHUNK_SIZE = 750000;
const resolvedMediaCache = new Map<string, string>();
const inFlightMediaResolves = new Map<string, Promise<string>>();
type ProfileAvatarListener = (uid: string, resolvedUrl: string) => void;
const profileAvatarListeners = new Set<ProfileAvatarListener>();

export function subscribeProfileAvatarChange(listener: ProfileAvatarListener): () => void {
  profileAvatarListeners.add(listener);
  return () => {
    profileAvatarListeners.delete(listener);
  };
}

export function notifyProfileAvatarChanged(uid: string, resolvedUrl: string): void {
  for (const listener of profileAvatarListeners) {
    try {
      listener(uid, resolvedUrl);
    } catch {}
  }
}

export async function uploadChunkedProfileMedia(
  uid: string,
  slot: 'avatar' | 'banner',
  dataUrl: string,
  onProgress?: (uploadedChunks: number, totalChunks: number) => void
): Promise<string> {
  const chunks: string[] = [];
  for (let i = 0; i < dataUrl.length; i += MEDIA_CHUNK_SIZE) {
    chunks.push(dataUrl.slice(i, i + MEDIA_CHUNK_SIZE));
  }
  if (chunks.length > 40) {
    throw new Error('Файл превышает максимально допустимый размер (20 МБ).');
  }
  const now = Date.now();
  const BATCH_SIZE = 4;
  let uploaded = 0;
  onProgress?.(0, chunks.length);
  for (let start = 0; start < chunks.length; start += BATCH_SIZE) {
    const slice = chunks.slice(start, start + BATCH_SIZE);
    await Promise.all(
      slice.map((chunkData, offset) => {
        const index = start + offset;
        return setDoc(doc(db, 'publicProfiles', uid, 'mediaChunks', `${slot}_${index}`), {
          slot,
          index,
          data: chunkData,
          updatedAt: now,
        });
      })
    );
    uploaded += slice.length;
    onProgress?.(uploaded, chunks.length);
  }
  const refUrl = `vdp-media://${slot}?v=${now}&n=${chunks.length}`;
  const cacheKey = `${uid}:${refUrl}`;
  const slotPrefix = `${uid}:${slot}`;
  const blob = dataUrlToBlob(dataUrl);
  if (blob) {
    void writeCachedMediaBlob(cacheKey, slotPrefix, blob);
    const blobUrl = createTrustedBlobUrl(blob);
    resolvedMediaCache.set(cacheKey, blobUrl || dataUrl);
  } else {
    resolvedMediaCache.set(cacheKey, dataUrl);
  }
  return refUrl;
}

export async function resolveProfileMediaUrl(uid: string, rawUrl: string): Promise<string> {
  if (!rawUrl || !rawUrl.startsWith('vdp-media://')) {
    return sanitizeBannerOrImageValue(rawUrl);
  }
  const cacheKey = `${uid}:${rawUrl}`;
  const cached = resolvedMediaCache.get(cacheKey);
  if (cached) return cached;

  const existingPromise = inFlightMediaResolves.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<string> => {
    try {
      const parsed = new URL(rawUrl.replace('vdp-media://', 'https://vdp-media/'));
      const slotPath = parsed.pathname.replace(/^\/+/, '');
      const slot = slotPath === 'banner' || parsed.hostname === 'banner' ? 'banner' : 'avatar';
      const count = Math.min(40, Math.max(0, Number(parsed.searchParams.get('n') || 0)));
      if (count <= 0) return '';

      const idbBlobUrl = await readCachedMediaBlobUrl(cacheKey);
      if (idbBlobUrl) {
        resolvedMediaCache.set(cacheKey, idbBlobUrl);
        return idbBlobUrl;
      }

      const snaps = await Promise.all(
        Array.from({ length: count }, (_, idx) =>
          getDoc(doc(db, 'publicProfiles', uid, 'mediaChunks', `${slot}_${idx}`))
        )
      );
      const parts = snaps.map((s) =>
        s.exists() ? String((s.data() as { data?: string }).data || '') : ''
      );
      const joined = sanitizeUserImageUrl(parts.join(''));
      if (!joined) return '';

      const slotPrefix = `${uid}:${slot}`;
      const blob = dataUrlToBlob(joined);
      if (blob) {
        void writeCachedMediaBlob(cacheKey, slotPrefix, blob);
        const blobUrl = createTrustedBlobUrl(blob);
        if (blobUrl) {
          resolvedMediaCache.set(cacheKey, blobUrl);
          return blobUrl;
        }
      }

      resolvedMediaCache.set(cacheKey, joined);
      return joined;
    } catch {
      return '';
    } finally {
      inFlightMediaResolves.delete(cacheKey);
    }
  })();

  inFlightMediaResolves.set(cacheKey, promise);
  return promise;
}

export async function deleteOwnUserData(uid: string): Promise<void> {
  if (!uid) return;
  let usernameLower: string | null = null;
  try {
    const profSnap = await getDoc(doc(db, 'publicProfiles', uid));
    if (profSnap.exists()) {
      const uname = (profSnap.data() as { username?: string | null })?.username;
      if (typeof uname === 'string' && uname.trim()) {
        usernameLower = uname.trim().toLowerCase();
      }
    }
  } catch {}

  const tasks: Promise<unknown>[] = [];

  if (usernameLower) {
    tasks.push(deleteDoc(doc(db, 'usernames', usernameLower)).catch(() => {}));
  }

  for (const syncId of ['history', 'favorites', 'ratings']) {
    tasks.push(deleteDoc(doc(db, 'users', uid, 'sync', syncId)).catch(() => {}));
  }

  tasks.push(
    getDocs(collection(db, 'publicProfiles', uid, 'mediaChunks'))
      .then((snap) => Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {}))))
      .catch(() => {})
  );

  tasks.push(
    getDocs(collection(db, 'publicProfiles', uid, 'friends'))
      .then((snap) =>
        Promise.all(
          snap.docs.flatMap((d) => {
            const fUid = (d.data() as { uid?: string })?.uid || d.id;
            return [
              deleteDoc(d.ref).catch(() => {}),
              deleteDoc(doc(db, 'publicProfiles', fUid, 'friends', uid)).catch(() => {}),
            ];
          })
        )
      )
      .catch(() => {})
  );

  tasks.push(
    Promise.all([
      getDocs(query(collection(db, 'friendRequests'), where('fromUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'friendRequests'), where('toUid', '==', uid))).catch(() => null),
    ]).then(([outSnap, inSnap]) =>
      Promise.all([
        ...(outSnap?.docs.map((d) => deleteDoc(d.ref).catch(() => {})) || []),
        ...(inSnap?.docs.map((d) => deleteDoc(d.ref).catch(() => {})) || []),
      ])
    )
  );

  await Promise.all(tasks);
  await deleteDoc(doc(db, 'publicProfiles', uid)).catch(() => {});
}
