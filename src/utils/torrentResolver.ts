import {
  CUB_TMDB_KEY,
  createBoundedCache,
  type CubCatalogItem,
  type DiscoverFilterParams,
  type RandomFilterConfig,
  type RecommendationSeed,
  type ResolvedMediaMetadata,
  type SeasonEpisodeItem,
  type SeriesSeasonInfo,
  type SidebarSectionKey,
  DEFAULT_RANDOM_CONFIG,
  fetchDiscoverCatalog,
  fetchFilteredDiscoverCatalog,
  fetchPersonalizedRecommendations,
  fetchRandomCatalogItem,
  fetchSeasonEpisodes,
  fetchSectionHighlightRows,
  findTmdbGenreIdByName,
  parseCubContentPayload,
  resolveMediaMetadata,
} from './catalogApi';
import { getCachedGlobalAppConfig } from './appConfig';
import {
  type AudioLangCode,
  type ContainerAudioTrack,
  type ContainerSubtitleTrack,
  LANGUAGE_LABELS,
  type VoiceoverGroup,
  deriveTrackVoiceoverHint,
  extractVoiceoverLabel,
  extractVoiceoverLabels,
  formatAudioTrackLabel,
  getLocalizedAudioLanguageLabel,
  groupStreamsByVoiceover,
  inferSingleStudioFromStreamTitle,
  isFallbackVoiceoverLabel,
  localizeVoiceoverLabel,
  matchesContainerAudioLang,
  parseLanguages,
} from './voiceover';
import {
  animeKitsuCache,
  fetchAniLibriaStreams,
  getAnimeKitsuEpisodeInfo,
  selectAniLibriaRelease,
} from './anilibria';
import { fetchJacredStreams } from './jacred';
import { getTorboxApiKey } from './storage';

export {
  CUB_TMDB_KEY,
  DEFAULT_RANDOM_CONFIG,
  LANGUAGE_LABELS,
  createBoundedCache,
  deriveTrackVoiceoverHint,
  extractVoiceoverLabel,
  extractVoiceoverLabels,
  fetchDiscoverCatalog,
  fetchFilteredDiscoverCatalog,
  fetchPersonalizedRecommendations,
  fetchRandomCatalogItem,
  fetchSeasonEpisodes,
  fetchSectionHighlightRows,
  findTmdbGenreIdByName,
  formatAudioTrackLabel,
  getAnimeKitsuEpisodeInfo,
  getLocalizedAudioLanguageLabel,
  groupStreamsByVoiceover,
  inferSingleStudioFromStreamTitle,
  isFallbackVoiceoverLabel,
  localizeVoiceoverLabel,
  matchesContainerAudioLang,
  parseCubContentPayload,
  parseLanguages,
  resolveMediaMetadata,
  selectAniLibriaRelease,
};
export type {
  AudioLangCode,
  ContainerAudioTrack,
  ContainerSubtitleTrack,
  CubCatalogItem,
  DiscoverFilterParams,
  RandomFilterConfig,
  RecommendationSeed,
  ResolvedMediaMetadata,
  SeasonEpisodeItem,
  SeriesSeasonInfo,
  SidebarSectionKey,
  VoiceoverGroup,
};

export type VideoQualityTier = '4K' | '1080p' | '720p' | '480p';
export type TranscodeQualityHeight = 720 | 480 | 360 | 240 | 144;
export const TRANSCODE_QUALITY_OPTIONS: TranscodeQualityHeight[] = [720, 480, 360, 240, 144];

const QUALITY_TIER_HEIGHT: Record<VideoQualityTier, number> = {
  '4K': 2160,
  '1080p': 1080,
  '720p': 720,
  '480p': 480,
};

/**
 * Returns server-transcode presets strictly lower than the lowest available
 * native release quality, so we never synthesize 720p/480p when a native
 * release of that quality (or lower) already exists.
 */
export function getAvailableTranscodeHeights(
  nativeQualities: VideoQualityTier[],
  activeQuality?: VideoQualityTier | null
): TranscodeQualityHeight[] {
  const heights = nativeQualities.map((q) => QUALITY_TIER_HEIGHT[q]);
  if (activeQuality) {
    heights.push(QUALITY_TIER_HEIGHT[activeQuality]);
  }
  if (heights.length === 0) {
    return TRANSCODE_QUALITY_OPTIONS;
  }
  const minNativeHeight = Math.min(...heights);
  return TRANSCODE_QUALITY_OPTIONS.filter((h) => h < minNativeHeight);
}

export interface BrowserMediaCaps {
  hevc: boolean;
  hi10: boolean;
  av1: boolean;
}

let cachedBrowserMediaCaps: BrowserMediaCaps | null = null;

export function getBrowserMediaCaps(): BrowserMediaCaps {
  if (cachedBrowserMediaCaps) return cachedBrowserMediaCaps;
  if (typeof MediaSource === 'undefined' || typeof MediaSource.isTypeSupported !== 'function') {
    return { hevc: false, hi10: false, av1: false };
  }
  const safeSupport = (mime: string): boolean => {
    try {
      return MediaSource.isTypeSupported(mime);
    } catch {
      return false;
    }
  };
  const caps: BrowserMediaCaps = {
    hevc:
      safeSupport('video/mp4; codecs="hvc1.1.6.L120.90"') ||
      safeSupport('video/mp4; codecs="hev1.1.6.L120.90"'),
    hi10:
      safeSupport('video/mp4; codecs="hvc1.2.4.L120.90"') ||
      safeSupport('video/mp4; codecs="avc1.6e0028"'),
    av1: safeSupport('video/mp4; codecs="av01.0.08M.08"'),
  };
  cachedBrowserMediaCaps = caps;
  return caps;
}

export function serializeBrowserMediaCaps(caps: BrowserMediaCaps = getBrowserMediaCaps()): string {
  const list: string[] = [];
  if (caps.hevc) list.push('hevc');
  if (caps.hi10) list.push('hi10');
  if (caps.av1) list.push('av1');
  return list.join(',');
}

export interface ResolvedTorrentStream {
  infoHash: string;
  fileIdx?: number;
  filename?: string;
  title: string;
  fullTitle?: string;
  languages: AudioLangCode[];
  quality: VideoQualityTier;
  seeders: number;
  sizeText: string;
  sizeGb: number;
  isMp4: boolean;
  trackers: string[];
  debridUrl?: string;
  isDebridCached?: boolean;
  hasExternalAudio?: boolean;
  hasConfirmedRuAudio?: boolean;
}


export const QUALITY_ORDER: VideoQualityTier[] = ['4K', '1080p', '720p', '480p'];

function parseQuality(rawName: string, rawTitle: string): VideoQualityTier {
  const combined = `${rawName} ${rawTitle}`;
  if (/\b(2160p|4k|uhd)\b/i.test(combined)) return '4K';
  if (/\b(1080p|fhd)\b/i.test(combined)) return '1080p';
  if (/\b(720p|hd)\b/i.test(combined)) return '720p';
  return '480p';
}

function parseSeeders(rawTitle: string): number {
  const m = rawTitle.match(/👤\s*(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function parseSize(rawTitle: string): { sizeText: string; sizeGb: number } {
  const m = rawTitle.match(/💾\s*([\d.]+)\s*(GB|MB)/i);
  if (!m) return { sizeText: '', sizeGb: 999 };
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  const sizeGb = unit === 'MB' ? val / 1024 : val;
  return {
    sizeText: `${val} ${unit}`,
    sizeGb,
  };
}

const torrentStreamsCache = createBoundedCache<string, ResolvedTorrentStream[]>(100);

export function clearTorrentStreamsCache(): void {
  torrentStreamsCache.clear();
}

export function isStaticHostingOnly(): boolean {
  if (!import.meta.env.PROD) return false;
  if ((import.meta.env.VITE_API_BASE_URL || '').trim()) return false;
  if (import.meta.env.VITE_DISABLE_LOCAL_API === 'true') return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isLocalOrLan =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (isLocalOrLan || window.location.pathname.startsWith('/vdp')) {
      return false;
    }
    return true;
  }
  return false;
}

export function shouldUseDebridForStream(stream: ResolvedTorrentStream): boolean {
  if (!stream.isDebridCached) return false;
  if (isStaticHostingOnly()) return Boolean(stream.debridUrl);
  return true;
}

/**
 * Returns user-configured TorBox API key from localStorage (if any).
 * Server-side TORBOX_API_KEY acts as fallback when no user key is provided.
 */
function getCustomTorboxKey(): string {
  try {
    return typeof localStorage !== 'undefined'
      ? (localStorage.getItem('vdp_torbox_api_key_v1') || '').trim()
      : '';
  } catch {
    return '';
  }
}

async function fetchBackendTorboxCache(hashes: string[]): Promise<Record<string, { cached: boolean }>> {
  if (hashes.length === 0 || isStaticHostingOnly()) return {};
  try {
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const customKey = getCustomTorboxKey();
    const res = await fetch(
      `${apiBase}/api/torrent/checkcached?hashes=${encodeURIComponent(hashes.join(','))}`,
      {
        headers: customKey ? { 'X-Torbox-Key': customKey } : undefined,
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return {};
    const data = await res.json();
    return data?.cached && typeof data.cached === 'object' ? data.cached : {};
  } catch {
    return {};
  }
}

export function resolveAbsoluteEpisodeNumber(
  imdbId?: string | null,
  season?: number,
  episode?: number,
  seasons?: SeriesSeasonInfo[]
): number | undefined {
  if (!season || season <= 1 || !episode || episode <= 0) return undefined;
  const kitsuAbs = imdbId
    ? animeKitsuCache.get(imdbId)?.bySeasonEpisode.get(`${season}:${episode}`)?.absoluteEpisode
    : undefined;
  if (typeof kitsuAbs === 'number' && kitsuAbs > episode) {
    return kitsuAbs;
  }
  if (Array.isArray(seasons) && seasons.length > 0) {
    const prevSeasons = seasons.filter((s) => s.seasonNumber > 0 && s.seasonNumber < season);
    if (prevSeasons.length > 0 && prevSeasons.every((s) => s.episodeCount > 0)) {
      const offset = prevSeasons.reduce((sum, s) => sum + s.episodeCount, 0);
      if (offset > 0) return offset + episode;
    }
  }
  return undefined;
}

export async function preloadTorrentInBackend(
  infoHash: string,
  trackers: string[] = [],
  debridUrl?: string,
  season?: number,
  episode?: number,
  fileIdx?: number,
  filename?: string,
  absoluteEpisode?: number
): Promise<void> {
  if (!infoHash || !/^[a-f0-9]{40}$/i.test(infoHash.trim())) return;
  try {
    const params = new URLSearchParams();
    params.set('infoHash', infoHash.toLowerCase().trim());
    if (typeof fileIdx === 'number' && !Number.isNaN(fileIdx)) {
      params.set('fileIdx', String(fileIdx));
    }
    if (typeof season === 'number' && season > 0) {
      params.set('s', String(season));
    }
    if (typeof episode === 'number' && episode > 0) {
      params.set('e', String(episode));
    }
    if (
      typeof absoluteEpisode === 'number' &&
      typeof episode === 'number' &&
      absoluteEpisode > episode
    ) {
      params.set('absE', String(absoluteEpisode));
    }
    if (filename) {
      params.set('fn', filename);
    }
    if (debridUrl) {
      params.set('debridUrl', debridUrl);
    }
    for (const tr of trackers) {
      params.append('tr', tr);
    }
    const customKey = getCustomTorboxKey();
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    if (isStaticHostingOnly()) return;
    await fetch(`${apiBase}/api/torrent/preload?${params.toString()}`, {
      headers: customKey ? { 'X-Torbox-Key': customKey } : undefined,
    });
  } catch {}
}


async function fetchTorrentioRawStreams(
  typeSegment: string,
  idSegment: string,
  torboxKey: string
): Promise<{ ok: boolean; status: number; streams: any[] }> {
  const staticOnly = isStaticHostingOnly();
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

  // Prefer backend proxy so server-side TORBOX_API_KEY enriches [TB+] releases without exposing keys to the browser
  if (!staticOnly) {
    try {
      const proxyUrl = `${apiBase}/api/torrent/sources?type=${encodeURIComponent(typeSegment)}&id=${encodeURIComponent(idSegment)}`;
      const proxyRes = await fetch(proxyUrl, {
        headers: torboxKey ? { 'X-Torbox-Key': torboxKey } : undefined,
        signal: AbortSignal.timeout(8500),
      });
      if (proxyRes.ok) {
        const data = await proxyRes.json().catch(() => null);
        if (data?.ok && Array.isArray(data.streams)) {
          return { ok: true, status: proxyRes.status, streams: data.streams };
        }
      }
    } catch {}
  }

  const p2pUrl = `https://torrentio.strem.fun/language=russian,ukrainian,polish,german/stream/${typeSegment}/${idSegment}.json`;
  const url =
    staticOnly && torboxKey
      ? `https://torrentio.strem.fun/language=russian,ukrainian,polish,german|torbox=${encodeURIComponent(torboxKey)}/stream/${typeSegment}/${idSegment}.json`
      : p2pUrl;

  try {
    let res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok && url !== p2pUrl) {
      res = await fetch(p2pUrl, { signal: AbortSignal.timeout(8000) });
    }
    if (!res.ok) {
      return { ok: false, status: res.status, streams: [] };
    }
    const data = await res.json().catch(() => null);
    return {
      ok: true,
      status: res.status,
      streams: Array.isArray(data?.streams) ? data.streams : [],
    };
  } catch {
    return { ok: false, status: 0, streams: [] };
  }
}

export async function fetchTorrentStreams(
  imdbId: string,
  isSeries: boolean,
  season = 1,
  episode = 1,
  searchTitles?: string[],
  isAnime = false,
  releaseYear?: number
): Promise<ResolvedTorrentStream[]> {
  const torboxKey = getTorboxApiKey();
  const titleKey = searchTitles?.filter(Boolean).join('|').slice(0, 40) || '';
  const yearKey = typeof releaseYear === 'number' && releaseYear > 1900 ? `:${releaseYear}` : '';
  const cacheKey = `${torboxKey ? 'tb' : 'p2p'}:${imdbId}:${isSeries ? `${season}:${episode}` : 'movie'}:${isAnime ? 1 : 0}${yearKey}:${titleKey}`;
  if (torrentStreamsCache.has(cacheKey)) {
    return torrentStreamsCache.get(cacheKey)!;
  }

  const typeSegment = isSeries ? 'series' : 'movie';
  const idSegment = isSeries ? `${imdbId}:${season}:${episode}` : imdbId;

  const kitsuEp =
    isSeries && season > 1
      ? animeKitsuCache.get(imdbId)?.bySeasonEpisode.get(`${season}:${episode}`)
      : undefined;
  const absSegment =
    kitsuEp && kitsuEp.absoluteEpisode > episode
      ? `${imdbId}:1:${kitsuEp.absoluteEpisode}`
      : null;

  const kitsuSeasonAirDate = isSeries
    ? animeKitsuCache.get(imdbId)?.episodesBySeason.get(season)?.[0]?.airDate
    : undefined;

  const staticOnly = isStaticHostingOnly();
  const aniLibriaPromise =
    !staticOnly && isAnime && searchTitles && searchTitles.length > 0
      ? // AniLibria runs several sequential searches (up to ~14s); don't let it hold up playback
        Promise.race([
          fetchAniLibriaStreams(searchTitles, isSeries, season, kitsuSeasonAirDate),
          new Promise<ResolvedTorrentStream[]>((resolve) => setTimeout(() => resolve([]), 4000)),
        ])
      : Promise.resolve([]);

  const jacredPromise =
    !staticOnly && searchTitles && searchTitles.length > 0
      ? fetchJacredStreams(searchTitles, isSeries, season, isAnime, releaseYear)
      : Promise.resolve([]);

  const [primaryRes, absRes, aniLibriaStreams, jacredStreams] = await Promise.all([
    fetchTorrentioRawStreams(typeSegment, idSegment, torboxKey),
    absSegment ? fetchTorrentioRawStreams(typeSegment, absSegment, torboxKey) : Promise.resolve(null),
    aniLibriaPromise,
    jacredPromise,
  ]);

  const rawStreams: any[] = [...primaryRes.streams, ...(absRes?.streams || [])];

  if (
    !primaryRes.ok &&
    !(absRes && absRes.ok) &&
    aniLibriaStreams.length === 0 &&
    jacredStreams.length === 0
  ) {
    console.warn(`[VDP][Torrentio] Ошибка ответа Torrentio: HTTP ${primaryRes.status}`);
    return [];
  }

  const parsed: ResolvedTorrentStream[] = [];
  const seenHashes = new Set<string>();
  const seenStreamKeys = new Set<string>();

  for (const s of rawStreams) {
    let infoHash = typeof s.infoHash === 'string' ? s.infoHash.trim().toLowerCase() : '';
    let parsedFileIdx = typeof s.fileIdx === 'number' ? s.fileIdx : undefined;
    const rawUrl = typeof s.url === 'string' ? s.url : '';

    if (!infoHash && rawUrl) {
      const urlMatch = rawUrl.match(/\/resolve\/torbox\/[^/]+\/([a-f0-9]{40})\/[^/]*\/([^/]+)/i);
      if (urlMatch) {
        infoHash = urlMatch[1].toLowerCase();
        if (parsedFileIdx === undefined && /^\d+$/.test(urlMatch[2])) {
          parsedFileIdx = parseInt(urlMatch[2], 10);
        }
      }
    }

    if (!/^[a-f0-9]{40}$/.test(infoHash)) continue;
    const blockedHashes = getCachedGlobalAppConfig().blockedInfoHashes;
    if (blockedHashes.includes(infoHash)) continue;
    const streamKey = `${infoHash}:${parsedFileIdx ?? 'na'}`;
    if (seenStreamKeys.has(streamKey)) continue;
    seenStreamKeys.add(streamKey);

    const rawName = String(s.name || '');
    const rawTitle = String(s.title || '');
    const filename = String(s.behaviorHints?.filename || '');

    if (isSeries) {
      const titleLines = rawTitle.split('\n');
      const firstLine = titleLines[0] || '';
      const fileLine = filename || (titleLines.length >= 3 ? titleLines[1] : '');
      const extraSpinoffRe =
        /\b(break[\s._-]*time|re[\s._-]*petit|petit[\s._-]*chara|chibi|mini[\s._-]*anime|ncop|nced|перерыв)\b|(?:^|[\s._\-\[\(\/])(?:sp|special|ova|oad)[\s._-]?\d+(?:[\s._\-\]\)\/]|$)/i;
      const isPureSpecialRelease = /\[special\]/i.test(firstLine) && !/\[tv/i.test(firstLine);
      // Re-edited cuts renumber episodes (Re:Zero Director's Cut 05 = TV 8-9), and split
      // halves ("- 01A"/"- 01B") are only part of an episode: neither is the requested TV episode
      const altCutOrHalfRe =
        /\b(director'?s[\s._-]*cut|shin[\s._-]*henshuu(?:[\s._-]*ban)?)\b|[\s_-]0*\d{1,3}[ab](?=[\s._\[\(]|$)/i;
      if (extraSpinoffRe.test(fileLine) || altCutOrHalfRe.test(fileLine) || isPureSpecialRelease) {
        continue;
      }
    }

    const isDebridCached = /^\[TB\+\]/i.test(rawName);
    const debridUrl = isDebridCached && rawUrl ? rawUrl : undefined;

    const fullTitle = `${rawTitle}\n${filename}`.trim();
    const languages = parseLanguages(rawTitle, filename, isAnime);
    const quality = parseQuality(rawName, rawTitle);
    const seeders = parseSeeders(rawTitle);
    const { sizeText, sizeGb } = parseSize(rawTitle);
    const isMp4 = /\.mp4$/i.test(filename) || /\bmp4\b/i.test(rawTitle);
    const hasExternalAudio = /\brus\(ext\)/i.test(rawTitle);
    const hasConfirmedRuAudio =
      languages.includes('ru') &&
      (/\brus\((?:int|ext\/int|int\/ext)\)/i.test(rawTitle) ||
        /\|\s*(d|p|l|l2)\b/i.test(rawTitle) ||
        /(дубляж|многоголос|двухголос|одноголос)/i.test(fullTitle) ||
        /\b(russian\s+dub|anilibria|studioband|studio\s*band|anidub|shiza|wakanim|crunchyroll|jam\s*club|dream\s*cast|tvshows|anifilm|aniplague)\b/i.test(
          fullTitle
        ));

    const trackers: string[] = [];
    if (Array.isArray(s.sources)) {
      for (const src of s.sources) {
        if (typeof src === 'string' && src.startsWith('tracker:')) {
          trackers.push(src.slice('tracker:'.length));
        }
      }
    }

    seenHashes.add(infoHash);
    parsed.push({
      infoHash,
      fileIdx: parsedFileIdx,
      filename: filename || undefined,
      title: rawTitle.split('\n')[0] || filename || infoHash,
      fullTitle,
      languages,
      quality,
      seeders,
      sizeText,
      sizeGb,
      isMp4,
      trackers: trackers.slice(0, 8),
      debridUrl,
      isDebridCached,
      hasExternalAudio,
      hasConfirmedRuAudio,
    });
  }

  for (const ani of aniLibriaStreams) {
    if (!seenHashes.has(ani.infoHash)) {
      seenHashes.add(ani.infoHash);
      parsed.push(ani);
    }
  }

  for (const jr of jacredStreams) {
    if (!seenHashes.has(jr.infoHash)) {
      seenHashes.add(jr.infoHash);
      parsed.push(jr);
    }
  }

  if (!staticOnly && parsed.length > 0) {
    const allHashes = Array.from(new Set(parsed.map((s) => s.infoHash))).slice(0, 60);
    const cacheMap = await fetchBackendTorboxCache(allHashes);
    for (const s of parsed) {
      if (cacheMap[s.infoHash]?.cached) {
        s.isDebridCached = true;
      }
    }
  }

  // Sort streams: strictly prefer cached TorBox releases first, then browser-compatible H.264/AVC/MP4, size and seeders
  parsed.sort((a, b) => {
    const cachedA = shouldUseDebridForStream(a);
    const cachedB = shouldUseDebridForStream(b);
    if (cachedA !== cachedB) return cachedA ? -1 : 1;

    const titleA = a.fullTitle || a.title;
    const titleB = b.fullTitle || b.title;
    const isHeavyA = HEAVY_CODEC_RE.test(titleA);
    const isHeavyB = HEAVY_CODEC_RE.test(titleB);
    const isAv1A = /\bav1\b/i.test(titleA);
    const isAv1B = /\bav1\b/i.test(titleB);
    const isAvcA = !isHeavyA && (/\b(h\.?264|x264|avc)\b/i.test(titleA) || a.isMp4);
    const isAvcB = !isHeavyB && (/\b(h\.?264|x264|avc)\b/i.test(titleB) || b.isMp4);

    const codecMultA = isAvcA ? 2.2 : isAv1A ? 0.75 : isHeavyA ? 0.85 : 1.2;
    const codecMultB = isAvcB ? 2.2 : isAv1B ? 0.75 : isHeavyB ? 0.85 : 1.2;
    const sourceMultA = /\bweb[-.\s]?(dl|rip)\b/i.test(titleA)
      ? 1.25
      : /\bbdrip|blu[-.\s]?ray\b/i.test(titleA)
        ? 0.85
        : 1.0;
    const sourceMultB = /\bweb[-.\s]?(dl|rip)\b/i.test(titleB)
      ? 1.25
      : /\bbdrip|blu[-.\s]?ray\b/i.test(titleB)
        ? 0.85
        : 1.0;
    const sizeMultA =
      a.sizeGb <= 6.5 ? 1.5 : a.sizeGb <= 10 ? 1.05 : a.sizeGb <= 16 ? 0.65 : 0.35;
    const sizeMultB =
      b.sizeGb <= 6.5 ? 1.5 : b.sizeGb <= 10 ? 1.05 : b.sizeGb <= 16 ? 0.65 : 0.35;

    const scoreA = (a.seeders + 1) * codecMultA * sourceMultA * sizeMultA;
    const scoreB = (b.seeders + 1) * codecMultB * sourceMultB * sizeMultB;
    return scoreB - scoreA;
  });

  const finalStreams = staticOnly ? parsed.filter((s) => Boolean(s.debridUrl)) : parsed;

  torrentStreamsCache.set(cacheKey, finalStreams);

  console.log(
    `[VDP][Torrentio] Найдено раздач: ${finalStreams.length}${staticOnly && parsed.length !== finalStreams.length ? ` (из ${parsed.length}, только TorBox-кэш)` : ''}. Топ-5 кандидатов:`,
    finalStreams.slice(0, 5).map((s) => ({
      infoHash: s.infoHash,
      fileIdx: s.fileIdx,
      quality: s.quality,
      seeders: s.seeders,
      size: s.sizeText,
      torboxCached: Boolean(s.isDebridCached),
      langs: s.languages.join(','),
      title: s.title,
    }))
  );

  return finalStreams;
}

export function getAvailableLanguages(
  streams: ResolvedTorrentStream[],
  probedLangs: AudioLangCode[] = []
): AudioLangCode[] {
  const found = new Set<AudioLangCode>();
  for (const s of streams) {
    for (const l of s.languages) {
      found.add(l);
    }
  }
  for (const l of probedLangs) {
    found.add(l);
  }
  if (found.size === 0) return ['en'];
  const ORDER: AudioLangCode[] = ['ru', 'uk', 'en', 'de', 'ja', 'pl'];
  const res = ORDER.filter((l) => found.has(l));
  return res.length > 0 ? res : ['en'];
}

export function getAvailableQualitiesForLang(
  streams: ResolvedTorrentStream[],
  lang: AudioLangCode
): VideoQualityTier[] {
  const langStreams = streams.filter((s) => s.languages.includes(lang) && s.seeders > 0);
  const pool =
    langStreams.length > 0
      ? langStreams
      : streams.filter((s) => s.languages.includes(lang)).length > 0
      ? streams.filter((s) => s.languages.includes(lang))
      : streams;

  const found = new Set<VideoQualityTier>();
  for (const s of pool) {
    found.add(s.quality);
  }

  const ordered = QUALITY_ORDER.filter((q) => found.has(q));
  return ordered.length > 0 ? ordered : ['1080p'];
}

const HEAVY_CODEC_RE =
  /\b(hevc|x265|h\.?265|av1|vp9|vp8|mpeg4|xvid|divx|wmv|10[-.\s]?bit|hi10p?|hi422p?|hi444p?|yuv420p10\w*|yuv422p?|yuv444p?|p10|avi)\b|(?:avc|h\.?264|x264|hevc|x265)[-_\s.]*10\b/i;
const H264_CODEC_RE = /\b(h\.?264|x264|avc)\b/i;

// The 1/8-OCPU backend can't transcode HEVC / 10-bit / AV1 in real time, so these buffer endlessly
// Remuxes and huge BDRips (~35 Mbit/s) saturate the VPS uplink and most viewers' connections
const HEAVY_BITRATE_RE = /\b(bd[\s._-]?remux|remux)\b/i;

export function isHeavyCodecStream(stream: ResolvedTorrentStream): boolean {
  const hay = `${stream.title} ${stream.fullTitle || ''}`;
  return HEAVY_CODEC_RE.test(hay) || HEAVY_BITRATE_RE.test(hay);
}

export function isLikelyH264Stream(stream: ResolvedTorrentStream): boolean {
  const hay = `${stream.title} ${stream.fullTitle || ''}`;
  return !isHeavyCodecStream(stream) && (stream.isMp4 || H264_CODEC_RE.test(hay));
}

export function scoreStreamLightness(stream: ResolvedTorrentStream): number {
  const hay = `${stream.title} ${stream.fullTitle || ''}`;
  let score = 0;
  const isHeavy = HEAVY_CODEC_RE.test(hay);
  if (isHeavy) {
    score -= 100;
  } else if (H264_CODEC_RE.test(hay)) {
    score += 20;
  }
  if (stream.isMp4) score += 30;
  if (/\bremux\b/i.test(hay)) score -= 15;
  if (/\bweb[-.\s]?(dl|rip)\b/i.test(hay)) score += 12;

  if (Number.isFinite(stream.sizeGb) && stream.sizeGb > 0 && stream.sizeGb < 900) {
    if (stream.sizeGb > 14) score -= 35;
    else if (stream.sizeGb > 8) score -= 22;
    else if (stream.sizeGb > 5 && /\bbdrip|blu[-.\s]?ray\b/i.test(hay)) score -= 12;
    else if (stream.sizeGb <= 4.5) score += 8;
  }
  return score;
}

export function pickBestStream(
  streams: ResolvedTorrentStream[],
  lang: AudioLangCode,
  quality: VideoQualityTier,
  excludedHashes?: Set<string>,
  strictQuality = false
): ResolvedTorrentStream | null {
  const staticOnly = isStaticHostingOnly();
  const available = streams.filter((s) => {
    if (excludedHashes && excludedHashes.has(s.infoHash)) return false;
    if (staticOnly && !s.debridUrl) return false;
    return true;
  });

  if (available.length === 0) return null;

  const seeded = available.filter((s) => s.seeders > 0);
  const basePool = seeded.length > 0 ? seeded : available;

  const byLang = basePool.filter((s) => s.languages.includes(lang));
  // Best tier first: confirmed internal Russian track, then any internal one, then external dubs
  const tiers =
    lang === 'ru' && byLang.length > 0
      ? [
          byLang.filter((s) => !s.hasExternalAudio && s.hasConfirmedRuAudio),
          byLang.filter((s) => !s.hasExternalAudio),
          byLang,
        ].filter((t) => t.length > 0)
      : [byLang.length > 0 ? byLang : basePool];

  const effectiveTiers = strictQuality
    ? tiers.map((t) => t.filter((s) => s.quality === quality)).filter((t) => t.length > 0)
    : tiers;
  if (effectiveTiers.length === 0) return null;

  // Order: cached H.264 > cached HEVC > uncached H.264 > uncached HEVC, best tier first within each.
  // Codec beats tier because the server transcodes HEVC/10-bit below real time;
  // cache beats codec because an uncached release can mean waiting hours for TorBox.
  const isCached = (s: ResolvedTorrentStream) => shouldUseDebridForStream(s);
  const isLight = (s: ResolvedTorrentStream) => !isHeavyCodecStream(s);
  const passes: Array<(s: ResolvedTorrentStream) => boolean> = [
    (s) => isCached(s) && isLight(s),
    (s) => isCached(s),
    (s) => isLight(s),
    () => true,
  ];
  let candidatePool: ResolvedTorrentStream[] = effectiveTiers[0];
  outer: for (const pass of passes) {
    for (const tier of effectiveTiers) {
      const hit = tier.filter(pass);
      if (hit.length > 0) {
        candidatePool = hit;
        break outer;
      }
    }
  }

  const sortLightestFirst = (list: ResolvedTorrentStream[]) =>
    [...list].sort((a, b) => scoreStreamLightness(b) - scoreStreamLightness(a));

  const byQuality = candidatePool.filter((s) => s.quality === quality);
  if (byQuality.length > 0) {
    return sortLightestFirst(byQuality)[0];
  }

  return sortLightestFirst(candidatePool)[0];
}


function buildTorrentPlaybackParams(
  stream: ResolvedTorrentStream,
  lang: AudioLangCode = 'ru',
  startSec = 0,
  season?: number,
  episode?: number,
  audioIdx?: number,
  voiceover?: string,
  forceTranscode = false,
  maxHeight?: TranscodeQualityHeight | null,
  absoluteEpisode?: number
): URLSearchParams {
  const params = new URLSearchParams();
  params.set('infoHash', stream.infoHash);
  if (typeof stream.fileIdx === 'number') {
    params.set('fileIdx', String(stream.fileIdx));
  }
  if (typeof season === 'number' && season > 0) {
    params.set('s', String(season));
  }
  if (typeof episode === 'number' && episode > 0) {
    params.set('e', String(episode));
  }
  if (
    typeof absoluteEpisode === 'number' &&
    typeof episode === 'number' &&
    absoluteEpisode > episode
  ) {
    params.set('absE', String(absoluteEpisode));
  }
  params.set('lang', lang);
  if (voiceover && voiceover.trim()) {
    params.set('voice', voiceover.trim());
  }
  if (typeof audioIdx === 'number' && !Number.isNaN(audioIdx)) {
    params.set('audioIdx', String(audioIdx));
  }
  if (startSec > 0) {
    params.set('start', String(Math.floor(startSec)));
  }
  if (forceTranscode || maxHeight) {
    params.set('transcode', '1');
  }
  if (maxHeight) {
    params.set('maxHeight', String(maxHeight));
  }
  if (stream.filename) {
    params.set('fn', stream.filename);
  }
  if (stream.debridUrl && shouldUseDebridForStream(stream)) {
    params.set('debridUrl', stream.debridUrl);
  }
  for (const tr of stream.trackers.slice(0, 5)) {
    params.append('tr', tr);
  }
  return params;
}

export function buildTorrentStreamUrl(
  stream: ResolvedTorrentStream,
  lang: AudioLangCode = 'ru',
  startSec = 0,
  season?: number,
  episode?: number,
  audioIdx?: number,
  voiceover?: string,
  forceTranscode = false,
  maxHeight?: TranscodeQualityHeight | null,
  absoluteEpisode?: number
): string {
  const params = buildTorrentPlaybackParams(
    stream,
    lang,
    startSec,
    season,
    episode,
    audioIdx,
    voiceover,
    forceTranscode,
    maxHeight,
    absoluteEpisode
  );
  // Native <video src> cannot send custom HTTP headers; include user's custom key only if explicitly set
  const customKey = getCustomTorboxKey();
  if (customKey) {
    params.set('tbKey', customKey);
  }
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  if (isStaticHostingOnly()) {
    return stream.debridUrl || '';
  }
  return `${apiBase}/api/torrent/stream?${params.toString()}`;
}

export function buildTorrentHlsUrl(
  stream: ResolvedTorrentStream,
  lang: AudioLangCode = 'ru',
  startSec = 0,
  season?: number,
  episode?: number,
  audioIdx?: number,
  voiceover?: string,
  forceTranscode = false,
  maxHeight?: TranscodeQualityHeight | null,
  absoluteEpisode?: number
): string {
  const params = buildTorrentPlaybackParams(
    stream,
    lang,
    startSec,
    season,
    episode,
    audioIdx,
    voiceover,
    forceTranscode,
    maxHeight,
    absoluteEpisode
  );
  // Per-tab viewer id: the server replaces only this viewer's previous HLS session,
  // so two devices behind one IP don't kill each other's streams
  params.set('vid', HLS_VIEWER_ID);
  const capsStr = serializeBrowserMediaCaps();
  if (capsStr) {
    params.set('caps', capsStr);
  }
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  if (isStaticHostingOnly()) {
    return stream.debridUrl || '';
  }
  return `${apiBase}/api/torrent/hls/playlist.m3u8?${params.toString()}`;
}

// Survives a page reload, so the reloaded tab replaces its own old (still transcoding) session
const HLS_VIEWER_ID = (() => {
  const fresh = Math.random().toString(36).slice(2, 12);
  try {
    const saved = sessionStorage.getItem('vdp-hls-vid');
    if (saved) return saved;
    sessionStorage.setItem('vdp-hls-vid', fresh);
  } catch {}
  return fresh;
})();

export function buildTorrentSubtitleUrl(
  stream: ResolvedTorrentStream,
  subIdx: number,
  startSec = 0,
  season?: number,
  episode?: number,
  absoluteEpisode?: number
): string {
  const params = new URLSearchParams();
  params.set('infoHash', stream.infoHash);
  if (typeof stream.fileIdx === 'number') {
    params.set('fileIdx', String(stream.fileIdx));
  }
  if (typeof season === 'number' && season > 0) {
    params.set('s', String(season));
  }
  if (typeof episode === 'number' && episode > 0) {
    params.set('e', String(episode));
  }
  if (
    typeof absoluteEpisode === 'number' &&
    typeof episode === 'number' &&
    absoluteEpisode > episode
  ) {
    params.set('absE', String(absoluteEpisode));
  }
  params.set('subIdx', String(subIdx));
  if (startSec > 0) {
    params.set('start', String(Math.floor(startSec)));
  }
  if (stream.filename) {
    params.set('fn', stream.filename);
  }
  if (stream.debridUrl && shouldUseDebridForStream(stream)) {
    params.set('debridUrl', stream.debridUrl);
  }
  for (const tr of stream.trackers.slice(0, 5)) {
    params.append('tr', tr);
  }
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  return `${apiBase}/api/torrent/subtitles?${params.toString()}`;
}

export function buildTorrentMetaUrl(
  stream: ResolvedTorrentStream,
  season?: number,
  episode?: number,
  absoluteEpisode?: number
): string {
  const params = new URLSearchParams();
  params.set('infoHash', stream.infoHash);
  if (typeof stream.fileIdx === 'number') {
    params.set('fileIdx', String(stream.fileIdx));
  }
  if (typeof season === 'number' && season > 0) {
    params.set('s', String(season));
  }
  if (typeof episode === 'number' && episode > 0) {
    params.set('e', String(episode));
  }
  if (
    typeof absoluteEpisode === 'number' &&
    typeof episode === 'number' &&
    absoluteEpisode > episode
  ) {
    params.set('absE', String(absoluteEpisode));
  }
  if (stream.filename) {
    params.set('fn', stream.filename);
  }
  if (stream.debridUrl && shouldUseDebridForStream(stream)) {
    params.set('debridUrl', stream.debridUrl);
  }
  for (const tr of stream.trackers.slice(0, 5)) {
    params.append('tr', tr);
  }
  const capsStr = serializeBrowserMediaCaps();
  if (capsStr) {
    params.set('caps', capsStr);
  }
  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
  return `${apiBase}/api/torrent/meta?${params.toString()}`;
}

const clientMetaCache = createBoundedCache<string, { data: any; expiresAt: number }>(60);
const CLIENT_META_TTL_MS = 10 * 60_000;

export async function fetchTorrentMeta(
  stream: ResolvedTorrentStream,
  season?: number,
  episode?: number,
  signal?: AbortSignal,
  absoluteEpisode?: number
): Promise<any | null> {
  const metaUrl = buildTorrentMetaUrl(stream, season, episode, absoluteEpisode);
  const cached = clientMetaCache.get(metaUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const customKey = getTorboxApiKey();
  const res = await fetch(metaUrl, {
    headers: customKey ? { 'X-Torbox-Key': customKey } : undefined,
    signal,
  });
  if (!res.ok) return null;
  const meta = await res.json().catch(() => null);
  if (meta && meta.ok !== false && meta.duration) {
    clientMetaCache.set(metaUrl, { data: meta, expiresAt: Date.now() + CLIENT_META_TTL_MS });
  }
  return meta;
}

