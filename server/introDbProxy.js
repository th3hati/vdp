import { getRuntimeConfig } from './adminStore.js';
import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const INTRODB_BASE = 'https://api.introdb.app/segments';
const CACHE_TTL_MS = 60 * 60 * 1000;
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

/**
 * Proxies IntroDB /segments requests to avoid browser CORS restrictions.
 */
export async function handleIntroDbRequest(req, res, parsedUrl) {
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

  if (getRuntimeConfig().disableIntroDb) {
    sendJson(req, res, 200, { intro: null, outro: null, recap: null }, 'no-store');
    return;
  }

  const imdbId = (parsedUrl.searchParams.get('imdb_id') || '').trim();
  if (!/^tt\d+$/.test(imdbId)) {
    sendJson(req, res, 400, { error: 'Invalid imdb_id' });
    return;
  }

  const isMovie = parsedUrl.searchParams.get('is_movie') === 'true';
  const upstreamParams = new URLSearchParams({ imdb_id: imdbId });

  if (isMovie) {
    upstreamParams.set('is_movie', 'true');
  } else {
    const season = parseInt(parsedUrl.searchParams.get('season') || '', 10);
    const episode = parseInt(parsedUrl.searchParams.get('episode') || '', 10);
    if (!Number.isFinite(season) || season < 1 || !Number.isFinite(episode) || episode < 1) {
      sendJson(req, res, 400, { error: 'Invalid season or episode' });
      return;
    }
    upstreamParams.set('season', String(season));
    upstreamParams.set('episode', String(episode));
  }

  const cacheKey = upstreamParams.toString();
  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(req, res, 200, cached, 'public, max-age=3600');
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const upstreamRes = await fetch(`${INTRODB_BASE}?${upstreamParams.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!upstreamRes.ok) {
      sendJson(req, res, upstreamRes.status, { error: `Upstream returned ${upstreamRes.status}` });
      return;
    }
    const text = await upstreamRes.text();
    setCached(cacheKey, text);
    sendJson(req, res, 200, text, 'public, max-age=3600');
  } catch (err) {
    sendJson(req, res, 502, { error: err?.name === 'AbortError' ? 'IntroDB timeout' : 'IntroDB fetch failed' });
  } finally {
    clearTimeout(timeout);
  }
}

export function getIntroDbCacheStats() {
  return { entries: cache.size, maxEntries: MAX_CACHE_ENTRIES };
}

export function clearIntroDbCache() {
  const cleared = cache.size;
  cache.clear();
  return { cleared };
}
