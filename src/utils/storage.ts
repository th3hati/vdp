import { AudioLangCode, CubCatalogItem, VideoQualityTier } from './torrentResolver';

export interface EpisodeProgressItem {
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export interface WatchProgressEntry {
  mediaKey: string; // e.g. "tv:1396" | "movie:550"
  item: CubCatalogItem;
  isSeries: boolean;
  season: number;
  episode: number;
  currentTime: number;
  duration: number;
  updatedAt: number;
  dismissedFromContinue?: boolean;
  preferredLang?: AudioLangCode;
  preferredQuality?: VideoQualityTier;
  preferredAudioIndex?: number;
  preferredVoiceover?: string;
  preferredStreamHash?: string;
  episodesProgress: Record<string, EpisodeProgressItem>; // "1:1" -> { currentTime, duration, updatedAt }
}

const STORAGE_KEY_HISTORY = 'vdp_watch_history_v1';
const STORAGE_KEY_FAVORITES = 'vdp_favorites_v1';

let historyCache: WatchProgressEntry[] | null = null;
let historyMapCache: Map<string, WatchProgressEntry> | null = null;
let favoritesCache: CubCatalogItem[] | null = null;
let favoritesKeySetCache: Set<string> | null = null;

type StorageDomain = 'history' | 'favorites' | 'ratings';
type StorageChangeListener = (domain: StorageDomain) => void;
const storageChangeListeners = new Set<StorageChangeListener>();
let cloudMutationHook: ((domain: StorageDomain) => void) | null = null;

export function subscribeStorageChange(listener: StorageChangeListener): () => void {
  storageChangeListeners.add(listener);
  return () => {
    storageChangeListeners.delete(listener);
  };
}

export function setCloudMutationHook(hook: ((domain: StorageDomain) => void) | null): void {
  cloudMutationHook = hook;
}

function notifyStorageChanged(domain: StorageDomain, fromCloud = false): void {
  for (const listener of storageChangeListeners) {
    try {
      listener(domain);
    } catch {}
  }
  if (!fromCloud && cloudMutationHook) {
    try {
      cloudMutationHook(domain);
    } catch {}
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', () => {
    historyCache = null;
    historyMapCache = null;
    favoritesCache = null;
    favoritesKeySetCache = null;
    userRatingsCache = null;
    userRatedItemsCache = null;
  });
}

export function getMediaKey(item: CubCatalogItem): string {
  const isSeries = Boolean(item.media_type === 'tv' || (!item.title && item.name));
  return `${isSeries ? 'tv' : 'movie'}:${item.id}`;
}

function rebuildHistoryCache(list: WatchProgressEntry[]): WatchProgressEntry[] {
  historyCache = list;
  historyMapCache = new Map(list.map((entry) => [entry.mediaKey, entry]));
  return historyCache;
}

function rebuildFavoritesCache(list: CubCatalogItem[]): CubCatalogItem[] {
  favoritesCache = list;
  favoritesKeySetCache = new Set(list.map(getMediaKey));
  return favoritesCache;
}

export function getWatchHistory(): WatchProgressEntry[] {
  if (historyCache !== null) return historyCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
    if (!raw) return rebuildHistoryCache([]);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return rebuildHistoryCache([]);
    const sorted = parsed.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return rebuildHistoryCache(sorted);
  } catch {
    return rebuildHistoryCache([]);
  }
}

export function getWatchEntry(item: CubCatalogItem): WatchProgressEntry | null {
  if (!historyMapCache) {
    getWatchHistory();
  }
  return historyMapCache?.get(getMediaKey(item)) || null;
}

export function getContinueWatching(): WatchProgressEntry[] {
  const list = getWatchHistory();
  return list.filter((e) => {
    if (e.dismissedFromContinue) return false;
    if (e.currentTime < 10) return false;
    // For movies: if completed (> 94%), do not show on "Continue" shelf
    if (!e.isSeries && e.duration > 0 && e.currentTime / e.duration >= 0.94) {
      return false;
    }
    return true;
  });
}

export interface SaveWatchProgressArgs {
  item: CubCatalogItem;
  isSeries: boolean;
  season?: number;
  episode?: number;
  currentTime: number;
  duration: number;
  preferredLang?: AudioLangCode;
  preferredQuality?: VideoQualityTier;
  preferredAudioIndex?: number | null;
  preferredVoiceover?: string | null;
  preferredStreamHash?: string | null;
}

export function saveWatchProgress({
  item,
  isSeries,
  season = 1,
  episode = 1,
  currentTime,
  duration,
  preferredLang,
  preferredQuality,
  preferredAudioIndex,
  preferredVoiceover,
  preferredStreamHash,
}: SaveWatchProgressArgs): void {
  if (!item || !item.id || currentTime < 3) return;

  try {
    const key = getMediaKey(item);
    const history = [...getWatchHistory()];
    const existingIndex = history.findIndex((e) => e.mediaKey === key);

    const now = Date.now();
    let entry: WatchProgressEntry;

    if (existingIndex >= 0) {
      entry = { ...history[existingIndex] };
      history.splice(existingIndex, 1);
    } else {
      entry = {
        mediaKey: key,
        item,
        isSeries,
        season,
        episode,
        currentTime: 0,
        duration: 0,
        updatedAt: now,
        dismissedFromContinue: false,
        episodesProgress: {},
      };
    }

    entry.item = { ...entry.item, ...item };
    entry.isSeries = isSeries;
    entry.season = season;
    entry.episode = episode;
    entry.currentTime = Math.floor(currentTime);
    if (duration > 0) {
      entry.duration = Math.floor(duration);
    }
    entry.updatedAt = now;
    entry.dismissedFromContinue = false;

    if (preferredLang) entry.preferredLang = preferredLang;
    if (preferredQuality) entry.preferredQuality = preferredQuality;
    if (typeof preferredAudioIndex === 'number') {
      entry.preferredAudioIndex = preferredAudioIndex;
    } else if (preferredAudioIndex === null) {
      delete entry.preferredAudioIndex;
    }
    if (typeof preferredVoiceover === 'string' && preferredVoiceover.trim()) {
      entry.preferredVoiceover = preferredVoiceover.trim();
    } else if (preferredVoiceover === null) {
      delete entry.preferredVoiceover;
    }
    if (typeof preferredStreamHash === 'string' && preferredStreamHash.trim()) {
      entry.preferredStreamHash = preferredStreamHash.trim().toLowerCase();
    } else if (preferredStreamHash === null) {
      delete entry.preferredStreamHash;
    }

    if (isSeries) {
      entry.episodesProgress = {
        ...(entry.episodesProgress || {}),
        [`${season}:${episode}`]: {
          currentTime: Math.floor(currentTime),
          duration: Math.floor(duration || 0),
          updatedAt: now,
        },
      };
    }

    history.unshift(entry);
    // Keep up to 100 entries
    const trimmed = history.slice(0, 100);
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(trimmed));
    rebuildHistoryCache(trimmed);
    notifyStorageChanged('history');

    const autoStatus = computeAutoWatchStatusFromEntry(entry);
    if (autoStatus) {
      const currentCategories = getFavoriteCategories();
      const { next, changed } = applyAutoWatchStatusToCategories(
        currentCategories,
        item,
        autoStatus
      );
      if (changed) {
        saveFavoriteCategories(next);
      }
    }
  } catch (err) {
    console.warn('[VDP][Storage] Failed to save watch progress:', err);
  }
}

export function dismissContinueWatching(mediaKey: string): void {
  try {
    const history = getWatchHistory();
    let changed = false;
    const next = history.map((e) => {
      if (e.mediaKey === mediaKey) {
        changed = true;
        return { ...e, dismissedFromContinue: true };
      }
      return e;
    });
    if (changed) {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(next));
      rebuildHistoryCache(next);
      notifyStorageChanged('history');
    }
  } catch (err) {
    console.warn('[VDP][Storage] Failed to dismiss continue watching:', err);
  }
}

export function removeWatchHistoryEntry(mediaKey: string): void {
  try {
    const history = getWatchHistory();
    const filtered = history.filter((e) => e.mediaKey !== mediaKey);
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(filtered));
    rebuildHistoryCache(filtered);
    notifyStorageChanged('history');
  } catch (err) {
    console.warn('[VDP][Storage] Failed to remove watch history entry:', err);
  }
}

export function clearWatchHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY_HISTORY);
    rebuildHistoryCache([]);
    notifyStorageChanged('history');
  } catch (err) {
    console.warn('[VDP][Storage] Failed to clear watch history:', err);
  }
}

const STORAGE_KEY_FAVORITE_CATEGORIES = 'vdp_favorite_categories_v1';

export type WatchStatusKey = 'watching' | 'planned' | 'completed' | 'dropped';
export type WatchStatusLabel = 'Смотрю' | 'Хочу посмотреть' | 'Просмотрено' | 'Брошено';

const WATCH_STATUS_LABEL_MAP: Record<WatchStatusKey, WatchStatusLabel> = {
  watching: 'Смотрю',
  planned: 'Хочу посмотреть',
  completed: 'Просмотрено',
  dropped: 'Брошено',
};

const STORAGE_KEY_AUTO_STATUS_MIGRATED = 'vdp_auto_status_migrated_v1';

export function getWatchStatusKeyFromCategoryName(name: string): WatchStatusKey | null {
  const lower = name.trim().toLowerCase();
  if (lower === 'смотрю') return 'watching';
  if (lower === 'хочу посмотреть') return 'planned';
  if (lower === 'просмотрено') return 'completed';
  if (lower === 'брошено') return 'dropped';
  return null;
}

function computeAutoWatchStatusFromEntry(
  entry: WatchProgressEntry
): 'watching' | 'completed' | null {
  if (!entry?.item?.id) return null;
  const epList = Object.values(entry.episodesProgress || {});
  if (entry.isSeries) {
    const hasProgress =
      entry.currentTime >= 1 || epList.some((ep) => (ep.currentTime || 0) >= 1);
    if (!hasProgress) return null;
    if (entry.duration > 0 && entry.currentTime / entry.duration >= 0.94 && epList.length <= 1) {
      return 'completed';
    }
    return 'watching';
  }
  if (entry.currentTime < 1) return null;
  if (entry.duration > 0 && entry.currentTime / entry.duration >= 0.9) {
    return 'completed';
  }
  return 'watching';
}

function applyAutoWatchStatusToCategories(
  categories: FavoriteCategory[],
  item: CubCatalogItem,
  targetStatus: 'watching' | 'completed',
  options?: { preserveDropped?: boolean }
): { next: FavoriteCategory[]; changed: boolean } {
  if (!item || !item.id) return { next: categories, changed: false };
  const key = getMediaKey(item);

  let currentStatus: WatchStatusKey | null = null;
  let statusCountForItem = 0;
  for (const cat of categories) {
    const st = getWatchStatusKeyFromCategoryName(cat.name);
    if (!st) continue;
    if (cat.items.some((i) => getMediaKey(i) === key)) {
      statusCountForItem += 1;
      if (currentStatus !== 'completed') {
        currentStatus = st;
      }
    }
  }

  // Never downgrade an already completed title back to watching on rewatch
  if (currentStatus === 'completed' && statusCountForItem === 1) {
    return { next: categories, changed: false };
  }
  if (currentStatus === targetStatus && statusCountForItem === 1) {
    return { next: categories, changed: false };
  }
  if (options?.preserveDropped && currentStatus === 'dropped' && statusCountForItem === 1) {
    return { next: categories, changed: false };
  }
  const effectiveTarget: WatchStatusKey =
    currentStatus === 'completed'
      ? 'completed'
      : options?.preserveDropped && currentStatus === 'dropped'
      ? 'dropped'
      : targetStatus;

  let hasTargetCat = false;
  const next = categories.map((cat) => {
    const st = getWatchStatusKeyFromCategoryName(cat.name);
    if (!st) return cat;
    if (st === effectiveTarget) {
      hasTargetCat = true;
      if (cat.items.some((i) => getMediaKey(i) === key)) return cat;
      return { ...cat, items: [item, ...cat.items] };
    }
    if (cat.items.some((i) => getMediaKey(i) === key)) {
      return { ...cat, items: cat.items.filter((i) => getMediaKey(i) !== key) };
    }
    return cat;
  });

  if (!hasTargetCat) {
    next.push({
      id: `favcat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: WATCH_STATUS_LABEL_MAP[effectiveTarget],
      items: [item],
    });
  }

  return { next, changed: true };
}

function migrateAutoStatusesFromHistoryOnce(
  categories: FavoriteCategory[]
): FavoriteCategory[] {
  try {
    if (typeof localStorage === 'undefined') return categories;
    if (localStorage.getItem(STORAGE_KEY_AUTO_STATUS_MIGRATED) === '1') {
      return categories;
    }
    localStorage.setItem(STORAGE_KEY_AUTO_STATUS_MIGRATED, '1');

    const history = getWatchHistory();
    if (history.length === 0) return categories;

    let current = categories;
    let anyChanged = false;
    // Iterate oldest-to-newest so newest ends up at the front when prepended
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const entry = history[i];
      const autoStatus = computeAutoWatchStatusFromEntry(entry);
      if (!autoStatus) continue;
      const res = applyAutoWatchStatusToCategories(current, entry.item, autoStatus, {
        preserveDropped: true,
      });
      if (res.changed) {
        current = res.next;
        anyChanged = true;
      }
    }

    if (anyChanged) {
      const ensured = ensureDefaultFavoritesCategory(current);
      try {
        localStorage.setItem(STORAGE_KEY_FAVORITE_CATEGORIES, JSON.stringify(ensured));
      } catch {}
      return ensured;
    }
  } catch {}
  return categories;
}

export interface FavoriteCategory {
  id: string;
  name: string;
  items: CubCatalogItem[];
}

let favoriteCategoriesCache: FavoriteCategory[] | null = null;

function syncFavoritesFromCategories(categories: FavoriteCategory[]): CubCatalogItem[] {
  const seen = new Set<string>();
  const flat: CubCatalogItem[] = [];
  for (const cat of categories) {
    for (const item of cat.items) {
      const k = getMediaKey(item);
      if (!seen.has(k)) {
        seen.add(k);
        flat.push(item);
      }
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY_FAVORITES, JSON.stringify(flat));
  } catch {}
  return rebuildFavoritesCache(flat);
}

function ensureDefaultFavoritesCategory(categories: FavoriteCategory[]): FavoriteCategory[] {
  const hasDefault = categories.some(
    (c) => c.id === 'default' || c.name.trim().toLowerCase() === 'избранное'
  );
  if (hasDefault) return categories;
  return [{ id: 'default', name: 'Избранное', items: [] }, ...categories];
}

function saveFavoriteCategories(categories: FavoriteCategory[], fromCloud = false): void {
  const ensured = ensureDefaultFavoritesCategory(categories);
  favoriteCategoriesCache = ensured;
  try {
    localStorage.setItem(STORAGE_KEY_FAVORITE_CATEGORIES, JSON.stringify(ensured));
  } catch {}
  syncFavoritesFromCategories(ensured);
  notifyStorageChanged('favorites', fromCloud);
}

export function getFavoriteCategories(): FavoriteCategory[] {
  if (favoriteCategoriesCache !== null) return favoriteCategoriesCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FAVORITE_CATEGORIES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter(
          (c) => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.items)
        );
        favoriteCategoriesCache = migrateAutoStatusesFromHistoryOnce(
          ensureDefaultFavoritesCategory(filtered)
        );
        syncFavoritesFromCategories(favoriteCategoriesCache);
        return favoriteCategoriesCache;
      }
    }

    // Migrate legacy flat favorites list if present
    const legacyRaw = localStorage.getItem(STORAGE_KEY_FAVORITES);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
        const migrated = migrateAutoStatusesFromHistoryOnce([
          { id: 'default', name: 'Избранное', items: legacyParsed },
        ]);
        saveFavoriteCategories(migrated);
        return migrated;
      }
    }
  } catch {}
  favoriteCategoriesCache = migrateAutoStatusesFromHistoryOnce(
    ensureDefaultFavoritesCategory([])
  );
  syncFavoritesFromCategories(favoriteCategoriesCache);
  return favoriteCategoriesCache;
}

export function getItemFavoriteCategoryIds(item: CubCatalogItem): string[] {
  if (!item || !item.id) return [];
  const key = getMediaKey(item);
  return getFavoriteCategories()
    .filter((cat) => cat.items.some((i) => getMediaKey(i) === key))
    .map((cat) => cat.id);
}

export function addItemToFavoriteCategory(item: CubCatalogItem, categoryId: string): void {
  if (!item || !item.id) return;
  const key = getMediaKey(item);
  const current = getFavoriteCategories();
  const targetCat = current.find((c) => c.id === categoryId);
  const targetStatus = targetCat ? getWatchStatusKeyFromCategoryName(targetCat.name) : null;

  const categories = current.map((cat) => {
    if (cat.id === categoryId) {
      if (cat.items.some((i) => getMediaKey(i) === key)) return cat;
      return { ...cat, items: [item, ...cat.items] };
    }
    if (targetStatus && getWatchStatusKeyFromCategoryName(cat.name)) {
      if (cat.items.some((i) => getMediaKey(i) === key)) {
        return { ...cat, items: cat.items.filter((i) => getMediaKey(i) !== key) };
      }
    }
    return cat;
  });
  saveFavoriteCategories(categories);
}

export function removeItemFromFavoriteCategory(item: CubCatalogItem, categoryId: string): void {
  if (!item || !item.id) return;
  const key = getMediaKey(item);
  const categories = getFavoriteCategories().map((cat) => {
    if (cat.id !== categoryId) return cat;
    return { ...cat, items: cat.items.filter((i) => getMediaKey(i) !== key) };
  });
  saveFavoriteCategories(categories);
}

export function createFavoriteCategory(
  rawName: string,
  initialItem?: CubCatalogItem
): FavoriteCategory {
  const name = rawName.trim() || 'Избранное';
  const existing = getFavoriteCategories();
  const match = existing.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
  if (match) {
    if (initialItem && initialItem.id) {
      addItemToFavoriteCategory(initialItem, match.id);
      return getFavoriteCategories().find((c) => c.id === match.id) || match;
    }
    return match;
  }
  const newCat: FavoriteCategory = {
    id: `favcat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    items: initialItem && initialItem.id ? [initialItem] : [],
  };
  saveFavoriteCategories([...existing, newCat]);
  return newCat;
}

export function deleteFavoriteCategory(categoryId: string): void {
  if (categoryId === 'default') return;
  const next = getFavoriteCategories().filter((c) => c.id !== categoryId);
  saveFavoriteCategories(next);
}

export function getFavorites(): CubCatalogItem[] {
  if (favoritesCache !== null) return favoritesCache;
  return syncFavoritesFromCategories(getFavoriteCategories());
}

export function isFavorite(item: CubCatalogItem): boolean {
  if (!item || !item.id) return false;
  if (!favoritesKeySetCache) {
    getFavorites();
  }
  return Boolean(favoritesKeySetCache?.has(getMediaKey(item)));
}

/**
 * Checks whether an item is explicitly in a non-watch-status list (e.g. "Избранное" or user custom lists).
 * Items only present in watch-status lists ("Хочу посмотреть", "Смотрю", "Просмотрено", "Брошено") return false.
 */
export function isExplicitFavorite(item: CubCatalogItem): boolean {
  if (!item || !item.id) return false;
  const key = getMediaKey(item);
  return getFavoriteCategories().some(
    (cat) => !getWatchStatusKeyFromCategoryName(cat.name) && cat.items.some((i) => getMediaKey(i) === key)
  );
}

/**
 * Returns the deduplicated count of unique media items across all categories.
 */
export function getUniqueLibraryCount(categories: FavoriteCategory[]): number {
  const keys = new Set<string>();
  for (const cat of categories) {
    for (const item of cat.items) {
      keys.add(getMediaKey(item));
    }
  }
  return keys.size;
}

export function toggleFavorite(item: CubCatalogItem): boolean {
  if (!item || !item.id) return false;
  const categories = getFavoriteCategories();
  const itemCats = getItemFavoriteCategoryIds(item);
  if (itemCats.length > 0) {
    for (const catId of itemCats) {
      removeItemFromFavoriteCategory(item, catId);
    }
    return false;
  }
  if (categories.length === 0) {
    createFavoriteCategory('Избранное', item);
  } else {
    addItemToFavoriteCategory(item, categories[0].id);
  }
  return true;
}

const STORAGE_KEY_TORBOX = 'vdp_torbox_api_key_v1';

export function getTorboxApiKey(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY_TORBOX);
    if (stored !== null) return stored.trim();
  } catch {}
  return '';
}

export function setTorboxApiKey(key: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_TORBOX, key.trim());
  } catch {}
}

const STORAGE_KEY_USER_RATINGS = 'vdp_user_ratings_v1';
const STORAGE_KEY_USER_RATED_ITEMS = 'vdp_user_rated_items_v1';
const MAX_STORED_RATED_ITEMS = 500;
let userRatingsCache: Record<string, number> | null = null;
let userRatedItemsCache: Record<string, CubCatalogItem> | null = null;

function compactRatedItem(item: CubCatalogItem): CubCatalogItem {
  const out: CubCatalogItem = {
    id: item.id,
  };
  if (item.title !== undefined) out.title = item.title;
  if (item.name !== undefined) out.name = item.name;
  if (item.original_title !== undefined) out.original_title = item.original_title;
  if (item.original_name !== undefined) out.original_name = item.original_name;
  if (item.poster_path !== undefined) out.poster_path = item.poster_path;
  if (item.backdrop_path !== undefined) out.backdrop_path = item.backdrop_path;
  if (item.overview) out.overview = item.overview.slice(0, 280);
  if (item.media_type !== undefined) out.media_type = item.media_type;
  if (item.release_date !== undefined) out.release_date = item.release_date;
  if (item.first_air_date !== undefined) out.first_air_date = item.first_air_date;
  if (item.vote_average !== undefined) out.vote_average = item.vote_average;
  if (Array.isArray(item.genre_ids) && item.genre_ids.length > 0) {
    out.genre_ids = item.genre_ids;
  }
  return out;
}

function getUserRatedItemsMap(): Record<string, CubCatalogItem> {
  if (userRatedItemsCache !== null) return userRatedItemsCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USER_RATED_ITEMS);
    const parsed = raw ? JSON.parse(raw) : {};
    userRatedItemsCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    userRatedItemsCache = {};
  }
  return userRatedItemsCache;
}

function persistUserRatedItemsMap(next: Record<string, CubCatalogItem>): void {
  const keys = Object.keys(next);
  if (keys.length > MAX_STORED_RATED_ITEMS) {
    const excess = keys.length - MAX_STORED_RATED_ITEMS;
    for (let i = 0; i < excess; i += 1) {
      delete next[keys[i]];
    }
  }
  userRatedItemsCache = next;
  try {
    localStorage.setItem(STORAGE_KEY_USER_RATED_ITEMS, JSON.stringify(next));
  } catch {}
}

export function getUserRatedItemsSnapshot(): Record<string, CubCatalogItem> {
  return { ...getUserRatedItemsMap() };
}

export function cacheUserRatedItem(item: CubCatalogItem): void {
  if (!item || !item.id) return;
  try {
    const key = getMediaKey(item);
    const next = { ...getUserRatedItemsMap(), [key]: compactRatedItem(item) };
    persistUserRatedItemsMap(next);
  } catch {}
}

function getUserRatingsMap(): Record<string, number> {
  if (userRatingsCache !== null) return userRatingsCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USER_RATINGS);
    const parsed = raw ? JSON.parse(raw) : {};
    userRatingsCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    userRatingsCache = {};
  }
  return userRatingsCache;
}

export function getUserRating(item: CubCatalogItem): number | null {
  if (!item || !item.id) return null;
  const val = getUserRatingsMap()[getMediaKey(item)];
  return typeof val === 'number' && val >= 1 && val <= 10 ? val : null;
}

export function setUserRating(item: CubCatalogItem, rating: number | null): void {
  if (!item || !item.id) return;
  try {
    const next = { ...getUserRatingsMap() };
    const nextItems = { ...getUserRatedItemsMap() };
    const key = getMediaKey(item);
    if (rating === null) {
      delete next[key];
      delete nextItems[key];
    } else {
      next[key] = Math.round(Math.min(10, Math.max(1, rating)));
      nextItems[key] = compactRatedItem(item);
    }
    userRatingsCache = next;
    localStorage.setItem(STORAGE_KEY_USER_RATINGS, JSON.stringify(next));
    persistUserRatedItemsMap(nextItems);
    notifyStorageChanged('ratings');
  } catch {}
}

export function getUserRatingsSnapshot(): Record<string, number> {
  return { ...getUserRatingsMap() };
}

export function replaceWatchHistoryFromCloud(entries: WatchProgressEntry[]): void {
  try {
    const sorted = [...entries].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 100);
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(sorted));
    rebuildHistoryCache(sorted);
    notifyStorageChanged('history', true);
  } catch {}
}

export function replaceFavoriteCategoriesFromCloud(categories: FavoriteCategory[]): void {
  saveFavoriteCategories(categories, true);
}

export function replaceUserRatingsFromCloud(ratings: Record<string, number>): void {
  try {
    userRatingsCache = { ...ratings };
    localStorage.setItem(STORAGE_KEY_USER_RATINGS, JSON.stringify(userRatingsCache));
    notifyStorageChanged('ratings', true);
  } catch {}
}

export function clearAllSyncedLocalData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY_HISTORY);
    localStorage.removeItem(STORAGE_KEY_FAVORITES);
    localStorage.removeItem(STORAGE_KEY_FAVORITE_CATEGORIES);
    localStorage.removeItem(STORAGE_KEY_USER_RATINGS);
    localStorage.removeItem(STORAGE_KEY_USER_RATED_ITEMS);
  } catch {}
  rebuildHistoryCache([]);
  favoriteCategoriesCache = ensureDefaultFavoritesCategory([]);
  rebuildFavoritesCache([]);
  userRatingsCache = {};
  userRatedItemsCache = {};
  notifyStorageChanged('history', true);
  notifyStorageChanged('favorites', true);
  notifyStorageChanged('ratings', true);
}

const STORAGE_KEY_DEFAULT_AUDIO_LANG = 'vdp_default_audio_lang_v1';
const STORAGE_KEY_DEFAULT_VIDEO_QUALITY = 'vdp_default_video_quality_v1';
const STORAGE_KEY_POTATO_MODE = 'vdp_potato_mode_v1';
const STORAGE_KEY_MENU_LAYOUT = 'vdp_menu_layout_v1';
const STORAGE_KEY_SIDEBAR_COLLAPSED = 'vdp_sidebar_collapsed_v1';

const VALID_AUDIO_LANGS: readonly AudioLangCode[] = ['ru', 'uk', 'en', 'de', 'ja', 'pl'];
const VALID_VIDEO_QUALITIES: readonly VideoQualityTier[] = ['4K', '1080p', '720p', '480p'];

export type MenuLayoutMode = 'attached' | 'floating';

export function getDefaultAudioLang(): AudioLangCode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DEFAULT_AUDIO_LANG) as AudioLangCode | null;
    if (raw && VALID_AUDIO_LANGS.includes(raw)) return raw;
  } catch {}
  return 'ru';
}

export function setDefaultAudioLang(lang: AudioLangCode): void {
  try {
    if (VALID_AUDIO_LANGS.includes(lang)) {
      localStorage.setItem(STORAGE_KEY_DEFAULT_AUDIO_LANG, lang);
    }
  } catch {}
}

export function getDefaultVideoQuality(): VideoQualityTier {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DEFAULT_VIDEO_QUALITY) as VideoQualityTier | null;
    if (raw && VALID_VIDEO_QUALITIES.includes(raw)) return raw;
  } catch {}
  return '1080p';
}

export function setDefaultVideoQuality(quality: VideoQualityTier): void {
  try {
    if (VALID_VIDEO_QUALITIES.includes(quality)) {
      localStorage.setItem(STORAGE_KEY_DEFAULT_VIDEO_QUALITY, quality);
    }
  } catch {}
}

export function getPotatoMode(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY_POTATO_MODE) === 'true';
  } catch {
    return false;
  }
}

export function setPotatoMode(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY_POTATO_MODE, String(enabled));
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.vdpPotato = enabled ? 'true' : 'false';
  }
}

export function getMenuLayout(): MenuLayoutMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_MENU_LAYOUT);
    return saved === 'floating' ? 'floating' : 'attached';
  } catch {
    return 'attached';
  }
}

export function setMenuLayout(layout: MenuLayoutMode): void {
  try {
    localStorage.setItem(STORAGE_KEY_MENU_LAYOUT, layout);
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.vdpMenuLayout = layout;
  }
}

export function getSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY_SIDEBAR_COLLAPSED) === 'true';
  } catch {
    return false;
  }
}

export function setSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY_SIDEBAR_COLLAPSED, String(collapsed));
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.vdpSidebarCollapsed = collapsed ? 'true' : 'false';
  }
}
