import React from 'react';
import { IconPlayerSkipForwardFilled, IconX } from '@tabler/icons-react';
import type { SkipSegment } from '../../../utils/animeSkip';
import { useI18n } from '../../../utils/i18n';

interface SkipSegmentButtonProps {
  segment: SkipSegment | null;
  onSkip: (segment: SkipSegment) => void;
  onDismiss: (id: string) => void;
}

export const SkipSegmentButton: React.FC<SkipSegmentButtonProps> = React.memo(
  ({ segment, onSkip, onDismiss }) => {
    const { tr } = useI18n();
    if (!segment) return null;

    return (
      <div className="vdp-skip-wrap">
        <button
          type="button"
          className="vdp-skip-btn"
          onClick={() => onSkip(segment)}
          title={`${segment.label} (S)`}
        >
          <IconPlayerSkipForwardFilled size={16} />
          <span>{segment.label}</span>
          <span className="vdp-skip-key">S</span>
        </button>
        <button
          type="button"
          className="vdp-skip-dismiss"
          onClick={() => onDismiss(segment.id)}
          aria-label={tr('Скрыть кнопку пропуска', 'Hide skip button')}
          title={tr('Скрыть', 'Hide')}
        >
          <IconX size={14} stroke={2} />
        </button>
      </div>
    );
  }
);
