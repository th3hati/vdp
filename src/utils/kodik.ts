import { createBoundedCache } from './catalogApi';
import { pickLang, type SiteLanguage } from './i18n';
import { isStaticHostingOnly } from './torrentResolver';
import { extractVoiceoverLabels, isFallbackVoiceoverLabel } from './voiceover';

export interface KodikTranslationOption {
  id: string;
  translationId: number;
  translationTitle: string;
  translationType: 'voice' | 'subtitles';
  normalizedLabel: string;
  embedUrl: string;
  kodikSeason?: number;
  kodikEpisode?: number;
  quality?: string;
  year?: number;
}

interface RawKodikResult {
  id?: string | number;
  translationId?: number;
  translationTitle?: string;
  translationType?: string;
  embedUrl?: string;
  kodikSeason?: number;
  kodikEpisode?: number;
  quality?: string;
  year?: number;
}

const ALLOWED_KODIK_HOSTS = [
  'kodik.info',
  'kodik.cc',
  'kodik.biz',
  'kodikplayer.com',
  'kodikdb.com',
  'aniqit.com',
  'kodik.top',
];

const GENERIC_LABELS_LOWER = new Set([
  'оригинал',
  'дубляж',
  'многоголосый',
  'двухголосый',
  'авторский',
  'одноголосый',
]);

const kodikOptionsCache = createBoundedCache<string, KodikTranslationOption[]>(100);

export function clearKodikOptionsCache(): void {
  kodikOptionsCache.clear();
}

export function isAllowedKodikEmbedUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_KODIK_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export function normalizeKodikTranslationLabel(rawTitle: string): string {
  const trimmed = (rawTitle || '').trim();
  if (!trimmed) return '';
  const extracted = extractVoiceoverLabels(trimmed, 'ru');
  const first = extracted[0];
  if (
    first &&
    !isFallbackVoiceoverLabel(first, 'ru') &&
    !GENERIC_LABELS_LOWER.has(first.toLowerCase())
  ) {
    return first;
  }
  return trimmed
    .replace(/\.tv\b/gi, '')
    .replace(/\s*\((?:субтитры|subtitles?|озвучка)\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatKodikOptionDisplayLabel(
  option: KodikTranslationOption,
  siteLang?: SiteLanguage
): string {
  const base = option.normalizedLabel || option.translationTitle;
  if (option.translationType === 'subtitles') {
    const subSuffix = pickLang('Субтитры', 'Subtitles', 'Napisy', 'Субтитри', siteLang);
    if (base.toLowerCase().includes('субтитр') || base.toLowerCase().includes('sub')) {
      return base;
    }
    return `${base} (${subSuffix})`;
  }
  return base;
}

export function buildKodikIframeUrl(embedUrl: string, startSec = 0): string {
  if (!isAllowedKodikEmbedUrl(embedUrl)) return '';
  try {
    const parsed = new URL(embedUrl);
    if (startSec >= 5) {
      parsed.searchParams.set('start_from', String(Math.floor(startSec)));
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Keeps only Kodik voiceovers/subtitles that are missing from native Torrentio/AniLibria/JacRed streams.
 */
export function filterMissingKodikOptions(
  kodikOptions: KodikTranslationOption[],
  existingVoiceoverLabels: Iterable<string>
): KodikTranslationOption[] {
  if (kodikOptions.length === 0) return [];

  const existingNormalized = new Set<string>();
  for (const raw of existingVoiceoverLabels) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    // Generic buckets like "Оригинал" or "Многоголосый" do not prove a specific studio is present
    if (GENERIC_LABELS_LOWER.has(lower)) continue;
    existingNormalized.add(lower);
    const norm = normalizeKodikTranslationLabel(clean).toLowerCase();
    if (norm && !GENERIC_LABELS_LOWER.has(norm)) {
      existingNormalized.add(norm);
    }
  }

  const result: KodikTranslationOption[] = [];
  const seenKeys = new Set<string>();

  for (const opt of kodikOptions) {
    if (!isAllowedKodikEmbedUrl(opt.embedUrl)) continue;
    const normLower = opt.normalizedLabel.toLowerCase();
    const rawLower = opt.translationTitle.trim().toLowerCase();

    if (opt.translationType === 'voice') {
      if (existingNormalized.has(normLower) || existingNormalized.has(rawLower)) {
        continue;
      }
    }

    const dedupeKey = `${opt.translationType}:${normLower}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    result.push(opt);
  }

  return result;
}

export interface FetchKodikOptionsParams {
  imdbId?: string | null;
  isSeries: boolean;
  season?: number;
  episode?: number;
  isAnime?: boolean;
  searchTitles?: string[];
  seasonYear?: number;
}

export async function fetchKodikOptions({
  imdbId,
  isSeries,
  season = 1,
  episode = 1,
  isAnime = false,
  searchTitles = [],
  seasonYear,
}: FetchKodikOptionsParams): Promise<KodikTranslationOption[]> {
  if (isStaticHostingOnly()) return [];

  const cleanImdb = (imdbId || '').trim();
  const titles = Array.from(
    new Set(searchTitles.map((t) => (t || '').trim()).filter((t) => t.length >= 2))
  ).slice(0, 4);

  if (!/^tt\d+$/.test(cleanImdb) && titles.length === 0) {
    return [];
  }

  const cacheKey = `${cleanImdb}|${titles.join('|').toLowerCase()}|${isSeries ? `${season}:${episode}:${seasonYear || 0}` : 'movie'}|${isAnime ? 1 : 0}`;
  if (kodikOptionsCache.has(cacheKey)) {
    return kodikOptionsCache.get(cacheKey)!;
  }

  try {
    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const params = new URLSearchParams({
      is_series: isSeries ? 'true' : 'false',
      season: String(Math.max(1, season)),
      episode: String(Math.max(1, episode)),
      is_anime: isAnime ? 'true' : 'false',
    });
    if (/^tt\d+$/.test(cleanImdb)) {
      params.set('imdb_id', cleanImdb);
    }
    if (titles.length > 0) {
      params.set('titles', titles.join('|'));
    }
    if (typeof seasonYear === 'number' && seasonYear > 1900) {
      params.set('season_year', String(seasonYear));
    }

    const res = await fetch(`${apiBase}/api/kodik/search?${params.toString()}`, {
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data?.ok || !Array.isArray(data.results)) {
      if (data?.configured === false) {
        kodikOptionsCache.set(cacheKey, []);
      }
      return [];
    }

    const parsed: KodikTranslationOption[] = [];
    for (const r of data.results as RawKodikResult[]) {
      const translationId = Number(r?.translationId) || 0;
      const translationTitle = String(r?.translationTitle || '').trim();
      const embedUrl = String(r?.embedUrl || '').trim();
      if (!translationId || !translationTitle || !isAllowedKodikEmbedUrl(embedUrl)) continue;

      const translationType = r?.translationType === 'subtitles' ? 'subtitles' : 'voice';
      const normalizedLabel = normalizeKodikTranslationLabel(translationTitle) || translationTitle;

      parsed.push({
        id: String(r?.id || translationId),
        translationId,
        translationTitle,
        translationType,
        normalizedLabel,
        embedUrl,
        kodikSeason: typeof r?.kodikSeason === 'number' ? r.kodikSeason : undefined,
        kodikEpisode: typeof r?.kodikEpisode === 'number' ? r.kodikEpisode : undefined,
        quality: r?.quality ? String(r.quality) : undefined,
        year: typeof r?.year === 'number' ? r.year : undefined,
      });
    }

    kodikOptionsCache.set(cacheKey, parsed);
    return parsed;
  } catch {
    return [];
  }
}
