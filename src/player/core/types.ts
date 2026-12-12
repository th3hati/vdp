export type StreamMode = 'direct' | 'remux' | 'transcode' | 'external';

export interface StreamSource {
  url: string;
  mode: StreamMode;
  /** Absolute timeline offset in seconds where the stream starts (for remux/transcode with start=N). */
  offsetSec: number;
  /** Initial absolute position to seek to natively after loadedmetadata (for direct/external). */
  startAtSec: number;
  /** Monotonically increasing id per source URL; guards against stale events from previous URLs. */
  generation: number;
}

export type SeekMethod = 'native' | 'reload';

export type SeekPhase =
  | { kind: 'idle' }
  | { kind: 'scrubbing'; target: number; resumeAfter: boolean }
  | { kind: 'seekingNative'; target: number; resumeAfter: boolean }
  | { kind: 'reloading'; target: number; resumeAfter: boolean; fromGeneration: number };

export type SeekEvent =
  | { type: 'SCRUB'; target: number; wasPlaying: boolean }
  | { type: 'COMMIT'; target: number; method: SeekMethod; wasPlaying: boolean; currentGeneration: number }
  | { type: 'SEEKED' }
  | { type: 'CAN_PLAY' }
  | { type: 'SOURCE_READY'; generation: number }
  | { type: 'ERROR' }
  | { type: 'RESET' };

export type LoaderPhase = 'resolving' | 'connecting' | 'metadata' | 'ready' | 'error';

export interface PlayerSnapshot {
  time: number;
  bufferedEnd: number;
  duration: number;
  videoWidth: number;
  videoHeight: number;
  isPlaying: boolean;
  isBuffering: boolean;
  loaderPhase: LoaderPhase;
}
