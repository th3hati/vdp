import { doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { db } from '../firebase';
import {
  clearAllSyncedLocalData,
  FavoriteCategory,
  getFavoriteCategories,
  getMediaKey,
  getUserRatingsSnapshot,
  getWatchHistory,
  replaceFavoriteCategoriesFromCloud,
  replaceUserRatingsFromCloud,
  replaceWatchHistoryFromCloud,
  setCloudMutationHook,
  WatchProgressEntry,
} from './storage';

type SyncDomain = 'history' | 'favorites' | 'ratings';

let activeUid: string | null = null;
let unsubscribers: Unsubscribe[] = [];
const debounceTimers: Partial<Record<SyncDomain, number>> = {};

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

function mergeHistoryEntries(
  local: WatchProgressEntry[],
  remote: WatchProgressEntry[]
): { merged: WatchProgressEntry[]; needsUpload: boolean } {
  const map = new Map<string, WatchProgressEntry>();
  let needsUpload = false;

  for (const r of remote) {
    if (r?.mediaKey) {
      map.set(r.mediaKey, r);
    }
  }

  for (const l of local) {
    if (!l?.mediaKey) continue;
    const r = map.get(l.mediaKey);
    if (!r) {
      map.set(l.mediaKey, l);
      needsUpload = true;
      continue;
    }

    const mergedEpisodes = { ...(r.episodesProgress || {}) };
    let episodesChanged = false;
    for (const [epKey, lEp] of Object.entries(l.episodesProgress || {})) {
      const rEp = mergedEpisodes[epKey];
      if (!rEp || (lEp.updatedAt || 0) > (rEp.updatedAt || 0)) {
        mergedEpisodes[epKey] = lEp;
        episodesChanged = true;
      }
    }

    const useLocalPrimary = (l.updatedAt || 0) > (r.updatedAt || 0);
    if (useLocalPrimary || episodesChanged) {
      needsUpload = true;
      map.set(l.mediaKey, {
        ...(useLocalPrimary ? l : r),
        episodesProgress: mergedEpisodes,
      });
    }
  }

  const merged = Array.from(map.values())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 100);

  return { merged, needsUpload };
}

function mergeFavoriteCategories(
  local: FavoriteCategory[],
  remote: FavoriteCategory[]
): { merged: FavoriteCategory[]; needsUpload: boolean } {
  if (local.length === 0) return { merged: remote, needsUpload: false };
  if (remote.length === 0) return { merged: local, needsUpload: true };

  const result: FavoriteCategory[] = remote.map((cat) => ({
    ...cat,
    items: [...(cat.items || [])],
  }));
  let needsUpload = false;

  for (const lCat of local) {
    const target = result.find(
      (rCat) =>
        rCat.id === lCat.id ||
        rCat.name.trim().toLowerCase() === lCat.name.trim().toLowerCase()
    );
    if (!target) {
      result.push({ ...lCat, items: [...(lCat.items || [])] });
      needsUpload = true;
      continue;
    }
    const existingKeys = new Set(target.items.map(getMediaKey));
    for (const item of lCat.items || []) {
      const k = getMediaKey(item);
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        target.items.push(item);
        needsUpload = true;
      }
    }
  }

  return { merged: result.slice(0, 50), needsUpload };
}

async function pushDomainToCloud(uid: string, domain: SyncDomain): Promise<void> {
  if (activeUid !== uid) return;
  try {
    if (domain === 'history') {
      await setDoc(doc(db, 'users', uid, 'sync', 'history'), {
        entries: stripUndefined(getWatchHistory().slice(0, 100)),
        updatedAt: Date.now(),
      });
    } else if (domain === 'favorites') {
      await setDoc(doc(db, 'users', uid, 'sync', 'favorites'), {
        categories: stripUndefined(getFavoriteCategories().slice(0, 50)),
        updatedAt: Date.now(),
      });
    } else if (domain === 'ratings') {
      await setDoc(doc(db, 'users', uid, 'sync', 'ratings'), {
        ratings: stripUndefined(getUserRatingsSnapshot()),
        updatedAt: Date.now(),
      });
    }
  } catch (err) {
    console.warn(`[VDP][CloudSync] Failed to push ${domain}:`, err);
  }
}

function schedulePush(domain: SyncDomain): void {
  const uid = activeUid;
  if (!uid) return;
  const existing = debounceTimers[domain];
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const delay = domain === 'history' ? 600 : 150;
  debounceTimers[domain] = window.setTimeout(() => {
    delete debounceTimers[domain];
    void pushDomainToCloud(uid, domain);
  }, delay);
}

export function stopUserCloudSync(clearLocal = false): void {
  for (const unsub of unsubscribers) {
    try {
      unsub();
    } catch {}
  }
  unsubscribers = [];
  for (const key of Object.keys(debounceTimers) as SyncDomain[]) {
    const timerId = debounceTimers[key];
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
    delete debounceTimers[key];
  }
  activeUid = null;
  setCloudMutationHook(null);
  if (clearLocal) {
    clearAllSyncedLocalData();
  }
}

export function startUserCloudSync(uid: string): void {
  if (activeUid === uid) return;
  stopUserCloudSync(false);
  activeUid = uid;
  setCloudMutationHook((domain) => schedulePush(domain));

  let historyInitialized = false;
  let favoritesInitialized = false;
  let ratingsInitialized = false;

  const unsubHistory = onSnapshot(
    doc(db, 'users', uid, 'sync', 'history'),
    (snap) => {
      if (activeUid !== uid) return;
      if (snap.metadata.hasPendingWrites) return;
      const remoteEntries =
        snap.exists() && Array.isArray(snap.data().entries)
          ? (snap.data().entries as WatchProgressEntry[])
          : [];

      if (!historyInitialized) {
        historyInitialized = true;
        const localEntries = getWatchHistory();
        const { merged, needsUpload } = mergeHistoryEntries(localEntries, remoteEntries);
        replaceWatchHistoryFromCloud(merged);
        if (needsUpload || (!snap.exists() && localEntries.length > 0)) {
          void pushDomainToCloud(uid, 'history');
        }
        return;
      }

      replaceWatchHistoryFromCloud(remoteEntries);
    },
    (err) => {
      console.warn('[VDP][CloudSync] History snapshot error:', err);
    }
  );

  const unsubFavorites = onSnapshot(
    doc(db, 'users', uid, 'sync', 'favorites'),
    (snap) => {
      if (activeUid !== uid) return;
      if (snap.metadata.hasPendingWrites) return;
      const remoteCategories =
        snap.exists() && Array.isArray(snap.data().categories)
          ? (snap.data().categories as FavoriteCategory[])
          : [];

      if (!favoritesInitialized) {
        favoritesInitialized = true;
        const localCategories = getFavoriteCategories();
        const { merged, needsUpload } = mergeFavoriteCategories(localCategories, remoteCategories);
        replaceFavoriteCategoriesFromCloud(merged);
        if (needsUpload || (!snap.exists() && localCategories.length > 0)) {
          void pushDomainToCloud(uid, 'favorites');
        }
        return;
      }

      replaceFavoriteCategoriesFromCloud(remoteCategories);
    },
    (err) => {
      console.warn('[VDP][CloudSync] Favorites snapshot error:', err);
    }
  );

  const unsubRatings = onSnapshot(
    doc(db, 'users', uid, 'sync', 'ratings'),
    (snap) => {
      if (activeUid !== uid) return;
      if (snap.metadata.hasPendingWrites) return;
      const remoteRatings =
        snap.exists() && snap.data().ratings && typeof snap.data().ratings === 'object'
          ? (snap.data().ratings as Record<string, number>)
          : {};

      if (!ratingsInitialized) {
        ratingsInitialized = true;
        const localRatings = getUserRatingsSnapshot();
        const merged = { ...localRatings, ...remoteRatings };
        replaceUserRatingsFromCloud(merged);
        const hasLocalOnly = Object.keys(localRatings).some((k) => !(k in remoteRatings));
        if (hasLocalOnly || (!snap.exists() && Object.keys(localRatings).length > 0)) {
          void pushDomainToCloud(uid, 'ratings');
        }
        return;
      }

      replaceUserRatingsFromCloud(remoteRatings);
    },
    (err) => {
      console.warn('[VDP][CloudSync] Ratings snapshot error:', err);
    }
  );

  unsubscribers = [unsubHistory, unsubFavorites, unsubRatings];
}
