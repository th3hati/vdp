import React from 'react';
import { useI18n } from '../../../utils/i18n';

interface ErrorOverlayProps {
  visible: boolean;
  onExit: () => void;
  onChangeAudio?: () => void;
}

export const ErrorOverlay: React.FC<ErrorOverlayProps> = React.memo(
  ({ visible, onExit, onChangeAudio }) => {
    const { tr } = useI18n();
    if (!visible) return null;
    return (
      <div className="vdp-error">
        <p className="vdp-error-text">
          {tr('Не удалось загрузить видеопоток', 'Failed to load video stream')}
        </p>
        <div className="vdp-error-actions">
          {onChangeAudio && (
            <button type="button" className="vdp-error-btn primary" onClick={onChangeAudio}>
              {tr('Выбрать другую озвучку', 'Choose another audio')}
            </button>
          )}
          <button type="button" className="vdp-error-btn" onClick={onExit}>
            {tr('Вернуться назад', 'Go back')}
          </button>
        </div>
      </div>
    );
  }
);
