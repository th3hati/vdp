import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';
import { ingestTmdbProxyResponse } from './searchIndex.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TMDB_API_ORIGIN = 'https://api.themoviedb.org';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const UPSTREAM_TIMEOUT_MS = 8000;
const FALLBACK_PUBLIC_TMDB_KEY = '4ef0d7355d9ffb5151e987764708ce96';

const ALLOWED_TMDB_PATH_RE =
  /^\/api\/tmdb\/(3\/(?:movie|tv|search|discover|trending|collection|genre|configuration)(?:\/[a-zA-Z0-9._-]+)*)$/;

const cache = new Map();
let cachedEnvTmdbKey = null;

function readEnvValueFromFile(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = trimmed.match(new RegExp(`^${key}\\s*=\\s*(.+)$`));
      if (m) {
        return m[1].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {}
  return '';
}

function loadServerTmdbKey() {
  const envVal = (process.env.TMDB_API_KEY || '').trim();
  if (envVal) return envVal;
  if (cachedEnvTmdbKey !== null) return cachedEnvTmdbKey;
  const serverEnv = path.join(__dirname, '.env');
  const localEnv = path.resolve(__dirname, '..', '.env.local');
  cachedEnvTmdbKey =
    readEnvValueFromFile(serverEnv, 'TMDB_API_KEY') ||
    readEnvValueFromFile(localEnv, 'TMDB_API_KEY') ||
    FALLBACK_PUBLIC_TMDB_KEY;
  return cachedEnvTmdbKey;
}

function sendJson(req, res, status, body, cacheControl = 'no-store', extraHeaders = {}) {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': cacheControl,
    ...extraHeaders,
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
 * Proxies read-only TMDB v3 API GET requests so browsers on networks where
 * api.themoviedb.org is blocked or throttled still receive metadata, logos,
 * external_ids, seasons, and search results without exposing keys in client URLs.
 */
export async function handleTmdbProxyRequest(req, res, parsedUrl) {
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

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(req, res, 405, { error: 'Method not allowed' });
    return;
  }

  const match = parsedUrl.pathname.match(ALLOWED_TMDB_PATH_RE);
  if (!match || parsedUrl.pathname.includes('..')) {
    sendJson(req, res, 400, { error: 'Invalid TMDB path' });
    return;
  }

  const tmdbPath = match[1];
  const upstreamParams = new URLSearchParams(parsedUrl.searchParams);
  if (!upstreamParams.get('api_key')) {
    upstreamParams.set('api_key', loadServerTmdbKey());
  }

  const cacheParams = new URLSearchParams(upstreamParams);
  cacheParams.delete('api_key');
  cacheParams.sort();
  const cacheKey = `${tmdbPath}?${cacheParams.toString()}`;

  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(req, res, 200, req.method === 'HEAD' ? '' : cached, 'public, max-age=600', {
      'X-Cache-Status': 'HIT',
    });
    return;
  }

  const queryString = upstreamParams.toString();
  const targetUrl = `${TMDB_API_ORIGIN}/${tmdbPath}${queryString ? `?${queryString}` : ''}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VDP-TMDB-Proxy/1.0',
      },
    });

    const text = await upstreamRes.text();
    if (upstreamRes.ok) {
      setCached(cacheKey, text);
      ingestTmdbProxyResponse(tmdbPath, text);
      sendJson(req, res, 200, req.method === 'HEAD' ? '' : text, 'public, max-age=600', {
        'X-Cache-Status': 'MISS',
      });
      return;
    }

    sendJson(req, res, upstreamRes.status, req.method === 'HEAD' ? '' : text, 'no-store', {
      'X-Cache-Status': 'BYPASS',
    });
  } catch (err) {
    sendJson(req, res, 502, {
      error: err?.name === 'AbortError' ? 'TMDB upstream timeout' : 'TMDB upstream fetch failed',
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function getTmdbCacheStats() {
  return { entries: cache.size, maxEntries: MAX_CACHE_ENTRIES };
}

export function clearTmdbCache() {
  const cleared = cache.size;
  cache.clear();
  return { cleared };
}
