import { describe, expect, it } from 'vitest';
import { displayTimeFromPhase, INITIAL_SEEK_PHASE, seekReducer } from './seekMachine';

describe('seekMachine', () => {
  it('handles SCRUB -> COMMIT(native) -> SEEKED and preserves resumeAfter', () => {
    let phase = INITIAL_SEEK_PHASE;
    phase = seekReducer(phase, { type: 'SCRUB', target: 50, wasPlaying: true });
    expect(phase).toEqual({ kind: 'scrubbing', target: 50, resumeAfter: true });

    // Subsequent scrub while paused must NOT erase resumeAfter=true
    phase = seekReducer(phase, { type: 'SCRUB', target: 65, wasPlaying: false });
    expect(phase).toEqual({ kind: 'scrubbing', target: 65, resumeAfter: true });
    expect(displayTimeFromPhase(phase, 10)).toBe(65);

    phase = seekReducer(phase, {
      type: 'COMMIT',
      target: 65,
      method: 'native',
      wasPlaying: false,
      currentGeneration: 1,
    });
    expect(phase).toEqual({ kind: 'seekingNative', target: 65, resumeAfter: true });

    phase = seekReducer(phase, { type: 'SEEKED' });
    expect(phase).toEqual({ kind: 'idle' });
    expect(displayTimeFromPhase(phase, 65)).toBe(65);
  });

  it('handles reload generation guard against stale SOURCE_READY', () => {
    let phase = INITIAL_SEEK_PHASE;
    phase = seekReducer(phase, {
      type: 'COMMIT',
      target: 300,
      method: 'reload',
      wasPlaying: true,
      currentGeneration: 2,
    });
    expect(phase).toEqual({
      kind: 'reloading',
      target: 300,
      resumeAfter: true,
      fromGeneration: 2,
    });

    // Stale events from previous stream or native seeking are ignored
    expect(seekReducer(phase, { type: 'SEEKED' })).toBe(phase);
    expect(seekReducer(phase, { type: 'CAN_PLAY' })).toBe(phase);
    expect(seekReducer(phase, { type: 'SOURCE_READY', generation: 2 })).toBe(phase);

    // New generation transitions back to idle
    phase = seekReducer(phase, { type: 'SOURCE_READY', generation: 3 });
    expect(phase).toEqual({ kind: 'idle' });
  });

  it('resets to idle on ERROR or RESET', () => {
    const reloading = seekReducer(INITIAL_SEEK_PHASE, {
      type: 'COMMIT',
      target: 120,
      method: 'reload',
      wasPlaying: false,
      currentGeneration: 1,
    });
    expect(seekReducer(reloading, { type: 'ERROR' })).toEqual({ kind: 'idle' });
    expect(seekReducer(reloading, { type: 'RESET' })).toEqual({ kind: 'idle' });
  });
});
