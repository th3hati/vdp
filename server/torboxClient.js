import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TORBOX_API_BASE = 'https://api.torbox.app/v1/api';

const DEFAULT_TRACKERS = [
  'http://bt.t-ru.org/ann?magnet',
  'http://bt2.t-ru.org/ann?magnet',
  'http://bt3.t-ru.org/ann?magnet',
  'http://bt4.t-ru.org/ann?magnet',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://opentracker.i2p.rocks:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://p4p.arenabg.com:1337/announce',
  'http://retracker.local/announce',
];

const VIDEO_EXT_REGEX = /\.(mp4|mkv|webm|avi|mov|m4v|ts)$/i;
const EXT_AUDIO_REGEX = /\.(mka|ac3|aac|mp3|flac|dts|ogg|opus|wav)$/i;
const EXT_SUBTITLE_REGEX = /\.(srt|vtt|ass|ssa)$/i;

let cachedEnvTorboxKey = null;

function readKeyFromEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = trimmed.match(/^(?:TORBOX_API_KEY|VITE_TORBOX_API_KEY)\s*=\s*(.+)$/);
      if (match) {
        return match[1].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {}
  return '';
}

export function loadTorboxApiKey(overrideKey = '') {
  const cleanOverride = typeof overrideKey === 'string' ? overrideKey.trim() : '';
  if (cleanOverride) return cleanOverride;

  const envVal = (process.env.TORBOX_API_KEY || process.env.VITE_TORBOX_API_KEY || '').trim();
  if (envVal) return envVal;

  if (cachedEnvTorboxKey) return cachedEnvTorboxKey;

  const candidateFiles = [
    path.join(__dirname, '.env.local'),
    path.join(__dirname, '.env'),
    path.resolve(__dirname, '../.env.local'),
    path.resolve(__dirname, '../.env'),
  ];
  for (const file of candidateFiles) {
    const val = readKeyFromEnvFile(file);
    if (val) {
      cachedEnvTorboxKey = val;
      return val;
    }
  }
  return '';
}

export function buildMagnet(infoHash, extraTrackers = []) {
  const cleanHash = infoHash.toLowerCase().trim();
  const trackers = Array.from(new Set([...DEFAULT_TRACKERS, ...extraTrackers]));
  const trQuery = trackers.map((tr) => `&tr=${encodeURIComponent(tr)}`).join('');
  return `magnet:?xt=urn:btih:${cleanHash}${trQuery}`;
}

export function createBoundedCache(maxSize = 100) {
  const map = new Map();
  return {
    get size() {
      return map.size;
    },
    has: (k) => map.has(k),
    get: (k) => map.get(k),
    set: (k, v) => {
      if (map.has(k)) map.delete(k);
      else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(k, v);
    },
    delete: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

export const debridUrlCache = createBoundedCache(100);

export function isAllowedDebridUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'torrentio.strem.fun' ||
      host === 'api.torbox.app' ||
      host === 'torbox.app' ||
      host.endsWith('.torbox.app') ||
      host === 'tb-cdn.st' ||
      host.endsWith('.tb-cdn.st') ||
      host === 'tb-cdn.io' ||
      host.endsWith('.tb-cdn.io') ||
      host === 'tb-cdn.net' ||
      host.endsWith('.tb-cdn.net')
    );
  } catch {
    return false;
  }
}

const torboxTorrentCache = createBoundedCache(150);
const torboxCheckCache = createBoundedCache(400);
const myListCache = createBoundedCache(50);
const completedTorrentByHashCache = createBoundedCache(1000);
const inflightMyList = new Map();
const inflightTorboxResolves = new Map();
const inflightRequestDl = new Map();
const MYLIST_TTL_MS = 60_000;
const COMPLETED_TORRENT_TTL_MS = 30 * 60_000;

export function resetTorboxCachesForTests() {
  torboxTorrentCache.clear();
  torboxCheckCache.clear();
  myListCache.clear();
  completedTorrentByHashCache.clear();
  debridUrlCache.clear();
}

function isExtraVideoFile(filePath) {
  // Basename only: pack folders like "Show TV + OVA" must not mark every episode as an extra
  const normalized = path.basename(String(filePath || '').replace(/\\/g, '/')).replace(/\.[^.]+$/, '');
  // director's cut / shin henshuu-ban renumber episodes, so in a mixed pack they must not win as "largest file"
  return /(?:^|[^a-zа-яё0-9])(ncop|nced|creditless|trailer|teaser|menu|sample|opening|ending|specials?|extras?|bonus|spinoff|petit|chibi|break[\s._-]*time|breaktime|kyuukei|omake|mini|shorts?|recap|preview|director'?s[\s._-]*cut|shin[\s._-]*henshuu|перерыв|чиби|бонус|экстра|спешл|спецвыпуск)(?:[^a-zа-яё0-9]|$)|(?:^|[\s._\-\[\(\/])(?:op|ed|pv|cm|sp|ova|oad)\s*\d*(?:[\s._\-\]\)\/]|$)/i.test(
    normalized
  );
}

function detectSeasonFromPath(filePath) {
  const normalized = String(filePath || '');
  const sxxExx = normalized.match(/s0*(\d{1,2})[._\s-]*e\d{1,3}/i);
  if (sxxExx) return parseInt(sxxExx[1], 10);

  const sxee = normalized.match(/(?:^|[^0-9])(\d{1,2})x\d{2,3}(?:[^0-9]|$)/i);
  if (sxee) return parseInt(sxee[1], 10);

  const namedAfter = normalized.match(
    /(?:^|[\\/\s._\-\[\(])(?:season|сезон|тв|tv)[._\s-]*0*(\d{1,2})(?:[\\/\s._\-\]\)]|$)/i
  );
  if (namedAfter) return parseInt(namedAfter[1], 10);

  const shortS = normalized.match(/(?:^|[\\/\s._\-\[\(])s0*(\d{1,2})(?:[\\/\s._\-\]\)]|$)/i);
  if (shortS) return parseInt(shortS[1], 10);

  const namedBefore = normalized.match(
    /(?:^|[\\/\s._\-\[\(])0*(\d{1,2})(?:st|nd|rd|th)?[._\s-]*(?:season|сезон)(?:[\\/\s._\-\]\)]|$)/iu
  );
  if (namedBefore) return parseInt(namedBefore[1], 10);

  return null;
}

function extractEpisodeFromBasename(filePath) {
  const base = path.basename(filePath).replace(/\.[^.]+$/, '');

  const sxxExx = base.match(/s\d{1,2}[._\s-]*e0*(\d{1,3})(?:v\d+)?(?:[^0-9]|$)/i);
  if (sxxExx) return parseInt(sxxExx[1], 10);

  const sxee = base.match(/(?:^|[^0-9])\d{1,2}x0*(\d{1,3})(?:[^0-9]|$)/i);
  if (sxee) return parseInt(sxee[1], 10);

  // Strip hashes, resolutions, codecs, years, and season markers before matching bare episode numbers
  const cleaned = base
    .replace(/\[[0-9a-f]{8}\]/gi, ' ')
    .replace(/\b(2160p|1080p|720p|480p|360p|4k|x264|x265|h\.?264|h\.?265|10bit|8bit|aac|ac3|dts|flac|5\.1|2\.0|7\.1)\b/gi, ' ')
    .replace(/[\[\(](?:19|20)\d{2}[\]\)]/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/(?:^|[\s._\-\[\(])(?:season|сезон|тв|tv|part|cour|vol\.?)[._\s-]*0*\d{1,2}(?=[\s._\-\]\)]|$)/gi, ' ')
    .replace(/(?:^|[\s._\-\[\(])s0*\d{1,2}(?=[\s._\-\]\)]|$)/gi, ' ')
    .replace(/(?:^|[\s._\-\[\(])0*\d{1,2}(?:st|nd|rd|th)?[._\s-]*(?:season|сезон)(?=[\s._\-\]\)]|$)/giu, ' ');

  const explicitEp =
    cleaned.match(/(?:^|[^a-zа-яё0-9])(?:e|ep|episode|серия)[._\s-]*0*(\d{1,3})(?:v\d+)?(?:[^0-9]|$)/iu) ||
    cleaned.match(/(\d{1,3})[._\s-]*(?:серия|сер)(?:[^a-zа-яё0-9]|$)/iu);
  if (explicitEp) return parseInt(explicitEp[1], 10);

  const dashEp = cleaned.match(/\s-\s*0*(\d{1,3})(?:v\d+)?(?:\s|\[|\(|$)/i);
  if (dashEp) return parseInt(dashEp[1], 10);

  const bracketEp = cleaned.match(/[\[\(]0*(\d{1,3})(?:v\d+)?[\]\)]/i);
  if (bracketEp) return parseInt(bracketEp[1], 10);

  const standaloneEp =
    cleaned.match(/(?:^|[\s._-])0*(\d{2,3})(?:v\d+)?(?=$|[\s._\-\[\(])/i) ||
    cleaned.match(/^0*(\d{1,3})(?:v\d+)?(?=$|[\s._\-\[\(])/i);
  if (standaloneEp) return parseInt(standaloneEp[1], 10);

  return null;
}

export function selectFileFromStats(stats, fileIdx, season, episode, { fileName = '', absoluteEpisode = 0 } = {}) {
  const videoFiles = stats.filter((f) => VIDEO_EXT_REGEX.test(f.path));
  if (videoFiles.length === 0) {
    return stats.reduce((best, cur) => (cur.length > best.length ? cur : best), stats[0]);
  }
  if (videoFiles.length === 1) {
    return videoFiles[0];
  }

  const nonExtras = videoFiles.filter((f) => !isExtraVideoFile(f.path));
  const candidateFiles = nonExtras.length > 0 ? nonExtras : videoFiles;

  const findByFileIdx = () => {
    if (typeof fileIdx !== 'number' || Number.isNaN(fileIdx)) return null;
    const byId =
      stats.find((f) => (f.zeroBasedId ? f.id === fileIdx : f.id === fileIdx + 1)) ||
      stats[fileIdx];
    return byId && VIDEO_EXT_REGEX.test(byId.path) ? byId : null;
  };

  // Torrentio's debridUrl names the exact episode file (handles absolute numbering and merged seasons).
  // Match by name: TorBox file ids don't follow torrent order, so fileIdx can point at another episode.
  if (fileName) {
    const byName = videoFiles.find((f) => path.basename(f.path) === fileName);
    if (byName) return byName;
  }

  if (season > 0 && episode > 0) {
    // 1. Explicit SxxExx / SxEE pattern in path
    const ePad = String(episode).padStart(2, '0');
    const strictPatterns = [
      new RegExp(`s0*${season}[._\\s-]*e0*${episode}(?:[^0-9]|$)`, 'i'),
      new RegExp(`(?:^|[^0-9])${season}x${ePad}(?:[^0-9]|$)`, 'i'),
    ];
    for (const pat of strictPatterns) {
      const matches = candidateFiles.filter((f) => pat.test(path.basename(f.path)));
      if (matches.length > 0) {
        return matches.reduce((best, cur) => (cur.length > best.length ? cur : best), matches[0]);
      }
    }

    // 2. Scope to the requested season (and exclude files explicitly belonging to other seasons)
    const annotated = candidateFiles.map((f) => ({
      file: f,
      detectedSeason: detectSeasonFromPath(f.path),
      detectedEpisode: extractEpisodeFromBasename(f.path),
    }));

    const exactSeasonFiles = annotated.filter((x) => x.detectedSeason === season);
    const compatibleSeasonFiles = annotated.filter(
      (x) => x.detectedSeason === null || x.detectedSeason === season
    );
    const exactEpMatches = exactSeasonFiles.filter((x) => x.detectedEpisode === episode);
    const compatEpMatches = compatibleSeasonFiles.filter((x) => x.detectedEpisode === episode);
    const pickLargest = (list) =>
      list.map((x) => x.file).reduce((best, cur) => (cur.length > best.length ? cur : best), list[0].file);

    if (exactEpMatches.length > 0 && compatEpMatches.length > 0) {
      const bestExact = pickLargest(exactEpMatches);
      const bestCompat = pickLargest(compatEpMatches);
      return bestExact.length >= bestCompat.length * 0.4 ? bestExact : bestCompat;
    }
    if (exactEpMatches.length > 0) {
      return pickLargest(exactEpMatches);
    }

    // For absolute-numbered anime packs (e.g. 01..75 or 51..75), match absoluteEpisode before falling back to relative 01
    if (season > 1 && absoluteEpisode > episode) {
      const absCompatMatches = compatibleSeasonFiles.filter((x) => x.detectedEpisode === absoluteEpisode);
      if (absCompatMatches.length > 0) {
        return pickLargest(absCompatMatches);
      }
      const absAllMatches = annotated.filter((x) => x.detectedEpisode === absoluteEpisode);
      if (absAllMatches.length > 0) {
        return pickLargest(absAllMatches);
      }
    }

    if (compatEpMatches.length > 0) {
      return pickLargest(compatEpMatches);
    }

    // Auto-offset fallback for single-season packs that use continuous episode numbers (e.g. 26..50 or 51..75)
    if (season > 1) {
      const pool = compatibleSeasonFiles.length > 0 ? compatibleSeasonFiles : annotated;
      const epNumbers = Array.from(
        new Set(
          pool
            .map((x) => x.detectedEpisode)
            .filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
        )
      );
      if (epNumbers.length >= 2) {
        const minEp = Math.min(...epNumbers);
        if (minEp >= 10) {
          const relativeTarget = minEp + (episode - 1);
          const relativeMatches = pool.filter((x) => x.detectedEpisode === relativeTarget);
          if (relativeMatches.length > 0) {
            return pickLargest(relativeMatches);
          }
        }
      }
    }

    // 3. Validate fileIdx against requested season & episode before trusting it
    const byId = findByFileIdx();
    if (byId) {
      const idSeason = detectSeasonFromPath(byId.path);
      const idEpisode = extractEpisodeFromBasename(byId.path);
      const seasonOk = idSeason === null || idSeason === season;
      const episodeOk = idEpisode === null || idEpisode === episode;
      if (seasonOk && episodeOk) {
        return byId;
      }
    }

    // No file matches the episode: fail so the client tries another release instead of playing a wrong episode
    return null;
  }

  const byId = findByFileIdx();
  if (byId) return byId;

  return candidateFiles.reduce((best, cur) => (cur.length > best.length ? cur : best), candidateFiles[0]);
}

function normalizeTorboxFiles(rawFiles = []) {
  if (!Array.isArray(rawFiles)) return [];
  return rawFiles.map((f, idx) => {
    const rawPath = String(f?.name || f?.short_name || `file_${idx}`);
    return {
      id: typeof f?.id === 'number' ? f.id : idx,
      index: idx,
      path: rawPath,
      shortName: String(f?.short_name || path.basename(rawPath)),
      length: Number(f?.size) || 0,
      zeroBasedId: true,
    };
  });
}

async function torboxApiFetch(endpoint, apiKey, options = {}) {
  const { method = 'GET', body, timeoutMs = 10000 } = options;
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    ...(options.headers || {}),
  };
  const res = await fetch(`${TORBOX_API_BASE}${endpoint}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  return { res, payload };
}

export async function torboxGetMyList(apiKey, torrentId) {
  const cacheKey = `${apiKey}:${torrentId || 'all'}`;
  if (!torrentId) {
    const cached = myListCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  if (inflightMyList.has(cacheKey)) {
    return inflightMyList.get(cacheKey);
  }

  const promise = (async () => {
    try {
      const qs = torrentId ? `?id=${encodeURIComponent(torrentId)}&bypass_cache=true` : '';
      const { res, payload } = await torboxApiFetch(`/torrents/mylist${qs}`, apiKey, { timeoutMs: 10000 });
      if (!res.ok) {
        if (res.status === 404 || /no torrents found/i.test(String(payload?.detail || ''))) {
          if (!torrentId) {
            myListCache.set(cacheKey, { data: [], expiresAt: Date.now() + MYLIST_TTL_MS });
          }
          return [];
        }
        throw new Error(payload?.detail || `TorBox mylist HTTP ${res.status}`);
      }
      const data = payload?.data;
      const result = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
      const now = Date.now();
      for (const t of result) {
        const h = String(t?.hash || '').toLowerCase().trim();
        if (h && t?.download_present && Array.isArray(t?.files) && t.files.length > 0) {
          completedTorrentByHashCache.set(h, {
            torrent: t,
            expiresAt: now + COMPLETED_TORRENT_TTL_MS,
          });
        }
      }
      if (!torrentId) {
        myListCache.set(cacheKey, { data: result, expiresAt: now + MYLIST_TTL_MS });
      }
      return result;
    } finally {
      inflightMyList.delete(cacheKey);
    }
  })();

  inflightMyList.set(cacheKey, promise);
  return promise;
}

export async function torboxCheckCached(hashes, apiKey) {
  const cleanHashes = Array.from(
    new Set(
      (hashes || [])
        .map((h) => String(h || '').trim().toLowerCase())
        .filter((h) => /^[a-f0-9]{40}$/.test(h))
    )
  );
  const result = {};
  const missing = [];
  const now = Date.now();

  for (const h of cleanHashes) {
    const cached = torboxCheckCache.get(h);
    if (cached && cached.expiresAt > now) {
      result[h] = cached.value;
    } else {
      missing.push(h);
    }
  }

  if (missing.length === 0 || !apiKey) {
    return result;
  }

  // Check already-warm myListCache and completedTorrentByHashCache synchronously without blocking on /torrents/mylist
  const myListByHash = new Map();
  const warmMyList = myListCache.get(`${apiKey}:all`);
  if (warmMyList && warmMyList.expiresAt > now) {
    for (const t of warmMyList.data) {
      const h = String(t?.hash || '').toLowerCase().trim();
      if (h && t?.download_present) {
        myListByHash.set(h, t);
      }
    }
  }
  for (const h of missing) {
    if (myListByHash.has(h)) continue;
    const completed = completedTorrentByHashCache.get(h);
    if (completed && completed.expiresAt > now && completed.torrent?.download_present) {
      myListByHash.set(h, completed.torrent);
    }
  }

  const chunks = [];
  for (let i = 0; i < missing.length; i += 40) {
    chunks.push(missing.slice(i, i + 40));
  }

  for (const chunk of chunks) {
    const uncachedChunk = chunk.filter((h) => !myListByHash.has(h));
    for (const h of chunk) {
      const myT = myListByHash.get(h);
      if (myT) {
        const val = { cached: true, inMyList: true, torrentId: myT.id };
        torboxCheckCache.set(h, { value: val, expiresAt: now + 3 * 60 * 1000 });
        result[h] = val;
      }
    }
    if (uncachedChunk.length === 0) continue;

    try {
      const hashParam = uncachedChunk.join(',');
      const { res, payload } = await torboxApiFetch(
        `/torrents/checkcached?hash=${encodeURIComponent(hashParam)}&format=list&list_files=false`,
        apiKey,
        { timeoutMs: 6000 }
      );
      const cachedSet = new Set();
      if (res.ok && payload?.success !== false) {
        const data = payload?.data;
        if (Array.isArray(data)) {
          for (const entry of data) {
            const h = String(entry?.hash || '').toLowerCase().trim();
            if (h && entry?.cached !== false) cachedSet.add(h);
          }
        } else if (data && typeof data === 'object') {
          for (const [k, v] of Object.entries(data)) {
            if (v) cachedSet.add(k.toLowerCase().trim());
          }
        }
      }
      for (const h of uncachedChunk) {
        const val = { cached: cachedSet.has(h), inMyList: false };
        torboxCheckCache.set(h, { value: val, expiresAt: now + 3 * 60 * 1000 });
        result[h] = val;
      }
    } catch {
      for (const h of uncachedChunk) {
        result[h] = { cached: false, inMyList: false };
      }
    }
  }

  return result;
}

export async function torboxAddMagnet(magnet, apiKey) {
  const form = new FormData();
  form.set('magnet', magnet);
  form.set('seed', '1');
  form.set('allow_zip', 'false');

  const { res, payload } = await torboxApiFetch('/torrents/createtorrent', apiKey, {
    method: 'POST',
    body: form,
    timeoutMs: 12000,
  });

  if (!res.ok || payload?.success === false) {
    const errText = String(payload?.detail || payload?.error || `TorBox createtorrent HTTP ${res.status}`);
    if (/already|exist|duplicate/i.test(errText)) {
      myListCache.delete(`${apiKey}:all`);
      return { torrentId: payload?.data?.torrent_id || null, alreadyExists: true };
    }
    throw new Error(errText);
  }

  myListCache.delete(`${apiKey}:all`);
  return {
    torrentId: payload?.data?.torrent_id || null,
    alreadyExists: false,
  };
}

export async function torboxRequestDownloadUrl(torrentId, fileId, apiKey) {
  const cacheKey = `tb:${torrentId}:${fileId}`;
  const cached = debridUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const inflightKey = `${cacheKey}:${String(apiKey || '').slice(0, 8)}`;
  if (inflightRequestDl.has(inflightKey)) {
    return inflightRequestDl.get(inflightKey);
  }

  const promise = (async () => {
    try {
      const qs = new URLSearchParams({
        token: apiKey,
        torrent_id: String(torrentId),
        file_id: String(fileId),
        redirect: 'false',
      });
      const res = await fetch(`${TORBOX_API_BASE}/torrents/requestdl?${qs.toString()}`, {
        signal: AbortSignal.timeout(10000),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || payload?.success === false || typeof payload?.data !== 'string') {
        throw new Error(payload?.detail || payload?.error || `TorBox requestdl HTTP ${res.status}`);
      }

      const dlUrl = payload.data;
      if (!isAllowedDebridUrl(dlUrl)) {
        throw new Error(`Disallowed TorBox CDN host: ${dlUrl}`);
      }
      debridUrlCache.set(cacheKey, {
        url: dlUrl,
        expiresAt: Date.now() + 20 * 60 * 1000,
      });
      return dlUrl;
    } finally {
      inflightRequestDl.delete(inflightKey);
    }
  })();

  inflightRequestDl.set(inflightKey, promise);
  return promise;
}

export async function resolveTorBoxTorrent(infoHash, extraTrackers = [], apiKey, options = {}) {
  const { allowUncachedAdd = true, waitMs = 45000 } = options;
  const cleanHash = infoHash.toLowerCase().trim();
  const cached = torboxTorrentCache.get(cleanHash);
  if (cached && cached.expiresAt > Date.now() && cached.files.length > 0) {
    return cached;
  }

  const completedCached = completedTorrentByHashCache.get(cleanHash);
  if (completedCached && completedCached.expiresAt > Date.now() && completedCached.torrent?.download_present) {
    const files = normalizeTorboxFiles(completedCached.torrent.files);
    if (files.length > 0) {
      const entry = {
        torrentId: completedCached.torrent.id,
        hash: cleanHash,
        files,
        expiresAt: Date.now() + 2 * 60 * 1000,
      };
      torboxTorrentCache.set(cleanHash, entry);
      return entry;
    }
  }

  if (inflightTorboxResolves.has(cleanHash)) {
    const existing = await inflightTorboxResolves.get(cleanHash);
    return existing;
  }

  const promise = (async () => {
    try {
      const findInList = (list) =>
        list.find((t) => String(t?.hash || '').toLowerCase().trim() === cleanHash);

      let list = await torboxGetMyList(apiKey);
      let torrent = findInList(list);

      if (!allowUncachedAdd) {
        if (!torrent) {
          const cacheMap = await torboxCheckCached([cleanHash], apiKey);
          if (!cacheMap[cleanHash]?.cached) {
            return null;
          }
          const magnet = buildMagnet(cleanHash, extraTrackers);
          const created = await torboxAddMagnet(magnet, apiKey);
          const deadline = Date.now() + Math.min(waitMs, 8000);
          while (Date.now() < deadline) {
            list = await torboxGetMyList(apiKey, created.torrentId || undefined);
            torrent = findInList(list) || (created.torrentId ? list.find((t) => t.id === created.torrentId) : null);
            if (torrent && torrent.download_present && Array.isArray(torrent.files) && torrent.files.length > 0) {
              break;
            }
            await new Promise((r) => setTimeout(r, 700));
          }
        }
        if (!torrent || !torrent.download_present || !Array.isArray(torrent.files) || torrent.files.length === 0) {
          return null;
        }
      } else {
        const startWait = Date.now();
        if (!torrent) {
          const magnet = buildMagnet(cleanHash, extraTrackers);
          const created = await torboxAddMagnet(magnet, apiKey);
          const deadline = startWait + waitMs;

          while (Date.now() < deadline) {
            list = await torboxGetMyList(apiKey, created.torrentId || undefined);
            torrent = findInList(list) || (created.torrentId ? list.find((t) => t.id === created.torrentId) : null);
            if (torrent && torrent.download_present && Array.isArray(torrent.files) && torrent.files.length > 0) {
              break;
            }
            if (torrent && Date.now() - startWait > 15000 && (Number(torrent.progress) || 0) === 0 && (Number(torrent.download_speed) || 0) === 0) {
              break;
            }
            await new Promise((r) => setTimeout(r, 800));
          }
        } else if (!torrent.download_present) {
          const deadline = startWait + waitMs;
          while (Date.now() < deadline) {
            list = await torboxGetMyList(apiKey, torrent.id);
            torrent = findInList(list) || list[0];
            if (torrent && torrent.download_present && Array.isArray(torrent.files) && torrent.files.length > 0) {
              break;
            }
            if (torrent && Date.now() - startWait > 15000 && (Number(torrent.progress) || 0) === 0 && (Number(torrent.download_speed) || 0) === 0) {
              break;
            }
            await new Promise((r) => setTimeout(r, 800));
          }
        }
      }

      if (!torrent) {
        throw new Error('TorBox failed to initialize torrent');
      }
      if (!torrent.download_present) {
        const pct = Math.round((Number(torrent.progress) || 0) * 100);
        throw new Error(`TorBox torrent is downloading (${pct}%), try a cached release or wait`);
      }

      const files = normalizeTorboxFiles(torrent.files);
      if (files.length === 0) {
        throw new Error('TorBox torrent has no files');
      }

      const entry = {
        torrentId: torrent.id,
        hash: cleanHash,
        files,
        expiresAt: Date.now() + 2 * 60 * 1000,
      };
      torboxTorrentCache.set(cleanHash, entry);
      torboxCheckCache.set(cleanHash, {
        value: { cached: true, inMyList: true, torrentId: torrent.id },
        expiresAt: Date.now() + 3 * 60 * 1000,
      });
      return entry;
    } finally {
      inflightTorboxResolves.delete(cleanHash);
    }
  })();

  inflightTorboxResolves.set(cleanHash, promise);
  return promise;
}

// External dub files were all labelled 'ru', so "ENG Sound" tracks were offered (and picked) as Russian
function detectExternalAudioLang(filePath) {
  const p = String(filePath || '').toLowerCase();
  if (/(?:^|[^a-z])(eng|english)(?:[^a-z]|$)/.test(p)) return 'en';
  if (/(?:^|[^a-z])(ukr|ukrainian)(?:[^a-z]|$)|укр/.test(p)) return 'uk';
  if (/(?:^|[^a-z])(jpn|jap|japanese)(?:[^a-z]|$)/.test(p)) return 'ja';
  if (/(?:^|[^a-z])(ger|deu|german|deutsch|gerdub)(?:[^a-z]|$)|немецк/.test(p)) return 'de';
  if (/(?:^|[^a-z])(pol|polish|polski|lektor)(?:[^a-z]|$)/.test(p)) return 'pl';
  return 'ru';
}

export function findExternalAudioFilesForEpisode(stats = [], videoFile, season = 0, episode = 0) {
  if (!Array.isArray(stats) || !videoFile || !videoFile.path) return [];

  const videoFilesCount = stats.filter((f) => VIDEO_EXT_REGEX.test(f.path)).length;
  const audioFiles = stats.filter(
    (f) =>
      EXT_AUDIO_REGEX.test(f.path) &&
      (typeof f.length !== 'number' || f.length === 0 || f.length > 512 * 1024) &&
      !/(\/|\\)(bonus|comments|sample|extras)(\/|\\)/i.test(f.path)
  );
  if (audioFiles.length === 0) return [];

  const videoBase = path.basename(videoFile.path, path.extname(videoFile.path)).toLowerCase();
  const videoDir = path.dirname(videoFile.path);

  let matched = audioFiles.filter(
    (f) => path.basename(f.path, path.extname(f.path)).toLowerCase() === videoBase
  );

  if (matched.length === 0 && episode > 0 && videoFilesCount > 1) {
    const ePad = String(episode).padStart(2, '0');
    const strictEpPatterns = season > 0
      ? [
          new RegExp(`s0*${season}[._\\s-]*e0*${episode}\\b`, 'i'),
          new RegExp(`\\b${season}x${ePad}\\b`, 'i'),
        ]
      : [];
    const looseEpPatterns = [
      new RegExp(`(?:^|[^a-z0-9])e0*${episode}(?:[^0-9]|$)`, 'i'),
      new RegExp(`(?:^|[^0-9])${ePad}(?:[^0-9]|$)`),
    ];

    for (const pat of strictEpPatterns) {
      const found = audioFiles.filter((f) => pat.test(path.basename(f.path)));
      if (found.length > 0) {
        matched = found;
        break;
      }
    }
    // Parsed episode number (handles "Ep.01" and ignores season tags like "S01" that the loose patterns hit)
    if (matched.length === 0) {
      matched = audioFiles.filter((f) => {
        const fileSeason = detectSeasonFromPath(path.basename(f.path));
        return (
          extractEpisodeFromBasename(f.path) === episode &&
          (season <= 0 || fileSeason === null || fileSeason === season)
        );
      });
    }
    if (matched.length === 0) {
      for (const pat of looseEpPatterns) {
        const found = audioFiles.filter((f) => pat.test(path.basename(f.path)));
        if (found.length > 0) {
          matched = found;
          break;
        }
      }
    }
  } else if (matched.length === 0 && videoFilesCount <= 1) {
    matched = audioFiles;
  }

  return matched.map((f) => {
    const fDir = path.dirname(f.path);
    const folderName = path.basename(fDir);
    // "RUS Sound/....[Wakanim].aac.mka": the studio is in the file name, the folder only names the language
    const isGenericFolder = /^(?:rus|eng|ukr|jpn|ger|deu|pol|russian|english|german|deutsch)?[\s._-]*(?:sounds?|audio|dubs?|voices?|озвучк[аи])?$/i.test(folderName);
    const bracketStudio = (path.basename(f.path).match(/\[([^\]]+)\]/g) || [])
      .map((b) => b.slice(1, -1).trim())
      .filter((b) => b && !/raws|bdrip|bdremux|remux|webrip|web-dl|\d{3,4}p|^(?:aac|ac3|eac3|dts|flac|opus|mp3)$|^[0-9a-f]{8}$/i.test(b))
      .pop();
    const studioTitle =
      isGenericFolder && bracketStudio
        ? bracketStudio
        : folderName && folderName !== '.' && fDir !== videoDir
          ? folderName
          : path.basename(f.path, path.extname(f.path));
    return {
      audioIndex: 1000 + f.id,
      fileId: f.id,
      path: f.path,
      codec: path.extname(f.path).slice(1).toLowerCase() || 'mka',
      lang: detectExternalAudioLang(f.path),
      title: `${studioTitle} (Внешняя)`,
      studioTitle,
      isExternal: true,
    };
  });
}

function detectExternalSubtitleLang(filePath) {
  const p = String(filePath || '').toLowerCase();
  if (/(?:^|[^a-z])(rus|ru|russian)(?:[^a-z]|$)|рус/.test(p)) return 'ru';
  if (/(?:^|[^a-z])(ukr|uk|ukrainian)(?:[^a-z]|$)|укр/.test(p)) return 'uk';
  if (/(?:^|[^a-z])(pol|pl|polish|polski)(?:[^a-z]|$)/.test(p)) return 'pl';
  if (/(?:^|[^a-z])(ger|deu|de|german|deutsch)(?:[^a-z]|$)|немецк/.test(p)) return 'de';
  if (/(?:^|[^a-z])(eng|en|english)(?:[^a-z]|$)/.test(p)) return 'en';
  if (/(?:^|[^a-z])(jpn|jap|ja|japanese)(?:[^a-z]|$)/.test(p)) return 'ja';
  if (/(?:^|[^a-z])(fre|fra|fr|french)(?:[^a-z]|$)/.test(p)) return 'fr';
  if (/(?:^|[^a-z])(spa|es|spanish)(?:[^a-z]|$)/.test(p)) return 'es';
  if (/(?:^|[^a-z])(ita|it|italian)(?:[^a-z]|$)/.test(p)) return 'it';
  return '';
}

/**
 * Discovers sidecar .srt/.vtt/.ass/.ssa subtitle files inside a TorBox torrent matching the active episode/movie.
 */
export function findExternalSubtitleFilesForEpisode(
  stats = [],
  videoFile,
  season = 0,
  episode = 0,
  absoluteEpisode = 0
) {
  if (!Array.isArray(stats) || !videoFile || !videoFile.path) return [];

  const videoFilesCount = stats.filter((f) => VIDEO_EXT_REGEX.test(f.path)).length;
  const subFiles = stats.filter(
    (f) =>
      EXT_SUBTITLE_REGEX.test(f.path) &&
      (typeof f.length !== 'number' || f.length === 0 || f.length <= 5 * 1024 * 1024) &&
      !/(\/|\\)(bonus|comments|sample|extras)(\/|\\)/i.test(f.path)
  );
  if (subFiles.length === 0) return [];

  const videoBase = path.basename(videoFile.path, path.extname(videoFile.path)).toLowerCase();
  const videoDir = path.dirname(videoFile.path);

  let matched = subFiles.filter((f) => {
    const subBase = path.basename(f.path, path.extname(f.path)).toLowerCase();
    return subBase === videoBase || subBase.startsWith(`${videoBase}.`) || subBase.startsWith(`${videoBase}_`);
  });

  if (matched.length === 0 && episode > 0 && videoFilesCount > 1) {
    const candidateEpisodes =
      absoluteEpisode > 0 && absoluteEpisode !== episode ? [absoluteEpisode, episode] : [episode];

    for (const targetEp of candidateEpisodes) {
      const ePad = String(targetEp).padStart(2, '0');
      const strictPatterns =
        season > 0 && targetEp === episode
          ? [
              new RegExp(`s0*${season}[._\\s-]*e0*${targetEp}\\b`, 'i'),
              new RegExp(`\\b${season}x${ePad}\\b`, 'i'),
            ]
          : [];
      for (const pat of strictPatterns) {
        const found = subFiles.filter((f) => pat.test(path.basename(f.path)));
        if (found.length > 0) {
          matched = found;
          break;
        }
      }
      if (matched.length > 0) break;

      const parsedMatches = subFiles.filter((f) => {
        const fileSeason = detectSeasonFromPath(path.basename(f.path));
        return (
          extractEpisodeFromBasename(f.path) === targetEp &&
          (season <= 0 || targetEp === absoluteEpisode || fileSeason === null || fileSeason === season)
        );
      });
      if (parsedMatches.length > 0) {
        matched = parsedMatches;
        break;
      }
    }
  } else if (matched.length === 0 && videoFilesCount <= 1) {
    matched = subFiles;
  }

  return matched.map((f) => {
    const fDir = path.dirname(f.path);
    const folderName = path.basename(fDir);
    const baseName = path.basename(f.path, path.extname(f.path));
    const ext = path.extname(f.path).slice(1).toLowerCase() || 'srt';
    const lang = detectExternalSubtitleLang(f.path);
    const suffix = baseName.toLowerCase().startsWith(videoBase)
      ? baseName.slice(videoBase.length).replace(/^[._\s-]+/, '')
      : '';
    const rawLabel =
      suffix ||
      (folderName && folderName !== '.' && fDir !== videoDir && !/^subs?$/i.test(folderName)
        ? `${folderName} · ${baseName}`
        : baseName);
    return {
      subIndex: 1000 + f.id,
      fileId: f.id,
      path: f.path,
      codec: ext,
      lang,
      title: rawLabel.slice(0, 80),
      isExternal: true,
    };
  });
}

export async function torboxGetUserMe(apiKey) {
  const { res, payload } = await torboxApiFetch('/user/me?settings=true', apiKey, { timeoutMs: 8000 });
  if (!res.ok) {
    throw new Error(payload?.detail || `TorBox user/me HTTP ${res.status}`);
  }
  return payload?.data || null;
}

export async function torboxControlTorrent(torrentId, operation = 'delete', apiKey) {
  const { res, payload } = await torboxApiFetch('/torrents/controltorrent', apiKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      torrent_id: Number(torrentId),
      operation,
    }),
    timeoutMs: 10000,
  });
  if (!res.ok || payload?.success === false) {
    throw new Error(payload?.detail || `TorBox controltorrent HTTP ${res.status}`);
  }
  myListCache.clear();
  completedTorrentByHashCache.clear();
  return payload;
}
