import React from 'react';
import type { PlayerStore } from '../../core/playerStore';
import { useStoreSelector } from '../hooks/useStoreSelector';
import { useI18n } from '../../../utils/i18n';

interface BufferingPillProps {
  store: PlayerStore;
  hasError: boolean;
}

export const BufferingPill: React.FC<BufferingPillProps> = ({ store, hasError }) => {
  const { tr } = useI18n();
  const isBuffering = useStoreSelector(store, (s) => s.isBuffering);
  const loaderPhase = useStoreSelector(store, (s) => s.loaderPhase);

  if (!isBuffering || loaderPhase !== 'ready' || hasError) {
    return null;
  }

  return (
    <div className="vdp-buffering-pill">
      <div className="vdp-spinner vdp-spinner-sm" />
      <span>{tr('Буферизация...', 'Buffering...')}</span>
    </div>
  );
};
