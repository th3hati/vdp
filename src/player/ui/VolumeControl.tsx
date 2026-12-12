import React, { useCallback, useRef } from 'react';
import { IconVolume, IconVolume2, IconVolumeOff } from '@tabler/icons-react';
import { useI18n } from '../../utils/i18n';

interface VolumeControlProps {
  volume: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onSetVolume: (nextVol: number) => void;
  onStepVolume: (delta: number) => void;
}

export const VolumeControl: React.FC<VolumeControlProps> = React.memo(
  ({ volume, isMuted, onToggleMute, onSetVolume, onStepVolume }) => {
    const { tr } = useI18n();
    const barRef = useRef<HTMLDivElement | null>(null);
    const effectiveVolume = isMuted ? 0 : volume;

    const updateFromClientX = useCallback(
      (clientX: number) => {
        const bar = barRef.current;
        if (!bar) return;
        const rect = bar.getBoundingClientRect();
        const nextVol = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        onSetVolume(nextVol);
      },
      [onSetVolume]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      updateFromClientX(e.clientX);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.buttons !== 1) return;
      updateFromClientX(e.clientX);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.code === 'ArrowUp' || e.code === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        onStepVolume(0.05);
      } else if (e.code === 'ArrowDown' || e.code === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        onStepVolume(-0.05);
      }
    };

    const renderIcon = () => {
      if (isMuted || effectiveVolume === 0) return <IconVolumeOff size={20} stroke={1.75} />;
      if (effectiveVolume < 0.5) return <IconVolume2 size={20} stroke={1.75} />;
      return <IconVolume size={20} stroke={1.75} />;
    };

    return (
      <div className="vdp-volume-group">
        <button
          type="button"
          className="vdp-icon-btn"
          onClick={onToggleMute}
          title={isMuted ? tr('Включить звук (M)', 'Unmute (M)') : tr('Выключить звук (M)', 'Mute (M)')}
          aria-label={isMuted ? tr('Включить звук', 'Unmute') : tr('Выключить звук', 'Mute')}
        >
          {renderIcon()}
        </button>
        <div
          ref={barRef}
          role="slider"
          tabIndex={0}
          aria-label={tr('Громкость', 'Volume')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(effectiveVolume * 100)}
          className="vdp-volume-slider-wrap"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onKeyDown={handleKeyDown}
        >
          <div className="vdp-volume-track">
            <div className="vdp-volume-fill" style={{ width: `${effectiveVolume * 100}%` }} />
            <div className="vdp-volume-thumb" style={{ left: `${effectiveVolume * 100}%` }} />
          </div>
        </div>
      </div>
    );
  }
);
