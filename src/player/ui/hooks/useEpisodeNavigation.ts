import { useEffect, useMemo, useState } from 'react';
import {
  type SeasonEpisodeItem,
  type SeriesSeasonInfo,
  fetchSeasonEpisodes,
} from '../../../utils/torrentResolver';
import { getEpisodeAvailability } from '../../../utils/episodeAvailability';
import { useI18n } from '../../../utils/i18n';

export interface EpisodeTarget {
  season: number;
  episode: number;
}

export interface UpcomingEpisodeInfo {
  season: number;
  episode: number;
  badgeText: string;
  detailText: string;
}

export function useEpisodeNavigation(
  isSeries: boolean,
  seasons: SeriesSeasonInfo[],
  selectedSeason: number,
  selectedEpisode: number,
  tmdbId?: number | null,
  imdbId?: string | null
) {
  const { lang } = useI18n();
  const [seasonEpisodesMap, setSeasonEpisodesMap] = useState<Map<number, SeasonEpisodeItem[]>>(
    () => new Map()
  );

  const currentSeasonInfo = useMemo(
    () => seasons.find((s) => s.seasonNumber === selectedSeason) || seasons[0],
    [seasons, selectedSeason]
  );

  const episodeCount = currentSeasonInfo?.episodeCount || 0;

  useEffect(() => {
    if (!isSeries || !tmdbId || !currentSeasonInfo) {
      return;
    }
    let cancelled = false;
    const seasonsToFetch = [selectedSeason];
    if (selectedEpisode >= episodeCount) {
      const nextSeason = seasons.find((s) => s.seasonNumber === selectedSeason + 1);
      if (nextSeason && nextSeason.episodeCount > 0) {
        seasonsToFetch.push(nextSeason.seasonNumber);
      }
    }

    void Promise.all(
      seasonsToFetch.map(async (sNum) => {
        const sObj = seasons.find((s) => s.seasonNumber === sNum);
        const list = await fetchSeasonEpisodes(
          tmdbId,
          sNum,
          sObj?.episodeCount || 12,
          imdbId || undefined
        ).catch(() => [] as SeasonEpisodeItem[]);
        return [sNum, list] as const;
      })
    ).then((pairs) => {
      if (cancelled) return;
      setSeasonEpisodesMap((prev) => {
        const next = new Map(prev);
        for (const [sNum, list] of pairs) {
          if (list.length > 0) next.set(sNum, list);
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [currentSeasonInfo, episodeCount, imdbId, isSeries, seasons, selectedEpisode, selectedSeason, tmdbId]);

  const episodesList = useMemo(() => {
    if (episodeCount <= 0) return [];
    const epItems = seasonEpisodesMap.get(selectedSeason);
    const allNums = Array.from({ length: episodeCount }, (_, i) => i + 1);
    if (!epItems || epItems.length === 0) return allNums;
    return allNums.filter((num) => {
      const item = epItems.find((e) => e.episodeNumber === num);
      return !item || getEpisodeAvailability(item, epItems, lang).released;
    });
  }, [episodeCount, lang, seasonEpisodesMap, selectedSeason]);

  const prevEpisodeTarget = useMemo<EpisodeTarget | null>(() => {
    if (!isSeries) return null;
    if (selectedEpisode > 1) {
      return { season: selectedSeason, episode: selectedEpisode - 1 };
    }
    const prevSeason = seasons.find((s) => s.seasonNumber === selectedSeason - 1);
    if (prevSeason && prevSeason.episodeCount > 0) {
      return { season: prevSeason.seasonNumber, episode: prevSeason.episodeCount };
    }
    return null;
  }, [isSeries, seasons, selectedEpisode, selectedSeason]);

  const { nextEpisodeTarget, nextUpcomingEpisode } = useMemo<{
    nextEpisodeTarget: EpisodeTarget | null;
    nextUpcomingEpisode: UpcomingEpisodeInfo | null;
  }>(() => {
    if (!isSeries) return { nextEpisodeTarget: null, nextUpcomingEpisode: null };
    let candidate: EpisodeTarget | null = null;
    if (episodeCount > 0 && selectedEpisode < episodeCount) {
      candidate = { season: selectedSeason, episode: selectedEpisode + 1 };
    } else {
      const nextSeason = seasons.find((s) => s.seasonNumber === selectedSeason + 1);
      if (nextSeason && nextSeason.episodeCount > 0) {
        candidate = { season: nextSeason.seasonNumber, episode: 1 };
      }
    }
    if (!candidate) return { nextEpisodeTarget: null, nextUpcomingEpisode: null };

    const epItems = seasonEpisodesMap.get(candidate.season);
    const candidateItem = epItems?.find((e) => e.episodeNumber === candidate.episode);
    if (candidateItem && epItems) {
      const avail = getEpisodeAvailability(candidateItem, epItems, lang);
      if (!avail.released) {
        return {
          nextEpisodeTarget: null,
          nextUpcomingEpisode: {
            season: candidate.season,
            episode: candidate.episode,
            badgeText: avail.badgeText,
            detailText: avail.detailText,
          },
        };
      }
    }

    return { nextEpisodeTarget: candidate, nextUpcomingEpisode: null };
  }, [episodeCount, isSeries, lang, seasonEpisodesMap, seasons, selectedEpisode, selectedSeason]);

  return {
    episodesList,
    prevEpisodeTarget,
    nextEpisodeTarget,
    nextUpcomingEpisode,
  };
}
