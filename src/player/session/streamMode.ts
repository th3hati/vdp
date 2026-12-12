import {
  getBrowserMediaCaps,
  type AudioLangCode,
  type BrowserMediaCaps,
  type ContainerAudioTrack,
  type ResolvedTorrentStream,
} from '../../utils/torrentResolver';
import type { StreamMode, StreamSource } from '../core/types';
import { canSeekNatively } from '../core/timeline';

const TITLE_ALWAYS_TRANSCODE_RE = /\b(vp9|vp8|mpeg4|xvid|divx|wmv|hi422p?|hi444p?|yuv422p?|yuv444p?|avi)\b/i;
const TITLE_HEVC_RE = /\b(hevc|x265|h\.?265)\b/i;
const TITLE_AV1_RE = /\bav1\b/i;
const TITLE_10BIT_RE =
  /\b(10[-.\s]?bit|hi10p?|yuv420p10\w*|p10)\b|(?:avc|h\.?264|x264|hevc|x265)[-_\s.]*10\b/i;

// HLS playlists are served by the same backend; treating them as 'external' made the player
// seek natively on a non-seekable remux and restart from 0.
function isServerStreamUrl(url: string): boolean {
  return url.includes('/api/torrent/stream') || url.includes('/api/torrent/hls/');
}

export interface ProbeMetaPayload {
  ok?: boolean;
  isMp4?: boolean;
  duration?: number;
  videoCodec?: string;
  pixFmt?: string;
  videoProfile?: string;
  needsTranscode?: boolean;
  audioStreams?: ContainerAudioTrack[];
}

export function resolveInitialStreamMode(
  stream: Pick<ResolvedTorrentStream, 'isMp4' | 'title'>,
  probeUrl: string,
  audioIdx?: number | null,
  voiceover?: string | null,
  caps: BrowserMediaCaps = getBrowserMediaCaps()
): StreamMode {
  if (!isServerStreamUrl(probeUrl)) {
    return 'external';
  }
  const title = stream.title || '';
  const isHevc = TITLE_HEVC_RE.test(title);
  const isAv1 = TITLE_AV1_RE.test(title);
  const is10Bit = TITLE_10BIT_RE.test(title);
  if (
    TITLE_ALWAYS_TRANSCODE_RE.test(title) ||
    (isHevc && !caps.hevc) ||
    (isAv1 && !caps.av1) ||
    (is10Bit && !caps.hi10)
  ) {
    return 'transcode';
  }
  if (
    isHevc ||
    isAv1 ||
    is10Bit ||
    !stream.isMp4 ||
    typeof audioIdx === 'number' ||
    Boolean(voiceover && voiceover.trim())
  ) {
    return 'remux';
  }
  return 'direct';
}

export function resolveStreamModeFromMeta(
  meta: ProbeMetaPayload,
  streamUrl: string,
  audioIndex: number | null,
  voiceover: string | null,
  caps: BrowserMediaCaps = getBrowserMediaCaps()
): StreamMode {
  if (!isServerStreamUrl(streamUrl)) {
    return 'external';
  }
  if (streamUrl.includes('transcode=1') || meta.needsTranscode) {
    return 'transcode';
  }
  const pixFmt = (meta.pixFmt || '').toLowerCase();
  const is10BitProfile = /10/.test(meta.videoProfile || '') || pixFmt.includes('10');
  const isSubsampled = pixFmt.includes('422') || pixFmt.includes('444');
  const isUnsupportedPixFmt =
    Boolean(pixFmt) &&
    !['yuv420p', 'nv12', 'yuvj420p'].includes(pixFmt) &&
    !(is10BitProfile && caps.hi10 && !isSubsampled);
  const codec = (meta.videoCodec || '').toLowerCase();
  const isH264 = !codec || codec === 'h264' || codec === 'avc1';
  const isHevc = codec === 'hevc' || codec === 'h265' || codec === 'hvc1' || codec === 'hev1';
  const isAv1 = codec === 'av1';
  const codecOk = isH264 || (isHevc && caps.hevc) || (isAv1 && caps.av1);
  if (isUnsupportedPixFmt || (is10BitProfile && !caps.hi10) || !codecOk) {
    return 'transcode';
  }
  if (isHevc || isAv1 || is10BitProfile || !meta.isMp4) {
    return 'remux';
  }
  if (
    (audioIndex !== null && audioIndex !== 0) ||
    Boolean(voiceover && voiceover.trim())
  ) {
    return 'remux';
  }
  const activeAudio = meta.audioStreams?.[0];
  const isAudioNative = Boolean(
    activeAudio && (activeAudio.codec === 'aac' || activeAudio.codec === 'mp3')
  );
  if (!isAudioNative || streamUrl.includes('/api/torrent/hls/')) {
    return 'remux';
  }
  return 'direct';
}

export function buildStreamSource(
  buildUrl: (startSec: number) => string,
  mode: StreamMode,
  requestedStartSec: number,
  generation: number
): StreamSource {
  const startPos = Math.max(0, Math.floor(requestedStartSec));
  if (canSeekNatively(mode)) {
    return {
      url: buildUrl(0),
      mode,
      offsetSec: 0,
      startAtSec: startPos,
      generation,
    };
  }
  return {
    url: buildUrl(startPos),
    mode,
    offsetSec: startPos,
    startAtSec: 0,
    generation,
  };
}

export function detectProbedLanguages(audioStreams: ContainerAudioTrack[]): AudioLangCode[] {
  const LANG_CODES: AudioLangCode[] = ['ru', 'uk', 'en', 'de', 'ja', 'pl'];
  const detected = new Set<AudioLangCode>();
  for (const track of audioStreams) {
    const l = (track.lang || '').toLowerCase().trim().split(/[-_]/)[0];
    const t = (track.title || '').toLowerCase();
    for (const code of LANG_CODES) {
      if (code === 'ru' && (['ru', 'rus', 'russian'].includes(l) || /\b(rus|russian|рус|дубляж|anilibria|studioband|anidub|lostfilm|hdrezka|rhs|red\s*head\s*sound|кубик)\b/i.test(t))) {
        detected.add('ru');
      } else if (code === 'uk' && (['uk', 'ukr', 'ua', 'ukrainian'].includes(l) || /\b(ukr|ukrainian|укр)\b/i.test(t))) {
        detected.add('uk');
      } else if (code === 'en' && (['en', 'eng', 'english'].includes(l) || /\b(eng|english|orig|original)\b/i.test(t))) {
        detected.add('en');
      } else if (code === 'de' && (['de', 'ger', 'deu', 'german'].includes(l) || /немецк/i.test(t) || /^\s*\[?de\]?\s*$/i.test(t) || /\b(ger|deu|german|deutsch|deutsche|deutscher|gerdub|synchro)\b/i.test(t))) {
        detected.add('de');
      } else if (code === 'ja' && (['ja', 'jpn', 'japanese'].includes(l) || /\b(jpn|jap|japanese|япон)\b/i.test(t))) {
        detected.add('ja');
      } else if (code === 'pl' && (['pl', 'pol', 'polish'].includes(l) || /\b(pol|polish|lektor|polski)\b/i.test(t))) {
        detected.add('pl');
      }
    }
  }
  return Array.from(detected);
}
