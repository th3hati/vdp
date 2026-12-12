import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createBoundedCache } from './torboxClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const probeCache = createBoundedCache(500);
const persistentProbeEntries = new Map();
const MAX_PERSISTENT_PROBE_ENTRIES = 500;
let probeFlushTimer = null;

function getProbeCacheFilePath() {
  if (process.env.VITEST && !process.env.VDP_PROBE_CACHE_DIR) {
    return null;
  }
  const dir = process.env.VDP_PROBE_CACHE_DIR
    ? path.resolve(process.env.VDP_PROBE_CACHE_DIR)
    : path.join(__dirname, '.cache');
  return path.join(dir, 'probe-cache.json');
}

function loadPersistentProbeCache() {
  const filePath = getProbeCacheFilePath();
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (k && v && typeof v === 'object' && (v.duration > 0 || v.videoCodec)) {
        persistentProbeEntries.set(k, v);
        probeCache.set(k, v);
      }
    }
  } catch {}
}

loadPersistentProbeCache();

function scheduleProbeCacheFlush() {
  const filePath = getProbeCacheFilePath();
  if (!filePath) return;
  if (probeFlushTimer) return;
  probeFlushTimer = setTimeout(() => {
    probeFlushTimer = null;
    try {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const obj = Object.fromEntries(persistentProbeEntries.entries());
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch {}
  }, 1500);
  probeFlushTimer.unref?.();
}

export function setProbeCacheEntry(streamUrl, info, mediaKey = '') {
  if (!info) return;
  if (streamUrl) {
    probeCache.set(streamUrl, info);
  }
  if (mediaKey) {
    probeCache.set(mediaKey, info);
    if (persistentProbeEntries.has(mediaKey)) {
      persistentProbeEntries.delete(mediaKey);
    } else if (persistentProbeEntries.size >= MAX_PERSISTENT_PROBE_ENTRIES) {
      const oldest = persistentProbeEntries.keys().next().value;
      if (oldest !== undefined) persistentProbeEntries.delete(oldest);
    }
    persistentProbeEntries.set(mediaKey, info);
    scheduleProbeCacheFlush();
  }
}

const inflightProbes = new Map();
export const ffmpegHeaderWaiters = new Map();

function parseAudioChannelsFromDetails(details = '') {
  if (!details) return 0;
  if (/\bmono\b/i.test(details)) return 1;
  if (/\bstereo\b/i.test(details)) return 2;
  if (/\bquad\b/i.test(details)) return 4;
  const chMatch = details.match(/\b(\d+)\s+channels?\b/i);
  if (chMatch) return parseInt(chMatch[1], 10) || 0;
  const layoutMatch = details.match(/\b(\d+)\.(\d+)(?:\([^)]*\))?\b/);
  if (layoutMatch) {
    return (parseInt(layoutMatch[1], 10) || 0) + (parseInt(layoutMatch[2], 10) || 0);
  }
  return 0;
}

export function notifyFfmpegHeaderWaiters(streamUrl, info) {
  const waiters = ffmpegHeaderWaiters.get(streamUrl);
  if (waiters) {
    ffmpegHeaderWaiters.delete(streamUrl);
    for (const resolve of waiters) {
      resolve(info);
    }
  }
}

export function parseFfmpegStderrHeader(stderrText) {
  const durMatch = stderrText.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!durMatch) return null;

  const hours = parseInt(durMatch[1], 10) || 0;
  const mins = parseInt(durMatch[2], 10) || 0;
  const secs = parseFloat(durMatch[3]) || 0;
  const duration = hours * 3600 + mins * 60 + secs;
  if (duration <= 0) return null;

  const inputSection = stderrText.split(/Output #0/i)[0] || stderrText;
  const vidLineMatch = inputSection.match(/Stream #0:\d+[^:]*:\s*Video:\s*([^\r\n]+)/i);
  const vidDetails = vidLineMatch ? vidLineMatch[1] : '';
  const vidMatch = vidDetails.match(/^([a-zA-Z0-9_]+)/i);
  const videoCodec = vidMatch ? vidMatch[1].toLowerCase() : 'h264';
  const profileMatch = vidDetails.match(/^[a-zA-Z0-9_]+\s*\(([^)]+)\)/i);
  const videoProfile = profileMatch ? profileMatch[1].toLowerCase() : '';
  const pixFmtMatch = vidDetails.match(/\b(yuv[a-z0-9_]+|nv12|p010[a-z]*|rgb[a-z0-9_]*|bgr[a-z0-9_]*|gbr[a-z0-9_]*)\b/i);
  const pixFmt = pixFmtMatch ? pixFmtMatch[1].toLowerCase() : '';

  const audioStreams = [];
  const subtitleStreams = [];
  const chapters = [];
  const lines = inputSection.split(/\r?\n/);
  let currentAudio = null;
  let currentSub = null;
  let currentChapter = null;

  const flushOpen = () => {
    if (currentAudio) {
      audioStreams.push(currentAudio);
      currentAudio = null;
    }
    if (currentSub) {
      subtitleStreams.push(currentSub);
      currentSub = null;
    }
    if (currentChapter) {
      chapters.push(currentChapter);
      currentChapter = null;
    }
  };

  for (const line of lines) {
    const chapterMatch = line.match(
      /^\s*Chapter #0:\d+:\s*start\s+([\d.]+),\s*end\s+([\d.]+)/i
    );
    if (chapterMatch) {
      flushOpen();
      const startTime = parseFloat(chapterMatch[1]);
      const endTime = parseFloat(chapterMatch[2]);
      if (Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime) {
        currentChapter = { startTime, endTime, title: '' };
      }
      continue;
    }

    const audioMatch = line.match(
      /Stream #0:\d+([^:]*):\s*Audio:\s*([a-zA-Z0-9_]+)(.*)/i
    );
    if (audioMatch) {
      flushOpen();
      const langMatch = audioMatch[1].match(/\(([a-zA-Z]{2,3})\)/i);
      const details = audioMatch[3] || '';
      currentAudio = {
        audioIndex: audioStreams.length,
        codec: (audioMatch[2] || '').toLowerCase(),
        lang: (langMatch ? langMatch[1] : '').toLowerCase(),
        channels: parseAudioChannelsFromDetails(details),
        title: '',
      };
      continue;
    }

    const subMatch = line.match(
      /Stream #0:(\d+)([^:]*):\s*Subtitle:\s*([a-zA-Z0-9_]+)(.*)/i
    );
    if (subMatch) {
      flushOpen();
      const streamIdx = parseInt(subMatch[1], 10);
      const subCodec = (subMatch[3] || '').toLowerCase();
      // Filter out bitmap image-based subtitles like PGS/VobSub which cannot be directly converted to text WebVTT
      if (!['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'pgs'].includes(subCodec)) {
        const langMatch = subMatch[2].match(/\(([a-zA-Z]{2,3})\)/i);
        currentSub = {
          subIndex: streamIdx,
          codec: subCodec,
          lang: (langMatch ? langMatch[1] : '').toLowerCase(),
          title: '',
        };
      }
      continue;
    }

    if (/^\s*Stream #0:/i.test(line)) {
      flushOpen();
      continue;
    }

    const titleMatch = line.match(/^\s+title\s*:\s*(.+)$/i);
    if (titleMatch) {
      const cleanTitle = titleMatch[1].trim();
      if (currentAudio) {
        currentAudio.title = currentAudio.title
          ? `${currentAudio.title} ${cleanTitle}`.trim()
          : cleanTitle;
      } else if (currentSub) {
        currentSub.title = currentSub.title
          ? `${currentSub.title} ${cleanTitle}`.trim()
          : cleanTitle;
      } else if (currentChapter) {
        currentChapter.title = cleanTitle;
      }
    }
  }
  flushOpen();

  return {
    duration,
    videoCodec,
    pixFmt,
    videoProfile,
    audioStreams,
    subtitleStreams,
    chapters,
  };
}

export function probeStreamInfo(streamUrl, mediaKey = '') {
  if (mediaKey && probeCache.has(mediaKey)) {
    const hit = probeCache.get(mediaKey);
    if (streamUrl) probeCache.set(streamUrl, hit);
    return Promise.resolve(hit);
  }
  if (probeCache.has(streamUrl)) {
    const hit = probeCache.get(streamUrl);
    if (mediaKey) setProbeCacheEntry(streamUrl, hit, mediaKey);
    return Promise.resolve(hit);
  }
  const inflightKey = mediaKey || streamUrl;
  if (inflightProbes.has(inflightKey)) {
    return inflightProbes.get(inflightKey);
  }

  // If ffmpeg is already opening this exact stream, wait briefly for its stderr header first
  if (ffmpegHeaderWaiters.has(streamUrl)) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve((mediaKey && probeCache.get(mediaKey)) || probeCache.get(streamUrl) || null);
      }, 14000);
      ffmpegHeaderWaiters.get(streamUrl).push((info) => {
        clearTimeout(timer);
        if (info && mediaKey) setProbeCacheEntry(streamUrl, info, mediaKey);
        resolve(info);
      });
    });
  }

  const promise = new Promise((resolve) => {
    const proc = spawn(
      'ffprobe',
      [
        '-rw_timeout',
        '10000000',
        '-seekable',
        '1',
        '-analyzeduration',
        '350000',
        '-probesize',
        '350000',
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        '-show_chapters',
        streamUrl,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
    );

    let out = '';
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve((mediaKey && probeCache.get(mediaKey)) || probeCache.get(streamUrl) || null);
    }, 14000);

    proc.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });

    proc.on('close', () => {
      clearTimeout(timer);
      inflightProbes.delete(inflightKey);
      if (mediaKey && probeCache.has(mediaKey)) {
        const hit = probeCache.get(mediaKey);
        probeCache.set(streamUrl, hit);
        resolve(hit);
        return;
      }
      if (probeCache.has(streamUrl)) {
        const hit = probeCache.get(streamUrl);
        if (mediaKey) setProbeCacheEntry(streamUrl, hit, mediaKey);
        resolve(hit);
        return;
      }
      try {
        const parsed = JSON.parse(out);
        const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
        const videoStream = streams.find((s) => s.codec_type === 'video');

        let duration = parseFloat(parsed?.format?.duration || '0') || 0;
        if (duration <= 0 && videoStream?.duration) {
          duration = parseFloat(videoStream.duration) || 0;
        }
        if (duration <= 0 && videoStream?.tags?.DURATION) {
          const durMatch = videoStream.tags.DURATION.match(/(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
          if (durMatch) {
            duration = parseInt(durMatch[1], 10) * 3600 + parseInt(durMatch[2], 10) * 60 + parseFloat(durMatch[3]);
          }
        }

        const audioStreams = streams
          .filter((s) => s.codec_type === 'audio')
          .map((s, idx) => ({
            audioIndex: idx,
            codec: (s.codec_name || '').toLowerCase(),
            lang: (s.tags?.language || '').toLowerCase(),
            channels: typeof s.channels === 'number' && s.channels > 0 ? s.channels : 0,
            title: s.tags?.title || '',
          }));
        const subtitleStreams = streams
          .filter((s) => s.codec_type === 'subtitle' && !['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'pgs'].includes(s.codec_name))
          .map((s) => ({
            subIndex: typeof s.index === 'number' ? s.index : 0,
            codec: (s.codec_name || '').toLowerCase(),
            lang: (s.tags?.language || '').toLowerCase(),
            title: s.tags?.title || '',
          }));
        const chapters = Array.isArray(parsed?.chapters)
          ? parsed.chapters
              .map((c) => {
                const startTime = parseFloat(c?.start_time ?? '0');
                const endTime = parseFloat(c?.end_time ?? '0');
                const title = String(c?.tags?.title || '').trim();
                return Number.isFinite(startTime) && Number.isFinite(endTime) && endTime > startTime
                  ? { startTime, endTime, title }
                  : null;
              })
              .filter(Boolean)
          : [];

        const info = {
          duration,
          videoCodec: (videoStream?.codec_name || 'h264').toLowerCase(),
          pixFmt: (videoStream?.pix_fmt || '').toLowerCase(),
          videoProfile: (videoStream?.profile || '').toLowerCase(),
          audioStreams,
          subtitleStreams,
          chapters,
        };
        if (duration > 0 || videoStream || audioStreams.length > 0) {
          setProbeCacheEntry(streamUrl, info, mediaKey);
        }
        resolve(info);
      } catch {
        resolve((mediaKey && probeCache.get(mediaKey)) || probeCache.get(streamUrl) || null);
      }
    });
  });

  inflightProbes.set(inflightKey, promise);
  return promise;
}

const VOICE_ALIAS_MAP = {
  'студийная банда': ['studioband', 'studio band', 'студийная банда'],
  'реанимедиа': ['reanimedia', 'реанимедиа'],
  'дубляж кинопоиск': ['sofcj', 'кинопоиск', 'kp'],
  'kansai studio': ['kansai', 'кансай'],
  'shiza project': ['shiza', 'шиза'],
  'dream cast': ['dream cast', 'dreamcast'],
  'jam club': ['jam club', 'jam'],
  'force media': ['force media', 'forcemedia'],
  'flarrow films': ['flarrow'],
  'hdrezka studio': ['hdrezka', 'rezka'],
  'red head sound': ['red head sound', 'rhs'],
  'кубик в кубе': ['kubik', 'кубик'],
  'kazé': ['kaze', 'kazé'],
  'peppermint anime': ['peppermint'],
  'ksm anime': ['ksm'],
  'немецкий дубляж': ['german dub', 'ger dub', 'gerdub', 'deutsch dub', 'synchro'],
  'дубляж': ['дубляж', 'dub', 'дб'],
  'многоголосый': ['многоголос', 'mvo', 'пм'],
  'двухголосый': ['двухголос', 'dvo'],
  'одноголосый': ['одноголос', 'vo'],
  'авторский': ['авторск', 'avo', 'лп'],
  'оригинал': ['оригинал', 'original', 'orig'],
};

const GENERIC_VOICE_LABELS = new Set([
  'дубляж',
  'многоголосый',
  'двухголосый',
  'одноголосый',
  'авторский',
  'оригинал',
  'стандартная озвучка',
  'украинская озвучка',
  'английская озвучка',
  'немецкая озвучка',
  'немецкий дубляж',
  'польская озвучка',
  'японский',
  'german dl',
  'german ml',
]);

export function isGenericVoiceLabel(voice) {
  return GENERIC_VOICE_LABELS.has(String(voice || '').toLowerCase().trim());
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordMatch(hay, term) {
  if (!hay || !term) return false;
  const pat = new RegExp(`(?:^|[^a-zа-яё0-9])${escapeRegExp(term)}(?:[^a-zа-яё0-9]|$)`, 'i');
  return pat.test(hay);
}

export function matchesRequestedVoice(track, requestedVoice) {
  if (!requestedVoice) return false;
  const hay = `${track.title || ''} ${track.studioTitle || ''}`.toLowerCase();
  const needle = requestedVoice.toLowerCase().trim();
  if (!needle) return false;
  if (hasWordMatch(hay, needle) || (needle.length >= 4 && hay.includes(needle))) return true;
  const compactHay = hay.replace(/[\s_-]+/g, '');
  const compactNeedle = needle.replace(/[\s_-]+/g, '');
  if (compactNeedle.length >= 4 && compactHay.includes(compactNeedle)) return true;
  const aliases = VOICE_ALIAS_MAP[needle];
  if (aliases && aliases.some((a) => hasWordMatch(hay, a))) return true;
  return false;
}

export function normalizeLangTag(rawLang) {
  return (rawLang || '').toLowerCase().trim().split(/[-_]/)[0];
}

function isUntaggedLang(tag) {
  return !tag || tag === 'und' || tag === 'unk' || tag === 'mul' || tag === 'zxx';
}

const NON_RU_TITLE_LANG_REGEX =
  /(?:^|[^a-zа-яё0-9])(eng|english|en|jap|jpn|japanese|orig|original|ukr|ukrainian|pol|polish|ger|deu|german|deutsch|fre|fra|french|français|spa|spanish|español|ita|italian|italiano|por|portuguese|português|kor|korean|chi|zho|chinese|ara|arabic|tur|turkish|hin|hindi|tha|thai|vie|vietnamese|ind|indonesian|dut|nld|dutch|swe|swedish|dan|danish|fin|finnish|nor|norwegian|cze|ces|czech|hun|hungarian|rum|ron|romanian|gre|ell|greek|heb|hebrew)(?:[^a-zа-яё0-9]|$)/i;

function isTrackExplicitlyLang(track, langCodes, titleRegex, excludeRegex) {
  const tag = normalizeLangTag(track.lang);
  const title = (track.title || '').toLowerCase();
  if (langCodes.includes(tag)) return true;
  if (!isUntaggedLang(tag) && !langCodes.includes(tag)) {
    return false;
  }
  if (excludeRegex && excludeRegex.test(title)) {
    return false;
  }
  return titleRegex.test(title);
}

const RU_TRACK_REGEX =
  /(?:^|[^a-zа-яё0-9])(ru|rus|russian|рус|русск[а-яё]*|дубляж|многоголос[а-яё]*|двухголос[а-яё]*|одноголос[а-яё]*|anilibria|анилибрия|studioband|studio\s*band|студийная\s*банда|anidub|jam\s*club|dream\s*cast|dreamcast|shiza|tvshows|lostfilm|hdrezka|red\s*head\s*sound|кубик\s*в\s*кубе|пифагор|невафильм|мосфильм|реанимедиа|reanimedia|kansai)(?:[^a-zа-яё0-9]|$)/i;

const UK_TRACK_REGEX =
  /(?:^|[^a-zа-яёіїєґ0-9])(ukr|ukrainian|ua|укр|українськ[а-яёіїєґ]*|украинск[а-яё]*|аманогава|amanogawa|unimay|fanvoxua|dniprofilm)(?:[^a-zа-яёіїєґ0-9]|$)/i;

const DE_TRACK_REGEX =
  /^\s*\[?de\]?\s*$|(?<![a-zа-яё0-9])(ger|deu|german|deutsch|deutsche|deutscher|gerdub|synchro|немецк[а-яё]*|kaz[eé]|peppermint|animoon|leonine|polyband|nipponart)(?![a-zа-яё0-9é])/i;

const PL_TRACK_REGEX =
  /(?:^|[^a-z0-9])(pol|polish|lektor|polski|dubbing\s*pl)(?:[^a-z0-9]|$)/i;

const JA_TRACK_REGEX =
  /(?:^|[^a-zа-яё0-9])(jap|jpn|japanese|япон[а-яё]*|orig|original)(?:[^a-zа-яё0-9]|$)/i;

const EN_TRACK_REGEX =
  /(?:^|[^a-z0-9])(eng|english|orig|original)(?:[^a-z0-9]|$)/i;

export function trackMatchesRequestedLang(track, requestedLang = 'ru') {
  if (!track) return false;
  if (requestedLang === 'ru') {
    const tag = normalizeLangTag(track.lang);
    const title = (track.title || '').toLowerCase();
    const cleanTitle = title.replace(/\(\s*внешняя\s*\)/gi, '').trim();
    if (['ru', 'rus', 'russian'].includes(tag)) return true;
    if (!isUntaggedLang(tag)) {
      if (/немецк|япон|украин|україн|польск|английск/i.test(cleanTitle)) return false;
      return RU_TRACK_REGEX.test(cleanTitle) || /[а-яА-ЯёЁ]/.test(cleanTitle);
    }
    if (RU_TRACK_REGEX.test(cleanTitle) || /(?:^|[^a-zа-яё0-9])внешняя(?:[^a-zа-яё0-9]|$)/i.test(title)) return true;
    if (
      /(?:^|[^a-zа-яё0-9])dub(?:bed)?(?:[^a-zа-яё0-9]|$)/i.test(cleanTitle) &&
      !NON_RU_TITLE_LANG_REGEX.test(cleanTitle)
    ) {
      return true;
    }
    return false;
  }
  if (requestedLang === 'uk') {
    return isTrackExplicitlyLang(track, ['uk', 'ukr', 'ua', 'ukrainian'], UK_TRACK_REGEX);
  }
  if (requestedLang === 'de') {
    return isTrackExplicitlyLang(track, ['de', 'ger', 'deu', 'german'], DE_TRACK_REGEX);
  }
  if (requestedLang === 'pl') {
    return isTrackExplicitlyLang(track, ['pl', 'pol', 'polish'], PL_TRACK_REGEX);
  }
  if (requestedLang === 'ja') {
    return isTrackExplicitlyLang(track, ['ja', 'jpn', 'japanese'], JA_TRACK_REGEX);
  }
  if (requestedLang === 'en') {
    return isTrackExplicitlyLang(track, ['en', 'eng', 'english'], EN_TRACK_REGEX);
  }
  return false;
}

export function findTrackByVoice(tracks = [], requestedVoice = '', requestedLang = '') {
  if (!requestedVoice || !tracks.length) return null;
  if (requestedLang) {
    const langAndVoice = tracks.find(
      (a) => matchesRequestedVoice(a, requestedVoice) && trackMatchesRequestedLang(a, requestedLang)
    );
    if (langAndVoice) return langAndVoice;
    if (isGenericVoiceLabel(requestedVoice)) {
      return null;
    }
  }
  return tracks.find((a) => matchesRequestedVoice(a, requestedVoice)) || null;
}

export function pickAudioStreamIndex(audioStreams = [], requestedLang = 'ru', requestedVoice = '') {
  if (!audioStreams.length) return 0;

  if (requestedVoice) {
    const byVoice = findTrackByVoice(audioStreams, requestedVoice, requestedLang);
    if (byVoice) return byVoice.audioIndex;
  }

  if (requestedLang === 'ru') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'ru'));
    if (found) return found.audioIndex;
    if (audioStreams.length > 1) {
      const nonOriginal = audioStreams.find((a) => {
        const l = normalizeLangTag(a.lang);
        const t = (a.title || '').toLowerCase();
        return isUntaggedLang(l) && !NON_RU_TITLE_LANG_REGEX.test(t);
      });
      if (nonOriginal) return nonOriginal.audioIndex;
    }
  } else if (requestedLang === 'uk') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'uk'));
    if (found) return found.audioIndex;
  } else if (requestedLang === 'de') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'de'));
    if (found) return found.audioIndex;
  } else if (requestedLang === 'pl') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'pl'));
    if (found) return found.audioIndex;
  } else if (requestedLang === 'ja') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'ja'));
    if (found) return found.audioIndex;
    if (audioStreams.length > 1) {
      const last = audioStreams[audioStreams.length - 1];
      if (isUntaggedLang(normalizeLangTag(last.lang))) {
        return last.audioIndex;
      }
    }
  } else if (requestedLang === 'en') {
    const found = audioStreams.find((a) => trackMatchesRequestedLang(a, 'en'));
    if (found) return found.audioIndex;
    if (audioStreams.length > 1) {
      const last = audioStreams[audioStreams.length - 1];
      if (isUntaggedLang(normalizeLangTag(last.lang))) {
        return last.audioIndex;
      }
    }
  }

  return 0;
}


export function parseClientCaps(rawCaps = '') {
  const parts = new Set(
    String(rawCaps || '')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return {
    hevc: parts.has('hevc') || parts.has('h265'),
    hi10: parts.has('hi10') || parts.has('10bit'),
    av1: parts.has('av1'),
  };
}

export function isVideoBrowserCompatible(probe, baseName, ext, clientCaps = {}) {
  if (!probe) {
    if (ext === '.avi' || ext === '.wmv') return false;
    if (/\b(vp9|vp8|mpeg4|xvid|divx|wmv|vc-?1|mpeg2|hi422p?|hi444p?|yuv422p?|yuv444p?)\b/i.test(baseName)) {
      return false;
    }
    const isHevcName = /\b(hevc|x265|h\.?265)\b/i.test(baseName);
    const isAv1Name = /\bav1\b/i.test(baseName);
    const is10BitName = /\b(10[-.\s]?bit|hi10p?|yuv420p10\w*|p10)\b|(?:avc|h\.?264|x264|hevc|x265)[-_\s.]*10\b/i.test(baseName);
    if (isHevcName && !clientCaps.hevc) return false;
    if (isAv1Name && !clientCaps.av1) return false;
    if (is10BitName && !clientCaps.hi10) return false;
    return true;
  }
  const codec = (probe.videoCodec || '').toLowerCase();
  const pixFmt = (probe.pixFmt || '').toLowerCase();
  const profile = (probe.videoProfile || '').toLowerCase();
  const isH264 = codec === 'h264' || codec === 'avc1';
  const isHevc = codec === 'hevc' || codec === 'h265' || codec === 'hvc1' || codec === 'hev1';
  const isAv1 = codec === 'av1';
  const is10Bit = /10/.test(profile) || pixFmt.includes('10');
  const isSubsampledHighBit = pixFmt.includes('422') || pixFmt.includes('444');
  const isSupportedPix =
    !pixFmt ||
    pixFmt === 'yuv420p' ||
    pixFmt === 'nv12' ||
    pixFmt === 'yuvj420p' ||
    (is10Bit && Boolean(clientCaps.hi10) && !isSubsampledHighBit);
  const codecOk = isH264 || (isHevc && Boolean(clientCaps.hevc)) || (isAv1 && Boolean(clientCaps.av1));
  return codecOk && isSupportedPix && (!is10Bit || Boolean(clientCaps.hi10));
}
