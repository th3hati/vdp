import type { LoaderPhase, PlayerSnapshot } from './types';

export type StoreListener = () => void;

export interface PlayerStore {
  getSnapshot(): PlayerSnapshot;
  subscribe(listener: StoreListener): () => void;
  setTime(time: number, force?: boolean): void;
  setBufferedEnd(bufferedEnd: number): void;
  /** Only grows unless `force`: HLS video.duration grows as segments arrive, the probed length is authoritative. */
  setDuration(duration: number, force?: boolean): void;
  setVideoDimensions(width: number, height: number): void;
  setPlaybackFlags(patch: Partial<Pick<PlayerSnapshot, 'isPlaying' | 'isBuffering' | 'loaderPhase'>>): void;
  reset(initial?: Partial<PlayerSnapshot>): void;
}

const DEFAULT_SNAPSHOT: PlayerSnapshot = {
  time: 0,
  bufferedEnd: 0,
  duration: 0,
  videoWidth: 0,
  videoHeight: 0,
  isPlaying: false,
  isBuffering: false,
  loaderPhase: 'resolving',
};

const LOADER_PROGRESS_BY_PHASE: Record<LoaderPhase, number> = {
  resolving: 20,
  connecting: 48,
  metadata: 78,
  ready: 100,
  error: 0,
};

export function loaderProgressForPhase(phase: LoaderPhase): number {
  return LOADER_PROGRESS_BY_PHASE[phase];
}

export function createPlayerStore(initial?: Partial<PlayerSnapshot>): PlayerStore {
  let state: PlayerSnapshot = { ...DEFAULT_SNAPSHOT, ...initial };
  const listeners = new Set<StoreListener>();

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    getSnapshot: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setTime(time, force = false) {
      const next = Number.isFinite(time) && time >= 0 ? time : 0;
      if (
        !force &&
        Math.abs(next - state.time) < 0.25 &&
        Math.floor(next) === Math.floor(state.time)
      ) {
        return;
      }
      if (next === state.time) return;
      state = { ...state, time: next };
      emit();
    },

    setBufferedEnd(bufferedEnd) {
      const next = Number.isFinite(bufferedEnd) && bufferedEnd >= 0 ? bufferedEnd : 0;
      if (Math.abs(next - state.bufferedEnd) < 0.25 && next !== state.time) return;
      if (next === state.bufferedEnd) return;
      state = { ...state, bufferedEnd: next };
      emit();
    },

    setDuration(duration, force = false) {
      const next = Number.isFinite(duration) && duration > 0 ? duration : 0;
      if (!force && next <= state.duration && state.duration > 0) return;
      if (next === state.duration) return;
      state = { ...state, duration: next };
      emit();
    },

    setVideoDimensions(width, height) {
      const nextW = Number.isFinite(width) && width > 0 ? Math.round(width) : 0;
      const nextH = Number.isFinite(height) && height > 0 ? Math.round(height) : 0;
      if (nextW === state.videoWidth && nextH === state.videoHeight) return;
      state = { ...state, videoWidth: nextW, videoHeight: nextH };
      emit();
    },

    setPlaybackFlags(patch) {
      let changed = false;
      const next: PlayerSnapshot = { ...state };
      if (patch.isPlaying !== undefined && patch.isPlaying !== state.isPlaying) {
        next.isPlaying = patch.isPlaying;
        changed = true;
      }
      if (patch.isBuffering !== undefined && patch.isBuffering !== state.isBuffering) {
        next.isBuffering = patch.isBuffering;
        changed = true;
      }
      if (patch.loaderPhase !== undefined && patch.loaderPhase !== state.loaderPhase) {
        next.loaderPhase = patch.loaderPhase;
        changed = true;
      }
      if (!changed) return;
      state = next;
      emit();
    },

    reset(nextInitial) {
      state = { ...DEFAULT_SNAPSHOT, ...nextInitial };
      emit();
    },
  };
}
