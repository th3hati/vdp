import { getDateLocale, getSiteLanguage, tr as trStatic, type SiteLanguage } from './i18n';
import type { SeasonEpisodeItem } from './catalogApi';

export interface EpisodeAvailability {
  released: boolean;
  airDate: string | null;
  daysUntil: number | null;
  badgeText: string;
  detailText: string;
}

export interface SeasonOngoingSummary {
  hasUnreleased: boolean;
  releasedCount: number;
  totalCount: number;
  nextUnreleased: {
    episodeNumber: number;
    badgeText: string;
    detailText: string;
  } | null;
}

export interface TitleReleaseAvailability {
  released: boolean;
  releaseDate: string | null;
  daysUntil: number | null;
  badgeText: string;
  detailText: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const UNRELEASED_TMDB_STATUSES = new Set([
  'rumored',
  'planned',
  'in production',
  'post production',
]);

/**
 * Current calendar date (YYYY-MM-DD) in Tokyo (UTC+9), avoiding late-night
 * timezone drift for anime / Asian broadcasts.
 */
export function getTokyoDateString(nowMs = Date.now()): string {
  return new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatShortDate(isoDate: string, lang: SiteLanguage): string {
  const ts = Date.parse(`${isoDate}T12:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Date(ts).toLocaleDateString(getDateLocale(lang), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function formatFullDate(isoDate: string, lang: SiteLanguage): string {
  const ts = Date.parse(`${isoDate}T12:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Date(ts).toLocaleDateString(getDateLocale(lang), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getEpisodeAvailability(
  ep: Pick<SeasonEpisodeItem, 'episodeNumber' | 'airDate' | 'stillPath' | 'runtime'>,
  allEpisodes: ReadonlyArray<Pick<SeasonEpisodeItem, 'episodeNumber' | 'airDate' | 'stillPath' | 'runtime'>> = [],
  lang?: SiteLanguage,
  nowMs = Date.now()
): EpisodeAvailability {
  const effectiveLang = lang ?? getSiteLanguage();
  const todayStr = getTokyoDateString(nowMs);
  const rawDate = typeof ep.airDate === 'string' ? ep.airDate.trim().slice(0, 10) : '';

  if (ISO_DATE_RE.test(rawDate)) {
    if (rawDate <= todayStr) {
      return {
        released: true,
        airDate: rawDate,
        daysUntil: 0,
        badgeText: '',
        detailText: '',
      };
    }

    const daysUntil = Math.max(
      1,
      Math.ceil((Date.parse(`${rawDate}T00:00:00Z`) - Date.parse(`${todayStr}T00:00:00Z`)) / DAY_MS)
    );
    const shortDate = formatShortDate(rawDate, effectiveLang);
    const fullDate = formatFullDate(rawDate, effectiveLang);

    return {
      released: false,
      airDate: rawDate,
      daysUntil,
      badgeText: trStatic(`Скоро • ${shortDate}`, `Soon • ${shortDate}`, effectiveLang),
      detailText: trStatic(
        `Выйдет ${fullDate} (через ${daysUntil} дн.)`,
        `Airs ${fullDate} (in ${daysUntil}d)`,
        effectiveLang
      ),
    };
  }

  // Fallback heuristic for ongoing series where TMDB/Kitsu leaves future episodes without airDate yet
  const datedEpisodes = allEpisodes.filter((item) =>
    typeof item.airDate === 'string' && ISO_DATE_RE.test(item.airDate.trim().slice(0, 10))
  );
  if (datedEpisodes.length > 0 && !ep.stillPath && !ep.runtime) {
    const earlierDated = datedEpisodes
      .filter((item) => item.episodeNumber < ep.episodeNumber)
      .sort((a, b) => a.episodeNumber - b.episodeNumber);

    if (earlierDated.length > 0) {
      const hasUnreleasedEarlier = earlierDated.some(
        (d) => d.airDate.trim().slice(0, 10) > todayStr
      );
      const lastEarlierDate = earlierDated[earlierDated.length - 1].airDate.trim().slice(0, 10);
      const daysSinceLastEarlier = Math.floor(
        (Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${lastEarlierDate}T00:00:00Z`)) / DAY_MS
      );

      if (hasUnreleasedEarlier || (daysSinceLastEarlier >= 0 && daysSinceLastEarlier <= 45)) {
        return {
          released: false,
          airDate: null,
          daysUntil: null,
          badgeText: trStatic('Скоро', 'Soon', effectiveLang),
          detailText: trStatic(
            'Серия ещё не вышла — дата выхода уточняется',
            'Episode has not aired yet — release date TBA',
            effectiveLang
          ),
        };
      }
    }
  }

  return {
    released: true,
    airDate: null,
    daysUntil: 0,
    badgeText: '',
    detailText: '',
  };
}

export function getSeasonOngoingSummary(
  episodes: ReadonlyArray<SeasonEpisodeItem>,
  lang?: SiteLanguage,
  nowMs = Date.now()
): SeasonOngoingSummary {
  if (!episodes || episodes.length === 0) {
    return {
      hasUnreleased: false,
      releasedCount: 0,
      totalCount: 0,
      nextUnreleased: null,
    };
  }

  let releasedCount = 0;
  let nextUnreleased: SeasonOngoingSummary['nextUnreleased'] = null;

  for (const ep of episodes) {
    const avail = getEpisodeAvailability(ep, episodes, lang, nowMs);
    if (avail.released) {
      releasedCount += 1;
    } else if (!nextUnreleased) {
      nextUnreleased = {
        episodeNumber: ep.episodeNumber,
        badgeText: avail.badgeText,
        detailText: avail.detailText,
      };
    }
  }

  return {
    hasUnreleased: releasedCount < episodes.length,
    releasedCount,
    totalCount: episodes.length,
    nextUnreleased,
  };
}

export function getTitleReleaseAvailability(
  input: {
    releaseDate?: string | null;
    status?: string | null;
    isSeries?: boolean;
  },
  lang?: SiteLanguage,
  nowMs = Date.now()
): TitleReleaseAvailability {
  const effectiveLang = lang ?? getSiteLanguage();
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  const rawDate =
    typeof input.releaseDate === 'string' ? input.releaseDate.trim().slice(0, 10) : '';

  if (ISO_DATE_RE.test(rawDate)) {
    if (rawDate <= todayStr) {
      return {
        released: true,
        releaseDate: rawDate,
        daysUntil: 0,
        badgeText: '',
        detailText: '',
      };
    }

    const daysUntil = Math.max(
      1,
      Math.ceil(
        (Date.parse(`${rawDate}T00:00:00Z`) - Date.parse(`${todayStr}T00:00:00Z`)) / DAY_MS
      )
    );
    const shortDate = formatShortDate(rawDate, effectiveLang);
    const fullDate = formatFullDate(rawDate, effectiveLang);

    return {
      released: false,
      releaseDate: rawDate,
      daysUntil,
      badgeText: trStatic(`Скоро • ${shortDate}`, `Soon • ${shortDate}`, effectiveLang),
      detailText: input.isSeries
        ? trStatic(
            `Сериал ещё не вышел • Премьера ${fullDate} (через ${daysUntil} дн.)`,
            `Series not released yet • Premieres ${fullDate} (in ${daysUntil}d)`,
            effectiveLang
          )
        : trStatic(
            `Фильм ещё не вышел • Премьера ${fullDate} (через ${daysUntil} дн.)`,
            `Movie not released yet • Releases ${fullDate} (in ${daysUntil}d)`,
            effectiveLang
          ),
    };
  }

  const normalizedStatus = (input.status || '').trim().toLowerCase();
  if (UNRELEASED_TMDB_STATUSES.has(normalizedStatus)) {
    return {
      released: false,
      releaseDate: null,
      daysUntil: null,
      badgeText: trStatic('Скоро', 'Soon', effectiveLang),
      detailText: input.isSeries
        ? trStatic(
            'Сериал ещё не вышел — дата премьеры уточняется',
            'Series not released yet — premiere date TBA',
            effectiveLang
          )
        : trStatic(
            'Фильм ещё не вышел — дата премьеры уточняется',
            'Movie not released yet — release date TBA',
            effectiveLang
          ),
    };
  }

  return {
    released: true,
    releaseDate: null,
    daysUntil: 0,
    badgeText: '',
    detailText: '',
  };
}
