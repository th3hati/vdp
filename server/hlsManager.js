import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  isInfoHashBlocked,
  recordServerError,
  registerActiveStream,
  unregisterActiveStream,
} from './adminStore.js';

const HLS_ROOT_DIR = path.join(os.tmpdir(), 'vdp-hls');
// Long enough that a paused viewer comes back to the same session without lingering for 10m on 1-OCPU VPS
const HLS_IDLE_TTL_MS = 2 * 60_000;
const HLS_FIRST_SEGMENT_TIMEOUT_MS = 25_000;
// hls.js polls the playlist every few seconds while playing; this long without a request means nobody is watching
const HLS_ABANDONED_MS = 45_000;
const HLS_SWEEP_INTERVAL_MS = 15_000;
// Cap retained .ts files on disk per HLS session (~16 min window) so 2-3h movies don't exhaust VPS /tmp
const MAX_RETAINED_HLS_SEGMENTS = 240;

const hlsSessions = new Map();
// clientIp + playlist query -> sessionId, so hls.js playlist reloads skip TorBox resolve and probe
const playlistRequestIndex = new Map();
// Coalesce concurrent cold starts for the same requestKey so a duplicate request doesn't kill ffmpeg
const inflightSessionStarts = new Map();

export function sweepAbandonedHlsSessions(now = Date.now()) {
  let swept = 0;
  for (const [existingId, existing] of hlsSessions) {
    const idleMs = now - existing.lastAccessAt;
    if ((!existing.exited && idleMs > HLS_ABANDONED_MS) || idleMs > HLS_IDLE_TTL_MS) {
      destroyHlsSession(existingId);
      swept += 1;
    }
  }
  return swept;
}

const hlsSweepTimer = setInterval(() => {
  sweepAbandonedHlsSessions();
}, HLS_SWEEP_INTERVAL_MS);
hlsSweepTimer.unref?.();

function ensureHlsRootClean() {
  try {
    fs.rmSync(HLS_ROOT_DIR, { recursive: true, force: true });
    fs.mkdirSync(HLS_ROOT_DIR, { recursive: true });
  } catch {}
}

ensureHlsRootClean();

function destroyHlsSession(sessionId) {
  const session = hlsSessions.get(sessionId);
  if (!session) return;
  session.closedByDestroy = true;
  hlsSessions.delete(sessionId);
  unregisterActiveStream(`hls-${sessionId}`);
  if (session.requestKeys) {
    for (const key of session.requestKeys) {
      if (playlistRequestIndex.get(key) === sessionId) {
        playlistRequestIndex.delete(key);
      }
    }
  }
  if (session.requestKey && playlistRequestIndex.get(session.requestKey) === sessionId) {
    playlistRequestIndex.delete(session.requestKey);
  }
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  if (session.pruneTimer) {
    clearInterval(session.pruneTimer);
    session.pruneTimer = null;
  }
  try {
    session.releaseSlot?.();
  } catch {}
  try {
    session.proc?.kill('SIGKILL');
  } catch {}
  try {
    fs.rmSync(session.dir, { recursive: true, force: true });
  } catch {}
}

function detachViewerFromOtherSessions(viewerKey, keepSessionId) {
  if (!viewerKey) return;
  for (const [existingId, existing] of hlsSessions) {
    if (existingId === keepSessionId) continue;
    if (existing.viewers?.has(viewerKey)) {
      existing.viewers.delete(viewerKey);
      if (existing.viewers.size === 0) {
        destroyHlsSession(existingId);
      }
    }
  }
}

function attachViewerToSession(session, viewerKey, sharedRequestKey) {
  if (viewerKey) {
    detachViewerFromOtherSessions(viewerKey, session.id);
    if (!session.viewers) session.viewers = new Set();
    session.viewers.add(viewerKey);
  }
  if (sharedRequestKey) {
    if (!session.requestKeys) session.requestKeys = new Set();
    session.requestKeys.add(sharedRequestKey);
    playlistRequestIndex.set(sharedRequestKey, session.id);
  }
  touchHlsSession(session);
}

export function buildSharedPlaylistRequestKey(parsedUrl) {
  const entries = [];
  for (const [k, v] of parsedUrl.searchParams.entries()) {
    if (k === 'vid') continue;
    entries.push([k, v]);
  }
  entries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function selectSegmentsToPrune(
  files,
  lastRequestedSegNum,
  maxRetained = MAX_RETAINED_HLS_SEGMENTS,
  backBufferSegments = 30
) {
  if (!Array.isArray(files) || typeof lastRequestedSegNum !== 'number' || !Number.isFinite(lastRequestedSegNum) || lastRequestedSegNum < 0) {
    return [];
  }
  const parsed = [];
  for (const name of files) {
    const match = typeof name === 'string' ? name.match(/^seg_(\d+)\.(?:ts|m4s)$/i) : null;
    if (match) {
      parsed.push({ name, segNum: Number.parseInt(match[1], 10) });
    }
  }
  if (parsed.length <= maxRetained) return [];
  parsed.sort((a, b) => a.segNum - b.segNum);
  const cutoff = lastRequestedSegNum - backBufferSegments;
  return parsed
    .slice(0, parsed.length - maxRetained)
    .filter((entry) => entry.segNum < cutoff)
    .map((entry) => entry.name);
}

function pruneOldSegments(session) {
  try {
    if (!session?.dir || !fs.existsSync(session.dir)) return;
    const files = fs.readdirSync(session.dir);
    const toRemove = selectSegmentsToPrune(files, session.lastRequestedSegNum);
    for (const seg of toRemove) {
      try {
        fs.unlinkSync(path.join(session.dir, seg));
      } catch {}
    }
  } catch {}
}

function touchHlsSession(session) {
  session.lastAccessAt = Date.now();
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
  }
  session.idleTimer = setTimeout(() => {
    destroyHlsSession(session.id);
  }, HLS_IDLE_TTL_MS);
  session.idleTimer.unref?.();
}

function makeSessionKey(params) {
  const raw = JSON.stringify(params);
  return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
}

export function rewritePlaylist(rawM3u8, sessionId) {
  return rawM3u8
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (/^#EXT-X-MAP:/i.test(trimmed)) {
        return line.replace(/URI="([^"]+)"/i, (_m, uri) => {
          const clean = path.basename(uri);
          return `URI="/api/torrent/hls/seg/${sessionId}/${clean}"`;
        });
      }
      if (trimmed && !trimmed.startsWith('#') && /^seg_\d+\.(?:ts|m4s)$/i.test(trimmed)) {
        return `/api/torrent/hls/seg/${sessionId}/${trimmed}`;
      }
      return line;
    })
    .join('\n');
}

async function waitForFirstSegment(session, timeoutMs = HLS_FIRST_SEGMENT_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (session.closedByDestroy) {
      throw new Error('HLS session replaced');
    }
    if (!session.closedByDestroy && session.exited && session.exitCode !== 0 && !fs.existsSync(session.playlistPath)) {
      throw new Error('HLS ffmpeg exited before creating playlist');
    }
    if (fs.existsSync(session.playlistPath)) {
      const content = fs.readFileSync(session.playlistPath, 'utf8');
      if (/seg_\d+\.(?:ts|m4s)/i.test(content)) {
        if (/init\.mp4/i.test(content) && !fs.existsSync(path.join(session.dir, 'init.mp4'))) {
          await new Promise((r) => setTimeout(r, 60));
          continue;
        }
        return content;
      }
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('Timed out waiting for first HLS segment');
}

async function sendPlaylist(req, res, session) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-VDP-Stream-Mode', session.mode);
  res.setHeader('X-VDP-Audio-Index', session.audioIndexHeader);
  res.setHeader('X-VDP-Container', session.useFmp4 ? 'fmp4' : 'mpegts');
  if (session.targetHeight) {
    res.setHeader('X-VDP-Max-Height', String(session.targetHeight));
  }
  if (req.method === 'HEAD') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.end();
    return;
  }
  const rawM3u8 = await waitForFirstSegment(session);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=UTF-8');
  res.end(rewritePlaylist(rawM3u8, session.id));
}

export async function handleHlsRequest(req, res, parsedUrl, deps) {
  const pathname = parsedUrl.pathname;

  if (pathname.startsWith('/api/torrent/hls/seg/')) {
    const rest = pathname.slice('/api/torrent/hls/seg/'.length);
    const [sessionId, segName] = rest.split('/');
    const validSeg = segName === 'init.mp4' || /^seg_\d+\.(?:ts|m4s)$/i.test(segName || '');
    if (!sessionId || !/^[a-f0-9]{16}$/i.test(sessionId) || !segName || !validSeg) {
      res.statusCode = 400;
      res.end('Invalid segment path');
      return true;
    }
    const session = hlsSessions.get(sessionId);
    if (!session) {
      res.statusCode = 404;
      res.end('HLS session expired');
      return true;
    }
    touchHlsSession(session);
    const segMatch = segName.match(/^seg_(\d+)\.(?:ts|m4s)$/i);
    if (segMatch) {
      const segNum = Number.parseInt(segMatch[1], 10);
      if (Number.isFinite(segNum)) {
        session.lastRequestedSegNum = Math.max(session.lastRequestedSegNum ?? -1, segNum);
      }
    }
    const segPath = path.join(session.dir, segName);
    let stat;
    try {
      stat = fs.statSync(segPath);
    } catch {
      res.statusCode = 404;
      res.end('Segment not found');
      return true;
    }
    res.statusCode = 200;
    const contentType =
      segName === 'init.mp4'
        ? 'video/mp4'
        : segName.toLowerCase().endsWith('.m4s')
          ? 'video/iso.segment'
          : 'video/mp2t';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    const stream = fs.createReadStream(segPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.statusCode = 404;
        res.end('Segment not found');
      } else {
        res.destroy();
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) {
        stream.destroy();
      }
    });
    stream.pipe(res);
    return true;
  }

  if (pathname === '/api/torrent/hls/playlist.m3u8') {
    const {
      resolveMediaSource,
      probeCache,
      setProbeCacheEntry,
      probeStreamInfo,
      isVideoBrowserCompatible,
      parseClientCaps,
      buildMediaKey,
      selectAudioTrack,
      ffmpegNetInputFlags,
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
    } = deps;

    const infoHash = parsedUrl.searchParams.get('infoHash');
    const debridUrl = parsedUrl.searchParams.get('debridUrl');
    const fileIdxParam = parsedUrl.searchParams.get('fileIdx');
    const fileIdx = fileIdxParam !== null ? parseInt(fileIdxParam, 10) : undefined;
    const season = parseInt(parsedUrl.searchParams.get('s') || '0', 10) || 0;
    const episode = parseInt(parsedUrl.searchParams.get('e') || '0', 10) || 0;
    const trackers = parsedUrl.searchParams.getAll('tr');
    const lang = (parsedUrl.searchParams.get('lang') || 'ru').toLowerCase();
    const voice = (parsedUrl.searchParams.get('voice') || '').trim();
    const startSec = Math.max(0, Math.floor(parseFloat(parsedUrl.searchParams.get('start') || '0') || 0));
    const forceTranscode = parsedUrl.searchParams.get('transcode') === '1';
    const targetHeight = parseTargetHeight ? parseTargetHeight(parsedUrl.searchParams.get('maxHeight')) : null;
    const clientCaps = parseClientCaps ? parseClientCaps(parsedUrl.searchParams.get('caps') || '') : {};
    const audioIdxParam = parsedUrl.searchParams.get('audioIdx');
    const explicitAudioIdx =
      audioIdxParam !== null && !Number.isNaN(parseInt(audioIdxParam, 10))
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
      const viewerId = (parsedUrl.searchParams.get('vid') || '').replace(/[^a-z0-9]/gi, '').slice(0, 20);
      const clientIp = viewerId ? `${getClientIp(req)}|${viewerId}` : getClientIp(req);
      const requestKey = buildSharedPlaylistRequestKey(parsedUrl);
      const known = hlsSessions.get(playlistRequestIndex.get(requestKey));
      // A crashed ffmpeg leaves a playlist without ENDLIST that would stall the player forever
      if (known && known.exited && known.exitCode !== 0) {
        destroyHlsSession(known.id);
      } else if (known) {
        attachViewerToSession(known, clientIp, requestKey);
        await sendPlaylist(req, res, known);
        return true;
      }

      if (inflightSessionStarts.has(requestKey)) {
        const joined = await inflightSessionStarts.get(requestKey);
        if (joined?.busyReason) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
          res.setHeader('Retry-After', '2');
          res.end(joined.busyReason);
          return true;
        }
        if (joined?.session) {
          attachViewerToSession(joined.session, clientIp, requestKey);
          await sendPlaylist(req, res, joined.session);
          return true;
        }
      }

      let createdSessionId = null;
      const startPromise = (async () => {
        const resolved = await resolveMediaSource(parsedUrl, infoHash, fileIdx, trackers, season, episode, req);
        const torrStreamUrl = resolved.streamUrl;
        const mediaKey = buildMediaKey ? buildMediaKey(resolved, infoHash, fileIdx, season, episode) : '';
        const externalAudios =
          resolved.stats && resolved.targetFile
            ? findExternalAudioFilesForEpisode(resolved.stats, resolved.targetFile, season, episode)
            : [];

        let probe = (mediaKey && probeCache.get(mediaKey)) || probeCache.get(torrStreamUrl) || null;
        if (!probe) {
          probe = await probeStreamInfo(torrStreamUrl, mediaKey);
        }

        const videoCompatible = isVideoBrowserCompatible(probe, resolved.baseName, resolved.ext, clientCaps);
        const needsTranscode = forceTranscode || !videoCompatible || targetHeight !== null;

        const vCodec = (probe?.videoCodec || '').toLowerCase();
        const vPix = (probe?.pixFmt || '').toLowerCase();
        const vProf = (probe?.videoProfile || '').toLowerCase();
        const useFmp4 =
          !needsTranscode &&
          (vCodec === 'hevc' ||
            vCodec === 'h265' ||
            vCodec === 'hvc1' ||
            vCodec === 'hev1' ||
            vCodec === 'av1' ||
            /10/.test(vPix) ||
            /10/.test(vProf));

        const { audioIdx, external: selectedExternalAudio } = selectAudioTrack({
          probe,
          externalAudios,
          explicitAudioIdx,
          lang,
          voice,
        });

        const selectedAudio = selectedExternalAudio ? null : probe?.audioStreams?.[audioIdx];
        const useExternalAudioInput = Boolean(selectedExternalAudio && resolved.torrentId && resolved.apiKey);

        // Keyed by content only (not clientIp/vid or rotating CDN URL) so Watch Together room viewers share one ffmpeg stream
        const sessionId = makeSessionKey({
          file: resolved.torrentId && resolved.targetFile ? `${resolved.torrentId}:${resolved.targetFile.id}` : torrStreamUrl,
          audioIdx: selectedExternalAudio ? selectedExternalAudio.audioIndex : audioIdx,
          needsTranscode,
          targetHeight,
          useFmp4,
          startSec,
        });

        let session = hlsSessions.get(sessionId);
        if (!session) {
          detachViewerFromOtherSessions(clientIp, sessionId);

          const sessionDir = path.join(HLS_ROOT_DIR, sessionId);
          fs.mkdirSync(sessionDir, { recursive: true });
          const playlistPath = path.join(sessionDir, 'index.m3u8');

          let proc = null;
          const onKill = () => destroyHlsSession(sessionId);
          let slot = acquireFfmpegSlot(clientIp, needsTranscode, onKill);
          if (!slot.ok) {
            // Free slots held by abandoned sessions (closed tab, stopped player) before refusing
            sweepAbandonedHlsSessions();
            slot = acquireFfmpegSlot(clientIp, needsTranscode, onKill);
          }
          if (!slot.ok) {
            try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
            return { busyReason: slot.reason };
          }

          let slotReleased = false;
          const releaseSlotSafe = () => {
            if (slotReleased) return;
            slotReleased = true;
            try { slot.release(); } catch {}
          };

          try {
            const ffArgs = [];
            if (startSec > 0) {
              ffArgs.push('-noaccurate_seek', '-ss', String(startSec));
            }
            const probeFast = Boolean(probe);
            ffArgs.push(
              '-probesize', probeFast ? '250000' : '450000',
              '-analyzeduration', probeFast ? '250000' : '450000',
              '-seekable', startSec > 0 || useExternalAudioInput ? '1' : '0',
              '-fflags', '+genpts',
              ...ffmpegNetInputFlags,
              '-i', torrStreamUrl
            );

            if (useExternalAudioInput) {
              const extAudioUrl = await torboxRequestDownloadUrl(
                resolved.torrentId,
                selectedExternalAudio.fileId,
                resolved.apiKey
              );
              if (startSec > 0) ffArgs.push('-noaccurate_seek', '-ss', String(startSec));
              ffArgs.push('-seekable', '1', ...ffmpegNetInputFlags, '-i', extAudioUrl);
            }

            const hasAnyInternalAudio = !probe || (probe.audioStreams && probe.audioStreams.length > 0);
            ffArgs.push(
              '-map', '0:v:0',
              '-map', useExternalAudioInput ? '1:a:0?' : hasAnyInternalAudio ? `0:a:${audioIdx}?` : '0:a:0?',
              '-sn', '-dn', '-map_chapters', '-1'
            );

            if (needsTranscode) {
              ffArgs.push(...transcodeVideoArgs(targetHeight));
            } else {
              ffArgs.push('-c:v', 'copy');
              if (vCodec === 'hevc' || vCodec === 'h265' || vCodec === 'hev1') {
                ffArgs.push('-tag:v', 'hvc1');
              }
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
              const audioResampleFilter =
                needsTranscode || startSec === 0 ? 'aresample=async=1:first_pts=0' : 'aresample=async=1';
              const audioBitrate =
                needsTranscode && getTranscodeProfile
                  ? getTranscodeProfile(targetHeight).audioBitrate
                  : '192k';
              ffArgs.push(
                '-c:a', 'aac',
                '-ac', '2',
                '-ar', '48000',
                '-b:a', audioBitrate,
                '-af', audioResampleFilter
              );
            }

            ffArgs.push(
              '-avoid_negative_ts', 'make_zero',
              '-max_muxing_queue_size', '4096',
              '-f', 'hls',
              '-hls_time', '4',
              '-hls_list_size', '0',
              '-hls_playlist_type', 'event',
              '-hls_segment_type', useFmp4 ? 'fmp4' : 'mpegts',
              ...(useFmp4 ? ['-hls_fmp4_init_filename', 'init.mp4'] : []),
              '-hls_flags', 'independent_segments+temp_file',
              '-hls_segment_filename', useFmp4 ? 'seg_%05d.m4s' : 'seg_%05d.ts',
              'index.m3u8'
            );

            if (!probeCache.has(torrStreamUrl) && !ffmpegHeaderWaiters.has(torrStreamUrl)) {
              ffmpegHeaderWaiters.set(torrStreamUrl, []);
            }

            proc = spawn('ffmpeg', ffArgs, { cwd: sessionDir, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

            session = {
              id: sessionId,
              ip: clientIp,
              viewers: new Set([clientIp]),
              requestKeys: new Set([requestKey]),
              dir: sessionDir,
              playlistPath,
              proc,
              releaseSlot: releaseSlotSafe,
              exited: false,
              exitCode: null,
              closedByDestroy: false,
              lastAccessAt: Date.now(),
              lastRequestedSegNum: -1,
              idleTimer: null,
              pruneTimer: null,
              requestKey,
              mode: needsTranscode ? 'transcode' : 'remux',
              useFmp4,
              targetHeight,
              audioIndexHeader: String(selectedExternalAudio ? selectedExternalAudio.audioIndex : audioIdx),
            };
            session.pruneTimer = setInterval(() => pruneOldSegments(session), 30_000);
            session.pruneTimer.unref?.();
            createdSessionId = sessionId;
            hlsSessions.set(sessionId, session);
            playlistRequestIndex.set(requestKey, sessionId);
            registerActiveStream(`hls-${sessionId}`, {
              type: needsTranscode ? 'transcode' : 'hls',
              fileName: resolved.baseName,
              infoHash: infoHash || '',
              pid: proc.pid || null,
              clientIp: getClientIp(req),
              killFn: () => destroyHlsSession(sessionId),
            });
            touchHlsSession(session);

            let stderrBuf = '';
            let stderrTail = '';
            let headerParsed = probeCache.has(torrStreamUrl);
            proc.stderr.on('data', (chunk) => {
              stderrTail = (stderrTail + chunk.toString()).slice(-1500);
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
                  if (setProbeCacheEntry) {
                    setProbeCacheEntry(torrStreamUrl, parsedInfo, mediaKey);
                  } else {
                    probeCache.set(torrStreamUrl, parsedInfo);
                  }
                  notifyFfmpegHeaderWaiters(torrStreamUrl, parsedInfo);
                } else {
                  notifyFfmpegHeaderWaiters(torrStreamUrl, null);
                }
                stderrBuf = '';
              }
            });

            proc.on('close', (code) => {
              session.exited = true;
              session.exitCode = code;
              if (session.pruneTimer) {
                clearInterval(session.pruneTimer);
                session.pruneTimer = null;
              }
              unregisterActiveStream(`hls-${sessionId}`);
              releaseSlotSafe();
              if ((code !== 0 || !fs.existsSync(playlistPath)) && hlsSessions.has(sessionId)) {
                const msg = stderrTail.trim().split('\n').slice(-3).join(' | ');
                console.warn(`[VDP][HLS] ffmpeg завершился с кодом ${code} (start=${startSec}): ${msg}`);
                if (!session.closedByDestroy && typeof code === 'number' && code !== 0) {
                  recordServerError({
                    source: 'ffmpeg',
                    level: 'error',
                    message: `HLS FFmpeg exited with code ${code} (${needsTranscode ? 'transcode' : 'remux'})`,
                    details: `file=${resolved.baseName} infoHash=${infoHash || '-'}`,
                  });
                }
              }
              if (!headerParsed) {
                headerParsed = true;
                notifyFfmpegHeaderWaiters(torrStreamUrl, probeCache.get(torrStreamUrl) || null);
              }
            });
            proc.on('error', () => {
              session.exited = true;
              session.exitCode = 1;
              if (session.pruneTimer) {
                clearInterval(session.pruneTimer);
                session.pruneTimer = null;
              }
              unregisterActiveStream(`hls-${sessionId}`);
              releaseSlotSafe();
              destroyHlsSession(sessionId);
              if (!headerParsed) {
                headerParsed = true;
                notifyFfmpegHeaderWaiters(torrStreamUrl, null);
              }
            });
          } catch (setupErr) {
            releaseSlotSafe();
            if (createdSessionId) {
              destroyHlsSession(createdSessionId);
            } else {
              try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
            }
            throw setupErr;
          }
        } else {
          attachViewerToSession(session, clientIp, requestKey);
          session.requestKey = requestKey;
        }

        return { session };
      })();

      inflightSessionStarts.set(requestKey, startPromise);
      let startOutcome;
      try {
        startOutcome = await startPromise;
      } finally {
        if (inflightSessionStarts.get(requestKey) === startPromise) {
          inflightSessionStarts.delete(requestKey);
        }
      }

      if (startOutcome?.busyReason) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
        res.setHeader('Retry-After', '2');
        res.end(startOutcome.busyReason);
        return true;
      }

      const session = startOutcome.session;
      try {
        await sendPlaylist(req, res, session);
      } catch (playlistErr) {
        if (createdSessionId || !fs.existsSync(session.playlistPath)) {
          destroyHlsSession(session.id);
        }
        throw playlistErr;
      }
      return true;
    } catch (err) {
      if (err?.message === 'HLS session replaced') {
        if (!res.headersSent) {
          res.statusCode = 409;
          res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
        }
        res.end('HLS session replaced');
        return true;
      }
      console.warn(`[VDP][HLS] Ошибка плейлиста (start=${startSec}): ${err.message}`);
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
      }
      res.end(err.message || 'HLS stream error');
      return true;
    }
  }

  return false;
}
