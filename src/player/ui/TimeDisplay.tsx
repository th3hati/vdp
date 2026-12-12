import React from 'react';
import { formatBufferedAhead, formatTime } from '../../utils/helpers';
import type { PlayerStore } from '../core/playerStore';
import { useStoreSelector } from './hooks/useStoreSelector';

interface TimeDisplayProps {
  store: PlayerStore;
}

export const TimeDisplay: React.FC<TimeDisplayProps> = ({ store }) => {
  const currentTime = useStoreSelector(store, (s) => s.time);
  const bufferedEnd = useStoreSelector(store, (s) => s.bufferedEnd);
  const duration = useStoreSelector(store, (s) => s.duration);
  const bufferedAheadSeconds = Math.max(0, Math.floor(bufferedEnd - currentTime));

  return (
    <div className="vdp-time">
      <span>
        <span>{formatTime(currentTime)}</span>
        <span className="vdp-time-sep"> / </span>
        <span className="vdp-time-duration">{formatTime(duration)}</span>
      </span>
      {duration > 0 && (
        <span className="vdp-time-buffered">{formatBufferedAhead(bufferedAheadSeconds)}</span>
      )}
    </div>
  );
};
