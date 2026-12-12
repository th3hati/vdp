import { gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_SEARCH_CACHE_ENTRIES = 200;
const FILE_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_FILE_CACHE_ENTRIES = 80;
const UPSTREAM_TIMEOUT_MS = 6000;
const FETCH_TIMEOUT_MS = 10000;
const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

const ALLOWED_PROVIDER_DOMAINS = [
  'strem.io',
  'opensubtitles.org',
  'wyzie.ru',
  'wyzie.io',
  'subdl.com',
];

const ISO639_TO_ISO1 = {
  ru: 'ru', rus: 'ru', russian: 'ru', русский: 'ru',
  en: 'en', eng: 'en', english: 'en', английский: 'en',
  uk: 'uk', ukr: 'uk', ukrainian: 'uk', українська: 'uk',
  pl: 'pl', pol: 'pl', polish: 'pl', polski: 'pl',
  de: 'de', deu: 'de', ger: 'de', german: 'de',
  fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr',
  es: 'es', spa: 'es', spanish: 'es',
  it: 'it', ita: 'it', italian: 'it',
  pt: 'pt', por: 'pt', portuguese: 'pt', pob: 'pt', 'pt-br': 'pt',
  ja: 'ja', jpn: 'ja', japanese: 'ja',
  ko: 'ko', kor: 'ko', korean: 'ko',
  zh: 'zh', zho: 'zh', chi: 'zh', chinese: 'zh', zht: 'zh', zhs: 'zh',
  tr: 'tr', tur: 'tr', turkish: 'tr',
  ar: 'ar', ara: 'ar', arabic: 'ar',
  nl: 'nl', nld: 'nl', dut: 'nl', dutch: 'nl',
  cs: 'cs', ces: 'cs', cze: 'cs', czech: 'cs',
  sv: 'sv', swe: 'sv', swedish: 'sv',
  fi: 'fi', fin: 'fi', finnish: 'fi',
  no: 'no', nor: 'no', nob: 'no', norwegian: 'no',
  da: 'da', dan: 'da', danish: 'da',
  hu: 'hu', hun: 'hu', hungarian: 'hu',
  ro: 'ro', ron: 'ro', rum: 'ro', romanian: 'ro',
  bg: 'bg', bul: 'bg', bulgarian: 'bg',
  el: 'el', ell: 'el', gre: 'el', greek: 'el',
  he: 'he', heb: 'he', hebrew: 'he',
  vi: 'vi', vie: 'vi', vietnamese: 'vi',
  th: 'th', tha: 'th', thai: 'th',
  id: 'id', ind: 'id', indonesian: 'id',
};

const LANG_LABELS = {
  ru: 'Русский',
  en: 'English',
  uk: 'Українська',
  pl: 'Polski',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  pt: 'Português',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
  tr: 'Türkçe',
  ar: 'العربية',
  nl: 'Nederlands',
  cs: 'Čeština',
  sv: 'Svenska',
  fi: 'Suomi',
  no: 'Norsk',
  da: 'Dansk',
  hu: 'Magyar',
  ro: 'Română',
  bg: 'Български',
  el: 'Ελληνικά',
  he: 'עברית',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  id: 'Bahasa Indonesia',
};

const VOICEOVER_TAG_PATTERNS = [
  { tag: 'LostFilm', re: /\blost[\s._-]*film\b/i },
  { tag: 'Кубик в кубе', re: /\b(?:kubik|кубик(?:\s*в\s*кубе)?)\b/i },
  { tag: 'HDRezka', re: /\b(?:hdrezka|rezka)\b/i },
  { tag: 'RHS', re: /\b(?:rhs|red\s*head\s*sound)\b/i },
  { tag: 'AlexFilm', re: /\balex[\s._-]*film\b/i },
  { tag: 'NewStudio', re: /\bnew[\s._-]*studio\b/i },
  { tag: 'Amedia', re: /\bamedia(?:teka)?\b/i },
  { tag: 'AniDUB', re: /\banidub\b/i },
  { tag: 'AniLibria', re: /\banilibria\b/i },
  { tag: 'Fansub', re: /\bfansub\b/i },
  { tag: 'Netflix', re: /\b(?:netflix|nf)\b/i },
  { tag: 'AppleTV', re: /\b(?:apple[\s._-]*tv\+?|atvp)\b/i },
  { tag: 'AMZN', re: /\b(?:amzn|amazon|prime)\b/i },
  { tag: 'Disney+', re: /\b(?:dsnp|disney\+?)\b/i },
  { tag: 'WEB-DL', re: /\bweb[\s._-]*dl\b/i },
  { tag: 'WEBRip', re: /\bweb[\s._-]*rip\b/i },
  { tag: 'BluRay', re: /\b(?:blu[\s._-]*ray|bd[\s._-]*rip|remux)\b/i },
];

const searchCache = new Map();
const fileCache = new Map();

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

function sendText(req, res, status, text, cacheControl = 'public, max-age=3600') {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=UTF-8',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': cacheControl,
  });
  res.end(text);
}

function getCacheEntry(cache, key, ttlMs) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttlMs) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function setCacheEntry(cache, maxEntries, key, value) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { ts: Date.now(), value });
}

function isPrivateOrLiteralIp(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true; // IPv6 literal
  return false;
}

/**
 * Validates that an upstream subtitle URL belongs strictly to an allowed provider host over HTTPS.
 */
export function isAllowedSubtitleUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (isPrivateOrLiteralIp(host)) return false;
  return ALLOWED_PROVIDER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * Normalizes OpenSubtitles/Wyzie language tags into ISO-639-1 codes + display labels.
 */
export function normalizeLanguageCode(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return { lang: 'und', langLabel: 'Unknown' };
  const exact = ISO639_TO_ISO1[clean];
  if (exact) {
    return { lang: exact, langLabel: LANG_LABELS[exact] || exact.toUpperCase() };
  }
  const base = clean.split(/[-_\s]/)[0];
  const mapped = ISO639_TO_ISO1[base] || (/^[a-z]{2}$/.test(base) ? base : 'und');
  return {
    lang: mapped,
    langLabel: LANG_LABELS[mapped] || (mapped !== 'und' ? mapped.toUpperCase() : String(raw || 'Unknown')),
  };
}

function detectFormat(url, fileName) {
  const combined = `${fileName || ''} ${url || ''}`.toLowerCase();
  if (/\.vtt(?:\b|$|\?)/.test(combined)) return 'vtt';
  if (/\.ass(?:\b|$|\?)|\.ssa(?:\b|$|\?)/.test(combined)) return 'ass';
  return 'srt';
}

function extractReleaseMetadata(fileName, extraText = '') {
  const text = `${fileName || ''} ${extraText || ''}`.trim();
  const isHearingImpaired = /\b(?:sdh|hi)\b|hearing[\s._-]*impaired|глухих/i.test(text);
  const foundTags = [];
  for (const { tag, re } of VOICEOVER_TAG_PATTERNS) {
    if (re.test(text)) {
      foundTags.push(tag);
    }
  }
  if (/\bforced\b|форсир|надписи/i.test(text)) {
    foundTags.push('Forced');
  }
  const voiceoverTag = foundTags[0] || '';
  const releaseLabel =
    foundTags.length > 0
      ? foundTags.join(' · ')
      : String(fileName || extraText || '').replace(/\.(?:srt|vtt|ass|ssa|gz)$/i, '').slice(0, 64);

  return { voiceoverTag, releaseLabel, isHearingImpaired };
}

/**
 * Normalizes OpenSubtitles v3 Stremio addon response into ExternalSubtitleItem[].
 */
export function normalizeOpenSubtitlesItems(payload) {
  const list = Array.isArray(payload?.subtitles) ? payload.subtitles : [];
  const items = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const downloadUrl = typeof raw?.url === 'string' ? raw.url.trim() : '';
    if (!downloadUrl || !isAllowedSubtitleUrl(downloadUrl)) continue;
    const { lang, langLabel } = normalizeLanguageCode(raw.lang || raw.SubLanguageID || raw.ISO639);
    const fileName = String(
      raw.subtitleFileName ||
        raw.SubFileName ||
        raw.movieReleaseName ||
        raw.MovieReleaseName ||
        raw.name ||
        raw.title ||
        `OpenSubtitles #${i + 1}`
    ).trim();
    const extraMeta = [
      raw.movieReleaseName || raw.MovieReleaseName || '',
      raw.releaseGroup || '',
      raw.releaseFormat || '',
      raw.SubTranslator || '',
    ]
      .filter(Boolean)
      .join(' ');
    const { voiceoverTag, releaseLabel, isHearingImpaired } = extractReleaseMetadata(
      fileName,
      extraMeta
    );
    items.push({
      id: `os:${raw.id || `${lang}:${i}`}`,
      provider: 'opensubtitles',
      lang,
      langLabel,
      fileName,
      releaseLabel: releaseLabel || langLabel,
      voiceoverTag,
      isHearingImpaired: Boolean(raw.SubHearingImpaired === '1' || isHearingImpaired),
      isAutoTranslated: false,
      format: detectFormat(downloadUrl, fileName),
      downloadUrl,
    });
  }
  return items;
}

/**
 * Normalizes SubDL API response into ExternalSubtitleItem[].
 */
export function normalizeSubDlItems(payload) {
  const list = Array.isArray(payload?.subtitles) ? payload.subtitles : [];
  const items = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const rawUrl = typeof raw?.url === 'string' ? raw.url.trim() : '';
    if (!rawUrl) continue;
    const downloadUrl = rawUrl.startsWith('http')
      ? rawUrl
      : `https://dl.subdl.com${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    if (!isAllowedSubtitleUrl(downloadUrl)) continue;
    const { lang, langLabel } = normalizeLanguageCode(raw.lang || raw.language);
    const fileName = String(raw.release_name || raw.name || `SubDL #${i + 1}`).trim();
    const { voiceoverTag, releaseLabel, isHearingImpaired } = extractReleaseMetadata(
      fileName,
      raw.author || ''
    );
    items.push({
      id: `subdl:${raw.sd_id || raw.url || `${lang}:${i}`}`,
      provider: 'subdl',
      lang,
      langLabel,
      fileName,
      releaseLabel: releaseLabel || langLabel,
      voiceoverTag,
      isHearingImpaired: Boolean(raw.hi || isHearingImpaired),
      isAutoTranslated: false,
      format: detectFormat(downloadUrl, fileName),
      downloadUrl,
    });
  }
  return items;
}

/**
 * Normalizes Wyzie Subs API response into ExternalSubtitleItem[].
 */
export function normalizeWyzieItems(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.subtitles)
      ? payload.subtitles
      : [];
  const items = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const downloadUrl = typeof raw?.url === 'string' ? raw.url.trim() : '';
    if (!downloadUrl || !isAllowedSubtitleUrl(downloadUrl)) continue;
    const { lang, langLabel } = normalizeLanguageCode(raw.language || raw.lang || raw.display);
    const fileName = String(
      raw.fileName || raw.release || raw.media || raw.display || `Wyzie #${i + 1}`
    ).trim();
    const { voiceoverTag, releaseLabel, isHearingImpaired } = extractReleaseMetadata(
      fileName,
      `${raw.release || ''} ${raw.source || ''}`
    );
    const isAutoTranslated =
      /\/translate(?:\?|$)/i.test(downloadUrl) || Boolean(raw.isAutoTranslated);
    items.push({
      id: `wyzie:${raw.id || `${lang}:${i}`}`,
      provider: 'wyzie',
      lang,
      langLabel,
      fileName,
      releaseLabel: releaseLabel || langLabel,
      voiceoverTag,
      isHearingImpaired: Boolean(raw.isHearingImpaired || isHearingImpaired),
      isAutoTranslated,
      format: detectFormat(downloadUrl, raw.format ? `.${raw.format}` : fileName),
      downloadUrl,
    });
  }
  return items;
}

/**
 * Extracts the best .srt/.vtt/.ass/.ssa file from a PKZIP archive buffer (e.g. SubDL downloads) without external deps.
 */
export function extractSubtitleFromZip(rawBuf) {
  const buf = Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(rawBuf);
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b) return null;

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  const candidates = [];

  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!/\.(srt|vtt|ass|ssa)$/i.test(name)) continue;
    if (uncompSize > MAX_SUBTITLE_BYTES || compSize > MAX_SUBTITLE_BYTES) continue;
    if (method !== 0 && method !== 8) continue;
    candidates.push({ name, method, compSize, uncompSize, localHeaderOffset });
  }

  if (candidates.length === 0) return null;
  // Prefer .srt/.vtt/.ass largest non-empty subtitle entry
  candidates.sort((a, b) => b.uncompSize - a.uncompSize);

  for (const cand of candidates) {
    const lh = cand.localHeaderOffset;
    if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) continue;
    const lhNameLen = buf.readUInt16LE(lh + 26);
    const lhExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + cand.compSize;
    if (dataEnd > buf.length) continue;
    const slice = buf.subarray(dataStart, dataEnd);
    try {
      return cand.method === 0 ? slice : inflateRawSync(slice);
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Decompresses ZIP/gzip/deflate if needed and decodes UTF-8 with Windows-1251 fallback for Cyrillic subtitles.
 */
export function decodeSubtitleBytes(rawBytes) {
  let buf = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const extracted = extractSubtitleFromZip(buf);
    if (extracted) {
      buf = extracted;
    }
  } else if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      buf = gunzipSync(buf);
    } catch {
      // Keep original buffer if header matched by coincidence
    }
  } else if (buf.length >= 2 && buf[0] === 0x78 && (buf[1] === 0x9c || buf[1] === 0x01 || buf[1] === 0xda)) {
    try {
      buf = inflateSync(buf);
    } catch {
      // Ignore invalid zlib header
    }
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      text = new TextDecoder('windows-1251').decode(buf);
    } catch {
      text = new TextDecoder('utf-8').decode(buf);
    }
  }
  return text.replace(/^\uFEFF/, '');
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VDP-SubtitleProxy/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function readLimitedResponseBytes(res, maxBytes) {
  const declared = parseInt(res.headers.get('content-length') || '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    const err = new Error('Subtitle file exceeds size limit');
    err.statusCode = 413;
    throw err;
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      const err = new Error('Subtitle file exceeds size limit');
      err.statusCode = 413;
      throw err;
    }
    return Buffer.from(ab);
  }

  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        const err = new Error('Subtitle file exceeds size limit');
        err.statusCode = 413;
        throw err;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function fetchSubtitleFileSafe(initialUrl) {
  let currentUrl = initialUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isAllowedSubtitleUrl(currentUrl)) {
        const err = new Error('Subtitle host not allowed');
        err.statusCode = 403;
        throw err;
      }
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          Accept: 'text/plain, text/vtt, application/x-subrip, */*',
          'User-Agent': 'VDP-SubtitleProxy/1.0',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Invalid redirect (${res.status})`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!res.ok) {
        const err = new Error(`Upstream returned ${res.status}`);
        err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 502;
        throw err;
      }

      const rawBytes = await readLimitedResponseBytes(res, MAX_SUBTITLE_BYTES);
      return decodeSubtitleBytes(rawBytes);
    }

    const err = new Error('Too many redirects');
    err.statusCode = 502;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function handleSearch(req, res, parsedUrl) {
  const imdbId = (parsedUrl.searchParams.get('imdbId') || '').trim();
  const tmdbId = (parsedUrl.searchParams.get('tmdbId') || '').trim();
  const typeParam = (parsedUrl.searchParams.get('type') || '').trim().toLowerCase();
  const isSeries = typeParam === 'series' || typeParam === 'tv';

  const validImdb = /^tt\d+$/.test(imdbId) ? imdbId : '';
  const validTmdb = /^\d+$/.test(tmdbId) ? tmdbId : '';
  if (!validImdb && !validTmdb) {
    sendJson(req, res, 400, { ok: false, error: 'Valid imdbId or tmdbId is required', items: [] });
    return;
  }

  let season = null;
  let episode = null;
  if (isSeries) {
    season = parseInt(parsedUrl.searchParams.get('season') || '', 10);
    episode = parseInt(parsedUrl.searchParams.get('episode') || '', 10);
    if (!Number.isFinite(season) || season < 1 || !Number.isFinite(episode) || episode < 1) {
      sendJson(req, res, 400, { ok: false, error: 'Valid season and episode are required for series', items: [] });
      return;
    }
  }

  const cacheKey = `${validImdb}|${validTmdb}|${isSeries ? 'series' : 'movie'}|${season || 0}|${episode || 0}`;
  const cached = getCacheEntry(searchCache, cacheKey, SEARCH_CACHE_TTL_MS);
  if (cached) {
    sendJson(req, res, 200, cached, 'public, max-age=1800');
    return;
  }

  const queries = [];
  if (validImdb) {
    const osPath = isSeries
      ? `series/${encodeURIComponent(validImdb)}:${season}:${episode}.json`
      : `movie/${encodeURIComponent(validImdb)}.json`;
    queries.push(
      fetchJsonWithTimeout(`https://opensubtitles-v3.strem.io/subtitles/${osPath}`, UPSTREAM_TIMEOUT_MS).then(
        normalizeOpenSubtitlesItems
      )
    );
  }

  const subdlKey = (process.env.SUBDL_API_KEY || '').trim();
  if (subdlKey) {
    const subdlParams = new URLSearchParams({
      api_key: subdlKey,
      type: isSeries ? 'tv' : 'movie',
      languages: 'RU,DE,UK,PL,EN',
      subs_per_page: '30',
    });
    if (validImdb) subdlParams.set('imdb_id', validImdb);
    else if (validTmdb) subdlParams.set('tmdb_id', validTmdb);
    if (isSeries) {
      subdlParams.set('season_number', String(season));
      subdlParams.set('episode_number', String(episode));
    }
    queries.push(
      fetchJsonWithTimeout(
        `https://api.subdl.com/api/v1/subtitles?${subdlParams.toString()}`,
        UPSTREAM_TIMEOUT_MS
      ).then(normalizeSubDlItems)
    );
  }

  const wyzieKey = (process.env.WYZIE_API_KEY || '').trim();
  if (wyzieKey) {
    const wyzieParams = new URLSearchParams({
      id: validImdb || validTmdb,
      key: wyzieKey,
    });
    if (isSeries) {
      wyzieParams.set('season', String(season));
      wyzieParams.set('episode', String(episode));
    }
    queries.push(
      fetchJsonWithTimeout(`https://sub.wyzie.io/search?${wyzieParams.toString()}`, UPSTREAM_TIMEOUT_MS).then(
        normalizeWyzieItems
      )
    );
  }

  const settled = await Promise.allSettled(queries);
  const seenUrls = new Set();
  const items = [];

  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      if (seenUrls.has(item.downloadUrl)) continue;
      seenUrls.add(item.downloadUrl);
      items.push(item);
    }
  }

  const payload = { ok: true, items };
  if (items.length > 0) {
    setCacheEntry(searchCache, MAX_SEARCH_CACHE_ENTRIES, cacheKey, payload);
  }
  sendJson(req, res, 200, payload, items.length > 0 ? 'public, max-age=1800' : 'no-store');
}

async function handleFetch(req, res, parsedUrl) {
  const targetUrl = (parsedUrl.searchParams.get('url') || '').trim();
  if (!isAllowedSubtitleUrl(targetUrl)) {
    sendJson(req, res, 403, { ok: false, error: 'Subtitle URL is not allowed' });
    return;
  }

  const cached = getCacheEntry(fileCache, targetUrl, FILE_CACHE_TTL_MS);
  if (typeof cached === 'string') {
    sendText(req, res, 200, cached, 'public, max-age=3600');
    return;
  }

  try {
    const text = await fetchSubtitleFileSafe(targetUrl);
    setCacheEntry(fileCache, MAX_FILE_CACHE_ENTRIES, targetUrl, text);
    sendText(req, res, 200, text, 'public, max-age=3600');
  } catch (err) {
    const status = err?.statusCode || (err?.name === 'AbortError' ? 504 : 502);
    sendJson(req, res, status, { ok: false, error: err?.message || 'Subtitle fetch failed' });
  }
}

/**
 * Handles /api/subtitles/search and /api/subtitles/fetch requests.
 */
export async function handleSubtitleProxyRequest(req, res, parsedUrl) {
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

  if (req.method !== 'GET') {
    sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  if (parsedUrl.pathname === '/api/subtitles/search') {
    await handleSearch(req, res, parsedUrl);
    return;
  }

  if (parsedUrl.pathname === '/api/subtitles/fetch') {
    await handleFetch(req, res, parsedUrl);
    return;
  }

  sendJson(req, res, 404, { ok: false, error: 'Not found' });
}

export function clearSubtitleProxyCacheForTests() {
  searchCache.clear();
  fileCache.clear();
}
