import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerSkipBackFilled,
  IconPlayerSkipForwardFilled,
  IconRewindBackward10,
  IconRewindForward10,
} from '@tabler/icons-react';
import { extractVideoFileName } from '../../utils/helpers';
import {
  extractVoiceoverLabel,
  resolveAbsoluteEpisodeNumber,
  type ResolvedMediaMetadata,
  type SeriesSeasonInfo,
} from '../../utils/torrentResolver';
import type { StreamSessionApi } from '../session/useStreamSession';
import { useSubtitles } from '../subtitles/useSubtitles';
import { ControlsBar } from './ControlsBar';
import { TopBar } from './TopBar';
import { VideoSurface } from './VideoSurface';
import { useAutoHideControls } from './hooks/useAutoHideControls';
import { useEpisodeNavigation } from './hooks/useEpisodeNavigation';
import { useFullscreen } from './hooks/useFullscreen';
import { useHotkeys } from './hooks/useHotkeys';
import { useOsd } from './hooks/useOsd';
import { usePictureInPicture } from './hooks/usePictureInPicture';
import { usePlaybackEngine } from './hooks/usePlaybackEngine';
import { useProgressSaver } from './hooks/useProgressSaver';
import { useSkipSegments } from './hooks/useSkipSegments';
import { useStoreSelector } from './hooks/useStoreSelector';
import { BufferingPill } from './overlays/BufferingPill';
import { ErrorOverlay } from './overlays/ErrorOverlay';
import { LogoLoader } from './overlays/LogoLoader';
import { NextEpisodeCard } from './overlays/NextEpisodeCard';
import { EpisodesDrawer } from './overlays/EpisodesDrawer';
import { Osd } from './overlays/Osd';
import { SkipSegmentButton } from './overlays/SkipSegmentButton';
import { SubtitleOverlay } from './overlays/SubtitleOverlay';
import { SubtitleSyncEditor } from './overlays/SubtitleSyncEditor';
import type { SettingsMenuView } from './settings/menuViews';
import { useI18n } from '../../utils/i18n';
import { canSeekNatively } from '../core/timeline';
import {
  computeExpectedTime,
  evaluateDriftSync,
  shouldApplyRemotePlayback,
} from '../../together/syncMath';
import type { TogetherPlayerBridge } from '../../together/types';
import { FloatingReactionsOverlay } from '../../together/FloatingReactionsOverlay';

export interface PlayerMediaInfo {
  title: string | null;
  meta: ResolvedMediaMetadata | null;
  tmdbId: number | null;
  imdbId: string | null;
  isAnime: boolean;
  isSeries: boolean;
}

export interface PlayerEpisodeContext {
  seasons: SeriesSeasonInfo[];
  season: number;
  episode: number;
  onSwitchSeason: (season: number) => void;
  onSwitchEpisode: (episode: number, season?: number) => void;
}

export interface PlayerProps {
  session: StreamSessionApi;
  media: PlayerMediaInfo;
  episodes: PlayerEpisodeContext;
  onExit: () => void;
  onSaveProgress: (currentTime: number, duration: number) => void;
  togetherSync?: TogetherPlayerBridge;
  currentUserId?: string;
  embedded?: boolean;
  fullscreenTargetRef?: React.RefObject<HTMLDivElement | null>;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  onControlsVisibilityChange?: (visible: boolean) => void;
}

export const Player: React.FC<PlayerProps> = ({
  session,
  media,
  episodes,
  onExit,
  onSaveProgress,
  togetherSync,
  currentUserId = '',
  embedded = false,
  fullscreenTargetRef,
  onFullscreenChange,
  onControlsVisibilityChange,
}) => {
  const { tr } = useI18n();
  const { state: sessionState, reportFailure } = session;
  const episodeKey = `${episodes.season}:${episodes.episode}`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const [settingsView, setSettingsView] = useState<SettingsMenuView>('closed');
  const [episodesDrawerOpen, setEpisodesDrawerOpen] = useState(false);
  const [syncEditorOpen, setSyncEditorOpen] = useState(false);
  const [autoNextDismissed, setAutoNextDismissed] = useState(false);
  const canControl = togetherSync ? togetherSync.canControl : true;

  const suppressOutboundUntilRef = useRef<number>(0);
  const lastSyncedRevisionRef = useRef<number>(0);
  const hasAppliedInitialSyncRef = useRef<boolean>(false);
  const lastRemoteSeekAtRef = useRef<number>(0);
  const syncTickCounterRef = useRef<number>(0);

  useEffect(() => {
    setAutoNextDismissed(false);
    setSettingsView('closed');
    setSyncEditorOpen(false);
    hasAppliedInitialSyncRef.current = false;
  }, [episodeKey]);

  const { osdMessage, triggerOsd } = useOsd();
  const { episodesList, prevEpisodeTarget, nextEpisodeTarget, nextUpcomingEpisode } =
    useEpisodeNavigation(
      media.isSeries,
      episodes.seasons,
      episodes.season,
      episodes.episode,
      media.tmdbId,
      media.imdbId
    );

  // Ref for progress saver so engine callbacks don't recreate on every render
  const saveNowRef = useRef<() => void>(() => {});

  const storeRef = useRef<ReturnType<typeof usePlaybackEngine>['store'] | null>(null);

  const handleSwitchSeasonSafe = useCallback(
    (seasonNum: number) => {
      saveNowRef.current();
      episodes.onSwitchSeason(seasonNum);
    },
    [episodes]
  );

  const handleSwitchEpisodeSafe = useCallback(
    (episodeNum: number, seasonNum?: number) => {
      saveNowRef.current();
      episodes.onSwitchEpisode(episodeNum, seasonNum);
    },
    [episodes]
  );

  const handleFatalHlsError = useCallback(
    (mediaErrorCode = 4) => {
      reportFailure(storeRef.current?.getSnapshot().time ?? 0, mediaErrorCode);
    },
    [reportFailure]
  );

  const handleEnded = useCallback(() => {
    // A remux/HLS stream can end early when ffmpeg dies; that is a failure, not the end of the episode
    const snap = storeRef.current?.getSnapshot();
    if (snap && snap.duration > 0 && snap.time < snap.duration - 30) {
      reportFailure(snap.time);
      return;
    }
    if (togetherSync) {
      togetherSync.onMediaEnded();
      return;
    }
    if (nextEpisodeTarget && !autoNextDismissed) {
      triggerOsd(
        tr(
          `Следующая серия: S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode}`,
          `Next episode: S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode}`
        )
      );
      handleSwitchEpisodeSafe(nextEpisodeTarget.episode, nextEpisodeTarget.season);
    }
  }, [autoNextDismissed, handleSwitchEpisodeSafe, nextEpisodeTarget, reportFailure, togetherSync, tr, triggerOsd]);

  const engine = usePlaybackEngine({
    videoRef,
    source: sessionState.source,
    sessionStatus: sessionState.status,
    durationHint: sessionState.durationHint,
    hasActiveTorrent: Boolean(sessionState.active),
    episodeKey,
    autoPlayOnReady: togetherSync ? Boolean(togetherSync.remotePlayback?.isPlaying) : true,
    onNeedReload: session.reloadAt,
    onFailure: session.reportFailure,
    onSourceReady: session.markSourceReady,
    onDurationChange: session.updateDuration,
    onSyncMetadata: session.syncMetadata,
    onEnded: handleEnded,
    onSaveProgress: () => saveNowRef.current(),
  });

  storeRef.current = engine.store;
  session.positionGetterRef.current = () => engine.store.getSnapshot().time;

  const { saveNow } = useProgressSaver(engine.store, episodeKey, onSaveProgress);
  saveNowRef.current = saveNow;

  const isPlaying = useStoreSelector(engine.store, (s) => s.isPlaying);
  const isLoaderReady = useStoreSelector(engine.store, (s) => s.loaderPhase === 'ready');
  const isNearEnd = useStoreSelector(
    engine.store,
    (s) =>
      media.isSeries &&
      Boolean(nextEpisodeTarget) &&
      s.duration > 120 &&
      s.duration - s.time <= 15 &&
      s.duration - s.time > 0
  );

  const { controlsVisible, scheduleHideControls, handleMouseMove } = useAutoHideControls(
    isPlaying,
    settingsView !== 'closed' || episodesDrawerOpen || syncEditorOpen
  );

  useEffect(() => {
    onControlsVisibilityChange?.(controlsVisible || !isPlaying || settingsView !== 'closed' || syncEditorOpen);
  }, [controlsVisible, isPlaying, onControlsVisibilityChange, settingsView, syncEditorOpen]);

  const absoluteEpisode = media.isSeries
    ? resolveAbsoluteEpisodeNumber(media.imdbId, episodes.season, episodes.episode)
    : undefined;
  const activeVoiceoverLabel =
    sessionState.voiceover ||
    (sessionState.active
      ? extractVoiceoverLabel(sessionState.active.fullTitle || sessionState.active.title, sessionState.lang)
      : null);

  const subtitles = useSubtitles({
    imdbId: media.imdbId,
    tmdbId: media.tmdbId,
    isSeries: media.isSeries,
    season: episodes.season,
    episode: episodes.episode,
    absoluteEpisode,
    activeStream: sessionState.active,
    embeddedTracks: sessionState.container.subtitles,
    currentVoiceover: activeVoiceoverLabel,
    onNotify: triggerOsd,
  });

  useEffect(() => {
    if (settingsView === 'subtitles') {
      void subtitles.searchExternalSubtitles();
    }
  }, [settingsView, subtitles.searchExternalSubtitles]);

  const { isFullscreen, toggleFullscreen } = useFullscreen(
    fullscreenTargetRef ?? containerRef,
    triggerOsd,
    onFullscreenChange
  );
  const { isPiPActive, togglePiP } = usePictureInPicture(
    videoRef,
    sessionState.source?.url ?? null,
    triggerOsd
  );

  const {
    skipSegments,
    activeSkipSegment,
    autoSkipOpening,
    handleSkipSegment,
    dismissSkipSegment,
    toggleAutoSkipOpening,
  } = useSkipSegments({
    store: engine.store,
    tmdbId: media.tmdbId,
    imdbId: media.imdbId,
    isSeries: media.isSeries,
    season: episodes.season,
    episode: episodes.episode,
    originalTitle: media.meta?.originalTitle,
    title: media.meta?.title,
    releaseYear: media.meta?.releaseYear,
    isAnime: media.isAnime,
    chapters: sessionState.container.chapters,
    nextEpisodeTarget,
    nextUpcomingEpisode,
    onSeekTo: engine.seekTo,
    onSwitchEpisode: episodes.onSwitchEpisode,
    onSaveProgress: saveNow,
    onOsd: triggerOsd,
    onShowControls: scheduleHideControls,
  });

  const notifyHostOnly = useCallback(() => {
    triggerOsd(tr('Управляет только ведущий комнаты', 'Only the room host controls playback'));
  }, [tr, triggerOsd]);

  const emitRoomPlayback = useCallback(
    (isPlayingNext: boolean, currentTimeNext: number, rateNext: number) => {
      if (!togetherSync || !togetherSync.canControl) return;
      if (Date.now() < suppressOutboundUntilRef.current) return;
      togetherSync.onUserPlaybackAction({
        isPlaying: isPlayingNext,
        currentTime: Math.max(0, currentTimeNext),
        playbackRate: rateNext,
      });
    },
    [togetherSync]
  );

  const engineRef = useRef(engine);
  engineRef.current = engine;
  const togetherSyncRef = useRef(togetherSync);
  togetherSyncRef.current = togetherSync;
  const sessionSourceRef = useRef(sessionState.source);
  sessionSourceRef.current = sessionState.source;
  const sessionStatusRef = useRef(sessionState.status);
  sessionStatusRef.current = sessionState.status;

  // Применение входящего состояния воспроизведения комнаты
  useEffect(() => {
    const sync = togetherSyncRef.current;
    if (!sync?.remotePlayback) return;
    if (sessionState.status !== 'ready') return;

    const remote = sync.remotePlayback;
    const isInitial = !hasAppliedInitialSyncRef.current;
    const shouldApply = shouldApplyRemotePlayback(
      lastSyncedRevisionRef.current,
      remote,
      currentUserId,
      isInitial
    );

    if (remote.revision > lastSyncedRevisionRef.current) {
      lastSyncedRevisionRef.current = remote.revision;
    }
    if (!shouldApply) return;

    hasAppliedInitialSyncRef.current = true;
    suppressOutboundUntilRef.current = Date.now() + 800;

    const eng = engineRef.current;
    const snap = eng.store.getSnapshot();
    const expectedTime = computeExpectedTime(remote, Date.now(), snap.duration);
    const nativeSeek = sessionState.source ? canSeekNatively(sessionState.source.mode) : true;
    const drift = Math.abs(snap.time - expectedTime);

    if (Math.abs(eng.playbackRate - remote.playbackRate) > 0.01) {
      eng.setPlaybackRate(remote.playbackRate);
    }

    if ((isInitial && drift > 0.6) || (!isInitial && drift > (nativeSeek ? 0.9 : 1.4))) {
      lastRemoteSeekAtRef.current = Date.now();
      eng.seekTo(expectedTime, true, remote.isPlaying);
    }

    eng.setPlaying(remote.isPlaying);
  }, [
    currentUserId,
    sessionState.source,
    sessionState.status,
    togetherSync?.remotePlayback,
  ]);

  const hasTogetherSync = Boolean(togetherSync);

  // Периодическая проверка дрейфа и отчёт телеметрии участника
  useEffect(() => {
    if (!hasTogetherSync) return;
    const timer = window.setInterval(() => {
      const sync = togetherSyncRef.current;
      const eng = engineRef.current;
      const status = sessionStatusRef.current;
      const source = sessionSourceRef.current;
      if (!sync?.remotePlayback) return;

      const snap = eng.store.getSnapshot();
      const remote = sync.remotePlayback;
      syncTickCounterRef.current += 1;

      if (status !== 'ready') {
        if (syncTickCounterRef.current % 2 === 0) {
          sync.onPlaybackTick({
            currentTime: snap.time,
            isPlaying: false,
            isDesynced: true,
          });
        }
        return;
      }

      const expectedTime = computeExpectedTime(remote, Date.now(), snap.duration);
      const nativeSeek = source ? canSeekNatively(source.mode) : true;
      const nowMs = Date.now();
      const evalRes = evaluateDriftSync({
        localTime: snap.time,
        expectedTime,
        canSeekNatively: nativeSeek,
        lastRemoteSeekAtMs: lastRemoteSeekAtRef.current,
        nowMs,
      });

      if (evalRes.shouldSeek && nowMs > suppressOutboundUntilRef.current) {
        suppressOutboundUntilRef.current = nowMs + 800;
        lastRemoteSeekAtRef.current = nowMs;
        eng.seekTo(expectedTime, true, remote.isPlaying);
      }

      if (snap.isPlaying !== remote.isPlaying && nowMs > suppressOutboundUntilRef.current) {
        suppressOutboundUntilRef.current = nowMs + 800;
        eng.setPlaying(remote.isPlaying);
      }

      if (Math.abs(eng.playbackRate - remote.playbackRate) > 0.01) {
        eng.setPlaybackRate(remote.playbackRate);
      }

      if (syncTickCounterRef.current % 2 === 0) {
        sync.onPlaybackTick({
          currentTime: snap.time,
          isPlaying: snap.isPlaying,
          isDesynced: evalRes.isDesynced || snap.isPlaying !== remote.isPlaying,
        });
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [hasTogetherSync]);

  const handleTogglePlay = useCallback(() => {
    if (!canControl) {
      notifyHostOnly();
      scheduleHideControls();
      return;
    }
    const playing = engine.togglePlay();
    if (playing === true) {
      triggerOsd(tr('Воспроизведение', 'Play'));
      emitRoomPlayback(true, engine.store.getSnapshot().time, engine.playbackRate);
    } else if (playing === false) {
      triggerOsd(tr('Пауза', 'Pause'));
      emitRoomPlayback(false, engine.store.getSnapshot().time, engine.playbackRate);
    }
    scheduleHideControls();
  }, [canControl, emitRoomPlayback, engine, notifyHostOnly, scheduleHideControls, tr, triggerOsd]);

  const handleToggleMute = useCallback(() => {
    const muted = engine.toggleMute();
    triggerOsd(muted ? tr('Без звука', 'Muted') : tr('Звук включён', 'Unmuted'));
  }, [engine, tr, triggerOsd]);

  const handleStepVolume = useCallback(
    (delta: number) => {
      const next = engine.adjustVolume(delta);
      triggerOsd(tr(`Громкость: ${Math.round(next * 100)}%`, `Volume: ${Math.round(next * 100)}%`));
    },
    [engine, tr, triggerOsd]
  );

  const handleSetVolume = useCallback(
    (nextVol: number) => {
      const next = engine.applyVolume(nextVol);
      triggerOsd(tr(`Громкость: ${Math.round(next * 100)}%`, `Volume: ${Math.round(next * 100)}%`));
    },
    [engine, tr, triggerOsd]
  );

  const handleStepSeek = useCallback(
    (deltaSec: number) => {
      if (!canControl) {
        notifyHostOnly();
        scheduleHideControls();
        return;
      }
      const nextTarget = Math.max(0, engine.store.getSnapshot().time + deltaSec);
      engine.seekBy(deltaSec);
      emitRoomPlayback(engine.store.getSnapshot().isPlaying, nextTarget, engine.playbackRate);
      triggerOsd(
        deltaSec > 0
          ? tr(`+${deltaSec} сек`, `+${deltaSec}s`)
          : tr(`${deltaSec} сек`, `${deltaSec}s`)
      );
      scheduleHideControls();
    },
    [canControl, emitRoomPlayback, engine, notifyHostOnly, scheduleHideControls, tr, triggerOsd]
  );

  useHotkeys({
    onTogglePlay: handleTogglePlay,
    onSeekStep: handleStepSeek,
    onVolumeStep: handleStepVolume,
    onToggleMute: handleToggleMute,
    onToggleFullscreen: toggleFullscreen,
    onTogglePiP: togglePiP,
    onToggleSubtitles: subtitles.toggleSubtitles,
    onNextEpisode:
      !togetherSync && nextEpisodeTarget
        ? () => handleSwitchEpisodeSafe(nextEpisodeTarget.episode, nextEpisodeTarget.season)
        : !togetherSync && nextUpcomingEpisode
          ? () =>
              triggerOsd(
                tr(
                  `Серия ${nextUpcomingEpisode.episode} ещё не вышла (${nextUpcomingEpisode.badgeText})`,
                  `Episode ${nextUpcomingEpisode.episode} not aired yet (${nextUpcomingEpisode.badgeText})`
                )
              )
          : undefined,
    onSkipSegment:
      activeSkipSegment && canControl
        ? () => {
            handleSkipSegment(activeSkipSegment);
            emitRoomPlayback(
              engine.store.getSnapshot().isPlaying,
              activeSkipSegment.endTime,
              engine.playbackRate
            );
          }
        : undefined,
    isSettingsOpen: settingsView !== 'closed',
    onCloseSettings: () => setSettingsView('closed'),
    isSyncEditorOpen: syncEditorOpen,
    onCloseSyncEditor: () => setSyncEditorOpen(false),
  });

  const handleExit = useCallback(() => {
    saveNow();
    onExit();
  }, [onExit, saveNow]);

  const handleTopBarExit = useCallback(() => {
    if (embedded && isFullscreen) {
      toggleFullscreen();
      return;
    }
    handleExit();
  }, [embedded, handleExit, isFullscreen, toggleFullscreen]);

  const handleVideoClick = useCallback(() => {
    if (settingsView !== 'closed') {
      setSettingsView('closed');
      return;
    }
    if (lastPointerTypeRef.current === 'touch' && !controlsVisible) {
      scheduleHideControls();
      return;
    }
    handleTogglePlay();
  }, [controlsVisible, handleTogglePlay, scheduleHideControls, settingsView]);

  const sourceUrl = sessionState.source?.url ?? null;
  const baseTitle = media.title || (sourceUrl ? extractVideoFileName(sourceUrl) : tr('Видео', 'Video'));
  const displayTitle = media.isSeries
    ? tr(
        `${baseTitle} — Сезон ${episodes.season}, Серия ${episodes.episode}`,
        `${baseTitle} — Season ${episodes.season}, Episode ${episodes.episode}`
      )
    : baseTitle;

  const hasError = sessionState.status === 'error';
  const showNextCard = isNearEnd && !autoNextDismissed;

  const currentPosForSwitch = () => engine.store.getSnapshot().time;

  return (
    <div
      ref={containerRef}
      className={`vdp-player${embedded ? ' vdp-player-embedded' : ''}${
        syncEditorOpen
          ? ' sub-sync-open'
          : !controlsVisible && isPlaying && settingsView === 'closed'
            ? ' controls-hidden'
            : ''
      }`}
      onPointerDown={(e) => {
        lastPointerTypeRef.current = e.pointerType || 'mouse';
      }}
      onMouseMove={handleMouseMove}
    >
      <Osd message={osdMessage} />
      <TopBar
        title={displayTitle}
        onExit={handleTopBarExit}
        hideBackButton={Boolean(embedded && !isFullscreen)}
        isSeries={media.isSeries && !togetherSync}
        episodesOpen={episodesDrawerOpen}
        onToggleEpisodes={() => {
          setSettingsView('closed');
          setSyncEditorOpen(false);
          setEpisodesDrawerOpen((v) => !v);
        }}
      />

      <VideoSurface
        videoRef={videoRef}
        src={sourceUrl}
        streamGeneration={session.streamGeneration}
        onFatalHlsError={handleFatalHlsError}
        onClick={handleVideoClick}
        onDoubleClick={toggleFullscreen}
        videoProps={engine.videoProps}
      />

      {!hasError && (
        <SubtitleOverlay
          store={engine.store}
          videoRef={videoRef}
          sourceOffsetSec={sessionState.source?.offsetSec ?? 0}
          cues={subtitles.cues}
          offsetSec={subtitles.offsetSec}
          style={subtitles.style}
        />
      )}

      {!hasError && isLoaderReady && !episodesDrawerOpen && !syncEditorOpen && settingsView === 'closed' && (
        <div className="vdp-mobile-center-controls">
          {media.isSeries && !togetherSync && prevEpisodeTarget && (
            <button
              type="button"
              className="vdp-mobile-center-btn is-sm"
              onClick={() => handleSwitchEpisodeSafe(prevEpisodeTarget.episode, prevEpisodeTarget.season)}
              aria-label={tr('Предыдущая серия', 'Previous episode')}
            >
              <IconPlayerSkipBackFilled size={20} />
            </button>
          )}
          <button
            type="button"
            className="vdp-mobile-center-btn"
            onClick={() => handleStepSeek(-10)}
            aria-label={tr('Назад на 10 секунд', 'Rewind 10 seconds')}
          >
            <IconRewindBackward10 size={24} stroke={1.9} />
          </button>
          <button
            type="button"
            className="vdp-mobile-center-btn is-primary"
            onClick={canControl ? handleTogglePlay : notifyHostOnly}
            style={!canControl ? { opacity: 0.5 } : undefined}
            aria-label={isPlaying ? tr('Пауза', 'Pause') : tr('Воспроизвести', 'Play')}
          >
            {isPlaying ? <IconPlayerPauseFilled size={26} /> : <IconPlayerPlayFilled size={26} />}
          </button>
          <button
            type="button"
            className="vdp-mobile-center-btn"
            onClick={() => handleStepSeek(10)}
            aria-label={tr('Вперёд на 10 секунд', 'Forward 10 seconds')}
          >
            <IconRewindForward10 size={24} stroke={1.9} />
          </button>
          {media.isSeries && !togetherSync && nextEpisodeTarget && (
            <button
              type="button"
              className="vdp-mobile-center-btn is-sm"
              onClick={() => handleSwitchEpisodeSafe(nextEpisodeTarget.episode, nextEpisodeTarget.season)}
              aria-label={tr('Следующая серия', 'Next episode')}
            >
              <IconPlayerSkipForwardFilled size={20} />
            </button>
          )}
        </div>
      )}

      {togetherSync && (
        <FloatingReactionsOverlay reactions={togetherSync.floatingReactions} />
      )}

      <BufferingPill store={engine.store} hasError={hasError} />

      <LogoLoader
        store={engine.store}
        meta={media.meta}
        fallbackTitle={baseTitle}
        hasError={hasError}
        cacheWait={session.state.cacheWait}
      />

      <ErrorOverlay
        visible={hasError && settingsView === 'closed'}
        onExit={handleExit}
        onChangeAudio={
          sessionState.streams.length > 0 ? () => setSettingsView('audio') : undefined
        }
      />

      {!showNextCard && !hasError && canControl && (
        <SkipSegmentButton
          segment={activeSkipSegment}
          onSkip={(seg) => {
            handleSkipSegment(seg);
            emitRoomPlayback(
              engine.store.getSnapshot().isPlaying,
              seg.endTime,
              engine.playbackRate
            );
          }}
          onDismiss={dismissSkipSegment}
        />
      )}

      {!togetherSync && (
        <NextEpisodeCard
          store={engine.store}
          isSeries={media.isSeries}
          nextEpisodeTarget={nextEpisodeTarget}
          dismissed={autoNextDismissed}
          onWatchNow={(ep, s) => handleSwitchEpisodeSafe(ep, s)}
          onDismiss={() => setAutoNextDismissed(true)}
        />
      )}

      {syncEditorOpen && !hasError && subtitles.activeTrack ? (
        <SubtitleSyncEditor
          store={engine.store}
          videoRef={videoRef}
          sourceOffsetSec={sessionState.source?.offsetSec ?? 0}
          cues={subtitles.cues}
          offsetSec={subtitles.offsetSec}
          trackLabel={subtitles.activeTrack.label}
          isPlaying={isPlaying}
          canControl={canControl}
          onTogglePlay={handleTogglePlay}
          onSeekRelative={handleStepSeek}
          onSeekTo={(sec) => {
            if (!canControl) {
              notifyHostOnly();
              return;
            }
            engine.seekTo(sec, true);
            emitRoomPlayback(engine.store.getSnapshot().isPlaying, sec, engine.playbackRate);
          }}
          onSetOffset={subtitles.setOffsetSec}
          onNudgeOffset={subtitles.nudgeOffset}
          onSnapCueToTime={subtitles.snapCueToTime}
          onResetOffset={subtitles.resetOffset}
          onNotifyHostOnly={notifyHostOnly}
          onClose={() => setSyncEditorOpen(false)}
        />
      ) : (
        <ControlsBar
          store={engine.store}
          isPlaying={isPlaying}
          isSeries={media.isSeries}
          prevEpisodeTarget={prevEpisodeTarget}
          nextEpisodeTarget={nextEpisodeTarget}
          volume={engine.volume}
          isMuted={engine.isMuted}
          isPiPActive={isPiPActive}
          isFullscreen={isFullscreen}
          skipSegments={skipSegments}
          settingsView={settingsView}
          onChangeSettingsView={(nextView) => {
            if (nextView !== 'closed') setEpisodesDrawerOpen(false);
            setSettingsView(nextView);
          }}
          sessionState={sessionState}
          seriesSeasons={episodes.seasons}
          selectedSeason={episodes.season}
          selectedEpisode={episodes.episode}
          episodesList={episodesList}
          playbackRate={engine.playbackRate}
          isAnimeOrHasSkips={media.isAnime || skipSegments.length > 0}
          autoSkipOpening={autoSkipOpening}
          canControlPlayback={canControl}
          hideSeriesNav={Boolean(togetherSync)}
          onToggleAutoSkipOpening={toggleAutoSkipOpening}
          onSetPlaybackRate={(rate) => {
            if (!canControl) {
              notifyHostOnly();
              return;
            }
            engine.setPlaybackRate(rate);
            emitRoomPlayback(engine.store.getSnapshot().isPlaying, engine.store.getSnapshot().time, rate);
          }}
          onTogglePlay={handleTogglePlay}
          onBeginScrub={engine.beginScrub}
          onScrub={engine.scrubTo}
          onCommitSeek={(sec) => {
            if (!canControl) {
              notifyHostOnly();
              return;
            }
            engine.seekTo(sec, true);
            emitRoomPlayback(engine.store.getSnapshot().isPlaying, sec, engine.playbackRate);
          }}
          onStepSeek={handleStepSeek}
          onToggleMute={handleToggleMute}
          onSetVolume={handleSetVolume}
          onStepVolume={handleStepVolume}
          onTogglePiP={togglePiP}
          onToggleFullscreen={toggleFullscreen}
          onSwitchSeason={handleSwitchSeasonSafe}
          onSwitchEpisode={handleSwitchEpisodeSafe}
          onSwitchLanguage={(lang) => {
            engine.store.setPlaybackFlags({ isBuffering: true });
            session.switchLanguage(lang, currentPosForSwitch());
          }}
          onSelectAudioTrack={(track) => {
            engine.store.setPlaybackFlags({ isBuffering: true });
            session.selectAudioTrack(track, currentPosForSwitch());
          }}
          onSelectVoiceoverGroup={(stream, group, label) => {
            if (togetherSync && !canControl && stream.infoHash !== sessionState.active?.infoHash) {
              triggerOsd(
                tr(
                  'В режиме «Только хост» доступно только переключение дорожек и субтитров этого релиза',
                  'Only embedded audio tracks and subtitles can be switched in host-only mode'
                )
              );
              return;
            }
            engine.store.setPlaybackFlags({ isBuffering: true });
            session.selectVoiceoverGroup(stream, group, currentPosForSwitch(), label);
          }}
          subtitles={subtitles}
          onOpenSyncEditor={() => {
            setSettingsView('closed');
            setEpisodesDrawerOpen(false);
            setSyncEditorOpen(true);
          }}
          onSwitchQuality={(q) => {
            if (togetherSync && !canControl) {
              triggerOsd(
                tr(
                  'Используйте «Сжатие» для локальной смены качества',
                  'Use Data Saver to change quality locally'
                )
              );
              return;
            }
            if (session.switchQuality(q, currentPosForSwitch())) {
              engine.store.setPlaybackFlags({ isBuffering: true });
            }
          }}
          onSwitchTranscodeQuality={(maxHeight) => {
            if (session.switchTranscodeQuality(maxHeight, currentPosForSwitch())) {
              engine.store.setPlaybackFlags({ isBuffering: true });
            }
          }}
          onOsd={triggerOsd}
        />
      )}

      {media.isSeries && !togetherSync && (
        <EpisodesDrawer
          isOpen={episodesDrawerOpen}
          onClose={() => setEpisodesDrawerOpen(false)}
          tmdbId={media.tmdbId}
          imdbId={media.imdbId}
          seasons={episodes.seasons}
          currentSeason={episodes.season}
          currentEpisode={episodes.episode}
          onSelectEpisode={(ep, s) => {
            handleSwitchEpisodeSafe(ep, s);
            setEpisodesDrawerOpen(false);
          }}
        />
      )}
    </div>
  );
};
