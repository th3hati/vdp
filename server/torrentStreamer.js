import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import {
  buildMagnet,
  createBoundedCache,
  debridUrlCache,
  findExternalAudioFilesForEpisode,
  findExternalSubtitleFilesForEpisode,
  isAllowedDebridUrl,
  loadTorboxApiKey,
  resolveTorBoxTorrent,
  selectFileFromStats,
  torboxAddMagnet,
  torboxCheckCached,
  torboxGetMyList,
  torboxRequestDownloadUrl,
} from './torboxClient.js';
import {
  ffmpegHeaderWaiters,
  findTrackByVoice,
  isGenericVoiceLabel,
  isVideoBrowserCompatible,
  matchesRequestedVoice,
  notifyFfmpegHeaderWaiters,
  parseClientCaps,
  parseFfmpegStderrHeader,
  pickAudioStreamIndex,
  probeCache,
  probeStreamInfo,
  setProbeCacheEntry,
  trackMatchesRequestedLang,
} from './mediaProbe.js';
import { applyCorsHeaders, getAllowedOrigins, getClientIp } from './httpSecurity.js';
import { verifyFirebaseIdToken } from './firebaseAdminAuth.js';
import { handleHlsRequest } from './hlsManager.js';
import { decodeSubtitleBytes } from './subtitleProxy.js';
import {
  getRuntimeConfig,
  isInfoHashBlocked,
  recordServerError,
  registerActiveStream,
  unregisterActiveStream,
  updateActiveStream,
} from './adminStore.js';

export function getProbeCacheStats() {
  return { entries: probeCache.size };
}

export function clearProbeCache() {
  const cleared = probeCache.size;
  probeCache.clear();
  return { cleared };
}

export {
  loadTorboxApiKey,
  matchesRequestedVoice,
  parseFfmpegStderrHeader,
  pickAudioStreamIndex,
  selectFileFromStats,
};

const inflightDebridResolves = new Map();
const subtitleVttCache = createBoundedCache(60);
const torrentioSourcesCache = createBoundedCache(200);
const inflightSubtitleExtractions = new Map();
const activeFfmpegStreams = new Map();
let nextStreamSlotId = 1;

async function isTrustedUncachedCaller(req, customKey) {
  if (customKey && customKey.trim()) return true;
  if (process.env.ALLOW_EXTERNAL_UNCACHED === '1') return true;

  const allowedOrigins = getAllowedOrigins();
  const origin = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
    return true;
  }

  const referer = typeof req?.headers?.referer === 'string' ? req.headers.referer.trim() : '';
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (allowedOrigins.includes('*') || allowedOrigins.includes(refOrigin)) {
        return true;
      }
    } catch {}
  }

  const authHeader = String(req?.headers?.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match) {
    try {
      await verifyFirebaseIdToken(match[1].trim());
      return true;
    } catch {}
  }

  return false;
}

function getMaxFfmpegConcurrency() {
  const parsed = parseInt(process.env.MAX_FFMPEG_CONCURRENCY || '3', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

// Without -rw_timeout a stalled CDN read blocks ffmpeg forever and the player buffers endlessly
const FFMPEG_NET_INPUT_FLAGS = [
  '-rw_timeout', '15000000',
  '-reconnect', '1',
  '-reconnect_streamed', '1',
  '-reconnect_on_network_error', '1',
  '-reconnect_on_http_error', '4xx,5xx',
  '-reconnect_delay_max', '4',
];

// Without a read cap ffmpeg pulls the source at ~7x real time, saturating the VPS's bandwidth and
// CPU allowance so segments reach the viewer slower than they play. A 35s burst fills the player buffer quickly.
const FFMPEG_PLAYBACK_READRATE_FLAGS = ['-readrate', '2.0', '-readrate_initial_burst', '35'];

const TRANSCODE_QUALITY_PROFILES = {
  144: { height: 144, crf: 28, maxrate: '200k', bufsize: '400k', audioBitrate: '64k' },
  240: { height: 240, crf: 27, maxrate: '350k', bufsize: '700k', audioBitrate: '64k' },
  360: { height: 360, crf: 26, maxrate: '600k', bufsize: '1200k', audioBitrate: '96k' },
  480: { height: 480, crf: 25, maxrate: '1100k', bufsize: '2200k', audioBitrate: '128k' },
  720: { height: 720, crf: 23, maxrate: '2500k', bufsize: '5000k', audioBitrate: '192k' },
};

export function parseTargetHeight(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const n = parseInt(str, 10);
  return Object.prototype.hasOwnProperty.call(TRANSCODE_QUALITY_PROFILES, n) ? n : null;
}

export function getTranscodeProfile(targetHeight) {
  return (targetHeight && TRANSCODE_QUALITY_PROFILES[targetHeight]) || TRANSCODE_QUALITY_PROFILES[480];
}

// 1/8 OCPU auto-transcode defaults to 480p with 2 worker threads (explicit 720p still uses 720p profile)
export function transcodeVideoArgs(targetHeight = null) {
  const ffThreads = parseInt(process.env.FFMPEG_THREADS || '2', 10);
  const profile = getTranscodeProfile(targetHeight);
  return [
    ...(Number.isFinite(ffThreads) && ffThreads > 0 ? ['-threads', String(ffThreads)] : []),
    '-vf', `scale=-2:'min(${profile.height},ih)':flags=fast_bilinear,format=yuv420p`,
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-crf', String(profile.crf),
    '-maxrate', profile.maxrate,
    '-bufsize', profile.bufsize,
    '-pix_fmt', 'yuv420p',
    '-profile:v', 'high',
    '-level:v', '4.1',
    '-g', '48',
    '-keyint_min', '48',
    '-sc_threshold', '0',
  ];
}

function buildMediaKey(resolved, infoHash, fileIdx, season, episode) {
  if (resolved?.torrentId && resolved?.targetFile) {
    return `tb:${resolved.torrentId}:${resolved.targetFile.id}`;
  }
  const cleanHash = infoHash ? String(infoHash).trim().toLowerCase() : '';
  if (cleanHash && /^[a-f0-9]{40}$/.test(cleanHash)) {
    return `hash:${cleanHash}:${typeof fileIdx === 'number' && !Number.isNaN(fileIdx) ? fileIdx : 'na'}:${season || 0}:${episode || 0}`;
  }
  return '';
}

function isRussianAudio(a) {
  return trackMatchesRequestedLang(a, 'ru');
}

// Returns { audioIdx, external }. The voice name wins over a carried-over index,
// because track order differs between releases and episodes.
export function selectAudioTrack({ probe, externalAudios, explicitAudioIdx, lang, voice }) {
  const internal = probe?.audioStreams || [];
  const findExternal = (idx) => externalAudios.find((a) => a.audioIndex === idx) || null;

  if (voice) {
    if (explicitAudioIdx !== null && explicitAudioIdx < 1000) {
      const track = internal.find((a) => a.audioIndex === explicitAudioIdx);
      if (
        track &&
        matchesRequestedVoice(track, voice) &&
        (!lang || !isGenericVoiceLabel(voice) || trackMatchesRequestedLang(track, lang))
      ) {
        return { audioIdx: explicitAudioIdx, external: null };
      }
    } else if (explicitAudioIdx !== null) {
      const ext = findExternal(explicitAudioIdx);
      if (
        ext &&
        matchesRequestedVoice(ext, voice) &&
        (!lang || !isGenericVoiceLabel(voice) || trackMatchesRequestedLang(ext, lang))
      ) {
        return { audioIdx: 0, external: ext };
      }
    }
    const byVoice = findTrackByVoice(internal, voice, lang);
    if (byVoice) return { audioIdx: byVoice.audioIndex, external: null };
    const ext = findTrackByVoice(externalAudios, voice, lang);
    if (ext) return { audioIdx: 0, external: ext };
  }

  if (explicitAudioIdx !== null && explicitAudioIdx >= 1000) {
    const ext = findExternal(explicitAudioIdx);
    if (ext) return { audioIdx: 0, external: ext };
  } else if (explicitAudioIdx !== null && (!probe || explicitAudioIdx < internal.length)) {
    return { audioIdx: explicitAudioIdx, external: null };
  }

  const externalForLang =
    lang === 'ru'
      ? externalAudios.filter((a) => !a.lang || trackMatchesRequestedLang(a, 'ru'))
      : externalAudios.filter((a) => trackMatchesRequestedLang(a, lang));
  if (
    externalForLang.length > 0 &&
    (lang === 'ru' ? !internal.some(isRussianAudio) : !internal.some((a) => trackMatchesRequestedLang(a, lang)))
  ) {
    return { audioIdx: 0, external: externalForLang[0] };
  }
  return { audioIdx: probe ? pickAudioStreamIndex(internal, lang, voice) : 0, external: null };
}

function acquireFfmpegSlot(clientIp, isTranscode, killFn) {
  if (isTranscode) {
    for (const [id, entry] of activeFfmpegStreams) {
      if (entry.isTranscode && entry.ip === clientIp) {
        activeFfmpegStreams.delete(id);
        try { entry.kill(); } catch {}
      }
    }
    let activeTranscodes = 0;
    for (const entry of activeFfmpegStreams.values()) {
      if (entry.isTranscode) activeTranscodes += 1;
    }
    const maxTranscode = getRuntimeConfig().maxTranscodeStreams ?? 1;
    if (maxTranscode <= 0 || activeTranscodes >= maxTranscode) {
      return { ok: false, reason: 'Transcode slot busy, please try again shortly' };
    }
  }

  const maxConcurrency = getMaxFfmpegConcurrency();
  if (activeFfmpegStreams.size >= maxConcurrency) {
    for (const [id, entry] of activeFfmpegStreams) {
      if (entry.ip === clientIp) {
        activeFfmpegStreams.delete(id);
        try { entry.kill(); } catch {}
        break;
      }
    }
  }

  if (activeFfmpegStreams.size >= maxConcurrency) {
    return { ok: false, reason: 'Too many concurrent streams, please try again shortly' };
  }

  const slotId = nextStreamSlotId++;
  activeFfmpegStreams.set(slotId, {
    ip: clientIp,
    isTranscode,
    startedAt: Date.now(),
    kill: killFn,
  });

  let released = false;
  return {
    ok: true,
    release() {
      if (released) return;
      released = true;
      activeFfmpegStreams.delete(slotId);
    },
  };
}

function parseVttTime(raw) {
  const parts = String(raw || '').trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = parseInt(parts[0], 10) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  return 0;
}

function formatVttTime(seconds) {
  const clamped = Math.max(0, seconds);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function shiftWebVttTimestamps(vttText, startSec) {
  const normalized = String(vttText || '').replace(/\r\n/g, '\n');
  if (!startSec || startSec <= 0) {
    return normalized || 'WEBVTT\n\n';
  }
  const blocks = normalized.split(/\n{2,}/);
  const outBlocks = [];
  const timingRegex = /^((?:\d{2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{2}:)?\d{2}:\d{2}[.,]\d{3})(.*)$/;

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const lines = trimmed.split('\n');
    const timingIdx = lines.findIndex((line) => timingRegex.test(line.trim()));

    if (timingIdx === -1) {
      if (/^(WEBVTT|STYLE|REGION|NOTE)\b/i.test(lines[0])) {
        outBlocks.push(trimmed);
      }
      continue;
    }

    const match = lines[timingIdx].trim().match(timingRegex);
    if (!match) continue;
    const cueStart = parseVttTime(match[1]);
    const cueEnd = parseVttTime(match[2]);
    if (cueEnd <= startSec) continue;

    const newStart = formatVttTime(Math.max(0, cueStart - startSec));
    const newEnd = formatVttTime(Math.max(0.001, cueEnd - startSec));
    const suffix = match[3] || '';
    const updatedLines = [...lines];
    updatedLines[timingIdx] = `${newStart} --> ${newEnd}${suffix}`;
    outBlocks.push(updatedLines.join('\n'));
  }

  if (outBlocks.length === 0 || !/^WEBVTT/i.test(outBlocks[0])) {
    outBlocks.unshift('WEBVTT');
  }
  return `${outBlocks.join('\n\n')}\n\n`;
}

const SUBTITLE_EXTRACT_TIMEOUT_MS = 55_000;

async function extractFullWebVtt(streamUrl, subIdx, signal) {
  const cacheKey = `${streamUrl}::${subIdx}`;
  const cached = subtitleVttCache.get(cacheKey);
  if (cached) return cached;

  let entry = inflightSubtitleExtractions.get(cacheKey);
  if (!entry) {
    let ffSub = null;
    let settled = false;
    let rejectPromise = null;

    const cancelExtraction = (reason = 'Subtitle extraction aborted') => {
      if (settled) return;
      settled = true;
      try { ffSub?.kill('SIGKILL'); } catch {}
      const err = new Error(reason);
      err.code = 'SUBTITLE_ABORTED';
      rejectPromise?.(err);
    };

    const promise = new Promise((resolve, reject) => {
      rejectPromise = reject;
      ffSub = spawn(
        'ffmpeg',
        [...FFMPEG_NET_INPUT_FLAGS, '-i', streamUrl, '-vn', '-an', '-dn', '-map', `0:${subIdx}?`, '-f', 'webvtt', 'pipe:1'],
        { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
      );
      let out = '';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ffSub.kill('SIGKILL'); } catch {}
        const timeoutErr = new Error('Subtitle extraction timed out');
        timeoutErr.code = 'SUBTITLE_TIMEOUT';
        reject(timeoutErr);
      }, SUBTITLE_EXTRACT_TIMEOUT_MS);
      timer.unref?.();

      ffSub.stdout.on('data', (chunk) => {
        if (out.length < 10 * 1024 * 1024) {
          out += chunk.toString('utf8');
        }
      });
      ffSub.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
      ffSub.on('close', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const text = out.trim() ? out : 'WEBVTT\n\n';
        if (out.includes('WEBVTT')) {
          subtitleVttCache.set(cacheKey, text);
        }
        resolve(text);
      });
    }).finally(() => {
      inflightSubtitleExtractions.delete(cacheKey);
    });

    entry = { promise, waiters: 0, cancel: cancelExtraction };
    inflightSubtitleExtractions.set(cacheKey, entry);
  }

  entry.waiters += 1;
  let released = false;
  const releaseWaiter = () => {
    if (released) return;
    released = true;
    entry.waiters = Math.max(0, entry.waiters - 1);
    if (entry.waiters === 0) {
      entry.cancel('Client disconnected before subtitle extraction finished');
    }
  };

  if (signal) {
    if (signal.aborted) {
      releaseWaiter();
      const err = new Error('Subtitle request closed by client');
      err.code = 'SUBTITLE_ABORTED';
      throw err;
    }
    signal.addEventListener('abort', releaseWaiter, { once: true });
  }

  try {
    return await entry.promise;
  } finally {
    signal?.removeEventListener('abort', releaseWaiter);
    // Once finished (or errored for this waiter), decrement without killing if already settled
    if (!released) {
      released = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
    }
  }
}

async function resolveDebridStreamUrl(rawUrl) {
  const cached = debridUrlCache.get(rawUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  if (inflightDebridResolves.has(rawUrl)) {
    return inflightDebridResolves.get(rawUrl);
  }

  const promise = (async () => {
    try {
      let currentUrl = rawUrl;
      for (let hop = 0; hop < 5; hop++) {
        if (!isAllowedDebridUrl(currentUrl)) {
          throw new Error(`Disallowed debrid redirect host: ${currentUrl}`);
        }
        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        try {
          await resp.body?.cancel();
        } catch {}

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) throw new Error(`Debrid redirect without Location (${resp.status})`);
          currentUrl = new URL(loc, currentUrl).toString();
          continue;
        }

        if (!resp.ok) {
          throw new Error(`Debrid HTTP ${resp.status}`);
        }

        debridUrlCache.set(rawUrl, {
          url: currentUrl,
          expiresAt: Date.now() + 20 * 60 * 1000,
        });
        return currentUrl;
      }

      if (isAllowedDebridUrl(currentUrl)) {
        debridUrlCache.set(rawUrl, {
          url: currentUrl,
          expiresAt: Date.now() + 20 * 60 * 1000,
        });
        return currentUrl;
      }
      throw new Error('Too many debrid redirects');
    } finally {
      inflightDebridResolves.delete(rawUrl);
    }
  })();

  inflightDebridResolves.set(rawUrl, promise);
  return promise;
}

function extractFilenameFromUrl(rawUrl) {
  try {
    const pathname = new URL(rawUrl).pathname;
    const lastSeg = pathname.split('/').filter(Boolean).pop() || 'video.mp4';
    return decodeURIComponent(lastSeg);
  } catch {
    return 'video.mp4';
  }
}


function proxyRangeHttp(targetUrl, req, res, extraHeaders = {}, redirectCount = 0) {
  const proxyHeaders = {};
  if (req.headers.range) {
    proxyHeaders['Range'] = req.headers.range;
  }
  const transport = targetUrl.startsWith('https://') ? https : http;
  const proxyReq = transport.request(targetUrl, { method: req.method, headers: proxyHeaders }, (proxyRes) => {
    const status = proxyRes.statusCode || 200;
    if (status >= 300 && status < 400 && proxyRes.headers.location && redirectCount < 4) {
      proxyRes.resume();
      const nextUrl = new URL(proxyRes.headers.location, targetUrl).toString();
      if (!isAllowedDebridUrl(nextUrl)) {
        if (!res.headersSent) res.statusCode = 502;
        res.end();
        return;
      }
      proxyRangeHttp(nextUrl, req, res, extraHeaders, redirectCount + 1);
      return;
    }

    res.statusCode = status;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
    if (proxyRes.headers['content-length']) {
      res.setHeader('Content-Length', proxyRes.headers['content-length']);
    }
    if (proxyRes.headers['content-range']) {
      res.setHeader('Content-Range', proxyRes.headers['content-range']);
    }
    proxyRes.pipe(res);
  });

  proxyReq.on('error', () => {
    if (!res.headersSent) res.statusCode = 502;
    res.end();
  });
  req.on('close', () => proxyReq.destroy());
  proxyReq.end();
}

async function resolveMediaSource(parsedUrl, infoHash, fileIdx, trackers, season, episode, req) {
  const headerKey = typeof req?.headers?.['x-torbox-key'] === 'string' ? req.headers['x-torbox-key'] : '';
  const customKey = (parsedUrl.searchParams.get('tbKey') || headerKey || '').trim();
  const apiKey = loadTorboxApiKey(customKey);
  const debridUrl = parsedUrl.searchParams.get('debridUrl');
  const explicitFileName = (parsedUrl.searchParams.get('fn') || '').trim();
  const absoluteEpisode = parseInt(parsedUrl.searchParams.get('absE') || '0', 10) || 0;
  const cleanHash = infoHash ? infoHash.toLowerCase().trim() : '';

  if (cleanHash && /^[a-f0-9]{40}$/.test(cleanHash) && apiKey) {
    try {
      const allowUncachedAdd = await isTrustedUncachedCaller(req, customKey);
      const tbEntry = await resolveTorBoxTorrent(cleanHash, trackers, apiKey, {
        allowUncachedAdd,
        waitMs: 45000,
      });
      if (tbEntry) {
        const targetFile = selectFileFromStats(tbEntry.files, fileIdx, season, episode, {
          fileName: explicitFileName || (debridUrl ? extractFilenameFromUrl(debridUrl) : ''),
          absoluteEpisode,
        });
        if (targetFile) {
          const streamUrl = await torboxRequestDownloadUrl(tbEntry.torrentId, targetFile.id, apiKey);
          const baseName = path.basename(targetFile.path);
          const ext = path.extname(baseName).toLowerCase();
          return {
            streamUrl,
            baseName,
            ext,
            length: targetFile.length || 0,
            isDebrid: true,
            torrentId: tbEntry.torrentId,
            targetFile,
            stats: tbEntry.files,
            apiKey,
          };
        }
      }
    } catch (err) {
      if (!(debridUrl && isAllowedDebridUrl(debridUrl))) {
        throw err;
      }
      console.warn(`[VDP][TorBox] Ошибка прямого TorBox API (${err.message}), пробую debridUrl`);
    }
  }

  if (debridUrl && isAllowedDebridUrl(debridUrl)) {
    const cdnUrl = await resolveDebridStreamUrl(debridUrl);
    const baseName = explicitFileName || extractFilenameFromUrl(debridUrl);
    const ext = path.extname(baseName).toLowerCase();
    return {
      streamUrl: cdnUrl,
      baseName,
      ext,
      length: 0,
      isDebrid: true,
      torrentId: null,
      targetFile: null,
      stats: [],
      apiKey,
    };
  }

  if (!apiKey) {
    throw new Error('TorBox API key is not configured on server (set TORBOX_API_KEY)');
  }
  throw new Error('Failed to resolve torrent source in TorBox');
}

export async function handleTorrentRequest(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;

  applyCorsHeaders(req, res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, X-Torbox-Key, Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'X-VDP-Stream-Mode, X-VDP-Audio-Index, X-VDP-Container');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (pathname === '/api/torrent/sources') {
    const typeSegment = (parsedUrl.searchParams.get('type') || '').trim();
    const idSegment = (parsedUrl.searchParams.get('id') || '').trim();
    res.setHeader('Content-Type', 'application/json; charset=UTF-8');
    res.setHeader('Cache-Control', 'private, max-age=120');

    if (
      (typeSegment !== 'movie' && typeSegment !== 'series') ||
      !/^tt\d+(?::\d+:\d+)?$/i.test(idSegment)
    ) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, streams: [], error: 'Invalid type or id' }));
      return true;
    }

    const headerKey =
      typeof req?.headers?.['x-torbox-key'] === 'string' ? req.headers['x-torbox-key'].trim() : '';
    const apiKey = loadTorboxApiKey(headerKey);
    const isCustomUserKey = Boolean(headerKey);
    const cacheKey = `${isCustomUserKey ? `u:${headerKey.slice(0, 8)}` : 'srv'}:${typeSegment}:${idSegment}`;
    const cachedPayload = torrentioSourcesCache.get(cacheKey);
    if (cachedPayload && cachedPayload.expiresAt > Date.now()) {
      res.statusCode = 200;
      res.end(cachedPayload.json);
      return true;
    }

    const p2pUrl = `https://torrentio.strem.fun/language=russian,ukrainian,polish,german/stream/${typeSegment}/${idSegment}.json`;
    const primaryUrl = apiKey
      ? `https://torrentio.strem.fun/language=russian,ukrainian,polish,german|torbox=${encodeURIComponent(apiKey)}/stream/${typeSegment}/${idSegment}.json`
      : p2pUrl;

    try {
      let upstream = await fetch(primaryUrl, { signal: AbortSignal.timeout(8000) });
      if (!upstream.ok && apiKey) {
        upstream = await fetch(p2pUrl, { signal: AbortSignal.timeout(8000) });
      }
      if (!upstream.ok) {
        res.statusCode = upstream.status;
        res.end(JSON.stringify({ ok: false, status: upstream.status, streams: [] }));
        return true;
      }

      const data = await upstream.json().catch(() => null);
      const rawStreams = Array.isArray(data?.streams) ? data.streams : [];
      const sanitizedStreams = rawStreams
        .map((s) => {
          if (!s || typeof s !== 'object') return null;
          const out = { ...s };
          const rawUrl = typeof out.url === 'string' ? out.url : '';
          if (rawUrl) {
            const urlMatch = rawUrl.match(/\/resolve\/torbox\/[^/]+\/([a-f0-9]{40})\/[^/]*\/([^/]+)/i);
            if (urlMatch) {
              if (!out.infoHash) {
                out.infoHash = urlMatch[1].toLowerCase();
              }
              if (out.fileIdx === undefined && /^\d+$/.test(urlMatch[2])) {
                out.fileIdx = parseInt(urlMatch[2], 10);
              }
            }
            const extractedFn = extractFilenameFromUrl(rawUrl);
            if (extractedFn && extractedFn !== 'video.mp4' && !out.behaviorHints?.filename) {
              out.behaviorHints = { ...(out.behaviorHints || {}), filename: extractedFn };
            }
            // Never expose the server's private TORBOX_API_KEY embedded inside Torrentio resolve URLs
            if (!isCustomUserKey) {
              delete out.url;
            }
          }
          if (out.infoHash && isInfoHashBlocked(out.infoHash)) {
            return null;
          }
          return out;
        })
        .filter(Boolean);

      const json = JSON.stringify({ ok: true, status: 200, streams: sanitizedStreams });
      torrentioSourcesCache.set(cacheKey, { json, expiresAt: Date.now() + 3 * 60 * 1000 });
      res.statusCode = 200;
      res.end(json);
    } catch {
      res.statusCode = 502;
      res.end(JSON.stringify({ ok: false, status: 502, streams: [] }));
    }
    return true;
  }

  if (pathname.startsWith('/api/torrent/hls/')) {
    return handleHlsRequest(req, res, parsedUrl, {
      resolveMediaSource,
      probeCache,
      setProbeCacheEntry,
      probeStreamInfo,
      isVideoBrowserCompatible,
      parseClientCaps,
      buildMediaKey,
      selectAudioTrack,
      ffmpegNetInputFlags: [...FFMPEG_NET_INPUT_FLAGS, ...FFMPEG_PLAYBACK_READRATE_FLAGS],
      transcodeVideoArgs,
      parseTargetHeight,
      getTranscodeProfile,
      findExternalAudioFilesForEpisode,
      torboxRequestDownloadUrl,
      acquireFfmpegSlot,
      getClientIp,
      parseFfmpegStderrHeader,
      notifyFfmpegHeaderWaiters,
      ffmpegHeaderWaiters,
    });
  }

  if (pathname === '/api/torrent/checkcached') {
    const hashesParam = parsedUrl.searchParams.get('hashes') || parsedUrl.searchParams.get('hash') || '';
    const hashes = hashesParam
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[a-f0-9]{40}$/.test(s));
    const headerKey = typeof req?.headers?.['x-torbox-key'] === 'string' ? req.headers['x-torbox-key'] : '';
    const apiKey = loadTorboxApiKey(parsedUrl.searchParams.get('tbKey') || headerKey);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=UTF-8');
    res.setHeader('Cache-Control', 'no-store');
    if (!apiKey) {
      res.end(JSON.stringify({ ok: true, configured: false, cached: {} }));
      return true;
    }
    try {
      const cached = await torboxCheckCached(hashes, apiKey);
      res.end(JSON.stringify({ ok: true, configured: true, cached }));
    } catch (err) {
      res.end(JSON.stringify({ ok: false, configured: true, cached: {}, error: err.message || 'Check failed' }));
    }
    return true;
  }

  if (pathname === '/api/torrent/prepare') {
    const infoHash = parsedUrl.searchParams.get('infoHash') || '';
    const trackers = parsedUrl.searchParams.getAll('tr');
    const headerKey = typeof req?.headers?.['x-torbox-key'] === 'string' ? req.headers['x-torbox-key'] : '';
    const apiKey = loadTorboxApiKey(parsedUrl.searchParams.get('tbKey') || headerKey);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=UTF-8');
    res.setHeader('Cache-Control', 'no-store');

    if (!infoHash || !/^[a-fA-F0-9]{40}$/.test(infoHash.trim())) {
      res.end(JSON.stringify({ ok: false, state: 'error', error: 'Invalid infoHash' }));
      return true;
    }
    if (isInfoHashBlocked(infoHash)) {
      res.statusCode = 403;
      res.end(JSON.stringify({ ok: false, state: 'error', error: 'Torrent blocked by administrator' }));
      return true;
    }
    if (!apiKey) {
      res.end(JSON.stringify({ ok: false, state: 'error', error: 'TorBox API key is not configured' }));
      return true;
    }

    const customKey = (parsedUrl.searchParams.get('tbKey') || headerKey || '').trim();
    const cleanHash = infoHash.toLowerCase().trim();
    try {
      const findInList = (list) =>
        list.find((t) => String(t?.hash || '').toLowerCase().trim() === cleanHash);

      let list = await torboxGetMyList(apiKey);
      let torrent = findInList(list);

      if (!torrent) {
        const cacheMap = await torboxCheckCached([cleanHash], apiKey);
        if (cacheMap[cleanHash]?.cached) {
          res.end(
            JSON.stringify({
              ok: true,
              state: 'ready',
              progress: 1,
              etaSeconds: 0,
              downloadSpeed: 0,
              totalSize: 0,
            })
          );
          return true;
        }
        const canAddUncached = await isTrustedUncachedCaller(req, customKey);
        if (!canAddUncached) {
          res.statusCode = 403;
          res.end(
            JSON.stringify({
              ok: false,
              state: 'error',
              error: 'Uncached torrent addition is restricted',
            })
          );
          return true;
        }
        const magnet = buildMagnet(cleanHash, trackers);
        const created = await torboxAddMagnet(magnet, apiKey);
        list = await torboxGetMyList(apiKey, created.torrentId || undefined);
        torrent =
          findInList(list) ||
          (created.torrentId ? list.find((t) => t.id === created.torrentId) : null);
      }

      if (torrent && torrent.download_present && Array.isArray(torrent.files) && torrent.files.length > 0) {
        res.end(
          JSON.stringify({
            ok: true,
            state: 'ready',
            progress: 1,
            etaSeconds: 0,
            downloadSpeed: 0,
            totalSize: Number(torrent.size) || 0,
          })
        );
        return true;
      }

      const progress = Math.max(0, Math.min(1, Number(torrent?.progress) || 0));
      const downloadSpeed = Number(torrent?.download_speed) || 0;
      const totalSize = Number(torrent?.size) || 0;
      let etaSeconds = null;
      if (typeof torrent?.eta === 'number' && torrent.eta > 0 && torrent.eta < 86400) {
        etaSeconds = Math.round(torrent.eta);
      } else if (downloadSpeed > 0 && totalSize > 0) {
        etaSeconds = Math.max(1, Math.round((totalSize * (1 - progress)) / downloadSpeed));
      }

      res.end(
        JSON.stringify({
          ok: true,
          state: 'downloading',
          progress,
          etaSeconds,
          downloadSpeed,
          totalSize,
          downloadState: String(torrent?.download_state || ''),
        })
      );
    } catch (err) {
      res.end(
        JSON.stringify({
          ok: false,
          state: 'error',
          error: err.message || 'Prepare failed',
        })
      );
    }
    return true;
  }

  if (pathname === '/api/torrent/preload') {
    const infoHash = parsedUrl.searchParams.get('infoHash');
    const debridUrl = parsedUrl.searchParams.get('debridUrl');
    const explicitFileName = (parsedUrl.searchParams.get('fn') || '').trim();
    const fileIdxParam = parsedUrl.searchParams.get('fileIdx');
    const fileIdx = fileIdxParam !== null ? parseInt(fileIdxParam, 10) : undefined;
    const season = parseInt(parsedUrl.searchParams.get('s') || '0', 10) || 0;
    const episode = parseInt(parsedUrl.searchParams.get('e') || '0', 10) || 0;
    const absoluteEpisode = parseInt(parsedUrl.searchParams.get('absE') || '0', 10) || 0;
    const trackers = parsedUrl.searchParams.getAll('tr');
    const headerKey = typeof req?.headers?.['x-torbox-key'] === 'string' ? req.headers['x-torbox-key'] : '';
    const apiKey = loadTorboxApiKey(parsedUrl.searchParams.get('tbKey') || headerKey);

    if (infoHash && isInfoHashBlocked(infoHash)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.end(JSON.stringify({ ok: false, error: 'Torrent blocked by administrator' }));
      return true;
    }

    if (infoHash && /^[a-fA-F0-9]{40}$/.test(infoHash.trim()) && apiKey) {
      const cleanHash = infoHash.toLowerCase().trim();
      resolveTorBoxTorrent(cleanHash, trackers, apiKey, { allowUncachedAdd: false, waitMs: 8000 })
        .then(async (tbEntry) => {
          if (!tbEntry) return null;
          const targetFile = selectFileFromStats(tbEntry.files, fileIdx, season, episode, {
            fileName: explicitFileName || (debridUrl ? extractFilenameFromUrl(debridUrl) : ''),
            absoluteEpisode,
          });
          if (!targetFile) return null;
          const dlUrl = await torboxRequestDownloadUrl(tbEntry.torrentId, targetFile.id, apiKey);
          const mediaKey = `tb:${tbEntry.torrentId}:${targetFile.id}`;
          return probeStreamInfo(dlUrl, mediaKey);
        })
        .catch((err) => {
          console.warn(`[VDP][Preload] Ошибка фонового прогрева TorBox ${cleanHash}:`, err.message);
        });
    } else if (debridUrl && isAllowedDebridUrl(debridUrl)) {
      resolveDebridStreamUrl(debridUrl)
        .then((cdnUrl) => probeStreamInfo(cdnUrl))
        .catch((err) => {
          console.warn(`[VDP][Preload] Ошибка предзагрузки TorBox:`, err.message);
        });
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=UTF-8');
    res.end(JSON.stringify({ ok: true }));
    return true;
  }

  if (pathname === '/api/torrent/meta') {
    const infoHash = parsedUrl.searchParams.get('infoHash');
    const debridUrl = parsedUrl.searchParams.get('debridUrl');
    const fileIdxParam = parsedUrl.searchParams.get('fileIdx');
    const fileIdx = fileIdxParam !== null ? parseInt(fileIdxParam, 10) : undefined;
    const season = parseInt(parsedUrl.searchParams.get('s') || '0', 10) || 0;
    const episode = parseInt(parsedUrl.searchParams.get('e') || '0', 10) || 0;
    const trackers = parsedUrl.searchParams.getAll('tr');
    const clientCaps = parseClientCaps(parsedUrl.searchParams.get('caps') || '');

    if ((!infoHash || !/^[a-fA-F0-9]{40}$/.test(infoHash.trim())) && !debridUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.end(JSON.stringify({ error: 'Invalid infoHash' }));
      return true;
    }

    if (infoHash && isInfoHashBlocked(infoHash)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.end(JSON.stringify({ ok: false, error: 'Torrent blocked by administrator' }));
      return true;
    }

    try {
      const resolved = await resolveMediaSource(parsedUrl, infoHash, fileIdx, trackers, season, episode, req);
      const mediaKey = buildMediaKey(resolved, infoHash, fileIdx, season, episode);
      const absoluteEpisode = parseInt(parsedUrl.searchParams.get('absE') || '0', 10) || 0;
      const externalAudios =
        resolved.stats && resolved.targetFile
          ? findExternalAudioFilesForEpisode(resolved.stats, resolved.targetFile, season, episode)
          : [];
      const externalSubtitles =
        resolved.stats && resolved.targetFile
          ? findExternalSubtitleFilesForEpisode(
              resolved.stats,
              resolved.targetFile,
              season,
              episode,
              absoluteEpisode
            )
          : [];
      const probe = await probeStreamInfo(resolved.streamUrl, mediaKey);
      if (!probe && externalAudios.length === 0) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=UTF-8');
        res.end(JSON.stringify({ ok: false, error: 'Failed to inspect TorBox stream metadata' }));
        return true;
      }

      const combinedAudioStreams = [...(probe?.audioStreams || []), ...externalAudios];
      const combinedSubtitleStreams = [...(probe?.subtitleStreams || []), ...externalSubtitles];
      const videoCompatible = isVideoBrowserCompatible(probe, resolved.baseName, resolved.ext, clientCaps);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.end(
        JSON.stringify({
          ok: true,
          source: 'torbox',
          name: resolved.baseName,
          length: resolved.length,
          isMp4: resolved.ext === '.mp4' || resolved.ext === '.m4v',
          duration: probe?.duration || 0,
          videoCodec: probe?.videoCodec || 'h264',
          pixFmt: probe?.pixFmt || '',
          videoProfile: probe?.videoProfile || '',
          needsTranscode: !videoCompatible,
          audioStreams: combinedAudioStreams,
          subtitleStreams: combinedSubtitleStreams,
          chapters: probe?.chapters || [],
        })
      );
    } catch (err) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.end(JSON.stringify({ ok: false, error: err.message || 'TorBox metadata error' }));
    }
    return true;
  }

  if (pathname === '/api/torrent/subtitles') {
    const infoHash = parsedUrl.searchParams.get('infoHash');
    const debridUrl = parsedUrl.searchParams.get('debridUrl');
    const fileIdxParam = parsedUrl.searchParams.get('fileIdx');
    const fileIdx = fileIdxParam !== null ? parseInt(fileIdxParam, 10) : undefined;
    const season = parseInt(parsedUrl.searchParams.get('s') || '0', 10) || 0;
    const episode = parseInt(parsedUrl.searchParams.get('e') || '0', 10) || 0;
    const subIdx = parseInt(parsedUrl.searchParams.get('subIdx') || '0', 10) || 0;
    const startSec = parseFloat(parsedUrl.searchParams.get('start') || '0') || 0;
    const trackers = parsedUrl.searchParams.getAll('tr');

    if ((!infoHash || !/^[a-fA-F0-9]{40}$/.test(infoHash.trim())) && !debridUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      res.end('Invalid infoHash');
      return true;
    }

    if (infoHash && isInfoHashBlocked(infoHash)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      res.end('Torrent blocked by administrator');
      return true;
    }

    const clientAbort = new AbortController();
    const onReqClose = () => {
      if (!res.writableEnded) {
        clientAbort.abort();
      }
    };
    req.on('close', onReqClose);

    try {
      const resolved = await resolveMediaSource(parsedUrl, infoHash, fileIdx, trackers, season, episode, req);
      const torrStreamUrl = resolved.streamUrl;

      if (req.method === 'HEAD') {
        res.statusCode = 200;
        res.setHeader('Content-Type', subIdx >= 1000 ? 'text/plain; charset=UTF-8' : 'text/vtt; charset=UTF-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end();
        return true;
      }

      // Serve sidecar .srt/.vtt/.ass subtitle files from inside the TorBox torrent directly (0% FFmpeg CPU)
      if (subIdx >= 1000 && resolved.torrentId && resolved.apiKey) {
        const targetFileId = subIdx - 1000;
        const subUrl = await torboxRequestDownloadUrl(resolved.torrentId, targetFileId, resolved.apiKey);
        const subRes = await fetch(subUrl, { signal: clientAbort.signal });
        if (!subRes.ok) {
          throw new Error(`TorBox sidecar subtitle HTTP ${subRes.status}`);
        }
        const ab = await subRes.arrayBuffer();
        if (ab.byteLength > 5 * 1024 * 1024) {
          throw new Error('Sidecar subtitle exceeds 5 MB limit');
        }
        const decoded = decodeSubtitleBytes(Buffer.from(ab));
        if (clientAbort.signal.aborted || res.writableEnded) {
          return true;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.end(decoded);
        return true;
      }

      const fullVtt = await extractFullWebVtt(torrStreamUrl, subIdx, clientAbort.signal);
      if (clientAbort.signal.aborted || res.writableEnded) {
        return true;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/vtt; charset=UTF-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(shiftWebVttTimestamps(fullVtt, startSec));
      return true;
    } catch (err) {
      if (clientAbort.signal.aborted || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return true;
      }
      const isTimeout = err?.code === 'SUBTITLE_TIMEOUT';
      res.statusCode = isTimeout ? 504 : 502;
      res.setHeader('Content-Type', 'application/json; charset=UTF-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: false, error: err?.message || 'Subtitle extraction failed' }));
      return true;
    } finally {
      req.off('close', onReqClose);
    }
  }

  if (pathname === '/api/torrent/stream') {
    const infoHash = parsedUrl.searchParams.get('infoHash');
    const debridUrl = parsedUrl.searchParams.get('debridUrl');
    const fileIdxParam = parsedUrl.searchParams.get('fileIdx');
    const fileIdx = fileIdxParam !== null ? parseInt(fileIdxParam, 10) : undefined;
    const season = parseInt(parsedUrl.searchParams.get('s') || '0', 10) || 0;
    const episode = parseInt(parsedUrl.searchParams.get('e') || '0', 10) || 0;
    const trackers = parsedUrl.searchParams.getAll('tr');
    const lang = (parsedUrl.searchParams.get('lang') || 'ru').toLowerCase();
    const voice = (parsedUrl.searchParams.get('voice') || '').trim();
    const startSec = parseFloat(parsedUrl.searchParams.get('start') || '0') || 0;
    const forceTranscode = parsedUrl.searchParams.get('transcode') === '1';
    const targetHeight = parseTargetHeight(parsedUrl.searchParams.get('maxHeight'));
    const audioIdxParam = parsedUrl.searchParams.get('audioIdx');
    const explicitAudioIdx = audioIdxParam !== null && !Number.isNaN(parseInt(audioIdxParam, 10))
      ? Math.max(0, parseInt(audioIdxParam, 10))
      : null;

    if ((!infoHash || !/^[a-fA-F0-9]{40}$/.test(infoHash.trim())) && !debridUrl) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      res.end('Invalid infoHash');
      return true;
    }

    if (infoHash && isInfoHashBlocked(infoHash)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      res.end('Torrent blocked by administrator');
      return true;
    }

    try {
      const resolved = await resolveMediaSource(parsedUrl, infoHash, fileIdx, trackers, season, episode, req);
      const baseName = resolved.baseName;
      const ext = resolved.ext;
      const torrStreamUrl = resolved.streamUrl;
      const mediaKey = buildMediaKey(resolved, infoHash, fileIdx, season, episode);

      const externalAudios =
        resolved.stats && resolved.targetFile
          ? findExternalAudioFilesForEpisode(resolved.stats, resolved.targetFile, season, episode)
          : [];

      // Resolve metadata first to accurately determine video codec, pixel format, and audio stream
      let probe = (mediaKey && probeCache.get(mediaKey)) || probeCache.get(torrStreamUrl) || null;
      if (!probe) {
        probe = await probeStreamInfo(torrStreamUrl, mediaKey);
      }

      const videoCompatible = isVideoBrowserCompatible(probe, baseName, ext);
      const needsTranscode = forceTranscode || !videoCompatible || targetHeight !== null;

      const { audioIdx, external: selectedExternalAudio } = selectAudioTrack({
        probe,
        externalAudios,
        explicitAudioIdx,
        lang,
        voice,
      });

      const selectedAudio = selectedExternalAudio ? null : probe?.audioStreams?.[audioIdx];
      const isAudioNative =
        !selectedExternalAudio &&
        Boolean(probe && selectedAudio && (selectedAudio.codec === 'aac' || selectedAudio.codec === 'mp3'));

      // If native .mp4 (8-bit H.264 + confirmed AAC/MP3 on selected track 0), no seek offset, no external audio, proxy HTTP byte-ranges directly
      if (
        !selectedExternalAudio &&
        (ext === '.mp4' || ext === '.m4v') &&
        !needsTranscode &&
        isAudioNative &&
        audioIdx === 0 &&
        startSec === 0
      ) {
        if (getRuntimeConfig().directRedirect) {
          res.statusCode = 302;
          res.setHeader('Location', torrStreamUrl);
          applyCorsHeaders(req, res);
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-VDP-Stream-Mode', 'direct');
          res.setHeader('X-VDP-Audio-Index', '0');
          res.end();
          return true;
        }
        proxyRangeHttp(torrStreamUrl, req, res, {
          'X-VDP-Stream-Mode': 'direct',
          'X-VDP-Audio-Index': '0',
        });
        return true;
      }

      // For .mkv / .avi / non-H264 / 10-bit / multi-audio / non-AAC / seeked remux: stream via ffmpeg to fragmented MP4
      if (!probeCache.has(torrStreamUrl) && !ffmpegHeaderWaiters.has(torrStreamUrl)) {
        ffmpegHeaderWaiters.set(torrStreamUrl, []);
      }

      if (req.method === 'HEAD') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-VDP-Stream-Mode', needsTranscode ? 'transcode' : 'remux');
        res.setHeader('X-VDP-Audio-Index', String(selectedExternalAudio ? selectedExternalAudio.audioIndex : audioIdx));
        res.end();
        return true;
      }

      const ffArgs = [];
      if (startSec > 0) {
        ffArgs.push('-noaccurate_seek', '-ss', String(startSec));
      }
      ffArgs.push(
        '-probesize',
        probe ? '250000' : '450000',
        '-analyzeduration',
        probe ? '250000' : '450000',
        '-seekable',
        startSec > 0 || selectedExternalAudio ? '1' : '0',
        '-fflags',
        '+genpts',
        ...FFMPEG_NET_INPUT_FLAGS,
        ...FFMPEG_PLAYBACK_READRATE_FLAGS
      );
      ffArgs.push('-i', torrStreamUrl);

      if (selectedExternalAudio && resolved.torrentId && resolved.apiKey) {
        const extAudioUrl = await torboxRequestDownloadUrl(
          resolved.torrentId,
          selectedExternalAudio.fileId,
          resolved.apiKey
        );
        if (startSec > 0) {
          ffArgs.push('-noaccurate_seek', '-ss', String(startSec));
        }
        ffArgs.push('-seekable', '1', ...FFMPEG_NET_INPUT_FLAGS, ...FFMPEG_PLAYBACK_READRATE_FLAGS, '-i', extAudioUrl);
      }

      const useExternalAudioInput = Boolean(selectedExternalAudio && resolved.torrentId && resolved.apiKey);
      const hasAnyInternalAudio = !probe || (probe.audioStreams && probe.audioStreams.length > 0);
      ffArgs.push(
        '-map',
        '0:v:0',
        '-map',
        useExternalAudioInput
          ? '1:a:0?'
          : hasAnyInternalAudio
            ? `0:a:${audioIdx}?`
            : '0:a:0?',
        '-sn',
        '-dn',
        '-map_chapters',
        '-1'
      );

      if (needsTranscode) {
        ffArgs.push(...transcodeVideoArgs(targetHeight));
      } else {
        ffArgs.push('-c:v', 'copy');
      }

      const canCopyAudio =
        !needsTranscode &&
        !useExternalAudioInput &&
        selectedAudio &&
        (selectedAudio.codec === 'aac' || selectedAudio.codec === 'mp3') &&
        (!selectedAudio.channels || selectedAudio.channels <= 2);

      if (canCopyAudio) {
        ffArgs.push('-c:a', 'copy');
      } else {
        // Only anchor first_pts=0 when timestamps start at 0 or when video is re-encoded;
        // on copy-seek (-noaccurate_seek + -ss > 0), first_pts=0 creates a multi-hundred-ms audio gap!
        const audioResampleFilter =
          needsTranscode || startSec === 0
            ? 'aresample=async=1:first_pts=0'
            : 'aresample=async=1';
        const audioBitrate = needsTranscode ? getTranscodeProfile(targetHeight).audioBitrate : '192k';

        ffArgs.push(
          '-c:a',
          'aac',
          '-ac',
          '2',
          '-ar',
          '48000',
          '-b:a',
          audioBitrate,
          '-af',
          audioResampleFilter
        );
      }

      ffArgs.push(
        '-avoid_negative_ts',
        'make_zero',
        '-movflags',
        'frag_keyframe+empty_moov+default_base_moof',
        '-flush_packets',
        '1',
        '-max_muxing_queue_size',
        '4096',
        '-f',
        'mp4',
        'pipe:1'
      );

      let ff = null;
      const clientIp = getClientIp(req);
      const slot = acquireFfmpegSlot(clientIp, needsTranscode, () => {
        try { ff?.kill('SIGKILL'); } catch {}
      });
      if (!slot.ok) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
        res.setHeader('Retry-After', '2');
        res.end(slot.reason);
        return true;
      }

      ff = spawn('ffmpeg', ffArgs, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      const registryId = `ff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      let closedByClient = false;
      registerActiveStream(registryId, {
        type: needsTranscode ? 'transcode' : 'remux',
        fileName: baseName,
        infoHash: infoHash || '',
        pid: ff.pid || null,
        clientIp,
        killFn: () => {
          closedByClient = true;
          try { ff?.kill('SIGKILL'); } catch {}
        },
      });

      let stderrBuf = '';
      let headerParsed = probeCache.has(torrStreamUrl);
      let hasSentData = false;

      ff.stderr.on('data', (chunk) => {
        if (headerParsed) return;
        stderrBuf += chunk.toString();
        if (
          stderrBuf.includes('Output #0') ||
          stderrBuf.includes('Press [q] to stop') ||
          stderrBuf.length > 24000
        ) {
          headerParsed = true;
          const parsedInfo = parseFfmpegStderrHeader(stderrBuf);
          if (parsedInfo && parsedInfo.duration > 0) {
            setProbeCacheEntry(torrStreamUrl, parsedInfo, mediaKey);
            notifyFfmpegHeaderWaiters(torrStreamUrl, parsedInfo);
          } else {
            notifyFfmpegHeaderWaiters(torrStreamUrl, null);
          }
          stderrBuf = '';
        }
      });

      ff.stdout.on('data', (chunk) => {
        if (!hasSentData) {
          hasSentData = true;
          res.statusCode = 200;
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-VDP-Stream-Mode', needsTranscode ? 'transcode' : 'remux');
          res.setHeader('X-VDP-Audio-Index', String(selectedExternalAudio ? selectedExternalAudio.audioIndex : audioIdx));
        }
        if (!res.writableEnded) {
          const ok = res.write(chunk);
          if (!ok) {
            ff.stdout.pause();
            res.once('drain', () => ff.stdout.resume());
          }
        }
      });

      const cleanup = () => {
        closedByClient = true;
        unregisterActiveStream(registryId);
        slot.release();
        if (!headerParsed) {
          headerParsed = true;
          notifyFfmpegHeaderWaiters(torrStreamUrl, probeCache.get(torrStreamUrl) || null);
        }
        try {
          ff.kill('SIGKILL');
        } catch {}
      };
      req.on('close', cleanup);
      ff.on('close', (code) => {
        unregisterActiveStream(registryId);
        slot.release();
        if (!closedByClient && typeof code === 'number' && code !== 0) {
          recordServerError({
            source: 'ffmpeg',
            level: 'error',
            message: `FFmpeg exited with code ${code} (${needsTranscode ? 'transcode' : 'remux'})`,
            details: `file=${baseName} infoHash=${infoHash || '-'}`,
          });
        }
        if (!headerParsed) {
          headerParsed = true;
          notifyFfmpegHeaderWaiters(torrStreamUrl, probeCache.get(torrStreamUrl) || null);
        }
        if (!hasSentData && !res.headersSent) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
          res.end('Stream produced no video data');
          return;
        }
        if (!res.writableEnded) {
          res.end();
        }
      });
      ff.on('error', () => {
        slot.release();
        if (!headerParsed) {
          headerParsed = true;
          notifyFfmpegHeaderWaiters(torrStreamUrl, null);
        }
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      });
      return true;
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 504;
        res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      }
      res.end(err.message || 'Torrent stream error');
      return true;
    }
  }

  return false;
}

