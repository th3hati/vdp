import React, { useCallback, useRef, useState } from 'react';
import type { SkipSegment } from '../../utils/animeSkip';
import { formatTime } from '../../utils/helpers';
import type { PlayerStore } from '../core/playerStore';
import { useStoreSelector } from './hooks/useStoreSelector';
import { useI18n } from '../../utils/i18n';

interface SeekBarProps {
  store: PlayerStore;
  skipSegments: SkipSegment[];
  disabled?: boolean;
  onDisabledAttempt?: () => void;
  onBeginScrub: (absSec: number) => void;
  onScrub: (absSec: number) => void;
  onCommitSeek: (absSec: number) => void;
  onStepSeek: (deltaSec: number) => void;
}

export const SeekBar: React.FC<SeekBarProps> = ({
  store,
  skipSegments,
  disabled = false,
  onDisabledAttempt,
  onBeginScrub,
  onScrub,
  onCommitSeek,
  onStepSeek,
}) => {
  const { tr } = useI18n();
  const currentTime = useStoreSelector(store, (s) => s.time);
  const bufferedEnd = useStoreSelector(store, (s) => s.bufferedEnd);
  const duration = useStoreSelector(store, (s) => s.duration);

  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    time: number;
    percent: number;
  } | null>(null);

  const getTimeFromClientX = useCallback(
    (clientX: number): number | null => {
      const bar = seekBarRef.current;
      if (!bar || !duration) return null;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * duration;
    },
    [duration]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) {
      onDisabledAttempt?.();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    const next = getTimeFromClientX(e.clientX);
    if (next !== null) {
      onBeginScrub(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const bar = seekBarRef.current;
    if (bar && duration > 0) {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const hoverTime = ratio * duration;
      setHoverInfo({
        time: hoverTime,
        percent: ratio * 100,
      });
    }
    if (!isDragging) return;
    const next = getTimeFromClientX(e.clientX);
    if (next !== null) {
      onScrub(next);
    }
  };

  const handlePointerLeave = () => {
    if (!isDragging) setHoverInfo(null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    setHoverInfo(null);
    const next = getTimeFromClientX(e.clientX);
    if (next !== null) {
      onCommitSeek(next);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled && (e.code === 'ArrowRight' || e.code === 'ArrowLeft')) {
      e.preventDefault();
      e.stopPropagation();
      onDisabledAttempt?.();
      return;
    }
    if (e.code === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onStepSeek(5);
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onStepSeek(-5);
    }
  };

  const progressPercent =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufferedPercent =
    duration > 0
      ? Math.min(100, Math.max(progressPercent, (bufferedEnd / duration) * 100))
      : 0;

  return (
    <div
      ref={seekBarRef}
      role="slider"
      tabIndex={0}
      aria-label={tr('Шкала воспроизведения', 'Seek bar')}
      aria-valuemin={0}
      aria-valuemax={Math.floor(duration)}
      aria-valuenow={Math.floor(currentTime)}
      aria-valuetext={tr(
        `${formatTime(currentTime)} из ${formatTime(duration)}`,
        `${formatTime(currentTime)} of ${formatTime(duration)}`
      )}
      className={`vdp-seek-wrap ${isDragging ? 'is-dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      {hoverInfo && (
        <div
          className="vdp-seek-tooltip"
          style={{ left: `${Math.min(94, Math.max(6, hoverInfo.percent))}%` }}
        >
          <span className="vdp-seek-tooltip-time">{formatTime(hoverInfo.time)}</span>
        </div>
      )}

      <div className="vdp-seek-track">
        <div className="vdp-seek-buffer" style={{ width: `${bufferedPercent}%` }} />
        {duration > 0 &&
          skipSegments.map((seg) => {
            const leftPct = Math.max(0, Math.min(100, (seg.startTime / duration) * 100));
            const widthPct = Math.max(
              0.4,
              Math.min(100 - leftPct, ((seg.endTime - seg.startTime) / duration) * 100)
            );
            const isOp = seg.type === 'op' || seg.type === 'mixed-op';
            return (
              <div
                key={seg.id}
                className={`vdp-seek-segment ${isOp ? 'is-op' : 'is-ed'}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={seg.label}
              />
            );
          })}
        <div className="vdp-seek-fill" style={{ width: `${progressPercent}%` }} />
        <div className="vdp-seek-thumb" style={{ left: `${progressPercent}%` }} />
      </div>
    </div>
  );
};
