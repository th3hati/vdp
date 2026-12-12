import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  IconArrowLeft,
  IconCalendar,
  IconCheck,
  IconSparkles,
  IconTag,
  IconTool,
} from '@tabler/icons-react';
import { TopHeader } from './TopHeader';
import { SiteFooter, type SiteFooterJutsuNav } from './SiteFooter';
import {
  type SiteVersionChangeType,
  type SiteVersionEntry,
  fetchSiteVersions,
  getCachedSiteVersionsState,
  subscribeSiteVersionsChange,
} from '../utils/versionsApi';
import { checkIsCurrentUserAdmin } from '../utils/appConfig';
import { getDateLocale, useI18n } from '../utils/i18n';

export interface VersionScreenProps {
  onBack: () => void;
  onGoHome: () => void;
  onSearch?: (query: string) => void;
  onOpenFilterSearch?: () => void;
  onOpenAuthPage?: (mode: 'login' | 'register') => void;
  onOpenAdmin?: () => void;
  onOpenBugReport: () => void;
  onOpenLegal: () => void;
  jutsuNav?: SiteFooterJutsuNav;
  user?: User | null;
  onSignOut?: () => Promise<void> | void;
}

export const VersionScreen: React.FC<VersionScreenProps> = ({
  onBack,
  onGoHome,
  onSearch,
  onOpenFilterSearch,
  onOpenAuthPage,
  onOpenAdmin,
  onOpenBugReport,
  onOpenLegal,
  jutsuNav,
  user = null,
  onSignOut,
}) => {
  const { lang, tr, pick } = useI18n();
  const [versionsState, setVersionsState] = useState(() => getCachedSiteVersionsState());
  const [loading, setLoading] = useState(() => versionsState.versions.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSiteVersions()
      .then((next) => {
        if (!cancelled) {
          setVersionsState(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            tr(
              'Не удалось загрузить список версий с сервера.',
              'Failed to load version history from server.'
            )
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsub = subscribeSiteVersionsChange((next) => {
      if (!cancelled) setVersionsState(next);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [tr]);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setIsAdmin(false);
      return;
    }
    checkIsCurrentUserAdmin(user)
      .then((ok) => {
        if (!cancelled) setIsAdmin(ok);
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const potatoMode =
    typeof document !== 'undefined' && document.documentElement.dataset.vdpPotato === 'true';
  const menuLayout =
    typeof document !== 'undefined' &&
    document.documentElement.dataset.vdpMenuLayout === 'floating'
      ? 'floating'
      : 'attached';

  const formatReleaseDate = (isoDate: string) => {
    if (!isoDate) return '';
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return parsed.toLocaleDateString(getDateLocale(lang), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const renderChangeBadge = (type: SiteVersionChangeType) => {
    if (type === 'added') {
      return (
        <span className="vdp-version-change-badge added">
          <IconSparkles size={12} />
          <span>{pick('Новое', 'Added', 'Nowość', 'Нове')}</span>
        </span>
      );
    }
    if (type === 'improved') {
      return (
        <span className="vdp-version-change-badge improved">
          <IconCheck size={12} />
          <span>{pick('Улучшено', 'Improved', 'Ulepszono', 'Покращено')}</span>
        </span>
      );
    }
    if (type === 'fixed') {
      return (
        <span className="vdp-version-change-badge fixed">
          <IconTool size={12} />
          <span>{pick('Исправлено', 'Fixed', 'Naprawiono', 'Виправлено')}</span>
        </span>
      );
    }
    return (
      <span className="vdp-version-change-badge other">
        <span>{pick('Другое', 'Other', 'Inne', 'Інше')}</span>
      </span>
    );
  };

  const currentEntry: SiteVersionEntry | null = versionsState.currentVersion;
  const previousEntries = versionsState.versions.filter((v) => v.id !== currentEntry?.id);

  const renderVersionCard = (entry: SiteVersionEntry, isHero: boolean) => (
    <article
      key={entry.id}
      className={`vdp-version-card${isHero ? ' is-current' : ''}`}
    >
      <div className="vdp-version-card-head">
        <div className="vdp-version-card-badges">
          <span className="vdp-version-tag-pill">
            <IconTag size={14} />
            <span>{entry.version}</span>
          </span>
          {isHero && (
            <span className="vdp-version-current-badge">
              {tr('Текущая версия', 'Current version')}
            </span>
          )}
        </div>
        {entry.releaseDate && (
          <div className="vdp-version-date">
            <IconCalendar size={14} />
            <span>{formatReleaseDate(entry.releaseDate)}</span>
          </div>
        )}
      </div>

      {entry.title && <h2 className="vdp-version-card-title">{entry.title}</h2>}
      {entry.summary && <p className="vdp-version-card-summary">{entry.summary}</p>}

      {entry.changes.length > 0 && (
        <ul className="vdp-version-changes-list">
          {entry.changes.map((chg, idx) => (
            <li key={`${entry.id}-chg-${idx}`} className="vdp-version-change-row">
              {renderChangeBadge(chg.type)}
              <span className="vdp-version-change-text">{chg.text}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );

  return (
    <main className="vdp-version-page">
      <TopHeader
        menuLayout={menuLayout}
        potatoMode={potatoMode}
        searchQuery=""
        onSearchChange={(q) => onSearch?.(q)}
        onOpenFilterSearch={() => onOpenFilterSearch?.()}
        onGoHome={onGoHome}
        onOpenAuthPage={(mode) => onOpenAuthPage?.(mode)}
        user={user}
        onSignOut={onSignOut}
      />

      <div className="vdp-version-shell">
        <div className="vdp-version-topbar">
          <button type="button" className="vdp-wip-back-btn" onClick={onBack}>
            <IconArrowLeft size={16} stroke={1.85} />
            <span>{tr('Назад в каталог', 'Back to catalog')}</span>
          </button>
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              className="vdp-btn-secondary"
              style={{ padding: '7px 14px', fontSize: 13, minHeight: 38 }}
              onClick={onOpenAdmin}
            >
              <span>{tr('Управление версиями', 'Manage versions')}</span>
            </button>
          )}
        </div>

        <header className="vdp-version-hero-head">
          <h1 className="vdp-version-page-title">
            {tr('Версии и обновления VDP', 'VDP Releases & Changelog')}
          </h1>
          <p className="vdp-version-page-sub">
            {tr(
              'Актуальная версия сайта и полная история всех опубликованных обновлений.',
              'Current site release and full history of published updates.'
            )}
          </p>
        </header>

        {loading && versionsState.versions.length === 0 ? (
          <div className="vdp-catalog-state" style={{ padding: '48px 16px' }}>
            <div className="vdp-spinner" style={{ margin: '0 auto 14px' }} />
            {tr('Загрузка истории версий...', 'Loading version history...')}
          </div>
        ) : error && versionsState.versions.length === 0 ? (
          <div className="vdp-version-empty-card">
            <p>{error}</p>
          </div>
        ) : !currentEntry ? (
          <div className="vdp-version-empty-card">
            <IconTag size={28} stroke={1.6} style={{ opacity: 0.65 }} />
            <div className="vdp-version-empty-title">
              {tr('Список версий пока пуст', 'No versions published yet')}
            </div>
            <div className="vdp-version-empty-desc">
              {tr(
                'Опубликованные релизы и списки изменений появятся на этой странице.',
                'Published site versions and changelogs will appear here.'
              )}
            </div>
          </div>
        ) : (
          <div className="vdp-version-stack">
            <section aria-label={tr('Текущая версия', 'Current version')}>
              {renderVersionCard(currentEntry, true)}
            </section>

            {previousEntries.length > 0 && (
              <section
                className="vdp-version-history-section"
                aria-label={tr('Предыдущие версии', 'Previous versions')}
              >
                <h3 className="vdp-version-section-heading">
                  {tr('История предыдущих версий', 'Previous releases')} ({previousEntries.length})
                </h3>
                <div className="vdp-version-timeline">
                  {previousEntries.map((entry) => renderVersionCard(entry, false))}
                </div>
              </section>
            )}
          </div>
        )}

        <SiteFooter
          onOpenLegal={onOpenLegal}
          onOpenBugReport={onOpenBugReport}
          currentVersion={currentEntry?.version || null}
          onNavigateVersion={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          jutsuNav={jutsuNav}
        />
      </div>
    </main>
  );
};
