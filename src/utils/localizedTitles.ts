import { useEffect, useSyncExternalStore } from 'react';
import { CUB_TMDB_KEY, type CubCatalogItem } from './catalogApi';
import { getTmdbLanguage, useSiteLanguage, type SiteLanguage } from './i18n';
import { TMDB_API_BASE } from './tmdb';

interface LocalizedMediaEntry {
  title: string;
  posterPath: string | null;
}

const STORAGE_KEY = 'vdp_localized_media_v2';
const MAX_CACHE_ENTRIES = 600;
const MAX_CONCURRENCY = 6;
const CYRILLIC_RE = /[А-Яа-яЁё]/;

let cacheLoaded = false;
const mediaCache = new Map<string, LocalizedMediaEntry>();
const failedKeys = new Set<string>();
const queuedKeys = new Set<string>();
const pendingQueue: Array<{ key: string; cardType: 'movie' | 'tv'; id: number; lang: SiteLanguage }> = [];
let activeFetches = 0;

let version = 0;
const listeners = new Set<() => void>();
let persistTimer: number | null = null;

function notify(): void {
  version += 1;
  for (const fn of listeners) {
    fn();
  }
}

function loadCache(): void {
  if (cacheLoaded) return;
  cacheLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object') {
          const entry = v as Partial<LocalizedMediaEntry>;
          const title = typeof entry.title === 'string' ? entry.title.trim() : '';
          const posterPath = typeof entry.posterPath === 'string' ? entry.posterPath : null;
          if (title || posterPath) {
            mediaCache.set(k, { title, posterPath });
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      while (mediaCache.size > MAX_CACHE_ENTRIES) {
        const oldest = mediaCache.keys().next().value;
        if (oldest !== undefined) mediaCache.delete(oldest);
        else break;
      }
      const obj: Record<string, LocalizedMediaEntry> = {};
      for (const [k, v] of mediaCache.entries()) {
        obj[k] = v;
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore storage errors
    }
  }, 400);
}

function getCardType(item: CubCatalogItem): 'movie' | 'tv' {
  return item.media_type === 'tv' || (!item.title && Boolean(item.name)) ? 'tv' : 'movie';
}

function getCacheKey(lang: SiteLanguage, cardType: 'movie' | 'tv', id: number): string {
  return `${lang}:${cardType}:${id}`;
}

function pumpQueue(): void {
  while (activeFetches < MAX_CONCURRENCY && pendingQueue.length > 0) {
    const task = pendingQueue.shift()!;
    activeFetches += 1;
    const tmdbLang = getTmdbLanguage(task.lang);
    fetch(`${TMDB_API_BASE}/${task.cardType}/${task.id}?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const resolvedTitle = (data?.title || data?.name || '').trim();
        const resolvedPoster = typeof data?.poster_path === 'string' ? data.poster_path : null;
        if (resolvedTitle || resolvedPoster) {
          mediaCache.set(task.key, { title: resolvedTitle, posterPath: resolvedPoster });
          schedulePersist();
          notify();
        } else {
          failedKeys.add(task.key);
        }
      })
      .catch(() => {
        failedKeys.add(task.key);
      })
      .finally(() => {
        queuedKeys.delete(task.key);
        activeFetches -= 1;
        pumpQueue();
      });
  }
}

export function needsTitleLocalization(
  item: CubCatalogItem | null | undefined,
  lang: SiteLanguage,
  forcePosterLocalize = false
): boolean {
  if (!item?.id) return false;
  loadCache();
  const cardType = getCardType(item);
  const key = getCacheKey(lang, cardType, item.id);
  if (mediaCache.has(key) || failedKeys.has(key)) return false;

  if (forcePosterLocalize) {
    return true;
  }

  const rawTitle = (item.title || item.name || '').trim();
  if (!rawTitle) return true;

  if (lang === 'uk') {
    return true;
  }

  if (lang === 'en' || lang === 'pl') {
    if (CYRILLIC_RE.test(rawTitle)) return true;
    return false;
  }

  // lang === 'ru': if stored title has no Cyrillic (e.g. saved while in English mode), fetch Russian title + poster
  if (!CYRILLIC_RE.test(rawTitle)) {
    return true;
  }
  return false;
}

export function requestLocalizedTitle(
  item: CubCatalogItem | null | undefined,
  lang: SiteLanguage,
  forcePosterLocalize = false
): void {
  if (!item?.id) return;
  if (!needsTitleLocalization(item, lang, forcePosterLocalize)) return;
  const cardType = getCardType(item);
  const key = getCacheKey(lang, cardType, item.id);
  if (queuedKeys.has(key)) return;
  queuedKeys.add(key);
  pendingQueue.push({ key, cardType, id: item.id, lang });
  pumpQueue();
}

export function resolveLocalizedItemTitle(
  item: CubCatalogItem | null | undefined,
  lang: SiteLanguage,
  fallback = ''
): string {
  if (!item) return fallback;
  loadCache();
  const rawTitle = (item.title || item.name || '').trim();
  const origTitle = (item.original_title || item.original_name || '').trim();

  if (item.id) {
    const key = getCacheKey(lang, getCardType(item), item.id);
    const cached = mediaCache.get(key);
    if (cached?.title) return cached.title;
  }

  if (lang === 'en' || lang === 'pl') {
    if (rawTitle && !CYRILLIC_RE.test(rawTitle)) return rawTitle;
    if (origTitle && !CYRILLIC_RE.test(origTitle)) return origTitle;
  }

  return rawTitle || origTitle || fallback;
}

export function resolveLocalizedItemPoster(
  item: CubCatalogItem | null | undefined,
  lang: SiteLanguage
): string | undefined {
  if (!item) return undefined;
  loadCache();
  if (item.id) {
    const key = getCacheKey(lang, getCardType(item), item.id);
    const cached = mediaCache.get(key);
    if (cached?.posterPath) return cached.posterPath;
  }
  return item.poster_path;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return version;
}

export function useLocalizedTitle(
  item: CubCatalogItem | null | undefined,
  fallback = '',
  forcePosterLocalize = false
): string {
  const lang = useSiteLanguage();
  useSyncExternalStore(subscribe, getSnapshot, () => 0);

  useEffect(() => {
    if (item?.id) {
      requestLocalizedTitle(item, lang, forcePosterLocalize);
    }
  }, [item, lang, forcePosterLocalize]);

  return resolveLocalizedItemTitle(item, lang, fallback);
}

export function useLocalizedMedia(
  item: CubCatalogItem | null | undefined,
  fallback = '',
  forcePosterLocalize = false
): { title: string; posterPath: string | undefined } {
  const lang = useSiteLanguage();
  useSyncExternalStore(subscribe, getSnapshot, () => 0);

  useEffect(() => {
    if (item?.id) {
      requestLocalizedTitle(item, lang, forcePosterLocalize);
    }
  }, [item, lang, forcePosterLocalize]);

  return {
    title: resolveLocalizedItemTitle(item, lang, fallback),
    posterPath: resolveLocalizedItemPoster(item, lang),
  };
}

export function useLocalizedTitlesPrefetch(
  items: ReadonlyArray<CubCatalogItem | null | undefined>,
  forcePosterLocalize = false
): number {
  const lang = useSiteLanguage();
  const ver = useSyncExternalStore(subscribe, getSnapshot, () => 0);

  useEffect(() => {
    for (const item of items) {
      if (item?.id) {
        requestLocalizedTitle(item, lang, forcePosterLocalize);
      }
    }
  }, [items, lang, forcePosterLocalize]);

  return ver;
}
