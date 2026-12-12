import React, { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPlayerStore, type PlayerStore } from '../../core/playerStore';
import { INITIAL_SEEK_PHASE, seekReducer } from '../../core/seekMachine';
import {
  bufferedAheadEnd,
  canSeekNatively,
  clampTime,
  toAbsoluteTime,
  toLocalTime,
  planSeek,
} from '../../core/timeline';
import type { SeekEvent, SeekPhase, StreamSource } from '../../core/types';
import type { SessionStatus } from '../../session/sessionReducer';

export interface UsePlaybackEngineParams {
  videoRef: RefObject<HTMLVideoElement | null>;
  source: StreamSource | null;
  sessionStatus: SessionStatus;
  durationHint: number;
  hasActiveTorrent: boolean;
  episodeKey: string;
  autoPlayOnReady?: boolean;
  onNeedReload: (absSec: number) => void;
  onFailure: (absSec: number, mediaErrorCode?: number) => void;
  onSourceReady: () => void;
  onDurationChange: (duration: number) => void;
  onSyncMetadata: () => void;
  onEnded: () => void;
  onSaveProgress: () => void;
}

export function usePlaybackEngine({
  videoRef,
  source,
  sessionStatus,
  durationHint,
  hasActiveTorrent,
  episodeKey,
  autoPlayOnReady = true,
  onNeedReload,
  onFailure,
  onSourceReady,
  onDurationChange,
  onSyncMetadata,
  onEnded,
  onSaveProgress,
}: UsePlaybackEngineParams) {
  const store: PlayerStore = useMemo(() => createPlayerStore(), []);

  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);

  const seekPhaseRef = useRef<SeekPhase>(INITIAL_SEEK_PHASE);
  const debounceTimerRef = useRef<number | null>(null);
  const consumedInitialGenRef = useRef<number>(0);
  const hasEnteredReadyRef = useRef<boolean>(false);
  const prevEpisodeKeyRef = useRef<string>(episodeKey);
  const prevGenerationRef = useRef<number | undefined>(source?.generation);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const dispatchSeek = useCallback((event: SeekEvent) => {
    const prev = seekPhaseRef.current;
    const next = seekReducer(prev, event);
    seekPhaseRef.current = next;
    return { prev, next };
  }, []);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearDebounce, [clearDebounce]);

  // Reset engine on episode change
  useEffect(() => {
    if (prevEpisodeKeyRef.current === episodeKey) return;
    prevEpisodeKeyRef.current = episodeKey;
    clearDebounce();
    dispatchSeek({ type: 'RESET' });
    hasEnteredReadyRef.current = false;
    consumedInitialGenRef.current = 0;
    const startPos = source ? source.startAtSec || source.offsetSec : 0;
    store.reset({
      time: startPos,
      bufferedEnd: startPos,
      duration: durationHint,
      isPlaying: false,
      isBuffering: false,
      loaderPhase: 'resolving',
    });
  }, [clearDebounce, dispatchSeek, durationHint, episodeKey, source, store]);

  // Sync durationHint and session status into store
  useEffect(() => {
    if (durationHint > 0) {
      store.setDuration(durationHint, true);
    }
  }, [durationHint, store]);

  useEffect(() => {
    const gen = source?.generation;
    if (prevGenerationRef.current !== gen) {
      prevGenerationRef.current = gen;
      store.setVideoDimensions(0, 0);
    }
  }, [source?.generation, store]);

  useEffect(() => {
    if (sessionStatus === 'resolving') {
      hasEnteredReadyRef.current = false;
      store.setVideoDimensions(0, 0);
      store.setPlaybackFlags({ loaderPhase: 'resolving', isBuffering: false });
    } else if (sessionStatus === 'error') {
      store.setPlaybackFlags({ loaderPhase: 'error', isBuffering: false });
    } else if (sessionStatus === 'connecting') {
      if (!hasEnteredReadyRef.current) {
        store.setPlaybackFlags({ loaderPhase: 'connecting' });
      }
      if (source && seekPhaseRef.current.kind === 'idle') {
        const startPos = source.startAtSec > 0 ? source.startAtSec : source.offsetSec;
        if (startPos > 0) {
          store.setTime(startPos, true);
          store.setBufferedEnd(startPos);
        }
      }
    } else if (sessionStatus === 'ready') {
      hasEnteredReadyRef.current = true;
      store.setPlaybackFlags({ loaderPhase: 'ready', isBuffering: false });
    }
  }, [sessionStatus, source, store]);

  const getEffectiveDuration = useCallback((): number => {
    const snapDur = store.getSnapshot().duration;
    if (snapDur > 0) return snapDur;
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration) && v.duration > 0) return v.duration;
    return 0;
  }, [store, videoRef]);

  const syncVideoDimensions = useCallback(
    (video: HTMLVideoElement) => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        store.setVideoDimensions(video.videoWidth, video.videoHeight);
      }
    },
    [store]
  );

  const updateBuffered = useCallback(() => {
    const video = videoRef.current;
    const curSource = sourceRef.current;
    if (!video || !curSource) return;
    const localEnd = bufferedAheadEnd(video.buffered, video.currentTime);
    store.setBufferedEnd(toAbsoluteTime(localEnd, curSource));
  }, [store, videoRef]);

  const commitSeek = useCallback(
    (absSec: number, explicitWasPlaying?: boolean) => {
      clearDebounce();
      const video = videoRef.current;
      const curSource = sourceRef.current;
      const clamped = clampTime(absSec, getEffectiveDuration());
      store.setTime(clamped, true);

      if (!curSource || !video) {
        dispatchSeek({ type: 'RESET' });
        return;
      }

      const wasPlaying = explicitWasPlaying ?? !video.paused;
      if (explicitWasPlaying === false && !video.paused) {
        video.pause();
      }
      const method = planSeek(clamped, curSource, video);

      if (method === 'native') {
        const localTarget = Math.max(0, toLocalTime(clamped, curSource));
        if (Math.abs(video.currentTime - localTarget) < 0.05 && video.readyState >= 2) {
          const shouldResume =
            seekPhaseRef.current.kind !== 'idle'
              ? seekPhaseRef.current.resumeAfter || wasPlaying
              : wasPlaying;
          dispatchSeek({ type: 'RESET' });
          store.setPlaybackFlags({ isBuffering: false });
          if (shouldResume && video.paused) {
            video.play().catch(() => {});
          }
          return;
        }
        dispatchSeek({
          type: 'COMMIT',
          target: clamped,
          method: 'native',
          wasPlaying,
          currentGeneration: curSource.generation,
        });
        store.setPlaybackFlags({ isBuffering: true });
        try {
          video.currentTime = localTarget;
        } catch {
          dispatchSeek({
            type: 'COMMIT',
            target: clamped,
            method: 'reload',
            wasPlaying,
            currentGeneration: curSource.generation,
          });
          onNeedReload(Math.floor(clamped));
        }
      } else {
        if (!video.paused) video.pause();
        dispatchSeek({
          type: 'COMMIT',
          target: clamped,
          method: 'reload',
          wasPlaying,
          currentGeneration: curSource.generation,
        });
        store.setPlaybackFlags({ isBuffering: true });
        onNeedReload(Math.floor(clamped));
      }
    },
    [clearDebounce, dispatchSeek, getEffectiveDuration, onNeedReload, store, videoRef]
  );

  const beginScrub = useCallback(
    (absSec: number) => {
      clearDebounce();
      const video = videoRef.current;
      const clamped = clampTime(absSec, getEffectiveDuration());
      const wasPlaying = Boolean(video && !video.paused);
      if (video && !video.paused) {
        video.pause();
      }
      dispatchSeek({ type: 'SCRUB', target: clamped, wasPlaying });
      store.setTime(clamped, true);
    },
    [clearDebounce, dispatchSeek, getEffectiveDuration, store, videoRef]
  );

  const scrubTo = useCallback(
    (absSec: number) => {
      const clamped = clampTime(absSec, getEffectiveDuration());
      dispatchSeek({ type: 'SCRUB', target: clamped, wasPlaying: false });
      store.setTime(clamped, true);
    },
    [dispatchSeek, getEffectiveDuration, store]
  );

  const seekTo = useCallback(
    (absSec: number, immediate = true, explicitWasPlaying?: boolean) => {
      const clamped = clampTime(absSec, getEffectiveDuration());
      if (immediate) {
        commitSeek(clamped, explicitWasPlaying);
        return;
      }
      const video = videoRef.current;
      const wasPlaying = explicitWasPlaying ?? Boolean(video && !video.paused);
      if (video && !video.paused) {
        video.pause();
      }
      dispatchSeek({ type: 'SCRUB', target: clamped, wasPlaying });
      store.setTime(clamped, true);
      store.setPlaybackFlags({ isBuffering: true });

      clearDebounce();
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        const target =
          seekPhaseRef.current.kind === 'scrubbing' ? seekPhaseRef.current.target : clamped;
        commitSeek(target, explicitWasPlaying);
      }, 280);
    },
    [clearDebounce, commitSeek, dispatchSeek, getEffectiveDuration, store, videoRef]
  );

  const seekBy = useCallback(
    (deltaSec: number) => {
      if (deltaSec > 0 && getEffectiveDuration() <= 0) return;
      const base =
        seekPhaseRef.current.kind === 'scrubbing' ||
        seekPhaseRef.current.kind === 'seekingNative' ||
        seekPhaseRef.current.kind === 'reloading'
          ? seekPhaseRef.current.target
          : store.getSnapshot().time;
      seekTo(base + deltaSec, false);
    },
    [getEffectiveDuration, seekTo, store]
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || sessionStatus === 'error' || sessionStatus === 'resolving') return;
    if (video.paused) {
      video.play().catch(() => {});
      return true;
    }
    video.pause();
    onSaveProgress();
    return false;
  }, [onSaveProgress, sessionStatus, videoRef]);

  const setPlaying = useCallback(
    (shouldPlay: boolean) => {
      const video = videoRef.current;
      if (!video || sessionStatus === 'error' || sessionStatus === 'resolving') return;
      if (shouldPlay) {
        if (video.paused) {
          video.play().catch(() => {});
        }
      } else if (!video.paused) {
        video.pause();
      }
    },
    [sessionStatus, videoRef]
  );

  const applyVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.min(1, Math.max(0, nextVol));
      const video = videoRef.current;
      if (video) {
        video.volume = clamped;
        video.muted = clamped === 0;
      }
      setVolume(clamped);
      setIsMuted(clamped === 0);
      return clamped;
    },
    [videoRef]
  );

  const adjustVolume = useCallback(
    (delta: number) => {
      const base = isMuted ? 0 : volume;
      return applyVolume(base + delta);
    },
    [applyVolume, isMuted, volume]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) {
      const nextMuted = !isMuted;
      setIsMuted(nextMuted);
      return nextMuted;
    }
    if (video.muted || video.volume === 0) {
      video.muted = false;
      if (video.volume === 0) {
        video.volume = 1;
        setVolume(1);
      }
      setIsMuted(false);
      return false;
    }
    video.muted = true;
    setIsMuted(true);
    return true;
  }, [isMuted, videoRef]);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      if (videoRef.current) {
        videoRef.current.playbackRate = rate;
      }
    },
    [videoRef]
  );

  const finishSeekTransition = useCallback(
    (video: HTMLVideoElement, event: SeekEvent) => {
      const { prev, next } = dispatchSeek(event);
      if (prev.kind !== 'idle' && next.kind === 'idle') {
        store.setPlaybackFlags({ isBuffering: false });
        if (prev.resumeAfter && video.paused && sessionStatus !== 'error') {
          video.play().catch(() => {});
        } else if (!prev.resumeAfter && !video.paused) {
          video.pause();
        }
      } else if (next.kind === 'idle' && debounceTimerRef.current === null) {
        store.setPlaybackFlags({ isBuffering: false });
      }
    },
    [dispatchSeek, sessionStatus, store]
  );

  // Video element event handlers bound directly to <video>
  const videoProps = {
    onPlay: () => {
      store.setPlaybackFlags({ isPlaying: true, isBuffering: false, loaderPhase: 'ready' });
      hasEnteredReadyRef.current = true;
      onSourceReady();
    },
    onPlaying: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const curSource = sourceRef.current;
      hasEnteredReadyRef.current = true;
      store.setPlaybackFlags({ isPlaying: true, loaderPhase: 'ready' });
      onSourceReady();
      if (curSource) {
        finishSeekTransition(e.currentTarget, {
          type: 'SOURCE_READY',
          generation: curSource.generation,
        });
      }
    },
    onWaiting: () => {
      store.setPlaybackFlags({ isBuffering: true });
    },
    onSeeking: () => {
      store.setPlaybackFlags({ isBuffering: true });
    },
    onSeeked: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      finishSeekTransition(e.currentTarget, { type: 'SEEKED' });
    },
    onPause: () => {
      store.setPlaybackFlags({ isPlaying: false });
      if (seekPhaseRef.current.kind === 'idle') {
        onSaveProgress();
      }
    },
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const video = e.currentTarget;
      const curSource = sourceRef.current;
      if (!hasEnteredReadyRef.current) {
        store.setPlaybackFlags({ loaderPhase: 'metadata' });
      }
      syncVideoDimensions(video);

      if (Number.isFinite(video.duration) && video.duration > 0) {
        store.setDuration(video.duration);
        onDurationChange(video.duration);
      } else if (hasActiveTorrent) {
        onSyncMetadata();
      }

      if (playbackRate !== 1) {
        video.playbackRate = playbackRate;
      }
      video.muted = isMuted;
      video.volume = volume;
      updateBuffered();

      if (
        curSource &&
        curSource.startAtSec > 0 &&
        consumedInitialGenRef.current !== curSource.generation
      ) {
        consumedInitialGenRef.current = curSource.generation;
        if (canSeekNatively(curSource.mode)) {
          commitSeek(curSource.startAtSec, true);
        }
      }
    },
    onDurationChange: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const mediaDur = e.currentTarget.duration;
      if (Number.isFinite(mediaDur) && mediaDur > 0) {
        store.setDuration(mediaDur);
        onDurationChange(mediaDur);
      }
    },
    onProgress: updateBuffered,
    onCanPlay: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const curSource = sourceRef.current;
      hasEnteredReadyRef.current = true;
      store.setPlaybackFlags({ loaderPhase: 'ready' });
      syncVideoDimensions(e.currentTarget);
      onSourceReady();
      updateBuffered();

      if (seekPhaseRef.current.kind === 'seekingNative') {
        finishSeekTransition(e.currentTarget, { type: 'CAN_PLAY' });
      } else if (curSource && seekPhaseRef.current.kind === 'reloading') {
        finishSeekTransition(e.currentTarget, {
          type: 'SOURCE_READY',
          generation: curSource.generation,
        });
      } else if (seekPhaseRef.current.kind === 'idle') {
        store.setPlaybackFlags({ isBuffering: false });
        if (autoPlayOnReady && e.currentTarget.paused && sessionStatus !== 'error') {
          e.currentTarget.play().catch(() => {});
        }
      }
    },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      if (seekPhaseRef.current.kind !== 'idle' || debounceTimerRef.current !== null) {
        return;
      }
      const video = e.currentTarget;
      const curSource = sourceRef.current;
      if (
        video.readyState < 1 ||
        (curSource &&
          curSource.startAtSec > 0 &&
          consumedInitialGenRef.current !== curSource.generation)
      ) {
        return;
      }
      const absNow = toAbsoluteTime(video.currentTime, curSource);
      const prevSnapshot = store.getSnapshot();
      if (
        prevSnapshot.isBuffering &&
        !video.paused &&
        !video.seeking &&
        video.readyState >= 3 &&
        Math.abs(absNow - prevSnapshot.time) > 0.05
      ) {
        store.setPlaybackFlags({ isBuffering: false, loaderPhase: 'ready' });
      }
      store.setTime(absNow);
      updateBuffered();
    },
    onEnded: () => {
      onSaveProgress();
      onEnded();
    },
    onVolumeChange: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      setVolume(e.currentTarget.volume);
      setIsMuted(e.currentTarget.muted);
    },
    onResize: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      syncVideoDimensions(e.currentTarget);
    },
    onError: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      store.setPlaybackFlags({ isBuffering: false });
      if (debounceTimerRef.current !== null) return;
      const mediaErrorCode = e.currentTarget.error?.code;
      const errPos =
        seekPhaseRef.current.kind !== 'idle'
          ? seekPhaseRef.current.target
          : store.getSnapshot().time;
      dispatchSeek({ type: 'ERROR' });
      onFailure(errPos, mediaErrorCode);
    },
  };

  return {
    store,
    volume,
    isMuted,
    playbackRate,
    beginScrub,
    scrubTo,
    seekTo,
    seekBy,
    togglePlay,
    setPlaying,
    applyVolume,
    adjustVolume,
    toggleMute,
    setPlaybackRate,
    videoProps,
  };
}
