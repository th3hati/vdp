import { CUB_TMDB_KEY, filterHiddenCatalogItems, type CubCatalogItem } from './catalogApi';
import { getTmdbLanguage, type SiteLanguage } from './i18n';
import { IS_PROXIED_TMDB, TMDB_API_BASE } from './tmdb';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const BACKEND_SEARCH_URL = API_BASE_URL
  ? `${API_BASE_URL}/api/search`
  : !import.meta.env.PROD
    ? '/api/search'
    : '';

export const SEARCH_PAGE_SIZE = 40;
const MAX_UI_PAGES = 250; // TMDB caps at 500 pages -> 250 pages of 40 items

export interface SmartSearchPageResult {
  items: CubCatalogItem[];
  page: number;
  totalPages: number;
  correctedQuery: string | null;
  effectiveQuery: string;
}

const EN_TO_RU_MAP: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
  '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л',
  l: 'д', ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь',
  ',': 'б', '.': 'ю', '`': 'ё',
};

const RU_TO_EN_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EN_TO_RU_MAP).map(([en, ru]) => [ru, en])
);

const TRANSLIT_MULTI: Array<[string, string]> = [
  ['shch', 'щ'],
  ['sch', 'щ'],
  ['zh', 'ж'],
  ['kh', 'х'],
  ['ts', 'ц'],
  ['ch', 'ч'],
  ['sh', 'ш'],
  ['yu', 'ю'],
  ['ju', 'ю'],
  ['ya', 'я'],
  ['ja', 'я'],
  ['yo', 'ё'],
  ['jo', 'ё'],
  ['ye', 'е'],
  ['je', 'е'],
  ['ck', 'к'],
  ['ph', 'ф'],
  ['th', 'т'],
  ['oo', 'у'],
  ['ee', 'и'],
];

const TRANSLIT_SINGLE: Record<string, string> = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х',
  i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п',
  q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс',
  y: 'и', z: 'з',
};

export function normalizeSearchText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`’‘]/g, '')
    .replace(/[-–—_:;.,!?/\\()[\]{}+*&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractYearFromQuery(raw: string): { text: string; year: number | null } {
  const trimmed = raw.trim();
  const match = trimmed.match(/(?:^|\s)((?:19|20)\d{2})(?:\s|$)/);
  if (!match) {
    return { text: trimmed, year: null };
  }
  const yearNum = Number(match[1]);
  const currentMaxYear = new Date().getFullYear() + 5;
  if (yearNum < 1900 || yearNum > currentMaxYear) {
    return { text: trimmed, year: null };
  }
  const withoutYear = trimmed.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  // If the entire query is just a year (e.g. "2012", "1917"), keep it as the title query.
  if (withoutYear.length < 2) {
    return { text: trimmed, year: null };
  }
  return { text: withoutYear, year: yearNum };
}

export function convertKeyboardLayout(text: string, direction: 'en2ru' | 'ru2en'): string {
  const map = direction === 'en2ru' ? EN_TO_RU_MAP : RU_TO_EN_MAP;
  let out = '';
  for (const ch of text.toLowerCase()) {
    out += map[ch] ?? ch;
  }
  return out.trim();
}

export function transliterateLatinToRu(text: string): string {
  let s = text.toLowerCase().trim();
  for (const [lat, cyr] of TRANSLIT_MULTI) {
    s = s.split(lat).join(cyr);
  }
  let out = '';
  for (const ch of s) {
    out += TRANSLIT_SINGLE[ch] ?? ch;
  }
  return out.trim();
}

function hasLatin(text: string): boolean {
  return /[a-z]/i.test(text);
}

function hasCyrillic(text: string): boolean {
  return /[а-яё]/i.test(text);
}

function buildBigrams(s: string): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const bg = s.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  return map;
}

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const bgA = buildBigrams(a);
  const bgB = buildBigrams(b);
  let overlap = 0;
  for (const [bg, countA] of bgA.entries()) {
    const countB = bgB.get(bg) || 0;
    if (countB > 0) overlap += Math.min(countA, countB);
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

export function levenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  // Cap length to keep DP instant
  const s1 = a.slice(0, 64);
  const s2 = b.slice(0, 64);
  const m = s1.length;
  const n = s2.length;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = c1 === s2.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return Math.max(0, 1 - prev[n] / Math.max(m, n));
}

export function fuzzySimilarity(a: string, b: string): number {
  return Math.max(diceSimilarity(a, b), levenshteinSimilarity(a, b));
}

export function buildFallbackQueries(cleanText: string): string[] {
  const candidates: string[] = [];
  const normOrig = normalizeSearchText(cleanText);
  const seen = new Set<string>([cleanText.toLowerCase(), normOrig]);

  const push = (q: string) => {
    const trimmed = q.trim();
    const norm = normalizeSearchText(trimmed);
    if (trimmed.length >= 2 && !seen.has(trimmed.toLowerCase()) && !seen.has(norm)) {
      seen.add(trimmed.toLowerCase());
      seen.add(norm);
      candidates.push(trimmed);
    }
  };

  // 1. Normalized punctuation / ё -> е variant
  if (normOrig && normOrig !== cleanText.toLowerCase()) {
    push(normOrig);
  }

  // 2. Keyboard layout switch & Latin -> Ru transliteration
  if (hasLatin(cleanText) && !hasCyrillic(cleanText)) {
    const en2ru = convertKeyboardLayout(cleanText, 'en2ru');
    if (hasCyrillic(en2ru)) push(en2ru);
    const translit = transliterateLatinToRu(cleanText);
    if (hasCyrillic(translit)) push(translit);
  } else if (hasCyrillic(cleanText) && !hasLatin(cleanText)) {
    const ru2en = convertKeyboardLayout(cleanText, 'ru2en');
    if (hasLatin(ru2en)) push(ru2en);
  } else if (hasLatin(cleanText) && hasCyrillic(cleanText)) {
    push(convertKeyboardLayout(cleanText, 'en2ru'));
  }

  // 3. Multi-word token reduction (drop last word or pick longest words)
  const words = normOrig.split(' ').filter((w) => w.length >= 2);
  if (words.length >= 3) {
    push(words.slice(0, 2).join(' '));
  }
  if (words.length >= 2) {
    const sortedByLen = [...words].sort((a, b) => b.length - a.length);
    if (sortedByLen[0].length >= 4) {
      push(sortedByLen[0]);
    }
  }

  // 4. Single-word typo fallback: shortened prefix & collapsed double letters
  if (words.length === 1) {
    const word = words[0];
    const collapsed = word.replace(/(.)\1+/g, '$1');
    if (collapsed !== word && collapsed.length >= 3) {
      push(collapsed);
    }
    if (word.length >= 6) {
      const p1 = word.slice(0, Math.max(4, Math.ceil(word.length * 0.65)));
      push(p1);
    }
    if (word.length >= 8) {
      const p2 = word.slice(0, Math.max(4, Math.floor(word.length * 0.5)));
      push(p2);
    }
  }

  return candidates.slice(0, 6);
}

export function scoreSearchItem(
  item: CubCatalogItem,
  queryNorm: string,
  extractedYear: number | null
): number {
  const titles = [item.title, item.name, item.original_title, item.original_name]
    .filter((t): t is string => Boolean(t && t.trim()))
    .map((t) => normalizeSearchText(t));

  let textScore = 0;
  const queryTokens = queryNorm.split(' ').filter(Boolean);

  for (const t of titles) {
    if (!t) continue;
    let s = 0;
    if (t === queryNorm) {
      s = 120;
    } else if (t.startsWith(queryNorm)) {
      s = 80;
    } else if (t.includes(queryNorm)) {
      s = 55;
    } else {
      if (queryTokens.length > 0) {
        let matchedTokens = 0;
        for (const qt of queryTokens) {
          if (t.includes(qt)) matchedTokens++;
        }
        const tokenRatio = matchedTokens / queryTokens.length;
        if (tokenRatio === 1) {
          s = Math.max(s, 50);
        } else if (tokenRatio > 0) {
          s = Math.max(s, Math.round(32 * tokenRatio));
        }
      }
      const sim = fuzzySimilarity(queryNorm, t);
      s = Math.max(s, Math.round(45 * sim));
    }
    if (s > textScore) textScore = s;
  }

  let yearScore = 0;
  if (extractedYear !== null) {
    const dateStr = item.release_date || item.first_air_date || '';
    const itemYear = dateStr.length >= 4 ? Number(dateStr.slice(0, 4)) : 0;
    if (itemYear === extractedYear) {
      yearScore = 38;
    } else if (itemYear && Math.abs(itemYear - extractedYear) === 1) {
      yearScore = 14;
    }
  }

  const popularity = Number((item as any).popularity || 0);
  const voteCount = Number((item as any).vote_count || 0);
  const popScore =
    Math.min(20, Math.log10(1 + Math.max(0, popularity)) * 6.5) +
    Math.min(10, Math.log10(1 + Math.max(0, voteCount)) * 2.6);

  const posterBonus = item.poster_path ? 6 : 0;

  return textScore + yearScore + popScore + posterBonus;
}

interface TmdbSearchBatchResult {
  items: CubCatalogItem[];
  tmdbTotalPages: number;
}

async function fetchTmdbMultiBatch(
  query: string,
  siteLang: SiteLanguage,
  uiPage: number,
  signal?: AbortSignal
): Promise<TmdbSearchBatchResult> {
  const tmdbLang = getTmdbLanguage(siteLang);
  const tmdbKeyPart = IS_PROXIED_TMDB ? '' : `api_key=${CUB_TMDB_KEY}&`;
  const p1 = (Math.max(1, uiPage) - 1) * 2 + 1;
  const p2 = p1 + 1;

  const fetchOne = async (page: number): Promise<any | null> => {
    try {
      const url = `${TMDB_API_BASE}/search/multi?${tmdbKeyPart}language=${tmdbLang}&query=${encodeURIComponent(query)}&page=${page}`;
      const res = await fetch(url, { signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  const firstData = await fetchOne(p1);
  if (!firstData) {
    return { items: [], tmdbTotalPages: 0 };
  }

  const tmdbTotalPages = Math.max(0, Number(firstData.total_pages || 0));
  const pagesData = [firstData];
  if (tmdbTotalPages >= p2) {
    const secondData = await fetchOne(p2);
    if (secondData) pagesData.push(secondData);
  }

  const out: CubCatalogItem[] = [];
  for (const data of pagesData) {
    const results = Array.isArray(data?.results) ? data.results : [];
    for (const r of results) {
      if (!r || !r.id) continue;
      if (r.media_type === 'movie' || r.media_type === 'tv') {
        out.push(r as CubCatalogItem);
      }
    }
  }

  return { items: out, tmdbTotalPages };
}

function isPlayableMediaResult(r: any): boolean {
  if (!r || !r.id) return false;
  if (r.media_type && r.media_type !== 'movie' && r.media_type !== 'tv') {
    return false;
  }
  if (
    Array.isArray(r.known_for) ||
    typeof r.known_for_department === 'string' ||
    typeof r.gender === 'number'
  ) {
    return false;
  }
  if (r.profile_path && !r.poster_path && !r.backdrop_path && !r.release_date && !r.first_air_date) {
    return false;
  }
  return true;
}

async function fetchCubSearch(query: string, signal?: AbortSignal): Promise<CubCatalogItem[]> {
  try {
    const res = await fetch(
      `https://cub.red/api/catalog/search?query=${encodeURIComponent(query)}&where=catalog`,
      { signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results
      .filter((r: any) => isPlayableMediaResult(r))
      .map((r: any) => ({
        ...r,
        media_type: r.media_type || (r.first_air_date && !r.release_date ? 'tv' : 'movie'),
      }));
  } catch {
    return [];
  }
}

function mergeAndRankItems(
  tmdbItems: CubCatalogItem[],
  cubItems: CubCatalogItem[],
  queryNorm: string,
  extractedYear: number | null,
  limit: number
): CubCatalogItem[] {
  const byKey = new Map<string, CubCatalogItem>();

  for (const item of tmdbItems) {
    if (!isPlayableMediaResult(item)) continue;
    const type = item.media_type || (item.first_air_date && !item.release_date ? 'tv' : 'movie');
    const key = `${type}:${item.id}`;
    if (!byKey.has(key)) {
      byKey.set(key, { ...item, media_type: type });
    }
  }

  for (const item of cubItems) {
    if (!isPlayableMediaResult(item)) continue;
    const type = item.media_type || (item.first_air_date && !item.release_date ? 'tv' : 'movie');
    const key = `${type}:${item.id}`;
    const existing = byKey.get(key);
    if (existing) {
      // Enrich TMDB item with cub.red release_quality if missing
      if (!existing.release_quality && item.release_quality) {
        existing.release_quality = item.release_quality;
      }
    } else {
      byKey.set(key, { ...item, media_type: type });
    }
  }

  const unique = filterHiddenCatalogItems(Array.from(byKey.values()));

  unique.sort((a, b) => {
    const scoreDiff =
      scoreSearchItem(b, queryNorm, extractedYear) - scoreSearchItem(a, queryNorm, extractedYear);
    if (scoreDiff !== 0) return scoreDiff;
    return Number((b as any).popularity || 0) - Number((a as any).popularity || 0);
  });

  return unique.slice(0, limit);
}

async function runSingleQueryPage(
  query: string,
  siteLang: SiteLanguage,
  uiPage: number,
  extractedYear: number | null,
  signal?: AbortSignal
): Promise<{ items: CubCatalogItem[]; totalPages: number }> {
  const shouldFetchCub = siteLang === 'ru' && uiPage === 1;
  const [tmdbRes, cubItems] = await Promise.all([
    fetchTmdbMultiBatch(query, siteLang, uiPage, signal),
    shouldFetchCub ? fetchCubSearch(query, signal) : Promise.resolve([]),
  ]);

  const queryNorm = normalizeSearchText(query);
  const items = mergeAndRankItems(tmdbRes.items, cubItems, queryNorm, extractedYear, SEARCH_PAGE_SIZE);
  const totalPages =
    tmdbRes.tmdbTotalPages > 0
      ? Math.max(1, Math.min(MAX_UI_PAGES, Math.ceil(tmdbRes.tmdbTotalPages / 2)))
      : items.length > 0
        ? 1
        : 0;

  return { items, totalPages };
}

export async function searchCatalogPage(
  rawQuery: string,
  siteLang: SiteLanguage,
  uiPage = 1,
  options?: { effectiveQueryOverride?: string; signal?: AbortSignal }
): Promise<SmartSearchPageResult> {
  const trimmed = rawQuery.trim();
  const safePage = Math.max(1, uiPage);
  if (trimmed.length < 2) {
    return {
      items: [],
      page: safePage,
      totalPages: 0,
      correctedQuery: null,
      effectiveQuery: trimmed,
    };
  }

  // Prefer backend typo-tolerant phonetic/trigram index (/api/search)
  if (BACKEND_SEARCH_URL) {
    try {
      const params = new URLSearchParams({
        q: trimmed,
        lang: siteLang,
        page: String(safePage),
      });
      if (options?.effectiveQueryOverride) {
        params.set('effective', options.effectiveQueryOverride);
      }
      const res = await fetch(`${BACKEND_SEARCH_URL}?${params.toString()}`, {
        signal: options?.signal,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && Array.isArray(data.items)) {
          const playable = (data.items as CubCatalogItem[]).filter((it) => isPlayableMediaResult(it));
          return {
            items: filterHiddenCatalogItems(playable),
            page: Number(data.page || safePage),
            totalPages: Number(data.totalPages || 0),
            correctedQuery: typeof data.correctedQuery === 'string' ? data.correctedQuery : null,
            effectiveQuery: typeof data.effectiveQuery === 'string' ? data.effectiveQuery : trimmed,
          };
        }
      }
    } catch (err: any) {
      if (options?.signal?.aborted || err?.name === 'AbortError') {
        throw err;
      }
      // Fall through to client-side search if backend search is unavailable
    }
  }

  const { text: baseText, year: extractedYear } = extractYearFromQuery(trimmed);
  const activeQuery = (options?.effectiveQueryOverride || baseText).trim();

  // If caller already locked an effectiveQuery (e.g. navigating to page 2+ after auto-correction),
  // query it directly without re-running fallbacks.
  if (options?.effectiveQueryOverride) {
    const res = await runSingleQueryPage(activeQuery, siteLang, safePage, extractedYear, options.signal);
    return {
      items: res.items,
      page: safePage,
      totalPages: res.totalPages,
      correctedQuery:
        normalizeSearchText(activeQuery) !== normalizeSearchText(baseText) ? activeQuery : null,
      effectiveQuery: activeQuery,
    };
  }

  const primary = await runSingleQueryPage(activeQuery, siteLang, safePage, extractedYear, options?.signal);

  // If we got decent results or we are past page 1, return immediately
  if (primary.items.length >= 3 || safePage > 1) {
    return {
      items: primary.items,
      page: safePage,
      totalPages: primary.totalPages,
      correctedQuery: null,
      effectiveQuery: activeQuery,
    };
  }

  // Try smart fallbacks (keyboard layout, translit, punctuation, shortened prefix/tokens)
  const fallbacks = buildFallbackQueries(activeQuery);
  for (const fb of fallbacks) {
    if (options?.signal?.aborted) break;
    const fbRes = await runSingleQueryPage(fb, siteLang, 1, extractedYear, options?.signal);
    if (fbRes.items.length > primary.items.length) {
      // Re-rank merged results against BOTH the original query (for fuzzy match) and the fallback query
      const fbNorm = normalizeSearchText(fb);
      const origNorm = normalizeSearchText(activeQuery);
      const merged = mergeAndRankItems(
        [...primary.items, ...fbRes.items],
        [],
        fbNorm,
        extractedYear,
        SEARCH_PAGE_SIZE
      );
      merged.sort((a, b) => {
        const sA = Math.max(
          scoreSearchItem(a, fbNorm, extractedYear),
          scoreSearchItem(a, origNorm, extractedYear)
        );
        const sB = Math.max(
          scoreSearchItem(b, fbNorm, extractedYear),
          scoreSearchItem(b, origNorm, extractedYear)
        );
        return sB - sA;
      });

      return {
        items: merged,
        page: 1,
        totalPages: fbRes.totalPages,
        correctedQuery: fb,
        effectiveQuery: fb,
      };
    }
  }

  return {
    items: primary.items,
    page: safePage,
    totalPages: primary.totalPages,
    correctedQuery: null,
    effectiveQuery: activeQuery,
  };
}
