import React from 'react';
import { IconArrowLeft, IconLayoutList } from '@tabler/icons-react';
import { useI18n } from '../../utils/i18n';

interface TopBarProps {
  title: string;
  onExit: () => void;
  hideBackButton?: boolean;
  isSeries?: boolean;
  episodesOpen?: boolean;
  onToggleEpisodes?: () => void;
}

export const TopBar: React.FC<TopBarProps> = React.memo(
  ({
    title,
    onExit,
    hideBackButton = false,
    isSeries = false,
    episodesOpen = false,
    onToggleEpisodes,
  }) => {
    const { tr } = useI18n();
    return (
      <header className="vdp-top-bar">
        {!hideBackButton && (
          <button
            type="button"
            className="vdp-icon-btn"
            onClick={onExit}
            title={tr('Назад', 'Back')}
            aria-label={tr('Назад', 'Back')}
          >
            <IconArrowLeft size={20} stroke={1.75} />
          </button>
        )}
        <span className="vdp-filename" title={title}>
          {title}
        </span>

        {isSeries && onToggleEpisodes && (
          <button
            type="button"
            className={`vdp-top-episodes-btn${episodesOpen ? ' active' : ''}`}
            onClick={onToggleEpisodes}
            title={tr('Эпизоды', 'Episodes')}
            aria-label={tr('Эпизоды', 'Episodes')}
            aria-expanded={episodesOpen}
          >
            <IconLayoutList size={20} stroke={1.75} />
          </button>
        )}
      </header>
    );
  }
);
