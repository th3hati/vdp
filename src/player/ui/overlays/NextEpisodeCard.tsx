import React from 'react';
import { IconPlayerSkipForwardFilled, IconX } from '@tabler/icons-react';
import type { PlayerStore } from '../../core/playerStore';
import type { EpisodeTarget } from '../hooks/useEpisodeNavigation';
import { useStoreSelector } from '../hooks/useStoreSelector';
import { useI18n } from '../../../utils/i18n';

interface NextEpisodeCardProps {
  store: PlayerStore;
  isSeries: boolean;
  nextEpisodeTarget: EpisodeTarget | null;
  dismissed: boolean;
  onWatchNow: (ep: number, season: number) => void;
  onDismiss: () => void;
}

export const NextEpisodeCard: React.FC<NextEpisodeCardProps> = ({
  store,
  isSeries,
  nextEpisodeTarget,
  dismissed,
  onWatchNow,
  onDismiss,
}) => {
  const { tr } = useI18n();
  const currentTime = useStoreSelector(store, (s) => s.time);
  const duration = useStoreSelector(store, (s) => s.duration);

  const visible =
    isSeries &&
    Boolean(nextEpisodeTarget) &&
    duration > 120 &&
    duration - currentTime <= 15 &&
    duration - currentTime > 0 &&
    !dismissed;

  if (!visible || !nextEpisodeTarget) return null;

  const secondsUntilNext = Math.max(1, Math.ceil(duration - currentTime));

  return (
    <div className="vdp-next-ep-card">
      <div className="vdp-next-ep-header">
        <span className="vdp-next-ep-title">
          {tr(
            `Следующая серия через ${secondsUntilNext} сек`,
            `Next episode in ${secondsUntilNext}s`
          )}
        </span>
        <button
          type="button"
          className="vdp-next-ep-close"
          onClick={onDismiss}
          aria-label={tr('Отменить автопереход', 'Cancel autoplay')}
        >
          <IconX size={15} stroke={2} />
        </button>
      </div>
      <div className="vdp-next-ep-sub">
        {tr(
          `Сезон ${nextEpisodeTarget.season}, Серия ${nextEpisodeTarget.episode}`,
          `Season ${nextEpisodeTarget.season}, Episode ${nextEpisodeTarget.episode}`
        )}
      </div>
      <div className="vdp-next-ep-actions">
        <button
          type="button"
          className="vdp-next-ep-btn primary"
          onClick={() => onWatchNow(nextEpisodeTarget.episode, nextEpisodeTarget.season)}
        >
          <IconPlayerSkipForwardFilled size={16} />
          <span>{tr('Смотреть сейчас', 'Watch now')}</span>
        </button>
        <button type="button" className="vdp-next-ep-btn" onClick={onDismiss}>
          {tr('Отмена', 'Cancel')}
        </button>
      </div>
    </div>
  );
};
