import type { SeekEvent, SeekPhase } from './types';

export const INITIAL_SEEK_PHASE: SeekPhase = { kind: 'idle' };

function resolveResumeAfter(phase: SeekPhase, wasPlaying: boolean): boolean {
  if (phase.kind === 'idle') return wasPlaying;
  return phase.resumeAfter || wasPlaying;
}

export function seekReducer(phase: SeekPhase, event: SeekEvent): SeekPhase {
  switch (event.type) {
    case 'RESET':
      return INITIAL_SEEK_PHASE;

    case 'SCRUB':
      return {
        kind: 'scrubbing',
        target: Math.max(0, event.target),
        resumeAfter: resolveResumeAfter(phase, event.wasPlaying),
      };

    case 'COMMIT': {
      const resumeAfter = resolveResumeAfter(phase, event.wasPlaying);
      const target = Math.max(0, event.target);
      if (event.method === 'native') {
        return { kind: 'seekingNative', target, resumeAfter };
      }
      const fromGeneration =
        phase.kind === 'reloading'
          ? Math.max(phase.fromGeneration, event.currentGeneration)
          : event.currentGeneration;
      return {
        kind: 'reloading',
        target,
        resumeAfter,
        fromGeneration,
      };
    }

    case 'SEEKED':
      if (phase.kind === 'seekingNative') {
        return INITIAL_SEEK_PHASE;
      }
      return phase;

    case 'CAN_PLAY':
      if (phase.kind === 'seekingNative') {
        return INITIAL_SEEK_PHASE;
      }
      return phase;

    case 'SOURCE_READY':
      if (phase.kind === 'reloading' && event.generation > phase.fromGeneration) {
        return INITIAL_SEEK_PHASE;
      }
      return phase;

    case 'ERROR':
      if (phase.kind === 'idle') return phase;
      return INITIAL_SEEK_PHASE;
  }
}

export function isSeekingPhase(phase: SeekPhase): boolean {
  return phase.kind !== 'idle';
}

export function displayTimeFromPhase(phase: SeekPhase, videoAbsTime: number): number {
  if (phase.kind !== 'idle') {
    return phase.target;
  }
  return Math.max(0, videoAbsTime);
}
