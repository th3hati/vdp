import React from 'react';
import { IconArrowRight, IconSparkles, IconX } from '@tabler/icons-react';
import type { SiteVersionEntry } from '../utils/versionsApi';
import { useI18n } from '../utils/i18n';

export interface VersionUpdateBannerProps {
  version: SiteVersionEntry;
  onViewChangelog: () => void;
  onDismiss: () => void;
}

export const VersionUpdateBanner: React.FC<VersionUpdateBannerProps> = ({
  version,
  onViewChangelog,
  onDismiss,
}) => {
  const { lang, pick } = useI18n();
  const hasCyrillicTitle = Boolean(version.title && /[а-яёіїєґ]/i.test(version.title));
  const localizedBannerTitle =
    version.title && !(hasCyrillicTitle && (lang === 'en' || lang === 'pl'))
      ? version.title
      : '';

  const releaseLabel = pick(
    'Вышла новая версия',
    'New version released',
    'Nowa wersja dostępna',
    'Вийшла нова версія'
  );
  const viewChangesLabel = pick(
    'Посмотреть нововведения',
    "What's new",
    'Zobacz nowości',
    'Переглянути нововведення'
  );
  const closeLabel = pick(
    'Закрыть уведомление',
    'Dismiss notification',
    'Zamknij powiadomienie',
    'Закрити сповіщення'
  );

  return (
    <div
      className="vdp-version-banner"
      role="status"
      aria-live="polite"
      aria-label={`${releaseLabel} ${version.version}`}
    >
      <div className="vdp-version-banner-inner">
        <div className="vdp-version-banner-content">
          <span className="vdp-version-banner-pill">
            <IconSparkles size={13} stroke={2} aria-hidden="true" />
            <span>{version.version}</span>
          </span>
          <span className="vdp-version-banner-text">
            {releaseLabel}
            {localizedBannerTitle ? (
              <span className="vdp-version-banner-title"> — {localizedBannerTitle}</span>
            ) : null}
          </span>
        </div>

        <div className="vdp-version-banner-actions">
          <button
            type="button"
            className="vdp-version-banner-cta"
            onClick={onViewChangelog}
          >
            <span>{viewChangesLabel}</span>
            <IconArrowRight size={14} stroke={2} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="vdp-version-banner-close"
            onClick={onDismiss}
            aria-label={closeLabel}
            title={closeLabel}
          >
            <IconX size={15} stroke={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
