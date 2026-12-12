import type { ContainerChapter } from '../../utils/animeSkip';
import type {
  AudioLangCode,
  ContainerAudioTrack,
  ContainerSubtitleTrack,
  ResolvedTorrentStream,
  TranscodeQualityHeight,
  VideoQualityTier,
} from '../../utils/torrentResolver';
import type { StreamMode, StreamSource } from '../core/types';

export type SessionStatus = 'idle' | 'resolving' | 'connecting' | 'ready' | 'error';

export interface ContainerTracksState {
  audio: ContainerAudioTrack[];
  subtitles: ContainerSubtitleTrack[];
  chapters: ContainerChapter[];
  probedLangs: AudioLangCode[];
}

export const EMPTY_CONTAINER_TRACKS: ContainerTracksState = {
  audio: [],
  subtitles: [],
  chapters: [],
  probedLangs: [],
};

export interface CacheWaitInfo {
  infoHash: string;
  progress: number;
  etaSeconds: number | null;
  downloadSpeed: number;
  totalSize: number;
}

export interface SessionState {
  status: SessionStatus;
  streams: ResolvedTorrentStream[];
  voiceoverPool: ResolvedTorrentStream[];
  active: ResolvedTorrentStream | null;
  cacheWait: CacheWaitInfo | null;
  lang: AudioLangCode;
  quality: VideoQualityTier;
  transcodeMaxHeight: TranscodeQualityHeight | null;
  audioIndex: number | null;
  voiceover: string | null;
  subtitleIndex: number | null;
  container: ContainerTracksState;
  source: StreamSource | null;
  durationHint: number;
  failedHashes: string[];
  forcedTranscodeHashes: string[];
  lastRetryKey: string | null;
  streamStartedAt: number;
  requestId: number;
  generation: number;
}

export const INITIAL_SESSION_STATE: SessionState = {
  status: 'idle',
  streams: [],
  voiceoverPool: [],
  active: null,
  cacheWait: null,
  lang: 'ru',
  quality: '1080p',
  transcodeMaxHeight: null,
  audioIndex: null,
  voiceover: null,
  subtitleIndex: null,
  container: EMPTY_CONTAINER_TRACKS,
  source: null,
  durationHint: 0,
  failedHashes: [],
  forcedTranscodeHashes: [],
  lastRetryKey: null,
  streamStartedAt: 0,
  requestId: 0,
  generation: 0,
};

export type SessionAction =
  | {
      type: 'BEGIN_RESOLVE';
      requestId: number;
      durationHint?: number;
      voiceoverPool?: ResolvedTorrentStream[];
      voiceover?: string | null;
    }
  | {
      type: 'SET_DIRECT_URL';
      url: string;
    }
  | {
      type: 'SET_STREAMS';
      streams: ResolvedTorrentStream[];
      voiceoverPool?: ResolvedTorrentStream[];
    }
  | {
      type: 'STREAM_STARTED';
      stream: ResolvedTorrentStream;
      source: StreamSource;
      lang: AudioLangCode;
      quality: VideoQualityTier;
      transcodeMaxHeight?: TranscodeQualityHeight | null;
      audioIndex: number | null;
      voiceover: string | null;
      voiceoverPool?: ResolvedTorrentStream[];
      retryKey?: string | null;
      startedAt: number;
    }
  | {
      type: 'SOURCE_RELOADED';
      source: StreamSource;
      startedAt: number;
      retryKey?: string | null;
    }
  | {
      type: 'META_SYNCED';
      container: ContainerTracksState;
      duration?: number;
      mode?: StreamMode;
    }
  | { type: 'SOURCE_READY' }
  | { type: 'SUBTITLE_SELECTED'; subtitleIndex: number | null }
  | { type: 'DURATION_UPDATED'; duration: number }
  | { type: 'SET_CACHE_WAIT'; cacheWait: CacheWaitInfo | null }
  | { type: 'MARK_TRANSCODE'; infoHash: string }
  | { type: 'MARK_FAILED'; infoHash: string }
  | { type: 'SET_ERROR' }
  | { type: 'RESET'; requestId: number };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'RESET':
      return {
        ...INITIAL_SESSION_STATE,
        requestId: action.requestId,
        generation: state.generation + 1,
      };

    case 'BEGIN_RESOLVE':
      return {
        ...state,
        status: 'resolving',
        streams: [],
        voiceoverPool: action.voiceoverPool ?? [],
        active: null,
        cacheWait: null,
        audioIndex: null,
        voiceover: action.voiceover ?? null,
        subtitleIndex: null,
        container: EMPTY_CONTAINER_TRACKS,
        source: null,
        durationHint: action.durationHint ?? 0,
        failedHashes: [],
        forcedTranscodeHashes: [],
        lastRetryKey: null,
        requestId: action.requestId,
      };

    case 'SET_DIRECT_URL': {
      const nextGen = state.generation + 1;
      return {
        ...INITIAL_SESSION_STATE,
        status: 'connecting',
        requestId: state.requestId + 1,
        generation: nextGen,
        source: {
          url: action.url,
          mode: 'external',
          offsetSec: 0,
          startAtSec: 0,
          generation: nextGen,
        },
      };
    }

    case 'SET_STREAMS':
      return {
        ...state,
        streams: action.streams,
        voiceoverPool: action.voiceoverPool ?? state.voiceoverPool,
      };

    case 'STREAM_STARTED': {
      const streamChanged = action.stream.infoHash !== state.active?.infoHash;
      return {
        ...state,
        status: 'connecting',
        active: action.stream,
        cacheWait: null,
        source: action.source,
        lang: action.lang,
        quality: action.quality,
        transcodeMaxHeight:
          action.transcodeMaxHeight !== undefined
            ? action.transcodeMaxHeight
            : state.transcodeMaxHeight,
        audioIndex: action.audioIndex,
        voiceover: action.voiceover,
        voiceoverPool: action.voiceoverPool !== undefined ? action.voiceoverPool : state.voiceoverPool,
        container: streamChanged ? EMPTY_CONTAINER_TRACKS : state.container,
        subtitleIndex: streamChanged ? null : state.subtitleIndex,
        lastRetryKey:
          action.retryKey !== undefined
            ? action.retryKey
            : action.source.offsetSec === 0
              ? null
              : state.lastRetryKey,
        streamStartedAt: action.startedAt,
        generation: action.source.generation,
      };
    }

    case 'SOURCE_RELOADED':
      return {
        ...state,
        status: 'connecting',
        source: action.source,
        streamStartedAt: action.startedAt,
        lastRetryKey: action.retryKey !== undefined ? action.retryKey : state.lastRetryKey,
        generation: action.source.generation,
      };

    case 'META_SYNCED': {
      // The probed length of this file wins over a hint saved from another release
      // (e.g. a 52-min Director's Cut vs the 50-min TV episode)
      const nextDuration =
        typeof action.duration === 'number' && action.duration > 0
          ? action.duration
          : state.durationHint;
      const effectiveMode =
        state.transcodeMaxHeight !== null && state.source?.mode === 'transcode'
          ? 'transcode'
          : action.mode;
      const nextSource =
        state.source && effectiveMode && effectiveMode !== state.source.mode
          ? { ...state.source, mode: effectiveMode }
          : state.source;
      return {
        ...state,
        container: action.container,
        durationHint: nextDuration,
        source: nextSource,
      };
    }

    case 'SOURCE_READY':
      if (state.status === 'error' || state.status === 'idle') return state;
      return {
        ...state,
        status: 'ready',
      };

    case 'SUBTITLE_SELECTED':
      return {
        ...state,
        subtitleIndex: action.subtitleIndex,
      };

    case 'DURATION_UPDATED': {
      if (!Number.isFinite(action.duration) || action.duration <= state.durationHint) {
        return state;
      }
      return {
        ...state,
        durationHint: action.duration,
      };
    }

    case 'SET_CACHE_WAIT':
      return {
        ...state,
        cacheWait: action.cacheWait,
      };

    case 'MARK_TRANSCODE': {
      if (state.forcedTranscodeHashes.includes(action.infoHash)) return state;
      return {
        ...state,
        forcedTranscodeHashes: [...state.forcedTranscodeHashes, action.infoHash],
      };
    }

    case 'MARK_FAILED': {
      if (state.failedHashes.includes(action.infoHash)) return state;
      return {
        ...state,
        failedHashes: [...state.failedHashes, action.infoHash],
      };
    }

    case 'SET_ERROR':
      return {
        ...state,
        status: 'error',
        cacheWait: null,
        source: null,
      };
  }
}
