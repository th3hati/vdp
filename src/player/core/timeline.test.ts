import { describe, expect, it } from 'vitest';
import {
  bufferedAheadEnd,
  canSeekNatively,
  clampTime,
  isInRanges,
  planSeek,
  toAbsoluteTime,
  toLocalTime,
  type TimeRangeLike,
} from './timeline';

function makeRanges(pairs: Array<[number, number]>): TimeRangeLike {
  return {
    length: pairs.length,
    start: (i) => pairs[i][0],
    end: (i) => pairs[i][1],
  };
}

describe('timeline helpers', () => {
  it('converts between absolute and local time using offsetSec', () => {
    const src = { offsetSec: 120 };
    expect(toLocalTime(150, src)).toBe(30);
    expect(toLocalTime(90, src)).toBe(-30);
    expect(toAbsoluteTime(30, src)).toBe(150);
    expect(toAbsoluteTime(-5, { offsetSec: 0 })).toBe(0);
  });

  it('clamps time within [0, duration] when duration is positive', () => {
    expect(clampTime(-10, 100)).toBe(0);
    expect(clampTime(150, 100)).toBe(100);
    expect(clampTime(45, 100)).toBe(45);
    expect(clampTime(45, 0)).toBe(45);
    expect(clampTime(NaN, 100)).toBe(0);
  });

  it('detects native seek capability by stream mode', () => {
    expect(canSeekNatively('direct')).toBe(true);
    expect(canSeekNatively('external')).toBe(true);
    expect(canSeekNatively('remux')).toBe(false);
    expect(canSeekNatively('transcode')).toBe(false);
  });

  it('checks range membership with optional slack', () => {
    const r = makeRanges([
      [10, 40],
      [60, 90],
    ]);
    expect(isInRanges(r, 25)).toBe(true);
    expect(isInRanges(r, 45)).toBe(false);
    expect(isInRanges(r, 9.5, 0.5)).toBe(true);
    expect(isInRanges(r, -1)).toBe(false);
  });

  it('computes bufferedAheadEnd across disjoint ranges', () => {
    const r = makeRanges([
      [0, 30],
      [50, 80],
    ]);
    expect(bufferedAheadEnd(r, 15)).toBe(30);
    expect(bufferedAheadEnd(r, 55)).toBe(80);
    // Beyond first range before second range: picks next range end >= localSec
    expect(bufferedAheadEnd(r, 40)).toBe(80);
    // Beyond all ranges: falls back to localSec
    expect(bufferedAheadEnd(r, 100)).toBe(100);
  });

  describe('planSeek', () => {
    const buffered = makeRanges([[10, 40]]);
    const seekable = makeRanges([[0, 1000]]);

    it('uses native seek when target is buffered in any mode', () => {
      expect(planSeek(25, { mode: 'direct', offsetSec: 0 }, { buffered, seekable })).toBe('native');
      expect(planSeek(125, { mode: 'remux', offsetSec: 100 }, { buffered, seekable })).toBe('native');
      expect(planSeek(125, { mode: 'transcode', offsetSec: 100 }, { buffered, seekable })).toBe('native');
    });

    it('uses native seek in direct/external mode when target is in seekable range', () => {
      expect(planSeek(500, { mode: 'direct', offsetSec: 0 }, { buffered, seekable })).toBe('native');
      expect(planSeek(500, { mode: 'external', offsetSec: 0 }, { buffered, seekable })).toBe('native');
    });

    it('reloads in remux/transcode mode when target is outside buffer or before offsetSec', () => {
      expect(planSeek(200, { mode: 'remux', offsetSec: 100 }, { buffered, seekable })).toBe('reload');
      expect(planSeek(50, { mode: 'remux', offsetSec: 100 }, { buffered, seekable })).toBe('reload');
      expect(planSeek(200, { mode: 'transcode', offsetSec: 100 }, { buffered, seekable })).toBe('reload');
    });

    it('reloads in direct mode when target is outside both buffered and seekable', () => {
      expect(
        planSeek(1500, { mode: 'direct', offsetSec: 0 }, { buffered, seekable })
      ).toBe('reload');
    });
  });
});
