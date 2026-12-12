import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const KODIK_ENDPOINTS = ['https://kodikapi.com', 'https://kodik-api.com'];
const CACHE_TTL_MS = 20 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const cache = new Map();

const ALLOWED_KODIK_EMBED_HOSTS = [
  'kodik.info',
  'kodik.cc',
  'kodik.biz',
  'kodikplayer.com',
  'kodikdb.com',
  'aniqit.com',
  'kodik.top',
];

function sendJson(req, res, status, body, cacheControl = 'no-store') {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': cacheControl,
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.payload;
}

function setCached(key, payload) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { ts: Date.now(), payload });
}

export function isAllowedKodikEmbedHost(hostname) {
  const lower = String(hostname || '').trim().toLowerCase();
  if (!lower) return false;
  return ALLOWED_KODIK_EMBED_HOSTS.some((domain) => lower === domain || lower.endsWith(`.${domain}`));
}

export function sanitizeKodikEmbedUrl(rawLink, options = {}) {
  if (typeof rawLink !== 'string' || !rawLink.trim()) return null;
  const trimmed = rawLink.trim();
  const withProto = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !isAllowedKodikEmbedHost(parsed.hostname)) {
    return null;
  }

  if (options.isSeries) {
    if (typeof options.season === 'number' && options.season > 0) {
      parsed.searchParams.set('season', String(options.season));
    }
    if (typeof options.episode === 'number' && options.episode > 0) {
      parsed.searchParams.set('episode', String(options.episode));
    }
  }
  if (typeof options.translationId === 'number' && options.translationId > 0) {
    parsed.searchParams.set('only_translations', String(options.translationId));
  }

  return parsed.toString();
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchKodikApi(params, signal) {
  const customBase = (process.env.KODIK_API_URL || '').trim().replace(/\/+$/, '');
  const bases = customBase ? [customBase] : KODIK_ENDPOINTS;

  for (const base of bases) {
    try {
      const res = await fetch(`${base}/search?${params.toString()}`, {
        signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data?.results)) {
        return data.results;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  return [];
}

function hasEpisodeInSeasonObj(seasonObj, episode) {
  if (!seasonObj || typeof seasonObj !== 'object') return false;
  const eps = seasonObj.episodes;
  if (!eps || typeof eps !== 'object') {
    // When episodes map is omitted, accept the season object
    return true;
  }
  if (Array.isArray(eps)) {
    return eps.length >= episode;
  }
  return Object.prototype.hasOwnProperty.call(eps, String(episode));
}

function isMovieType(typeStr) {
  const t = String(typeStr || '').toLowerCase();
  return t.includes('movie') || t === 'anime' || t === 'russian-cartoon' || t === 'foreign-cartoon';
}

function isSeriesType(typeStr) {
  const t = String(typeStr || '').toLowerCase();
  return t.includes('serial') || t.includes('series');
}

function matchesKodikTitle(item, normQueries) {
  if (normQueries.length === 0) return false;
  const fields = [
    normalizeText(item?.title || ''),
    normalizeText(item?.title_orig || ''),
    normalizeText(item?.other_title || ''),
  ].filter(Boolean);
  if (fields.length === 0) return false;
  const combined = fields.join(' ');
  return normQueries.some((q) => {
    if (q.length < 3) {
      return fields.some(
        (f) => f === q || f.startsWith(`${q} `) || f.endsWith(` ${q}`) || f.includes(` ${q} `)
      );
    }
    if (fields.some((f) => f === q || f.includes(q))) return true;
    const words = q.split(' ').filter((w) => w.length >= 3);
    return words.length >= 2 && words.every((w) => combined.includes(w));
  });
}

function pickAnimeSplitSeasonGroup(items, searchTitles, targetSeason, seasonYear) {
  const seriesItems = items.filter((it) => isSeriesType(it?.type) || (it?.seasons && typeof it.seasons === 'object'));
  if (seriesItems.length === 0) return [];

  const normQueries = searchTitles.map(normalizeText).filter((q) => q.length >= 2);
  const titleFiltered =
    normQueries.length > 0
      ? seriesItems.filter((it) => {
          const hay = normalizeText(
            `${it?.title || ''} ${it?.title_orig || ''} ${it?.other_title || ''}`
          );
          return normQueries.some((q) => hay.includes(q));
        })
      : seriesItems;

  const pool = titleFiltered.length > 0 ? titleFiltered : seriesItems;

  // Group by distinct franchise installment (shikimori_id / kinopoisk_id / worldart_link / title_orig)
  const groupsMap = new Map();
  for (const item of pool) {
    const groupId = String(
      item?.shikimori_id ||
        item?.mdl_id ||
        item?.kinopoisk_id ||
        normalizeText(item?.title_orig || item?.title || item?.id)
    );
    if (!groupsMap.has(groupId)) {
      groupsMap.set(groupId, {
        groupId,
        year: Number(item?.year) || 9999,
        title: String(item?.title || ''),
        titleOrig: String(item?.title_orig || ''),
        items: [],
      });
    }
    const g = groupsMap.get(groupId);
    if (Number(item?.year) > 0 && Number(item.year) < g.year) {
      g.year = Number(item.year);
    }
    g.items.push(item);
  }

  const groups = Array.from(groupsMap.values()).sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return a.groupId.localeCompare(b.groupId);
  });

  if (groups.length === 0) return [];

  // 1. Explicit season number marker in title (e.g. "Баскетбол Куроко 3", "3rd Season", "[ТВ-3]")
  const seasonRe = new RegExp(
    `(?:\\b0*${targetSeason}(?:st|nd|rd|th)\\s+season\\b|(?:тв|tv|сезон|season)[\\s._:-]*0*${targetSeason}\\b|[\\p{L}]\\s+${targetSeason}(?:\\s|$|\\[|\\())`,
    'iu'
  );
  const byTitleSeason = groups.filter((g) => seasonRe.test(`${g.title} ${g.titleOrig}`));
  if (byTitleSeason.length === 1) {
    return byTitleSeason[0].items;
  }

  // 2. Match by known season air year from Kitsu/TMDB
  if (seasonYear > 1900) {
    const byYear = (byTitleSeason.length > 0 ? byTitleSeason : groups).filter(
      (g) => g.year === seasonYear
    );
    if (byYear.length > 0) {
      return byYear[0].items;
    }
  }

  if (byTitleSeason.length > 0) {
    return byTitleSeason[0].items;
  }

  // 3. Chronological season index fallback
  const idx = Math.min(targetSeason - 1, groups.length - 1);
  return idx >= 0 ? groups[idx].items : [];
}

export function selectKodikResultsForTarget(
  rawItems,
  { isSeries, season, episode, searchTitles = [], seasonYear = 0, requireTitleMatch = false }
) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  let candidateItems = rawItems;
  if (requireTitleMatch) {
    const normQueries = searchTitles.map(normalizeText).filter((q) => q.length >= 2);
    candidateItems = rawItems.filter((item) => matchesKodikTitle(item, normQueries));
    if (candidateItems.length === 0) return [];
  }

  const matchedEntries = [];

  if (!isSeries) {
    for (const item of candidateItems) {
      if (isSeriesType(item?.type) && !isMovieType(item?.type)) continue;
      matchedEntries.push({ item, kodikSeason: undefined, kodikEpisode: undefined });
    }
  } else {
    // First check items that directly carry `seasons[String(season)]`
    for (const item of candidateItems) {
      const seasonObj = item?.seasons?.[String(season)];
      if (seasonObj && hasEpisodeInSeasonObj(seasonObj, episode)) {
        matchedEntries.push({ item, kodikSeason: season, kodikEpisode: episode });
      }
    }

    // Split-season fallback (e.g. anime seasons stored as separate Shikimori entries with `seasons["1"]`)
    if (matchedEntries.length === 0 && season >= 1) {
      const splitPool =
        season === 1
          ? candidateItems
          : pickAnimeSplitSeasonGroup(candidateItems, searchTitles, season, seasonYear);
      for (const item of splitPool) {
        const s1 = item?.seasons?.['1'];
        if (s1 && hasEpisodeInSeasonObj(s1, episode)) {
          matchedEntries.push({ item, kodikSeason: 1, kodikEpisode: episode });
        } else if (!item?.seasons && (Number(item?.last_episode) || 9999) >= episode) {
          matchedEntries.push({ item, kodikSeason: 1, kodikEpisode: episode });
        }
      }
    }
  }

  const seenTranslations = new Set();
  const output = [];

  for (const { item, kodikSeason, kodikEpisode } of matchedEntries) {
    const tr = item?.translation;
    const translationId = Number(tr?.id) || 0;
    const translationTitle = String(tr?.title || '').trim();
    const rawType = String(tr?.type || 'voice').toLowerCase();
    const translationType = rawType === 'subtitles' ? 'subtitles' : 'voice';

    if (!translationId || !translationTitle) continue;
    const dedupeKey = `${translationType}:${translationId}`;
    if (seenTranslations.has(dedupeKey)) continue;

    const seasonLink =
      isSeries && kodikSeason && item?.seasons?.[String(kodikSeason)]?.link
        ? item.seasons[String(kodikSeason)].link
        : item?.link;

    const embedUrl = sanitizeKodikEmbedUrl(seasonLink || item?.link, {
      isSeries,
      season: kodikSeason,
      episode: kodikEpisode,
      translationId,
    });
    if (!embedUrl) continue;

    seenTranslations.add(dedupeKey);
    output.push({
      id: String(item?.id || `${translationId}`),
      translationId,
      translationTitle,
      translationType,
      embedUrl,
      kodikSeason,
      kodikEpisode,
      quality: String(item?.quality || '').trim() || undefined,
      year: Number(item?.year) || undefined,
    });
  }

  // Sort voiceovers before subtitles
  output.sort((a, b) => {
    if (a.translationType !== b.translationType) {
      return a.translationType === 'voice' ? -1 : 1;
    }
    return a.translationTitle.localeCompare(b.translationTitle, 'ru');
  });

  return output;
}

export async function handleKodikRequest(req, res, parsedUrl) {
  if (rejectDisallowedOrigin(req, res)) {
    return;
  }

  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const token = (process.env.KODIK_API_TOKEN || '').trim();
  if (!token) {
    sendJson(req, res, 200, { ok: true, configured: false, results: [] }, 'no-store');
    return;
  }

  const imdbId = (parsedUrl.searchParams.get('imdb_id') || '').trim();
  const rawTitles = (parsedUrl.searchParams.get('titles') || '')
    .split('|')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 4);

  if (!/^tt\d+$/.test(imdbId) && rawTitles.length === 0) {
    sendJson(req, res, 400, { ok: false, error: 'Provide imdb_id or titles' });
    return;
  }

  const isSeries = parsedUrl.searchParams.get('is_series') === 'true';
  const isAnime = parsedUrl.searchParams.get('is_anime') === 'true';
  const season = Math.max(1, parseInt(parsedUrl.searchParams.get('season') || '1', 10) || 1);
  const episode = Math.max(1, parseInt(parsedUrl.searchParams.get('episode') || '1', 10) || 1);
  const seasonYear = parseInt(parsedUrl.searchParams.get('season_year') || '0', 10) || 0;

  const cacheKey = `${imdbId}|${rawTitles.join('|').toLowerCase()}|${isSeries ? `${season}:${episode}:${seasonYear}` : 'movie'}|${isAnime ? 1 : 0}`;
  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(req, res, 200, cached, 'public, max-age=900');
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    let rawResults = [];
    if (/^tt\d+$/.test(imdbId)) {
      const imdbParams = new URLSearchParams({
        token,
        imdb_id: imdbId,
        with_episodes: 'true',
        limit: '100',
      });
      rawResults = await fetchKodikApi(imdbParams, controller.signal);
    }

    let selected = selectKodikResultsForTarget(rawResults, {
      isSeries,
      season,
      episode,
      searchTitles: rawTitles,
      seasonYear,
    });

    // Fallback to title search when IMDb only covers Season 1 of a multi-season anime or returns nothing
    if (selected.length === 0 && rawTitles.length > 0) {
      const primaryTitle = rawTitles[0];
      const titleParams = new URLSearchParams({
        token,
        title: primaryTitle,
        with_episodes: 'true',
        limit: '100',
      });
      if (isAnime) {
        titleParams.set('types', isSeries ? 'anime-serial' : 'anime,anime-serial');
      }
      const titleResults = await fetchKodikApi(titleParams, controller.signal);
      selected = selectKodikResultsForTarget(titleResults, {
        isSeries,
        season,
        episode,
        searchTitles: rawTitles,
        seasonYear,
        requireTitleMatch: true,
      });
    }

    const payload = JSON.stringify({
      ok: true,
      configured: true,
      results: selected,
    });
    setCached(cacheKey, payload);
    sendJson(req, res, 200, payload, 'public, max-age=900');
  } catch (err) {
    sendJson(
      req,
      res,
      200,
      {
        ok: false,
        configured: true,
        results: [],
        error: err?.name === 'AbortError' ? 'Kodik timeout' : 'Kodik fetch failed',
      },
      'no-store'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function getKodikCacheStats() {
  return { entries: cache.size, maxEntries: MAX_CACHE_ENTRIES };
}

export function clearKodikCache() {
  cache.clear();
}
