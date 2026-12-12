import {
  createBoundedCache,
  type SeriesSeasonInfo,
} from './catalogApi';
import type { ResolvedTorrentStream, VideoQualityTier } from './torrentResolver';

interface AnimeKitsuEpisode {
  season: number;
  episode: number;
  absoluteEpisode: number;
  kitsuId?: string;
  kitsuEpisode?: number;
  title: string;
  overview: string;
  thumbnail: string | null;
  airDate: string;
}

interface AnimeKitsuMapping {
  imdbId: string;
  seasons: SeriesSeasonInfo[];
  episodesBySeason: Map<number, AnimeKitsuEpisode[]>;
  bySeasonEpisode: Map<string, AnimeKitsuEpisode>;
}

export const animeKitsuCache = createBoundedCache<string, AnimeKitsuMapping | null>(100);
export const animeKitsuByTmdbCache = createBoundedCache<number, AnimeKitsuMapping | null>(100);
const animeKitsuInflight = new Map<string, Promise<AnimeKitsuMapping | null>>();

/**
 * Loads per-season anime episode breakdown from anime-kitsu.strem.fun using IMDb ID.
 * Used when TMDB merges multiple anime seasons into a single continuous Season 1.
 */
export async function fetchAnimeKitsuMapping(
  imdbId: string,
  tmdbId?: number
): Promise<AnimeKitsuMapping | null> {
  if (!imdbId) return null;
  if (animeKitsuCache.has(imdbId)) {
    const cached = animeKitsuCache.get(imdbId) ?? null;
    if (tmdbId && cached) {
      animeKitsuByTmdbCache.set(tmdbId, cached);
    }
    return cached;
  }

  let pending = animeKitsuInflight.get(imdbId);
  if (!pending) {
    pending = (async () => {
      try {
        const res = await fetch(
          `https://anime-kitsu.strem.fun/meta/series/${encodeURIComponent(imdbId)}.json`,
          { signal: AbortSignal.timeout(3500) }
        );
        if (!res.ok) {
          animeKitsuCache.set(imdbId, null);
          return null;
        }
        const data = await res.json();
        const videos = Array.isArray(data?.meta?.videos) ? data.meta.videos : [];
        const episodesBySeason = new Map<number, AnimeKitsuEpisode[]>();
        const bySeasonEpisode = new Map<string, AnimeKitsuEpisode>();

        for (const v of videos) {
          const season = Number(v?.season);
          const epNum = Number(v?.episode ?? v?.number);
          if (!Number.isFinite(season) || season <= 0 || !Number.isFinite(epNum) || epNum <= 0) {
            continue;
          }
          const absEpRaw = Number(v?.absoluteEpisode);
          const absoluteEpisode = Number.isFinite(absEpRaw) && absEpRaw > 0 ? absEpRaw : epNum;
          const entry: AnimeKitsuEpisode = {
            season,
            episode: epNum,
            absoluteEpisode,
            kitsuId: v?.kitsu_id ? String(v.kitsu_id) : undefined,
            kitsuEpisode: Number.isFinite(Number(v?.kitsuEpisode))
              ? Number(v.kitsuEpisode)
              : undefined,
            title: typeof v?.name === 'string' ? v.name.trim() : '',
            overview: typeof v?.overview === 'string' ? v.overview.trim() : '',
            thumbnail:
              typeof v?.thumbnail === 'string' && v.thumbnail.startsWith('http')
                ? v.thumbnail
                : null,
            airDate: typeof v?.released === 'string' ? v.released.slice(0, 10) : '',
          };
          const list = episodesBySeason.get(season) || [];
          list.push(entry);
          episodesBySeason.set(season, list);
          bySeasonEpisode.set(`${season}:${epNum}`, entry);
        }

        if (episodesBySeason.size === 0) {
          animeKitsuCache.set(imdbId, null);
          return null;
        }

        const seasonNumbers = Array.from(episodesBySeason.keys()).sort((a, b) => a - b);
        const seasons: SeriesSeasonInfo[] = seasonNumbers.map((sn) => {
          const eps = episodesBySeason.get(sn)!;
          eps.sort((a, b) => a.episode - b.episode);
          return {
            seasonNumber: sn,
            name: `Сезон ${sn}`,
            episodeCount: eps.length,
          };
        });

        const mapping: AnimeKitsuMapping = {
          imdbId,
          seasons,
          episodesBySeason,
          bySeasonEpisode,
        };
        animeKitsuCache.set(imdbId, mapping);
        return mapping;
      } catch (err) {
        console.warn('[VDP][Meta] Error fetching Anime Kitsu mapping:', err);
        return null;
      } finally {
        animeKitsuInflight.delete(imdbId);
      }
    })();
    animeKitsuInflight.set(imdbId, pending);
  }

  const result = await pending;
  if (tmdbId && result) {
    animeKitsuByTmdbCache.set(tmdbId, result);
  }
  return result;
}

export async function getAnimeKitsuEpisodeInfo(
  imdbId?: string | null,
  tmdbId?: number | null,
  season = 1,
  episode = 1
): Promise<{ kitsuId?: string; kitsuEpisode?: number; absoluteEpisode: number } | null> {
  let mapping: AnimeKitsuMapping | null = null;
  if (typeof tmdbId === 'number' && tmdbId > 0 && animeKitsuByTmdbCache.has(tmdbId)) {
    mapping = animeKitsuByTmdbCache.get(tmdbId) ?? null;
  }
  if (!mapping && imdbId) {
    if (animeKitsuCache.has(imdbId)) {
      mapping = animeKitsuCache.get(imdbId) ?? null;
    } else {
      mapping = await fetchAnimeKitsuMapping(imdbId, tmdbId ?? undefined);
    }
  }
  if (!mapping) return null;
  const entry = mapping.bySeasonEpisode.get(`${season}:${episode}`);
  if (!entry) return null;
  return {
    kitsuId: entry.kitsuId,
    kitsuEpisode: entry.kitsuEpisode,
    absoluteEpisode: entry.absoluteEpisode,
  };
}

function parseAniLibriaQuality(rawName: string, rawTitle: string): VideoQualityTier {
  const txt = (rawName + ' ' + rawTitle).toLowerCase();
  if (txt.includes('2160p') || txt.includes('4k') || txt.includes('uhd')) return '4K';
  if (txt.includes('1080p') || txt.includes('1080')) return '1080p';
  if (txt.includes('720p') || txt.includes('720')) return '720p';
  if (txt.includes('480p') || txt.includes('480')) return '480p';
  return '1080p';
}

function normalizeAniLibriaText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesAniLibriaTitle(rel: any, normalizedQueries: string[]): boolean {
  const fields = [
    normalizeAniLibriaText(rel?.name?.main || ''),
    normalizeAniLibriaText(rel?.name?.english || ''),
    normalizeAniLibriaText(String(rel?.alias || '').replace(/-/g, ' ')),
  ].filter(Boolean);
  if (fields.length === 0) return false;
  const combined = fields.join(' ');

  return normalizedQueries.some((q) => {
    if (q.length < 3) {
      return fields.some(
        (f) => f === q || f.startsWith(`${q} `) || f.endsWith(` ${q}`) || f.includes(` ${q} `)
      );
    }
    if (fields.some((f) => f === q || f.includes(q))) return true;
    const words = q.split(' ').filter((w) => w.length >= 3);
    return words.length >= 2 && words.every((w) => combined.includes(w));
  });
}

function getAnimeSeasonFromMonth(month: number): 'winter' | 'spring' | 'summer' | 'autumn' | null {
  if (month >= 1 && month <= 3) return 'winter';
  if (month >= 4 && month <= 6) return 'spring';
  if (month >= 7 && month <= 9) return 'summer';
  if (month >= 10 && month <= 12) return 'autumn';
  return null;
}

const ANILIBRIA_SEASON_ORDER: Record<string, number> = {
  winter: 1,
  spring: 2,
  summer: 3,
  autumn: 4,
};

export function selectAniLibriaRelease(
  releases: any[],
  searchTitles: string[],
  isSeries: boolean,
  season: number,
  seasonAirDate?: string
): any | null {
  if (!Array.isArray(releases) || releases.length === 0) return null;

  const typeFiltered = releases.filter((rel) => {
    const val = String(rel?.type?.value || '').toUpperCase();
    if (!isSeries) return val === 'MOVIE' || val === 'SPECIAL';
    return val !== 'MOVIE' && val !== 'OVA' && val !== 'SPECIAL';
  });
  const poolAfterType =
    typeFiltered.length > 0
      ? typeFiltered
      : isSeries
        ? releases.filter((rel) => String(rel?.type?.value || '').toUpperCase() !== 'MOVIE')
        : releases;
  const basePool = poolAfterType.length > 0 ? poolAfterType : releases;

  const normalizedQueries = Array.from(
    new Set(searchTitles.map((t) => normalizeAniLibriaText(t || '')).filter((t) => t.length >= 2))
  );
  if (normalizedQueries.length === 0) return null;

  const candidates = basePool.filter((rel) => matchesAniLibriaTitle(rel, normalizedQueries));
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const yearA = Number(a?.year) || 9999;
    const yearB = Number(b?.year) || 9999;
    if (yearA !== yearB) return yearA - yearB;
    const sA = ANILIBRIA_SEASON_ORDER[String(a?.season?.value || '').toLowerCase()] || 0;
    const sB = ANILIBRIA_SEASON_ORDER[String(b?.season?.value || '').toLowerCase()] || 0;
    if (sA !== sB) return sA - sB;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  });

  if (!isSeries) {
    return sorted[0] || null;
  }

  const parsedYear =
    seasonAirDate && /^\d{4}/.test(seasonAirDate) ? parseInt(seasonAirDate.slice(0, 4), 10) : 0;
  const parsedMonth =
    seasonAirDate && /^\d{4}-\d{2}/.test(seasonAirDate)
      ? parseInt(seasonAirDate.slice(5, 7), 10)
      : 0;
  const targetQuarter = parsedMonth ? getAnimeSeasonFromMonth(parsedMonth) : null;

  if (season > 1) {
    const explicitSeasonPat = new RegExp(
      `(?:^|[^\\p{L}\\p{N}])(?:s0*${season}|сезон\\s*0*${season}|тв[-\\s]*0*${season}|tv[-\\s]*0*${season}|${season}(?:st|nd|rd|th)\\s+season)(?:[^\\p{L}\\p{N}]|$)`,
      'iu'
    );
    const byExplicitMarker = sorted.find((rel) =>
      explicitSeasonPat.test(
        `${rel?.name?.main || ''} ${rel?.name?.english || ''} ${rel?.alias || ''}`
      )
    );
    if (byExplicitMarker) return byExplicitMarker;

    // Also check bare trailing season number (e.g. "Магическая битва 2") after stripping base title
    // Must be the last word: "JoJo Part 6: Stone Ocean" is not TMDB season 6 (that is Part 7, Steel Ball Run)
    const trailingNumPat = new RegExp(`(?:^|\\s)${season}$`);
    const byTrailingNum = sorted.find((rel) => {
      const mainNorm = normalizeAniLibriaText(rel?.name?.main || '');
      const engNorm = normalizeAniLibriaText(rel?.name?.english || '');
      return [mainNorm, engNorm].some((txt) => {
        if (!txt) return false;
        const stripped = normalizedQueries.reduce((acc, q) => acc.replace(q, ''), txt).trim();
        return stripped.length > 0 && trailingNumPat.test(stripped);
      });
    });
    if (byTrailingNum) return byTrailingNum;

    if (parsedYear > 0) {
      if (targetQuarter) {
        const byYearAndQuarter = sorted.find(
          (rel) =>
            Number(rel?.year) === parsedYear &&
            String(rel?.season?.value || '').toLowerCase() === targetQuarter
        );
        if (byYearAndQuarter) return byYearAndQuarter;
      }
      const sameYear = sorted.filter((rel) => Number(rel?.year) === parsedYear);
      if (sameYear.length === 1) return sameYear[0];
    }

    // Chronological fallback only if we have enough releases for this season
    if (sorted.length >= season) {
      return sorted[season - 1];
    }

    // Never fall back to Season 1 when Season > 1 could not be matched
    return null;
  }

  if (parsedYear > 0) {
    const byYear = sorted.find((rel) => Number(rel?.year) === parsedYear);
    if (byYear) return byYear;
  }

  return sorted[0] || null;
}

export async function fetchAniLibriaStreams(
  searchTitles: string[],
  isSeries: boolean,
  season: number,
  seasonAirDate?: string
): Promise<ResolvedTorrentStream[]> {
  const queries = Array.from(
    new Set(searchTitles.map((t) => (t || '').trim()).filter((t) => t.length >= 2))
  ).slice(0, 3);
  if (queries.length === 0) return [];

  try {
    let targetRel: any = null;
    for (const q of queries) {
      const searchRes = await fetch(
        `https://anilibria.top/api/v1/app/search/releases?query=${encodeURIComponent(q)}`,
        { signal: AbortSignal.timeout(3500) }
      );
      if (!searchRes.ok) continue;
      const data = await searchRes.json();
      if (!Array.isArray(data) || data.length === 0) continue;
      const matched = selectAniLibriaRelease(
        data,
        searchTitles,
        isSeries,
        season,
        seasonAirDate
      );
      if (matched?.id) {
        targetRel = matched;
        break;
      }
    }
    if (!targetRel?.id) return [];

    const detailRes = await fetch(
      `https://anilibria.top/api/v1/anime/releases/${targetRel.id}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!detailRes.ok) return [];
    const detail = await detailRes.json();
    const torrents: any[] = Array.isArray(detail?.torrents) ? detail.torrents : [];
    const out: ResolvedTorrentStream[] = [];

    for (const t of torrents) {
      const hash = typeof t.hash === 'string' ? t.hash.trim().toLowerCase() : '';
      if (!/^[a-f0-9]{40}$/.test(hash)) continue;
      const qDesc = String(t.quality?.description || t.label || '1080p');
      const quality = parseAniLibriaQuality(qDesc, String(t.label || ''));
      const sizeBytes = Number(t.size) || 0;
      const sizeGb = sizeBytes > 0 ? sizeBytes / (1024 * 1024 * 1024) : 5;
      const sizeText =
        sizeBytes > 0
          ? sizeGb >= 1
            ? `${sizeGb.toFixed(2)} GB`
            : `${Math.round(sizeBytes / (1024 * 1024))} MB`
          : '';
      const trackers: string[] = [];
      if (typeof t.magnet === 'string' && t.magnet.includes('tr=')) {
        try {
          const magnetQuery = t.magnet.split('?')[1] || '';
          const magnetParams = new URLSearchParams(magnetQuery);
          for (const tr of magnetParams.getAll('tr')) {
            if (tr && !/retracker\.local/i.test(tr)) {
              trackers.push(tr);
            }
          }
        } catch {}
      }
      const labelTitle = `[AniLibria] ${t.label || detail?.name?.main || 'Релиз'}`;
      out.push({
        infoHash: hash,
        title: labelTitle,
        fullTitle: `${labelTitle} ${t.codec?.value || ''}`,
        languages: ['ru'],
        quality,
        seeders: Number(t.seeders) || 10,
        sizeText,
        sizeGb,
        isMp4: false,
        trackers,
        hasExternalAudio: false,
        hasConfirmedRuAudio: true,
      });
    }
    return out;
  } catch {
    return [];
  }
}
