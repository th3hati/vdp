import type { SeekMethod, StreamMode, StreamSource } from './types';

export interface TimeRangeLike {
  length: number;
  start(index: number): number;
  end(index: number): number;
}

export function clampTime(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    return Math.min(duration, seconds);
  }
  return seconds;
}

export function toLocalTime(absSec: number, source: Pick<StreamSource, 'offsetSec'> | null): number {
  if (!source) return Math.max(0, absSec);
  return absSec - source.offsetSec;
}

export function toAbsoluteTime(localSec: number, source: Pick<StreamSource, 'offsetSec'> | null): number {
  if (!source) return Math.max(0, localSec);
  return Math.max(0, localSec + source.offsetSec);
}

export function canSeekNatively(mode: StreamMode): boolean {
  return mode === 'direct' || mode === 'external';
}

export function isInRanges(ranges: TimeRangeLike | null | undefined, localSec: number, slack = 0): boolean {
  if (!ranges || localSec < 0 || ranges.length === 0) return false;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    if (localSec >= start - slack && localSec <= end + slack) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the end of the buffered range covering `localSec` (in local stream seconds),
 * or `localSec` if no range covers it.
 */
export function bufferedAheadEnd(ranges: TimeRangeLike | null | undefined, localSec: number): number {
  if (!ranges || ranges.length === 0) return Math.max(0, localSec);

  let activeEnd = 0;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    if (localSec >= start - 1.5 && localSec <= end + 0.5 && end > activeEnd) {
      activeEnd = end;
    }
  }

  if (activeEnd === 0) {
    for (let i = 0; i < ranges.length; i++) {
      const end = ranges.end(i);
      if (end >= localSec && end > activeEnd) {
        activeEnd = end;
      }
    }
  }

  return activeEnd > 0 ? activeEnd : Math.max(0, localSec);
}

/**
 * Decides whether seeking to `absSec` can be handled natively on the existing <video>
 * element or requires reloading the stream URL at the new offset.
 */
export function planSeek(
  absSec: number,
  source: Pick<StreamSource, 'mode' | 'offsetSec'>,
  media: { buffered?: TimeRangeLike | null; seekable?: TimeRangeLike | null }
): SeekMethod {
  const local = toLocalTime(absSec, source);
  if (local >= 0 && isInRanges(media.buffered, local)) {
    return 'native';
  }
  if (canSeekNatively(source.mode) && local >= 0 && isInRanges(media.seekable, local)) {
    return 'native';
  }
  return 'reload';
}
