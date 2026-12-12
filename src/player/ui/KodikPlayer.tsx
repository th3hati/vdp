import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconAlertTriangle, IconArrowLeft } from '@tabler/icons-react';
import {
  buildKodikIframeUrl,
  formatKodikOptionDisplayLabel,
  isAllowedKodikEmbedUrl,
  type KodikTranslationOption,
} from '../../utils/kodik';
import { useI18n } from '../../utils/i18n';

export interface KodikPlayerProps {
  option: KodikTranslationOption;
  startSec?: number;
  title: string | null;
  isSeries: boolean;
  season: number;
  episode: number;
  onExit: () => void;
  onSaveProgress: (currentTime: number, duration: number, episodeOverride?: number) => void;
}

export const KodikPlayer: React.FC<KodikPlayerProps> = ({
  option,
  startSec = 0,
  title,
  isSeries,
  season,
  episode,
  onExit,
  onSaveProgress,
}) => {
  const { lang: siteLang, tr } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const timeRef = useRef<number>(startSec > 0 ? startSec : 0);
  const durationRef = useRef<number>(0);
  const lastSavedAtRef = useRef<number>(0);
  const [currentEpisode, setCurrentEpisode] = useState<number>(episode);
  const currentEpisodeRef = useRef<number>(episode);

  useEffect(() => {
    setCurrentEpisode(episode);
    currentEpisodeRef.current = episode;
  }, [episode]);

  const iframeSrc = useMemo(
    () => buildKodikIframeUrl(option.embedUrl, startSec),
    [option.embedUrl, startSec]
  );

  const flushProgress = useCallback(() => {
    if (timeRef.current >= 5) {
      onSaveProgress(timeRef.current, durationRef.current, currentEpisodeRef.current);
    }
  }, [onSaveProgress]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      if (event.origin && !isAllowedKodikEmbedUrl(`${event.origin}/`)) {
        return;
      }

      let payload: any = event.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;

      const key = String(payload.key || '');
      const val = payload.value;

      if (key === 'kodik_player_duration_update') {
        const dur = Number(val);
        if (Number.isFinite(dur) && dur > 0) {
          durationRef.current = dur;
        }
      } else if (key === 'kodik_player_time_update') {
        const cur = Number(val);
        if (Number.isFinite(cur) && cur >= 0) {
          timeRef.current = cur;
          const now = Date.now();
          if (cur >= 5 && now - lastSavedAtRef.current >= 10_000) {
            lastSavedAtRef.current = now;
            onSaveProgress(cur, durationRef.current, currentEpisodeRef.current);
          }
        }
      } else if (key === 'kodik_player_current_episode') {
        const nextEp =
          val && typeof val === 'object' ? Number(val.episode) : Number(val);
        if (Number.isFinite(nextEp) && nextEp > 0 && nextEp !== currentEpisodeRef.current) {
          currentEpisodeRef.current = nextEp;
          timeRef.current = 0;
          setCurrentEpisode(nextEp);
        }
      } else if (key === 'kodik_player_pause' || key === 'kodik_player_video_ended') {
        flushProgress();
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      flushProgress();
    };
  }, [flushProgress, onSaveProgress]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        flushProgress();
        onExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushProgress, onExit]);

  const handleBackClick = () => {
    flushProgress();
    onExit();
  };

  const displayTitle = title || tr('Видео', 'Video');
  const voiceDisplay = formatKodikOptionDisplayLabel(option, siteLang);

  return (
    <div className="vdp-kodik-player-shell">
      <header className="vdp-kodik-topbar">
        <div className="vdp-kodik-topbar-left">
          <button
            type="button"
            className="vdp-kodik-back-btn"
            onClick={handleBackClick}
            aria-label={tr('Назад', 'Back')}
            title={tr('Вернуться к описанию', 'Back to details')}
          >
            <IconArrowLeft size={18} stroke={1.9} />
          </button>
          <div className="vdp-kodik-title-group">
            <span className="vdp-kodik-title">{displayTitle}</span>
            {isSeries && (
              <span className="vdp-kodik-episode">
                S{season}:E{currentEpisode}
              </span>
            )}
          </div>
        </div>

        <div
          className="vdp-kodik-topbar-right"
          title={tr(
            'Резервный внешний плеер Kodik (возможна реклама или ограничения балансера)',
            'Fallback external Kodik player (balancer ads or restrictions may apply)'
          )}
        >
          <span className="vdp-kodik-studio-label">{voiceDisplay}</span>
          <span className="vdp-modal-pill warning">
            <IconAlertTriangle size={13} stroke={2.1} />
            <span>Kodik</span>
          </span>
        </div>
      </header>

      <div className="vdp-kodik-iframe-wrap">
        {iframeSrc ? (
          <iframe
            ref={iframeRef}
            className="vdp-kodik-iframe"
            src={iframeSrc}
            title={`${displayTitle} — ${voiceDisplay}`}
            allow="autoplay *; fullscreen *"
            allowFullScreen
            referrerPolicy="origin"
          />
        ) : (
          <div className="vdp-kodik-error">
            {tr('Не удалось загрузить ссылку плеера Kodik', 'Failed to load Kodik player URL')}
          </div>
        )}
      </div>
    </div>
  );
};
