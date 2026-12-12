import React, { useEffect, useState } from 'react';
import { buildOptimizedImgUrl, handleImageError } from '../../../utils/helpers';
import type { ResolvedMediaMetadata } from '../../../utils/torrentResolver';
import { loaderProgressForPhase, type PlayerStore } from '../../core/playerStore';
import type { CacheWaitInfo } from '../../session/sessionReducer';
import { useStoreSelector } from '../hooks/useStoreSelector';
import { tr, useI18n } from '../../../utils/i18n';

interface LogoLoaderProps {
  store: PlayerStore;
  meta: ResolvedMediaMetadata | null;
  fallbackTitle: string;
  hasError: boolean;
  cacheWait?: CacheWaitInfo | null;
}

function formatCacheEta(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds) || etaSeconds <= 0) {
    return '';
  }
  if (etaSeconds < 60) {
    return tr(`~${Math.ceil(etaSeconds)} сек`, `~${Math.ceil(etaSeconds)}s`);
  }
  const mins = Math.floor(etaSeconds / 60);
  const secs = Math.round(etaSeconds % 60);
  return secs > 0
    ? tr(`~${mins} мин ${secs} сек`, `~${mins}m ${secs}s`)
    : tr(`~${mins} мин`, `~${mins}m`);
}

export const LogoLoader: React.FC<LogoLoaderProps> = ({
  store,
  meta,
  fallbackTitle,
  hasError,
  cacheWait,
}) => {
  const { tr: t } = useI18n();
  const loaderPhase = useStoreSelector(store, (s) => s.loaderPhase);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (loaderPhase === 'ready') {
      const timer = window.setTimeout(() => setVisible(false), 450);
      return () => window.clearTimeout(timer);
    }
    setVisible(true);
  }, [loaderPhase]);

  if (!visible || hasError || loaderPhase === 'error') {
    return null;
  }

  const cachePct = cacheWait ? Math.round(Math.max(0, Math.min(1, cacheWait.progress)) * 100) : 0;
  const cacheEtaText = cacheWait ? formatCacheEta(cacheWait.etaSeconds) : '';
  const progress = cacheWait ? Math.max(15, cachePct) : loaderProgressForPhase(loaderPhase);
  const isComplete = !cacheWait && loaderPhase === 'ready';
  const titleText = meta?.originalTitle || fallbackTitle;
  const statusText = isComplete
    ? t('Буфер готов', 'Buffer ready')
    : cacheWait
      ? cacheEtaText
        ? t(
            `Кэш загружается (${cachePct}%) • ждать ${cacheEtaText}`,
            `Caching stream (${cachePct}%) • ETA ${cacheEtaText}`
          )
        : t(
            `Раздачи нет в кэше — загрузка (${cachePct}%)…`,
            `Not cached yet — downloading (${cachePct}%)…`
          )
      : t(`Буферизация потока • ${progress}%`, `Buffering stream • ${progress}%`);

  return (
    <div className={`vdp-logo-loader-overlay ${isComplete ? 'is-complete' : ''}`}>
      {meta?.backdropPath && (
        <div
          className="vdp-logo-loader-backdrop"
          style={{
            backgroundImage: `url(${buildOptimizedImgUrl(meta.backdropPath, 780)})`,
          }}
        />
      )}
      <div className="vdp-logo-loader-content">
        <div className="vdp-logo-loader-wrap">
          <div className="vdp-logo-ambient-glow" />
          {meta?.logoPath ? (
            <div className="vdp-logo-dual">
              <img
                src={buildOptimizedImgUrl(meta.logoPath, 500) || undefined}
                alt=""
                className="vdp-logo-layer vdp-logo-base"
                onError={(e) => handleImageError(e, 500)}
              />
              <img
                src={buildOptimizedImgUrl(meta.logoPath, 500) || undefined}
                alt=""
                className="vdp-logo-layer vdp-logo-color"
                onError={(e) => handleImageError(e, 500)}
                style={{
                  clipPath: isComplete
                    ? 'none'
                    : `inset(-80px ${Math.max(0, 100 - progress)}% -80px -80px)`,
                }}
              />
            </div>
          ) : (
            <div className="vdp-logo-dual-text">
              <span className="vdp-logo-text vdp-logo-text-base">{titleText}</span>
              <span
                className="vdp-logo-text vdp-logo-text-color"
                style={{
                  clipPath: isComplete
                    ? 'none'
                    : `inset(-80px ${Math.max(0, 100 - progress)}% -80px -80px)`,
                }}
              >
                {titleText}
              </span>
            </div>
          )}
        </div>

        <div className="vdp-logo-loader-status">
          <span className="vdp-logo-loader-text">{statusText}</span>
          <div className="vdp-logo-loader-bar">
            <div
              className="vdp-logo-loader-fill"
              style={{ width: `${Math.min(100, progress)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
