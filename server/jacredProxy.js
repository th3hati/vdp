import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const DEFAULT_JACRED_BASE = 'https://jr.maxvol.pro';
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const cache = new Map();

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

function base32ToHex(b32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of b32.toUpperCase()) {
    const val = alphabet.indexOf(ch);
    if (val < 0) return '';
    bits += val.toString(2).padStart(5, '0');
  }
  if (bits.length < 160) return '';
  let hex = '';
  for (let i = 0; i < 160; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex.toLowerCase();
}

export function parseMagnetInfo(magnet) {
  if (typeof magnet !== 'string' || !magnet.startsWith('magnet:?')) {
    return null;
  }
  const btihMatch = magnet.match(/[?&]xt=urn:btih:([a-zA-Z0-9]+)/i);
  if (!btihMatch) return null;
  const rawHash = btihMatch[1].trim();
  let infoHash = '';
  if (/^[a-fA-F0-9]{40}$/.test(rawHash)) {
    infoHash = rawHash.toLowerCase();
  } else if (/^[a-zA-Z2-7]{32}$/.test(rawHash)) {
    infoHash = base32ToHex(rawHash);
  }
  if (!/^[a-f0-9]{40}$/.test(infoHash)) return null;

  const trackers = [];
  try {
    const qs = magnet.slice(magnet.indexOf('?') + 1);
    const params = new URLSearchParams(qs);
    for (const tr of params.getAll('tr')) {
      if (tr && (tr.startsWith('http://') || tr.startsWith('https://') || tr.startsWith('udp://'))) {
        trackers.push(tr);
      }
    }
  } catch {}

  return { infoHash, trackers: trackers.slice(0, 8) };
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesQueryTitles(item, normalizedQueries) {
  if (normalizedQueries.length === 0) return true;
  const hayParts = [
    normalizeText(item?.name),
    normalizeText(item?.originalname),
    normalizeText(item?.title),
  ].filter(Boolean);
  if (hayParts.length === 0) return false;
  const fullHay = hayParts.join(' ');

  return normalizedQueries.some((q) => {
    if (hayParts.some((h) => h === q || h.includes(q))) return true;
    const words = q.split(' ').filter((w) => w.length >= 3);
    if (words.length >= 2) {
      return words.every((w) => fullHay.includes(w));
    }
    return false;
  });
}

export function matchesJacredSeason(item, isSeries, season) {
  const seasonsArr = Array.isArray(item?.seasons)
    ? item.seasons.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const rawTitle = String(item?.title || '');

  if (!isSeries) {
    if (seasonsArr.length > 0) return false;
    if (/(?:сезон|season|\bs\d{1,2}e\d{1,2}\b|\[\s*tv(?:-\d+)?\s*\])/i.test(rawTitle)) {
      return false;
    }
    return true;
  }

  // Exclude standalone movies/OVAs when looking for a TV season
  if (
    seasonsArr.length === 0 &&
    /\[\s*(?:movie|ova|oad|special)\s*\]/i.test(rawTitle) &&
    !/\[\s*tv/i.test(rawTitle)
  ) {
    return false;
  }

  if (seasonsArr.length > 0) {
    return seasonsArr.includes(season);
  }

  // Fallback title season parsing when JacRed leaves `seasons: []` (common for RuTracker)
  const rangePatterns = [
    /(?:сезон[аы]?|seasons?|s|тв|tv)[\s:._-]*0*(\d{1,2})\s*[-–—]\s*0*(\d{1,2})\b/giu,
    /\b0*(\d{1,2})\s*[-–—]\s*0*(\d{1,2})\s*(?:сезон|season)/giu,
  ];
  for (const re of rangePatterns) {
    let m;
    while ((m = re.exec(rawTitle)) !== null) {
      const start = parseInt(m[1], 10);
      const end = parseInt(m[2], 10);
      if (start > 0 && end >= start && season >= start && season <= end) {
        return true;
      }
    }
  }

  const explicitSeasons = new Set();
  const singlePatterns = [
    /\bs0*(\d{1,2})(?:e\d{1,3}|\b)/gi,
    /(?:сезон|season|тв|tv)[\s:._-]*0*(\d{1,2})\b/giu,
    /\b0*(\d{1,2})[\s._-]*(?:-?й\s*)?(?:сезон|season)\b/giu,
    /\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/gi,
    // Anime sequel numbering right before slash, e.g. "Баскетбол Куроко 3 / Kuroko no Basuke 3"
    /[\p{L}]\s+(\d{1,2})\s*(?:\/|\[|\()/gu,
  ];
  for (const re of singlePatterns) {
    let m;
    while ((m = re.exec(rawTitle)) !== null) {
      const n = parseInt(m[1], 10);
      if (n > 0 && n < 50) explicitSeasons.add(n);
    }
  }

  if (explicitSeasons.size > 0) {
    return explicitSeasons.has(season);
  }

  return season === 1;
}

const YEAR_RANGE_RE = /\b(19\d{2}|20\d{2})\s*[-–—]\s*(19\d{2}|20\d{2})\b/;
const STANDALONE_YEAR_RE = /\b(19\d{2}|20\d{2})\b/g;

export function matchesJacredYear(item, isSeries, season, year) {
  if (!(year > 1900)) return true;
  const title = String(item?.title || item?.name || '');
  const itemYear = Number(item?.relased) || 0;
  if (!isSeries) {
    return !(itemYear > 1900 && Math.abs(itemYear - year) > 2);
  }
  if (YEAR_RANGE_RE.test(title)) return true;
  const titleYears = Array.from(title.matchAll(STANDALONE_YEAR_RE), (m) => Number(m[1])).filter(
    (y) => y > 1900
  );
  if (titleYears.length === 1) {
    const ty = titleYears[0];
    if (season === 1 && Math.abs(ty - year) > 2) return false;
    if (ty < year - 2) return false;
  }
  if (itemYear > 1900) {
    if (season === 1 && Math.abs(itemYear - year) > 2) return false;
    if (itemYear < year - 2) return false;
  }
  return true;
}

function parseQueryList(parsedUrl) {
  const rawQueries = parsedUrl.searchParams.get('queries') || parsedUrl.searchParams.get('query') || '';
  const parts = rawQueries
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const unique = [];
  const seen = new Set();
  for (const p of parts) {
    const key = normalizeText(p);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(p);
  }
  // Prefer Cyrillic title first (best recall on RU/UK trackers), then Latin original title
  const cyrillic = unique.find((q) => /[а-яА-ЯёЁіІїЇєЄ]/.test(q));
  const latin = unique.find((q) => !/[а-яА-ЯёЁіІїЇєЄ]/.test(q));
  const selected = [];
  if (cyrillic) selected.push(cyrillic);
  if (latin && latin !== cyrillic) selected.push(latin);
  for (const q of unique) {
    if (selected.length >= 2) break;
    if (!selected.includes(q)) selected.push(q);
  }
  return { allQueries: unique, fetchQueries: selected.slice(0, 2) };
}

export async function handleJacredRequest(req, res, parsedUrl) {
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

  const baseUrl = (process.env.JACRED_API_URL || DEFAULT_JACRED_BASE).trim().replace(/\/+$/, '');
  if (!baseUrl || process.env.DISABLE_JACRED === '1') {
    sendJson(req, res, 200, { ok: true, results: [] }, 'no-store');
    return;
  }

  const { allQueries, fetchQueries } = parseQueryList(parsedUrl);
  if (fetchQueries.length === 0) {
    sendJson(req, res, 400, { ok: false, error: 'Missing query parameter' });
    return;
  }

  const isSeries = parsedUrl.searchParams.get('is_series') === 'true';
  const season = Math.max(1, parseInt(parsedUrl.searchParams.get('season') || '1', 10) || 1);
  const year = parseInt(parsedUrl.searchParams.get('year') || '0', 10) || 0;

  const cacheKey = `${fetchQueries.join('|').toLowerCase()}::${isSeries ? `s:${season}:${year}` : `m:${year}`}`;
  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(req, res, 200, cached, 'public, max-age=600');
    return;
  }

  const normalizedQueries = allQueries.map(normalizeText).filter((q) => q.length >= 2);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const responses = await Promise.allSettled(
      fetchQueries.map(async (q) => {
        const url = `${baseUrl}/api/v1.0/torrents?search=${encodeURIComponent(q)}`;
        const upstream = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!upstream.ok) return [];
        const json = await upstream.json();
        return Array.isArray(json) ? json : [];
      })
    );

    const seenHashes = new Set();
    const results = [];

    for (const r of responses) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
      for (const item of r.value) {
        const seeders = Number(item?.sid) || 0;
        if (seeders <= 0) continue;

        const magnetInfo = parseMagnetInfo(item?.magnet);
        if (!magnetInfo || seenHashes.has(magnetInfo.infoHash)) continue;

        if (!matchesQueryTitles(item, normalizedQueries)) continue;
        if (!matchesJacredSeason(item, isSeries, season)) continue;
        if (!matchesJacredYear(item, isSeries, season, year)) continue;
        const itemYear = Number(item?.relased) || 0;

        seenHashes.add(magnetInfo.infoHash);
        results.push({
          infoHash: magnetInfo.infoHash,
          trackers: magnetInfo.trackers,
          tracker: String(item?.tracker || 'jacred'),
          title: String(item?.title || item?.name || '').trim(),
          size: Number(item?.size) || 0,
          sizeName: String(item?.sizeName || '').trim(),
          seeders,
          quality: Number(item?.quality) || 0,
          voices: Array.isArray(item?.voices)
            ? item.voices.map((v) => String(v || '').trim()).filter(Boolean)
            : [],
          seasons: Array.isArray(item?.seasons)
            ? item.seasons.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
            : [],
          year: itemYear || undefined,
        });
      }
    }

    results.sort((a, b) => b.seeders - a.seeders);
    const payload = JSON.stringify({ ok: true, results: results.slice(0, 40) });
    setCached(cacheKey, payload);
    sendJson(req, res, 200, payload, 'public, max-age=600');
  } catch (err) {
    sendJson(req, res, 200, { ok: false, results: [], error: err?.name === 'AbortError' ? 'JacRed timeout' : 'JacRed unavailable' }, 'no-store');
  } finally {
    clearTimeout(timeout);
  }
}

export function getJacredCacheStats() {
  return { entries: cache.size, maxEntries: MAX_CACHE_ENTRIES };
}

export function clearJacredCache() {
  cache.clear();
}
