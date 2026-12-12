import { getCachedGlobalAppConfig } from './appConfig';
import { isStaticHostingOnly, type ResolvedTorrentStream, type VideoQualityTier } from './torrentResolver';
import { parseLanguages, type AudioLangCode } from './voiceover';

export interface JacredApiItem {
  infoHash: string;
  trackers?: string[];
  tracker?: string;
  title: string;
  size?: number;
  sizeName?: string;
  seeders: number;
  quality?: number;
  voices?: string[];
  seasons?: number[];
  year?: number;
}

function parseJacredQuality(numericQuality?: number, rawTitle = ''): VideoQualityTier {
  if (typeof numericQuality === 'number') {
    if (numericQuality >= 2160) return '4K';
    if (numericQuality >= 1080) return '1080p';
    if (numericQuality >= 720) return '720p';
    if (numericQuality > 0) return '480p';
  }
  if (/\b(2160p|4k|uhd)\b/i.test(rawTitle)) return '4K';
  if (/\b(1080p|fhd)\b/i.test(rawTitle)) return '1080p';
  if (/\b(720p|hd)\b/i.test(rawTitle)) return '720p';
  return '480p';
}

export function mapJacredItemToStream(
  item: JacredApiItem,
  isAnime = false
): ResolvedTorrentStream | null {
  const hash = typeof item?.infoHash === 'string' ? item.infoHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{40}$/.test(hash)) return null;

  const blockedHashes = getCachedGlobalAppConfig().blockedInfoHashes;
  if (blockedHashes.includes(hash)) return null;

  const baseTitle = String(item.title || '').trim();
  if (!baseTitle) return null;

  const trackerLower = String(item.tracker || '').trim().toLowerCase();
  const voices = Array.isArray(item.voices)
    ? item.voices.map((v) => String(v || '').trim()).filter(Boolean)
    : [];
  const voicesSuffix = voices.length > 0 ? ` | ${voices.join(', ')}` : '';
  const trackerSuffix = trackerLower ? ` ⚙️ ${item.tracker}` : '';
  const fullTitle = `${baseTitle}${voicesSuffix}${trackerSuffix}`.trim();

  const langSet = new Set<AudioLangCode>(parseLanguages(fullTitle, '', isAnime));
  if (/^(toloka|hurtom|mazepa)$/i.test(trackerLower)) {
    langSet.add('uk');
  } else if (/^(rutracker|rutor|kinozal|nnm|nnmclub|anidub|anilibria|animelayer)$/i.test(trackerLower)) {
    langSet.add('ru');
  }
  if (voices.length > 0 && !langSet.has('uk')) {
    langSet.add('ru');
  }
  const languages = Array.from(langSet);

  const sizeBytes = Number(item.size) || 0;
  const sizeGb = sizeBytes > 0 ? sizeBytes / (1024 * 1024 * 1024) : 5;
  const sizeText =
    sizeBytes > 0
      ? sizeGb >= 1
        ? `${sizeGb.toFixed(2)} GB`
        : `${Math.round(sizeBytes / (1024 * 1024))} MB`
      : String(item.sizeName || '').trim();

  const quality = parseJacredQuality(item.quality, baseTitle);
  const seeders = Math.max(0, Number(item.seeders) || 0);
  const isMp4 = /\bmp4\b/i.test(baseTitle);
  const hasExternalAudio = /\brus\(ext\)/i.test(baseTitle);
  const hasConfirmedRuAudio =
    languages.includes('ru') &&
    !hasExternalAudio &&
    (voices.length > 0 ||
      /\b(rus\(int\)|дубляж|многоголос|двухголос|одноголос|лд|пм|дб|пд|anidub|anilibria|studioband|studio\s*band|shiza|jam\s*club|dream\s*cast|hdrezka|lostfilm|red\s*head\s*sound|кубик|tvshows|newstudio|anifilm)\b/i.test(
        fullTitle
      ));

  const trackers = Array.isArray(item.trackers)
    ? item.trackers.filter((t) => typeof t === 'string' && t.length > 0).slice(0, 8)
    : [];

  return {
    infoHash: hash,
    title: voices.length > 0 && !baseTitle.toLowerCase().includes(voices[0].toLowerCase())
      ? `${baseTitle} [${voices.join(', ')}]`
      : baseTitle,
    fullTitle,
    languages,
    quality,
    seeders,
    sizeText,
    sizeGb,
    isMp4,
    trackers,
    hasExternalAudio,
    hasConfirmedRuAudio,
  };
}

export async function fetchJacredStreams(
  searchTitles: string[],
  isSeries: boolean,
  season = 1,
  isAnime = false,
  year?: number
): Promise<ResolvedTorrentStream[]> {
  if (isStaticHostingOnly()) return [];
  const queries = Array.from(
    new Set(searchTitles.map((t) => (t || '').trim()).filter((t) => t.length >= 2))
  ).slice(0, 4);
  if (queries.length === 0) return [];

  try {
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const params = new URLSearchParams({
      queries: queries.join('|'),
      is_series: isSeries ? 'true' : 'false',
      season: String(Math.max(1, season)),
      is_anime: isAnime ? 'true' : 'false',
    });
    if (typeof year === 'number' && year > 1900) {
      params.set('year', String(year));
    }

    const res = await fetch(`${apiBase}/api/jacred/search?${params.toString()}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data?.ok || !Array.isArray(data.results)) return [];

    const out: ResolvedTorrentStream[] = [];
    const seen = new Set<string>();
    for (const raw of data.results as JacredApiItem[]) {
      const mapped = mapJacredItemToStream(raw, isAnime);
      if (mapped && !seen.has(mapped.infoHash)) {
        seen.add(mapped.infoHash);
        out.push(mapped);
      }
    }
    return out;
  } catch {
    return [];
  }
}
