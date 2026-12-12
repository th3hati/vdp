import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ContainerChapter,
  SkipSegment,
  getSkipSegmentOsdMessage,
  resolveSkipSegments,
} from '../../../utils/animeSkip';
import type { PlayerStore } from '../../core/playerStore';
import type { EpisodeTarget, UpcomingEpisodeInfo } from './useEpisodeNavigation';
import { useStoreSelector } from './useStoreSelector';
import { tr } from '../../../utils/i18n';

const AUTO_SKIP_KEY = 'vdp_auto_skip_op_v1';

export interface UseSkipSegmentsParams {
  store: PlayerStore;
  tmdbId: number | null;
  imdbId: string | null;
  isSeries: boolean;
  season: number;
  episode: number;
  originalTitle?: string;
  title?: string;
  releaseYear?: string | number | null;
  isAnime: boolean;
  chapters: ContainerChapter[];
  nextEpisodeTarget: EpisodeTarget | null;
  nextUpcomingEpisode?: UpcomingEpisodeInfo | null;
  onSeekTo: (targetSec: number, immediate?: boolean) => void;
  onSwitchEpisode: (ep: number, season?: number) => void;
  onSaveProgress: () => void;
  onOsd: (msg: string) => void;
  onShowControls: () => void;
}

export function useSkipSegments({
  store,
  tmdbId,
  imdbId,
  isSeries,
  season,
  episode,
  originalTitle,
  title,
  releaseYear,
  isAnime,
  chapters,
  nextEpisodeTarget,
  nextUpcomingEpisode,
  onSeekTo,
  onSwitchEpisode,
  onSaveProgress,
  onOsd,
  onShowControls,
}: UseSkipSegmentsParams) {
  const [skipSegments, setSkipSegments] = useState<SkipSegment[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [autoSkipOpening, setAutoSkipOpening] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_SKIP_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const autoSkippedIdsRef = useRef<Set<string>>(new Set());
  const episodeKeyRef = useRef<string>('');

  const durationBucket = useStoreSelector(store, (s) =>
    s.duration > 0 ? Math.round(s.duration / 30) * 30 : 0
  );
  const isPlaying = useStoreSelector(store, (s) => s.isPlaying);

  useEffect(() => {
    const epSig = `${tmdbId ?? ''}:${season}:${episode}`;
    if (episodeKeyRef.current !== epSig) {
      episodeKeyRef.current = epSig;
      setSkipSegments([]);
      setDismissedIds([]);
      autoSkippedIdsRef.current.clear();
    }

    let cancelled = false;
    resolveSkipSegments({
      tmdbId,
      imdbId,
      isSeries,
      season,
      episode,
      originalTitle,
      title,
      releaseYear: releaseYear != null ? String(releaseYear) : undefined,
      durationSec: durationBucket,
      isAnime,
      chapters,
    }).then((segments) => {
      if (!cancelled && segments.length > 0) {
        setSkipSegments(segments);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    chapters,
    durationBucket,
    episode,
    imdbId,
    isAnime,
    isSeries,
    originalTitle,
    releaseYear,
    season,
    title,
    tmdbId,
  ]);

  const activeSkipSegment = useStoreSelector(
    store,
    (s) =>
      skipSegments.find(
        (seg) =>
          !dismissedIds.includes(seg.id) &&
          s.time >= seg.startTime &&
          s.time < seg.endTime - 0.75
      ) || null
  );

  const handleSkipSegment = useCallback(
    (seg: SkipSegment) => {
      autoSkippedIdsRef.current.add(seg.id);
      setDismissedIds((prev) => (prev.includes(seg.id) ? prev : [...prev, seg.id]));
      const effectiveDuration = store.getSnapshot().duration;
      const isEnding = seg.type === 'ed' || seg.type === 'mixed-ed';

      if (isEnding && effectiveDuration > 0 && seg.endTime >= effectiveDuration - 6) {
        if (nextEpisodeTarget) {
          onSaveProgress();
          onOsd(
            tr(
              `Следующая серия: S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode}`,
              `Next episode: S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode}`
            )
          );
          onSwitchEpisode(nextEpisodeTarget.episode, nextEpisodeTarget.season);
          return;
        }
        onSeekTo(Math.max(0, effectiveDuration - 2), true);
        if (nextUpcomingEpisode) {
          onOsd(
            tr(
              `Серия ${nextUpcomingEpisode.episode} ещё не вышла (${nextUpcomingEpisode.badgeText})`,
              `Episode ${nextUpcomingEpisode.episode} not aired yet (${nextUpcomingEpisode.badgeText})`
            )
          );
        } else {
          onOsd(getSkipSegmentOsdMessage(seg.type));
        }
        onShowControls();
        return;
      }

      const clampedTarget =
        effectiveDuration > 0
          ? Math.min(Math.ceil(seg.endTime), Math.max(0, effectiveDuration - 2))
          : Math.ceil(seg.endTime);
      onSeekTo(clampedTarget, true);
      onOsd(getSkipSegmentOsdMessage(seg.type));
      onShowControls();
    },
    [
      nextEpisodeTarget,
      nextUpcomingEpisode,
      onOsd,
      onSaveProgress,
      onSeekTo,
      onShowControls,
      onSwitchEpisode,
      store,
    ]
  );

  const dismissSkipSegment = useCallback((id: string) => {
    setDismissedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const toggleAutoSkipOpening = useCallback(() => {
    setAutoSkipOpening((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_SKIP_KEY, next ? 'true' : 'false');
      } catch {}
      onOsd(
        next
          ? tr('Автопропуск опенинга: Вкл', 'Auto-skip intro: On')
          : tr('Автопропуск опенинга: Выкл', 'Auto-skip intro: Off')
      );
      return next;
    });
  }, [onOsd]);

  useEffect(() => {
    if (!autoSkipOpening || !isPlaying || !activeSkipSegment) return;
    const isOp = activeSkipSegment.type === 'op' || activeSkipSegment.type === 'mixed-op';
    if (!isOp || autoSkippedIdsRef.current.has(activeSkipSegment.id)) return;
    handleSkipSegment(activeSkipSegment);
  }, [activeSkipSegment, autoSkipOpening, handleSkipSegment, isPlaying]);

  return {
    skipSegments,
    activeSkipSegment,
    autoSkipOpening,
    handleSkipSegment,
    dismissSkipSegment,
    toggleAutoSkipOpening,
  };
}
