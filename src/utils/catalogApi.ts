import {
  animeKitsuByTmdbCache,
  animeKitsuCache,
  fetchAnimeKitsuMapping,
} from './anilibria';
import { getCachedGlobalAppConfig } from './appConfig';
import { getSiteLanguage, getTmdbLanguage, tr, type SiteLanguage } from './i18n';
import { IS_PROXIED_TMDB, TMDB_API_BASE } from './tmdb';

export function filterHiddenCatalogItems(items: CubCatalogItem[]): CubCatalogItem[] {
  const hidden = getCachedGlobalAppConfig().hiddenTmdbIds;
  if (!hidden || hidden.length === 0) return items;
  const hiddenSet = new Set(hidden);
  return items.filter((it) => !it || !hiddenSet.has(Number(it.id)));
}

export function buildTmdbQueryUrl(path: string, params: Record<string, string | number | undefined> = {}): string {
  const search = new URLSearchParams();
  if (!IS_PROXIED_TMDB) {
    search.set('api_key', CUB_TMDB_KEY);
  }
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      search.set(k, String(v));
    }
  }
  const qs = search.toString();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${TMDB_API_BASE}${cleanPath}${qs ? `?${qs}` : ''}`;
}

export interface CubCatalogItem {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  poster_path?: string;
  backdrop_path?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  release_quality?: string;
  imdb_id?: string;
  kinopoisk_id?: string;
  media_type?: string;
  original_language?: string;
  genre_ids?: number[];
}

export interface SeriesSeasonInfo {
  seasonNumber: number;
  name: string;
  episodeCount: number;
}


export interface SeasonEpisodeItem {
  episodeNumber: number;
  name: string;
  overview: string;
  runtime: number | null;
  stillPath: string | null;
  airDate: string;
}

export interface ResolvedMediaMetadata {
  imdbId: string | null;
  isSeries: boolean;
  seasons: SeriesSeasonInfo[];
  title: string;
  originalTitle: string;
  originalLanguage?: string;
  overview: string;
  backdropPath: string | null;
  posterPath: string | null;
  logoPath: string | null;
  releaseYear: string;
  releaseDate?: string | null;
  status?: string | null;
  runtimeMinutes: number | null;
  genres: string[];
  ratingTmdb: number | null;
  ratingImdb: number | null;
  ratingKp: number | null;
  similar: CubCatalogItem[];
  universeItems: CubCatalogItem[];
  notFound?: boolean;
}

export function parseCubContentPayload(html: string): any | null {
  try {
    const contentLine = html.split('\n').find((line) => line.includes('content:'));
    if (contentLine) {
      const jsonStr = contentLine.replace(/^\s*content:\s*/, '').replace(/,\s*$/, '');
      return JSON.parse(jsonStr);
    }
    const match = html.match(/content:\s*(\{[\s\S]*?\})\s*,\s*(?:[a-zA-Z0-9_]+:|<\/script>)/);
    if (match) {
      return JSON.parse(match[1]);
    }
  } catch (err) {
    console.warn('[VDP][Meta] Error parsing cub.red payload:', err);
  }
  return null;
}

export function createBoundedCache<K, V>(maxSize = 100): Map<K, V> {
  const map = new Map<K, V>();
  return {
    has: (k: K) => map.has(k),
    get: (k: K) => map.get(k),
    set: (k: K, v: V) => {
      if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(k, v);
      return map;
    },
    delete: (k: K) => map.delete(k),
    clear: () => map.clear(),
    get size() {
      return map.size;
    },
  } as unknown as Map<K, V>;
}

export const CUB_TMDB_KEY =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TMDB_API_KEY) ||
  '4ef0d7355d9ffb5151e987764708ce96';
const metadataCache = createBoundedCache<string, ResolvedMediaMetadata>(100);

export type SidebarSectionKey = 'movies' | 'series' | 'cartoons' | 'anime' | 'shows';

const discoverCatalogCache = new Map<string, CubCatalogItem[]>();

export async function fetchDiscoverCatalog(
  section: SidebarSectionKey,
  pageBatch = 1
): Promise<CubCatalogItem[]> {
  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const cacheKey = `${siteLang}:${section}:${pageBatch}`;
  if (discoverCatalogCache.has(cacheKey)) {
    return discoverCatalogCache.get(cacheKey)!;
  }

  const p1 = (Math.max(1, pageBatch) - 1) * 2 + 1;
  const p2 = p1 + 1;

  const fetchPages = async (
    type: 'movie' | 'tv',
    extraParams: string,
    pages = [p1, p2]
  ): Promise<CubCatalogItem[]> => {
    const responses = await Promise.all(
      pages.map((page) =>
        fetch(
          `${buildTmdbQueryUrl(`/discover/${type}`, {
            language: tmdbLang,
            sort_by: 'popularity.desc',
            page,
          })}&${extraParams}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );
    const items: CubCatalogItem[] = [];
    for (const data of responses) {
      if (data && Array.isArray(data.results)) {
        for (const row of data.results) {
          if (row && row.id) {
            items.push({ ...row, media_type: type });
          }
        }
      }
    }
    return items;
  };

  let result: CubCatalogItem[] = [];
  if (section === 'movies') {
    result = await fetchPages('movie', 'without_genres=16', [p1, p2]);
  } else if (section === 'series') {
    result = await fetchPages('tv', 'without_genres=16', [p1, p2]);
  } else if (section === 'cartoons') {
    const [movies, tv] = await Promise.all([
      fetchPages('movie', 'with_genres=16&without_keywords=210024', [p1, p2]),
      fetchPages('tv', 'with_genres=16&without_keywords=210024', [pageBatch]),
    ]);
    result = [...movies, ...tv].filter((i: any) => i.original_language !== 'ja');
  } else if (section === 'anime') {
    const [tv, movies] = await Promise.all([
      fetchPages('tv', 'with_genres=16&with_original_language=ja', [p1, p2]),
      fetchPages('movie', 'with_genres=16&with_original_language=ja', [pageBatch]),
    ]);
    result = [...tv, ...movies];
  } else if (section === 'shows') {
    result = await fetchPages('tv', 'with_genres=10764|10767&without_genres=16', [p1, p2]);
  }

  // Deduplicate by media_type + id
  const seen = new Set<string>();
  const unique = result.filter((item) => {
    const key = `${item.media_type || 'movie'}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (unique.length > 0) {
    discoverCatalogCache.set(cacheKey, unique);
  }
  return filterHiddenCatalogItems(unique);
}

const sectionHighlightCache = new Map<
  string,
  { watchingNow: CubCatalogItem[]; recommended: CubCatalogItem[] }
>();

export async function fetchSectionHighlightRows(
  section: SidebarSectionKey
): Promise<{ watchingNow: CubCatalogItem[]; recommended: CubCatalogItem[] }> {
  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const cacheKey = `${siteLang}:${section}`;
  const cached = sectionHighlightCache.get(cacheKey);
  if (cached) {
    return {
      watchingNow: filterHiddenCatalogItems(cached.watchingNow),
      recommended: filterHiddenCatalogItems(cached.recommended),
    };
  }

  const fetchList = async (
    url: string,
    forcedType?: 'movie' | 'tv'
  ): Promise<CubCatalogItem[]> => {
    try {
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      return results
        .filter((r: any) => r && r.id && r.poster_path)
        .map((r: any) => ({
          ...r,
          media_type: forcedType || r.media_type || (r.first_air_date ? 'tv' : 'movie'),
        }));
    } catch {
      return [];
    }
  };

  const recentDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const notAnim = (i: any) => !Array.isArray(i.genre_ids) || !i.genre_ids.includes(16);
  const notJa = (i: any) => i.original_language !== 'ja';

  let watchingNow: CubCatalogItem[] = [];
  let recommended: CubCatalogItem[] = [];

  if (section === 'movies') {
    const [trend, top] = await Promise.all([
      fetchList(
        `${TMDB_API_BASE}/trending/movie/week?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`,
        'movie'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/movie?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&without_genres=16&sort_by=vote_average.desc&vote_count.gte=500&page=1`,
        'movie'
      ),
    ]);
    watchingNow = trend.filter(notAnim);
    recommended = top;
  } else if (section === 'series') {
    const [trend, top] = await Promise.all([
      fetchList(
        `${TMDB_API_BASE}/trending/tv/week?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`,
        'tv'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&without_genres=16&sort_by=vote_average.desc&vote_count.gte=300&page=1`,
        'tv'
      ),
    ]);
    watchingNow = trend.filter(notAnim);
    recommended = top;
  } else if (section === 'cartoons') {
    const [nowM, nowTv, topM] = await Promise.all([
      fetchList(
        `${TMDB_API_BASE}/discover/movie?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=16&without_keywords=210024&sort_by=popularity.desc&primary_release_date.gte=${recentDate}&page=1`,
        'movie'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=16&without_keywords=210024&sort_by=popularity.desc&air_date.gte=${recentDate}&page=1`,
        'tv'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/movie?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=16&without_keywords=210024&sort_by=vote_average.desc&vote_count.gte=400&page=1`,
        'movie'
      ),
    ]);
    watchingNow = [...nowM, ...nowTv].filter(notJa);
    recommended = topM.filter(notJa);
  } else if (section === 'anime') {
    const [nowTv, topTv] = await Promise.all([
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=16&with_original_language=ja&sort_by=popularity.desc&air_date.gte=${recentDate}&page=1`,
        'tv'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=16&with_original_language=ja&sort_by=vote_average.desc&vote_count.gte=200&page=1`,
        'tv'
      ),
    ]);
    watchingNow = nowTv;
    recommended = topTv;
  } else if (section === 'shows') {
    const [nowTv, topTv] = await Promise.all([
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=10764|10767&without_genres=16&sort_by=popularity.desc&air_date.gte=${recentDate}&page=1`,
        'tv'
      ),
      fetchList(
        `${TMDB_API_BASE}/discover/tv?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&with_genres=10764|10767&without_genres=16&sort_by=vote_average.desc&vote_count.gte=50&page=1`,
        'tv'
      ),
    ]);
    watchingNow = nowTv;
    recommended = topTv;
  }

  const res = { watchingNow, recommended };
  if (watchingNow.length > 0 || recommended.length > 0) {
    sectionHighlightCache.set(cacheKey, res);
  }
  return {
    watchingNow: filterHiddenCatalogItems(watchingNow),
    recommended: filterHiddenCatalogItems(recommended),
  };
}

export interface RandomFilterConfig {
  source?: 'catalog' | 'want_to_watch';
  categories: SidebarSectionKey[];
  genres: number[];
  minRating: number;
  era: 'any' | 'recent' | '2000s' | 'classic' | '2010s';
}

export const DEFAULT_RANDOM_CONFIG: RandomFilterConfig = {
  source: 'catalog',
  categories: [],
  genres: [],
  minRating: 0,
  era: 'any',
};

function buildEraParams(
  mediaType: 'movie' | 'tv',
  era: RandomFilterConfig['era']
): string {
  if (era === 'any') return '';
  const field = mediaType === 'movie' ? 'primary_release_date' : 'first_air_date';
  if (era === 'recent') return `&${field}.gte=2022-01-01`;
  if (era === '2010s') return `&${field}.gte=2010-01-01&${field}.lte=2019-12-31`;
  if (era === '2000s') return `&${field}.gte=2000-01-01&${field}.lte=2009-12-31`;
  if (era === 'classic') return `&${field}.lte=1999-12-31`;
  return '';
}

export async function fetchRandomCatalogItem(
  fallbackPool: CubCatalogItem[] = [],
  excludeId?: number,
  config: RandomFilterConfig = DEFAULT_RANDOM_CONFIG
): Promise<CubCatalogItem | null> {
  const hasCategories = config.categories.length > 0 && config.categories.length < 5;
  const chosenCategory: SidebarSectionKey | 'any' = hasCategories
    ? config.categories[Math.floor(Math.random() * config.categories.length)]
    : 'any';

  let mediaType: 'movie' | 'tv' = Math.random() < 0.5 ? 'movie' : 'tv';
  let extraParams = '';

  if (chosenCategory === 'movies') {
    mediaType = 'movie';
    extraParams = '&without_genres=16';
  } else if (chosenCategory === 'series') {
    mediaType = 'tv';
    extraParams = '&without_genres=16';
  } else if (chosenCategory === 'cartoons') {
    mediaType = Math.random() < 0.6 ? 'movie' : 'tv';
    extraParams = '&with_genres=16&without_keywords=210024';
  } else if (chosenCategory === 'anime') {
    mediaType = Math.random() < 0.7 ? 'tv' : 'movie';
    extraParams = '&with_genres=16&with_original_language=ja';
  } else if (chosenCategory === 'shows') {
    mediaType = 'tv';
    extraParams = '&with_genres=10764|10767&without_genres=16';
  }

  if (
    config.genres.length > 0 &&
    chosenCategory !== 'cartoons' &&
    chosenCategory !== 'anime' &&
    chosenCategory !== 'shows'
  ) {
    extraParams += `&with_genres=${config.genres.join('|')}`;
  }

  if (config.minRating > 0) {
    extraParams += `&vote_average.gte=${config.minRating}`;
  }

  extraParams += buildEraParams(mediaType, config.era);

  const hasFilters =
    hasCategories ||
    config.genres.length > 0 ||
    config.minRating > 0 ||
    config.era !== 'any';

  const fetchDiscoverPage = async (page: number) => {
    const res = await fetch(
      `${TMDB_API_BASE}/discover/${mediaType}?api_key=${CUB_TMDB_KEY}&language=${getTmdbLanguage()}&sort_by=popularity.desc&vote_count.gte=50&page=${page}${extraParams}`
    );
    if (!res.ok) return null;
    return res.json();
  };

  const filterResults = (results: any[]): CubCatalogItem[] => {
    return results
      .filter((row: any) => {
        if (!row || !row.id || !row.poster_path || !(row.title || row.name)) return false;
        if (chosenCategory === 'cartoons' && row.original_language === 'ja') return false;
        if (
          (chosenCategory === 'cartoons' || chosenCategory === 'anime' || chosenCategory === 'shows') &&
          config.genres.length > 0
        ) {
          const rowGenres: number[] = Array.isArray(row.genre_ids) ? row.genre_ids : [];
          if (!config.genres.some((g) => rowGenres.includes(g))) return false;
        }
        return true;
      })
      .map((row: any) => ({ ...row, media_type: mediaType }));
  };

  try {
    let data = await fetchDiscoverPage(hasFilters ? 1 : Math.floor(Math.random() * 25) + 1);
    if (data && hasFilters && typeof data.total_pages === 'number' && data.total_pages > 1) {
      const maxPage = Math.min(data.total_pages, 15);
      const randomPage = Math.floor(Math.random() * maxPage) + 1;
      if (randomPage > 1) {
        const pageData = await fetchDiscoverPage(randomPage);
        if (pageData && Array.isArray(pageData.results) && pageData.results.length > 0) {
          const pageCandidates = filterResults(pageData.results);
          if (pageCandidates.length > 0) {
            data = pageData;
          }
        }
      }
    }

    if (data && Array.isArray(data.results)) {
      const candidates = filterResults(data.results);
      const filtered =
        excludeId !== undefined && candidates.length > 1
          ? candidates.filter((c) => c.id !== excludeId)
          : candidates;
      if (filtered.length > 0) {
        return filtered[Math.floor(Math.random() * filtered.length)];
      }
    }
  } catch {
    // Fall back to loaded catalog items if network request fails
  }

  const validFallback = fallbackPool.filter((item) => item && item.id);
  if (validFallback.length === 0) return null;
  const filteredFallback =
    excludeId !== undefined && validFallback.length > 1
      ? validFallback.filter((item) => item.id !== excludeId)
      : validFallback;
  return filteredFallback[Math.floor(Math.random() * filteredFallback.length)];
}

export interface DiscoverFilterParams {
  sortBy: 'relevance' | 'rating_desc' | 'year_desc' | 'year_asc' | 'popularity_desc';
  mediaType: 'all' | 'movie' | 'tv' | 'cartoon' | 'anime' | 'show';
  genres: number[];
  minRating: number;
  yearFrom: string;
  yearTo: string;
  language: 'all' | 'ru' | 'en' | 'ja' | 'ko' | 'other';
}

export interface FilteredDiscoverPageResult {
  items: CubCatalogItem[];
  totalPages: number;
}

export async function fetchFilteredDiscoverPage(
  filters: DiscoverFilterParams,
  batchPage = 1
): Promise<FilteredDiscoverPageResult> {
  const buildUrl = (type: 'movie' | 'tv', page = 1) => {
    const sortMap: Record<DiscoverFilterParams['sortBy'], string> = {
      relevance: 'popularity.desc',
      popularity_desc: 'popularity.desc',
      rating_desc: 'vote_average.desc',
      year_desc: type === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc',
      year_asc: type === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc',
    };

    const params = new URLSearchParams({
      api_key: CUB_TMDB_KEY,
      language: getTmdbLanguage(),
      sort_by: sortMap[filters.sortBy],
      page: String(page),
    });

    const voteCountMin =
      filters.mediaType === 'show'
        ? filters.sortBy === 'rating_desc'
          ? '5'
          : ''
        : filters.sortBy === 'rating_desc'
          ? '150'
          : '25';
    if (voteCountMin) {
      params.set('vote_count.gte', voteCountMin);
    }

    if (filters.mediaType === 'movie' || filters.mediaType === 'tv') {
      if (!filters.genres.includes(16)) {
        params.set('without_genres', '16');
      }
      if (filters.genres.length > 0) {
        params.set('with_genres', filters.genres.join('|'));
      }
    } else if (filters.mediaType === 'cartoon') {
      params.set('with_genres', '16');
      params.set('without_keywords', '210024');
    } else if (filters.mediaType === 'anime') {
      params.set('with_genres', '16');
      params.set('with_original_language', 'ja');
    } else if (filters.mediaType === 'show') {
      params.set('without_genres', '16');
      params.set('with_genres', '10764|10767');
    } else if (filters.genres.length > 0) {
      params.set('with_genres', filters.genres.join('|'));
    }

    if (filters.minRating > 0) {
      params.set('vote_average.gte', String(filters.minRating));
    }

    const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date';
    const yFrom = filters.yearFrom.trim();
    const yTo = filters.yearTo.trim();
    if (yFrom.length === 4 && !Number.isNaN(Number(yFrom))) {
      params.set(`${dateField}.gte`, `${yFrom}-01-01`);
    }
    if (yTo.length === 4 && !Number.isNaN(Number(yTo))) {
      params.set(`${dateField}.lte`, `${yTo}-12-31`);
    }

    if (
      filters.mediaType !== 'anime' &&
      (filters.language === 'ru' ||
        filters.language === 'en' ||
        filters.language === 'ja' ||
        filters.language === 'ko')
    ) {
      params.set('with_original_language', filters.language);
    }

    return `${TMDB_API_BASE}/discover/${type}?${params.toString()}`;
  };

  const fetchType = async (
    type: 'movie' | 'tv',
    pages: number[]
  ): Promise<{ items: CubCatalogItem[]; tmdbTotalPages: number }> => {
    const responses = await Promise.all(
      pages.map((p) =>
        fetch(buildUrl(type, p))
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );
    const out: CubCatalogItem[] = [];
    let tmdbTotalPages = 0;
    for (const data of responses) {
      if (data) {
        const tp = Number(data.total_pages || 0);
        if (tp > tmdbTotalPages) tmdbTotalPages = tp;
        if (Array.isArray(data.results)) {
          for (const row of data.results) {
            if (row && row.id) {
              out.push({ ...row, media_type: type });
            }
          }
        }
      }
    }
    return { items: out, tmdbTotalPages };
  };

  const safeBatch = Math.max(1, batchPage);
  let items: CubCatalogItem[] = [];
  let totalPages = 1;
  if (filters.mediaType === 'movie') {
    const res = await fetchType('movie', [safeBatch * 2 - 1, safeBatch * 2]);
    items = res.items;
    totalPages = Math.min(250, Math.ceil(res.tmdbTotalPages / 2));
  } else if (filters.mediaType === 'tv' || filters.mediaType === 'show') {
    const res = await fetchType('tv', [safeBatch * 2 - 1, safeBatch * 2]);
    items = res.items;
    totalPages = Math.min(250, Math.ceil(res.tmdbTotalPages / 2));
  } else {
    const [movies, tv] = await Promise.all([
      fetchType('movie', [safeBatch]),
      fetchType('tv', [safeBatch]),
    ]);
    items = [...movies.items, ...tv.items];
    totalPages = Math.min(500, Math.max(movies.tmdbTotalPages, tv.tmdbTotalPages));
  }

  const seen = new Set<string>();
  const deduped = filterHiddenCatalogItems(
    items.filter((item) => {
      const key = `${item.media_type || 'movie'}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  );

  return {
    items: deduped,
    totalPages: deduped.length > 0 ? Math.max(1, totalPages) : 0,
  };
}

export async function fetchFilteredDiscoverCatalog(
  filters: DiscoverFilterParams,
  batchPage = 1
): Promise<CubCatalogItem[]> {
  const res = await fetchFilteredDiscoverPage(filters, batchPage);
  return res.items;
}

const TMDB_GENRE_NAME_TO_ID: Record<string, number> = {
  боевик: 28,
  приключения: 12,
  анимация: 16,
  мультфильм: 16,
  комедия: 35,
  криминал: 80,
  документальный: 99,
  драма: 18,
  семейный: 10751,
  фэнтези: 14,
  история: 36,
  ужасы: 27,
  музыка: 10402,
  детектив: 9648,
  мелодрама: 10749,
  фантастика: 878,
  'научная фантастика': 878,
  триллер: 53,
  военный: 10752,
  вестерн: 37,
  'боевик и приключения': 10759,
  'экшен и приключения': 10759,
  'нф и фэнтези': 10765,
  'фантастика и фэнтези': 10765,
  'война и политика': 10768,
  детский: 10762,
};

export function findTmdbGenreIdByName(name: string): number | null {
  const normalized = name.trim().toLowerCase();
  return TMDB_GENRE_NAME_TO_ID[normalized] ?? null;
}


const universeCache = new Map<string, CubCatalogItem[]>();

async function fetchUniverseItems(params: {
  currentItem: CubCatalogItem;
  itemId: number;
  cardType: 'movie' | 'tv';
  collectionIdFromCard: number | null;
}): Promise<CubCatalogItem[]> {
  const { currentItem, itemId, cardType, collectionIdFromCard } = params;
  if (cardType !== 'movie') return [];

  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const itemKey = `${cardType}:${itemId}`;
  const cacheKey = `${siteLang}:${itemKey}`;
  if (universeCache.has(cacheKey)) {
    return universeCache.get(cacheKey)!;
  }

  let colId = collectionIdFromCard;
  if (!colId) {
    try {
      const res = await fetch(
        `${TMDB_API_BASE}/movie/${itemId}?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`
      );
      if (res.ok) {
        const data = await res.json();
        colId = data?.belongs_to_collection?.id ?? null;
      }
    } catch {}
  }

  if (!colId) {
    universeCache.set(cacheKey, []);
    return [];
  }

  const universeMap = new Map<string, CubCatalogItem>();
  try {
    const colRes = await fetch(
      `${TMDB_API_BASE}/collection/${colId}?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`
    );
    if (colRes.ok) {
      const colData = await colRes.json();
      if (Array.isArray(colData?.parts)) {
        for (const p of colData.parts) {
          if (p?.id) {
            universeMap.set(`movie:${p.id}`, { ...p, media_type: 'movie' });
          }
        }
      }
    }
  } catch {}

  const hasOtherItems = Array.from(universeMap.keys()).some((k) => k !== itemKey);
  if (!hasOtherItems) {
    universeCache.set(cacheKey, []);
    return [];
  }

  if (!universeMap.has(itemKey)) {
    universeMap.set(itemKey, { ...currentItem, media_type: 'movie' });
  }

  const sorted = Array.from(universeMap.values()).sort((a: any, b: any) => {
    const da = a.release_date || '9999-99-99';
    const db = b.release_date || '9999-99-99';
    return da.localeCompare(db);
  });

  universeCache.set(cacheKey, sorted);
  return sorted;
}

export async function resolveMediaMetadata(item: CubCatalogItem): Promise<ResolvedMediaMetadata> {
  const isSeries = Boolean(item.media_type === 'tv' || (!item.title && item.name));
  const cardType = isSeries ? 'tv' : 'movie';
  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  if (!Number.isSafeInteger(item.id) || item.id <= 0) {
    return {
      imdbId: null,
      isSeries,
      seasons: [],
      title: '',
      originalTitle: '',
      overview: '',
      backdropPath: null,
      posterPath: null,
      logoPath: null,
      releaseYear: '',
      releaseDate: null,
      status: null,
      runtimeMinutes: null,
      genres: [],
      ratingTmdb: null,
      ratingImdb: null,
      ratingKp: null,
      similar: [],
      universeItems: [],
      notFound: true,
    };
  }
  const cacheKey = `${siteLang}:${cardType}:${item.id}`;
  if (metadataCache.has(cacheKey)) {
    return metadataCache.get(cacheKey)!;
  }

  let imdbId: string | null = item.imdb_id && item.imdb_id.startsWith('tt') ? item.imdb_id : null;
  let seasons: SeriesSeasonInfo[] = [];

  let title = item.title || item.name || 'Видео';
  let originalTitle = item.original_title || item.original_name || '';
  let originalLanguage: string | null = (item as any)?.original_language || null;
  let overview = '';
  let backdropPath: string | null = item.poster_path || null;
  let posterPath: string | null = item.poster_path || null;
  let releaseDate: string | null = (item.release_date || item.first_air_date || '').trim() || null;
  let releaseYear = (releaseDate || '').slice(0, 4);
  let status: string | null = null;
  let runtimeMinutes: number | null = null;
  let genres: string[] = [];
  let ratingTmdb: number | null = typeof item.vote_average === 'number' && item.vote_average > 0 ? item.vote_average : null;
  let ratingImdb: number | null = null;
  let ratingKp: number | null = null;
  let similar: CubCatalogItem[] = [];
  let universeItems: CubCatalogItem[] = [];

  console.log(
    `[VDP][Meta] Запрос метаданных для "${item.title || item.name}" (TMDB ID: ${item.id}, тип: ${cardType}, начальный imdb_id: ${imdbId || 'нет'})`
  );

  let logoPath: string | null = null;
  let tmdbNotFound = false;
  let collectionIdFromCard: number | null = null;

  // Run TMDB details, external_ids, and logos fetches in parallel (via /api/tmdb proxy)
  const detailsPromise = fetch(
    `${TMDB_API_BASE}/${cardType}/${item.id}?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`,
    { signal: AbortSignal.timeout(8000) }
  )
    .then(async (res) => {
      if (res.status === 404) tmdbNotFound = true;
      return res.ok ? res.json() : null;
    })
    .catch(() => null);

  const extPromise = !imdbId
    ? fetch(
        `${TMDB_API_BASE}/${cardType}/${item.id}/external_ids?api_key=${CUB_TMDB_KEY}`,
        { signal: AbortSignal.timeout(8000) }
      )
        .then((res) => {
          if (res.status === 404) tmdbNotFound = true;
          return res.ok ? res.json() : null;
        })
        .catch(() => null)
    : Promise.resolve(null);

  const logoPromise = fetch(
    `${TMDB_API_BASE}/${cardType}/${item.id}/images?api_key=${CUB_TMDB_KEY}`,
    { signal: AbortSignal.timeout(8000) }
  )
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);

  const [detailsResult, extResult, logoResult] = await Promise.allSettled([
    detailsPromise,
    extPromise,
    logoPromise,
  ]);

  let tmdbFoundDetails = false;
  if (detailsResult.status === 'fulfilled' && detailsResult.value) {
    const tmdbData = detailsResult.value;
    tmdbFoundDetails = Boolean(tmdbData?.id);
    if (tmdbData?.original_language) originalLanguage = tmdbData.original_language;
    if (tmdbData?.title || tmdbData?.name) title = tmdbData.title || tmdbData.name;
    if (tmdbData?.original_title || tmdbData?.original_name) {
      originalTitle = tmdbData.original_title || tmdbData.original_name;
    }
    if (tmdbData?.overview) overview = tmdbData.overview;
    if (tmdbData?.backdrop_path) backdropPath = tmdbData.backdrop_path;
    if (tmdbData?.poster_path) posterPath = tmdbData.poster_path;
    const rawReleaseDate = (tmdbData?.release_date || tmdbData?.first_air_date || '').trim();
    if (rawReleaseDate) {
      releaseDate = rawReleaseDate;
      const year = rawReleaseDate.slice(0, 4);
      if (year) releaseYear = year;
    }
    if (typeof tmdbData?.status === 'string' && tmdbData.status.trim()) {
      status = tmdbData.status.trim();
    }
    if (typeof tmdbData?.vote_average === 'number' && tmdbData.vote_average > 0) {
      ratingTmdb = tmdbData.vote_average;
    }
    if (typeof tmdbData?.runtime === 'number' && tmdbData.runtime > 0) {
      runtimeMinutes = tmdbData.runtime;
    } else if (Array.isArray(tmdbData?.episode_run_time) && tmdbData.episode_run_time[0]) {
      runtimeMinutes = tmdbData.episode_run_time[0];
    }
    if (Array.isArray(tmdbData?.genres) && tmdbData.genres.length > 0) {
      genres = tmdbData.genres.map((g: any) => g.name).filter(Boolean);
    }
    if (!imdbId && typeof tmdbData?.imdb_id === 'string' && tmdbData.imdb_id.startsWith('tt')) {
      imdbId = tmdbData.imdb_id;
    }
    collectionIdFromCard = tmdbData?.belongs_to_collection?.id ?? null;
    if (isSeries && Array.isArray(tmdbData?.seasons)) {
      const tmdbSeasons: SeriesSeasonInfo[] = [];
      for (const s of tmdbData.seasons) {
        if (typeof s.season_number === 'number' && s.season_number > 0 && s.episode_count > 0) {
          tmdbSeasons.push({
            seasonNumber: s.season_number,
            name: s.name || tr(`Сезон ${s.season_number}`, `Season ${s.season_number}`, siteLang),
            episodeCount: s.episode_count,
          });
        }
      }
      if (tmdbSeasons.length > 0) {
        seasons = tmdbSeasons;
      }
      console.log(`[VDP][Meta] Загружены сезоны из TMDB (${seasons.length} сез.)`);
    }
  }

  if (similar.length === 0) {
    try {
      const recRes = await fetch(
        `${TMDB_API_BASE}/${cardType}/${item.id}/recommendations?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&page=1`
      );
      if (recRes.ok) {
        const recData = await recRes.json();
        if (Array.isArray(recData?.results) && recData.results.length > 0) {
          similar = recData.results
            .filter((r: any) => r && r.id && r.poster_path)
            .slice(0, 14)
            .map((r: any) => ({ ...r, media_type: cardType }));
        }
      }
    } catch {}
  }

  if (similar.length === 0) {
    try {
      const simRes = await fetch(
        `${TMDB_API_BASE}/${cardType}/${item.id}/similar?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}&page=1`
      );
      if (simRes.ok) {
        const simData = await simRes.json();
        if (Array.isArray(simData?.results) && simData.results.length > 0) {
          similar = simData.results
            .filter((r: any) => r && r.id && r.poster_path)
            .slice(0, 14)
            .map((r: any) => ({ ...r, media_type: cardType }));
        }
      }
    } catch {}
  }

  // Select authentic studio logo in original language (or English fallback)
  if (logoResult.status === 'fulfilled' && logoResult.value) {
    const logos = Array.isArray(logoResult.value?.logos) ? logoResult.value.logos : [];
    const origLang = (originalLanguage || '').toLowerCase().trim();
    const score = (l: any) => (Number(l.vote_count) || 0) * 10 + (Number(l.vote_average) || 0);

    let selectedLogo: any = null;

    // 1. Original language studio logos (authentic, concise, transparent PNG/SVG)
    if (origLang) {
      const origLogos = logos
        .filter((l: any) => (l.iso_639_1 || '').toLowerCase() === origLang)
        .sort((a: any, b: any) => score(b) - score(a));
      if (origLogos.length > 0 && origLogos[0].file_path) {
        selectedLogo = origLogos[0];
      }
    }

    // 2. Fallback to English studio logo (highest quality official transparent studio assets)
    if (!selectedLogo) {
      const enLogos = logos
        .filter((l: any) => (l.iso_639_1 || '').toLowerCase() === 'en')
        .sort((a: any, b: any) => score(b) - score(a));
      if (enLogos.length > 0 && enLogos[0].file_path) {
        selectedLogo = enLogos[0];
      }
    }

    // 3. Fallback to any highest-voted logo
    if (!selectedLogo && logos.length > 0) {
      const allSorted = [...logos].sort((a: any, b: any) => score(b) - score(a));
      selectedLogo = allSorted[0];
    }

    if (selectedLogo?.file_path) {
      logoPath = selectedLogo.file_path;
      console.log(`[VDP][Meta] Выбран логотип на оригинальном языке (${selectedLogo.iso_639_1 || 'orig'}, голосов: ${selectedLogo.vote_count}): ${logoPath}`);
    }
  }

  if (!imdbId && extResult.status === 'fulfilled' && extResult.value) {
    const extData = extResult.value;
    if (extData?.imdb_id && String(extData.imdb_id).startsWith('tt')) {
      imdbId = String(extData.imdb_id);
      console.log(`[VDP][Meta] Получен imdb_id из TMDB external_ids: ${imdbId}`);
    }
  }

  const isNotFound = !tmdbFoundDetails && tmdbNotFound;
  if (isNotFound) {
    return {
      imdbId: null,
      isSeries,
      seasons: [],
      title: '',
      originalTitle: '',
      overview: '',
      backdropPath: null,
      posterPath: null,
      logoPath: null,
      releaseYear: '',
      releaseDate: null,
      status: null,
      runtimeMinutes: null,
      genres: [],
      ratingTmdb: null,
      ratingImdb: null,
      ratingKp: null,
      similar: [],
      universeItems: [],
      notFound: true,
    };
  }

  if (isSeries && seasons.length > 0) {
    const maxTmdbSeason = seasons.reduce((acc, s) => Math.max(acc, s.seasonNumber), 0);
    tmdbMaxSeasonCache.set(item.id, maxTmdbSeason);
  }

  if (isSeries && seasons.length === 0) {
    seasons.push({ seasonNumber: 1, name: tr('Сезон 1', 'Season 1', siteLang), episodeCount: 12 });
  }

  const isAnimation = Boolean(
    (Array.isArray((item as any).genre_ids) && (item as any).genre_ids.includes(16)) ||
      genres.some((g) => /мульт|анимац|animation/i.test(g))
  );

  if (isSeries && imdbId && (originalLanguage || '').toLowerCase() === 'ja' && isAnimation) {
    const kitsuMap = await fetchAnimeKitsuMapping(imdbId, item.id);
    if (kitsuMap && kitsuMap.seasons.length > seasons.length) {
      console.log(
        `[VDP][Meta] Аниме Kitsu разбивка сезонов для ${imdbId}: TMDB=${seasons.length} -> Kitsu=${kitsuMap.seasons.length} (${kitsuMap.seasons
          .map((s) => `S${s.seasonNumber}:${s.episodeCount}`)
          .join(', ')})`
      );
      seasons = kitsuMap.seasons;
    }
  }

  universeItems = await fetchUniverseItems({
    currentItem: {
      ...item,
      media_type: cardType,
      title: isSeries ? undefined : title,
      name: isSeries ? title : undefined,
      release_date: item.release_date || (releaseYear ? `${releaseYear}-01-01` : undefined),
      first_air_date: item.first_air_date || (isSeries && releaseYear ? `${releaseYear}-01-01` : undefined),
      vote_average: ratingTmdb ?? item.vote_average,
    },
    itemId: item.id,
    cardType,
    collectionIdFromCard,
  });

  const resolved: ResolvedMediaMetadata = {
    imdbId,
    isSeries,
    seasons,
    title,
    originalTitle,
    originalLanguage: originalLanguage || undefined,
    overview,
    backdropPath,
    posterPath,
    logoPath,
    releaseYear,
    releaseDate,
    status,
    runtimeMinutes,
    genres,
    ratingTmdb,
    ratingImdb,
    ratingKp,
    similar: filterHiddenCatalogItems(similar),
    universeItems: filterHiddenCatalogItems(universeItems),
  };

  if (imdbId) {
    metadataCache.set(cacheKey, resolved);
  }
  console.log('[VDP][Meta] Итоговые метаданные:', {
    imdbId,
    isSeries,
    seasonsCount: seasons.length,
    genres: genres.join(', '),
  });
  return resolved;
}

const tmdbMaxSeasonCache = createBoundedCache<number, number>(100);
const tmdbRawSeasonCache = createBoundedCache<string, Map<number, SeasonEpisodeItem>>(100);
const seasonEpisodesCache = createBoundedCache<string, SeasonEpisodeItem[]>(100);

async function fetchTmdbSeasonRaw(
  tmdbId: number,
  seasonNumber: number
): Promise<Map<number, SeasonEpisodeItem>> {
  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const rawKey = `${siteLang}:${tmdbId}:${seasonNumber}`;
  if (tmdbRawSeasonCache.has(rawKey)) {
    return tmdbRawSeasonCache.get(rawKey)!;
  }

  const map = new Map<number, SeasonEpisodeItem>();
  try {
    const res = await fetch(
      `${TMDB_API_BASE}/tv/${tmdbId}/season/${seasonNumber}?api_key=${CUB_TMDB_KEY}&language=${tmdbLang}`
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.episodes)) {
        for (const ep of data.episodes) {
          const epNum = ep.episode_number || 1;
          map.set(epNum, {
            episodeNumber: epNum,
            name: ep.name || tr(`Серия ${epNum}`, `Episode ${epNum}`, siteLang),
            overview: ep.overview || '',
            runtime: typeof ep.runtime === 'number' ? ep.runtime : null,
            stillPath: ep.still_path || null,
            airDate: ep.air_date || '',
          });
        }
      }
    }
  } catch (err) {
    console.warn('[VDP][Meta] Error fetching TMDB season episodes:', err);
  }

  if (map.size > 0) {
    tmdbRawSeasonCache.set(rawKey, map);
  }
  return map;
}

export async function fetchSeasonEpisodes(
  tmdbId: number,
  seasonNumber: number,
  fallbackCount = 12,
  imdbId?: string
): Promise<SeasonEpisodeItem[]> {
  const siteLang = getSiteLanguage();
  const cacheKey = `${siteLang}:${tmdbId}:${seasonNumber}`;
  if (seasonEpisodesCache.has(cacheKey)) {
    return seasonEpisodesCache.get(cacheKey)!;
  }

  const kitsuMap =
    animeKitsuByTmdbCache.get(tmdbId) ?? (imdbId ? animeKitsuCache.get(imdbId) : undefined);
  const kitsuSeasonEps = kitsuMap?.episodesBySeason.get(seasonNumber);

  if (kitsuSeasonEps && kitsuSeasonEps.length > 0) {
    const maxKnownTmdbSeason = tmdbMaxSeasonCache.get(tmdbId);
    const shouldFetchTargetSeason =
      maxKnownTmdbSeason === undefined || seasonNumber <= maxKnownTmdbSeason;
    const tmdbSeasonMap = shouldFetchTargetSeason
      ? await fetchTmdbSeasonRaw(tmdbId, seasonNumber)
      : new Map<number, SeasonEpisodeItem>();
    const needsTmdbSeason1 = seasonNumber > 1 || tmdbSeasonMap.size < kitsuSeasonEps.length;
    const tmdbSeason1Map = needsTmdbSeason1 ? await fetchTmdbSeasonRaw(tmdbId, 1) : null;

    const merged: SeasonEpisodeItem[] = kitsuSeasonEps.map((kEp) => {
      const tmdbEp =
        tmdbSeasonMap.get(kEp.episode) || tmdbSeason1Map?.get(kEp.absoluteEpisode);
      return {
        episodeNumber: kEp.episode,
        name: tmdbEp?.name || kEp.title || tr(`Серия ${kEp.episode}`, `Episode ${kEp.episode}`, siteLang),
        overview: tmdbEp?.overview || kEp.overview || '',
        runtime: tmdbEp?.runtime ?? null,
        stillPath: tmdbEp?.stillPath || kEp.thumbnail || null,
        airDate: tmdbEp?.airDate || kEp.airDate || '',
      };
    });

    seasonEpisodesCache.set(cacheKey, merged);
    return merged;
  }

  const tmdbSeasonMap = await fetchTmdbSeasonRaw(tmdbId, seasonNumber);
  if (tmdbSeasonMap.size > 0) {
    const episodes = Array.from(tmdbSeasonMap.values()).sort(
      (a, b) => a.episodeNumber - b.episodeNumber
    );
    seasonEpisodesCache.set(cacheKey, episodes);
    return episodes;
  }

  const fallback: SeasonEpisodeItem[] = Array.from({ length: fallbackCount }, (_, i) => ({
    episodeNumber: i + 1,
    name: tr(`Серия ${i + 1}`, `Episode ${i + 1}`, siteLang),
    overview: '',
    runtime: null,
    stillPath: null,
    airDate: '',
  }));
  return fallback;
}

export interface RecommendationSeed {
  item: CubCatalogItem;
  weight?: number;
}

const personalizedRecsCache = new Map<string, CubCatalogItem[]>();

export async function fetchPersonalizedRecommendations(
  seeds: RecommendationSeed[],
  excludeKeys: Set<string>,
  limit = 20
): Promise<CubCatalogItem[]> {
  const validSeeds = seeds
    .filter((s) => s?.item?.id)
    .slice(0, 5);
  if (validSeeds.length === 0) return [];

  const siteLang = getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const cacheKey = `${siteLang}:${validSeeds
    .map((s) => `${s.item.media_type === 'tv' || (!s.item.title && s.item.name) ? 'tv' : 'movie'}:${s.item.id}`)
    .join(',')}|ex:${excludeKeys.size}`;

  const cached = personalizedRecsCache.get(cacheKey);
  if (cached) {
    return filterHiddenCatalogItems(cached);
  }

  const keyPart = IS_PROXIED_TMDB ? '' : `api_key=${CUB_TMDB_KEY}&`;
  const fetchForSeed = async (seed: RecommendationSeed): Promise<CubCatalogItem[]> => {
    const isSeries = Boolean(seed.item.media_type === 'tv' || (!seed.item.title && seed.item.name));
    const cardType = isSeries ? 'tv' : 'movie';
    try {
      const recRes = await fetch(
        `${TMDB_API_BASE}/${cardType}/${seed.item.id}/recommendations?${keyPart}language=${tmdbLang}&page=1`
      );
      if (recRes.ok) {
        const recData = await recRes.json();
        if (Array.isArray(recData?.results) && recData.results.length > 0) {
          return recData.results
            .filter((r: any) => r && r.id && r.poster_path)
            .slice(0, 12)
            .map((r: any) => ({ ...r, media_type: r.media_type || cardType }));
        }
      }
    } catch {}

    try {
      const simRes = await fetch(
        `${TMDB_API_BASE}/${cardType}/${seed.item.id}/similar?${keyPart}language=${tmdbLang}&page=1`
      );
      if (simRes.ok) {
        const simData = await simRes.json();
        if (Array.isArray(simData?.results) && simData.results.length > 0) {
          return simData.results
            .filter((r: any) => r && r.id && r.poster_path)
            .slice(0, 12)
            .map((r: any) => ({ ...r, media_type: r.media_type || cardType }));
        }
      }
    } catch {}

    return [];
  };

  const settled = await Promise.allSettled(validSeeds.map((s) => fetchForSeed(s)));
  const scoreMap = new Map<string, { item: CubCatalogItem; score: number }>();

  settled.forEach((res, seedIdx) => {
    if (res.status !== 'fulfilled') return;
    const seedWeight = validSeeds[seedIdx]?.weight ?? 1;
    res.value.forEach((candidate, rankIdx) => {
      const isSeries = Boolean(
        candidate.media_type === 'tv' || (!candidate.title && candidate.name)
      );
      const key = `${isSeries ? 'tv' : 'movie'}:${candidate.id}`;
      if (excludeKeys.has(key)) return;
      const voteCount = typeof (candidate as any).vote_count === 'number' ? (candidate as any).vote_count : 0;
      if (voteCount > 0 && voteCount < 15) return;

      const rankBonus = Math.max(0.2, 1.5 - rankIdx * 0.1);
      const ratingBonus =
        typeof candidate.vote_average === 'number' && candidate.vote_average >= 6.5
          ? (candidate.vote_average - 6) * 0.35
          : 0;

      const existing = scoreMap.get(key);
      if (existing) {
        // Multi-seed overlap bonus
        existing.score += seedWeight * rankBonus + 3.0;
      } else {
        scoreMap.set(key, {
          item: candidate,
          score: seedWeight * rankBonus + ratingBonus,
        });
      }
    });
  });

  const sorted = Array.from(scoreMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);

  personalizedRecsCache.set(cacheKey, sorted);
  return filterHiddenCatalogItems(sorted);
}

const catalogItemByMediaKeyCache = createBoundedCache<string, CubCatalogItem | null>(500);
const inFlightMediaKeyRequests = new Map<string, Promise<CubCatalogItem | null>>();

export async function fetchCatalogItemByMediaKey(
  mediaKey: string,
  lang?: SiteLanguage
): Promise<CubCatalogItem | null> {
  const [rawType, rawId] = String(mediaKey || '').split(':');
  const cardType: 'movie' | 'tv' | null =
    rawType === 'movie' || rawType === 'tv' ? rawType : null;
  const id = Number(rawId);
  if (!cardType || !Number.isInteger(id) || id <= 0) return null;

  const siteLang = lang ?? getSiteLanguage();
  const tmdbLang = getTmdbLanguage(siteLang);
  const cacheKey = `${tmdbLang}:${cardType}:${id}`;

  if (catalogItemByMediaKeyCache.has(cacheKey)) {
    return catalogItemByMediaKeyCache.get(cacheKey) ?? null;
  }

  const existing = inFlightMediaKeyRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<CubCatalogItem | null> => {
    try {
      const url = buildTmdbQueryUrl(`/${cardType}/${id}`, { language: tmdbLang });
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 404) {
          catalogItemByMediaKeyCache.set(cacheKey, null);
        }
        return null;
      }
      const data = await res.json();
      if (!data || !data.id) return null;

      const genreIds = Array.isArray(data.genres)
        ? data.genres
            .map((g: { id?: unknown }) => Number(g?.id))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        : undefined;

      const item: CubCatalogItem = {
        id: Number(data.id) || id,
        title: typeof data.title === 'string' && data.title.trim() ? data.title : undefined,
        name: typeof data.name === 'string' && data.name.trim() ? data.name : undefined,
        original_title:
          typeof data.original_title === 'string' && data.original_title.trim()
            ? data.original_title
            : undefined,
        original_name:
          typeof data.original_name === 'string' && data.original_name.trim()
            ? data.original_name
            : undefined,
        poster_path: typeof data.poster_path === 'string' ? data.poster_path : null,
        backdrop_path: typeof data.backdrop_path === 'string' ? data.backdrop_path : null,
        overview: typeof data.overview === 'string' ? data.overview : undefined,
        media_type: cardType,
        release_date: typeof data.release_date === 'string' ? data.release_date : undefined,
        first_air_date: typeof data.first_air_date === 'string' ? data.first_air_date : undefined,
        vote_average: typeof data.vote_average === 'number' ? data.vote_average : undefined,
        genre_ids: genreIds && genreIds.length > 0 ? genreIds : undefined,
      };
      catalogItemByMediaKeyCache.set(cacheKey, item);
      return item;
    } catch {
      return null;
    } finally {
      inFlightMediaKeyRequests.delete(cacheKey);
    }
  })();

  inFlightMediaKeyRequests.set(cacheKey, promise);
  return promise;
}
