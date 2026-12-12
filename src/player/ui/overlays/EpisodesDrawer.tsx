import React, { useEffect, useRef, useState } from 'react';
import { IconClock, IconMovie, IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import {
  SeasonEpisodeItem,
  SeriesSeasonInfo,
  fetchSeasonEpisodes,
} from '../../../utils/torrentResolver';
import {
  buildOptimizedImgUrl,
  handleImageError,
  handleImageLoad,
} from '../../../utils/helpers';
import { getEpisodeAvailability } from '../../../utils/episodeAvailability';
import { useI18n } from '../../../utils/i18n';

interface EpisodesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  tmdbId: number | null;
  imdbId: string | null;
  seasons: SeriesSeasonInfo[];
  currentSeason: number;
  currentEpisode: number;
  onSelectEpisode: (episode: number, season: number) => void;
}

export const EpisodesDrawer: React.FC<EpisodesDrawerProps> = ({
  isOpen,
  onClose,
  tmdbId,
  imdbId,
  seasons,
  currentSeason,
  currentEpisode,
  onSelectEpisode,
}) => {
  const { lang, tr } = useI18n();
  const [viewingSeason, setViewingSeason] = useState<number>(currentSeason);
  const [episodes, setEpisodes] = useState<SeasonEpisodeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const activeCardRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setViewingSeason(currentSeason);
    }
  }, [isOpen, currentSeason]);

  useEffect(() => {
    if (!isOpen || loading || viewingSeason !== currentSeason) return;
    const raf = window.requestAnimationFrame(() => {
      activeCardRef.current?.scrollIntoView({
        block: 'center',
        behavior: 'instant' as ScrollBehavior,
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, loading, viewingSeason, currentSeason, currentEpisode, episodes.length]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const seasonInfo = seasons.find((s) => s.seasonNumber === viewingSeason);
    const fallbackCount = seasonInfo?.episodeCount || 12;

    if (!tmdbId) {
      setEpisodes(
        Array.from({ length: fallbackCount }, (_, idx) => ({
          episodeNumber: idx + 1,
          name: tr(`Серия ${idx + 1}`, `Episode ${idx + 1}`),
          overview: '',
          stillPath: null,
          airDate: '',
          runtime: null,
        }))
      );
      setLoading(false);
      return;
    }

    setLoading(true);
    void fetchSeasonEpisodes(tmdbId, viewingSeason, fallbackCount, imdbId || undefined)
      .then((list) => {
        if (!cancelled) {
          setEpisodes(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEpisodes(
            Array.from({ length: fallbackCount }, (_, idx) => ({
              episodeNumber: idx + 1,
              name: tr(`Серия ${idx + 1}`, `Episode ${idx + 1}`),
              overview: '',
              stillPath: null,
              airDate: '',
              runtime: null,
            }))
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, tmdbId, imdbId, viewingSeason, seasons, lang]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="vdp-episodes-drawer-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={tr('Эпизоды', 'Episodes')}
    >
      <aside
        className="vdp-episodes-drawer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="vdp-episodes-drawer-head">
          <h2 className="vdp-episodes-drawer-title">{tr('Эпизоды', 'Episodes')}</h2>
          <button
            type="button"
            className="vdp-episodes-drawer-close"
            onClick={onClose}
            aria-label={tr('Закрыть', 'Close')}
          >
            <IconX size={18} stroke={1.9} />
          </button>
        </div>

        {/* Season selector above episodes */}
        {seasons.length > 0 && (
          <div className="vdp-episodes-drawer-seasons" role="tablist" aria-label={tr('Сезоны', 'Seasons')}>
            {seasons.map((s) => {
              const active = viewingSeason === s.seasonNumber;
              return (
                <button
                  key={s.seasonNumber}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`vdp-episodes-drawer-season-pill${active ? ' active' : ''}`}
                  onClick={() => setViewingSeason(s.seasonNumber)}
                >
                  {tr(`Сезон ${s.seasonNumber}`, `Season ${s.seasonNumber}`)}
                </button>
              );
            })}
          </div>
        )}

        {/* Visual episodes list */}
        <div className="vdp-episodes-drawer-list">
          {loading ? (
            <div className="vdp-episodes-drawer-loading">
              {tr('Загрузка серий...', 'Loading episodes...')}
            </div>
          ) : (
            episodes.map((ep) => {
              const isCurrent =
                viewingSeason === currentSeason && ep.episodeNumber === currentEpisode;
              const stillUrl = ep.stillPath ? buildOptimizedImgUrl(ep.stillPath, 300) : '';
              const avail = getEpisodeAvailability(ep, episodes, lang);
              return (
                <button
                  key={ep.episodeNumber}
                  ref={isCurrent ? activeCardRef : undefined}
                  type="button"
                  disabled={!avail.released}
                  aria-disabled={!avail.released}
                  title={!avail.released ? avail.detailText : ep.name}
                  className={`vdp-episodes-drawer-card${isCurrent ? ' active' : ''}${!avail.released ? ' is-upcoming' : ''}`}
                  onClick={() => {
                    if (!avail.released) return;
                    onSelectEpisode(ep.episodeNumber, viewingSeason);
                    onClose();
                  }}
                >
                  <div className="vdp-episodes-drawer-thumb">
                    {stillUrl ? (
                      <img
                        src={stillUrl}
                        alt={ep.name}
                        loading="lazy"
                        onLoad={handleImageLoad}
                        onError={(e) => handleImageError(e, 300)}
                      />
                    ) : (
                      <div className="vdp-episodes-drawer-no-thumb">
                        <IconMovie size={20} stroke={1.6} />
                      </div>
                    )}
                    <span className="vdp-episodes-drawer-ep-badge">E{ep.episodeNumber}</span>
                    {!avail.released ? (
                      <span className="vdp-episodes-drawer-upcoming-badge">
                        <IconClock size={11} stroke={2} />
                        <span>{avail.badgeText}</span>
                      </span>
                    ) : (
                      ep.runtime &&
                      ep.runtime > 0 && (
                        <span className="vdp-episodes-drawer-runtime">
                          {tr(`${ep.runtime} мин`, `${ep.runtime}m`)}
                        </span>
                      )
                    )}
                    {isCurrent && (
                      <span className="vdp-episodes-drawer-playing">
                        <IconPlayerPlayFilled size={13} />
                      </span>
                    )}
                  </div>
                  <div className="vdp-episodes-drawer-card-info">
                    <div className="vdp-episodes-drawer-card-title">
                      {ep.episodeNumber}. {ep.name}
                    </div>
                    {!avail.released ? (
                      <div className="vdp-episodes-drawer-card-desc is-upcoming">
                        {avail.detailText}
                      </div>
                    ) : (
                      ep.overview && (
                        <div className="vdp-episodes-drawer-card-desc">{ep.overview}</div>
                      )
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
