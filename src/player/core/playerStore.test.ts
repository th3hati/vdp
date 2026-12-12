import { describe, expect, it, vi } from 'vitest';
import { createPlayerStore, loaderProgressForPhase } from './playerStore';

describe('playerStore', () => {
  it('throttles minor sub-0.25s time updates unless forced or crossing integer second', () => {
    const store = createPlayerStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.setTime(1.1);
    expect(listener).toHaveBeenCalledTimes(1);

    // Same integer second and delta < 0.25 -> ignored
    store.setTime(1.2);
    expect(listener).toHaveBeenCalledTimes(1);

    // Crosses integer second -> emitted
    store.setTime(2.05);
    expect(listener).toHaveBeenCalledTimes(2);

    // Force -> emitted even for small delta
    store.setTime(2.1, true);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('keeps maximum observed duration and maps loader progress by phase', () => {
    const store = createPlayerStore();
    store.setDuration(1200);
    store.setDuration(1100);
    expect(store.getSnapshot().duration).toBe(1200);
    expect(loaderProgressForPhase('resolving')).toBeLessThan(loaderProgressForPhase('metadata'));
    expect(loaderProgressForPhase('ready')).toBe(100);
  });

  it('tracks decoded video dimensions, deduplicates identical values, and clears on reset', () => {
    const store = createPlayerStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.setVideoDimensions(1280, 720);
    expect(store.getSnapshot().videoWidth).toBe(1280);
    expect(store.getSnapshot().videoHeight).toBe(720);
    expect(listener).toHaveBeenCalledTimes(1);

    // Identical dimensions do not re-emit
    store.setVideoDimensions(1280, 720);
    expect(listener).toHaveBeenCalledTimes(1);

    // Invalid/negative values sanitize to 0
    store.setVideoDimensions(-10, Number.NaN);
    expect(store.getSnapshot().videoWidth).toBe(0);
    expect(store.getSnapshot().videoHeight).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);

    store.setVideoDimensions(1920, 1080);
    store.reset();
    expect(store.getSnapshot().videoWidth).toBe(0);
    expect(store.getSnapshot().videoHeight).toBe(0);
  });
});
