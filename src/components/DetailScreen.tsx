import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowUp,
  IconBan,
  IconBookmark,
  IconBookmarkFilled,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconEye,
  IconMovie,
  IconPlayerPlayFilled,
  IconPlus,
  IconRotateClockwise,
  IconShare,
  IconStar,
  IconStarFilled,
  IconUsers,
} from '@tabler/icons-react';
import {
  CubCatalogItem,
  ResolvedMediaMetadata,
  ResolvedTorrentStream,
  SeasonEpisodeItem,
} from '../utils/torrentResolver';
import { getRoomResolvingKey, useOptionalTogetherRoom } from '../together/TogetherRoomContext';
import {
  WatchProgressEntry,
  addItemToFavoriteCategory,
  createFavoriteCategory,
  getFavoriteCategories,
  getMediaKey,
  getUserRating,
  removeItemFromFavoriteCategory,
  setUserRating,
  subscribeStorageChange,
} from '../utils/storage';
import { TopHeader } from './TopHeader';
import { SiteFooter, type SiteFooterJutsuNav } from './SiteFooter';
import { useTestDesign } from '../utils/testDesign';
import { useI18n, getDateLocale } from '../utils/i18n';
import type { User } from 'firebase/auth';
import {
  formatTime,
  buildOptimizedImgUrl,
  handleImageError,
  handleImageLoad,
  syncImageLoadedState,
} from '../utils/helpers';
import {
  type EpisodeAvailability,
  getEpisodeAvailability,
  getSeasonOngoingSummary,
  getTitleReleaseAvailability,
} from '../utils/episodeAvailability';

interface DetailScreenProps {
  item: CubCatalogItem;
  meta: ResolvedMediaMetadata | null;
  loading: boolean;
  notFound?: boolean;
  episodes: SeasonEpisodeItem[];
  detailSeason: number;
  onSelectSeason: (seasonNum: number) => void;
  onBack: () => void;
  onPlay: (
    item: CubCatalogItem,
    season?: number,
    episode?: number,
    startSec?: number,
    preferredLang?: any,
    preferredQuality?: any,
    preferredAudioIdx?: number,
    preferredVoiceover?: string,
    preferredStreamHash?: string
  ) => void;
  onToggleFavorite: (e: React.MouseEvent, item: CubCatalogItem) => void;
  isItemFavorite: (item: CubCatalogItem) => boolean;
  savedProgress: WatchProgressEntry | null;
  onOpenSimilar: (item: CubCatalogItem) => void;
  onSelectGenreTag?: (genreName: string) => void;
  onSelectYearTag?: (year: string) => void;
  onSearchFromDetail?: (query: string) => void;
  onOpenFilterSearch?: () => void;
  onGoHome?: () => void;
  onOpenAuthPage?: (mode: 'login' | 'register') => void;
  onOpenBugReport?: () => void;
  onOpenLegal?: () => void;
  currentVersion?: string | null;
  onNavigateVersion?: () => void;
  jutsuNav?: SiteFooterJutsuNav;
  user?: User | null;
  onSignOut?: () => Promise<void> | void;
}

export const DetailScreen: React.FC<DetailScreenProps> = ({
  item,
  meta,
  loading,
  notFound = false,
  episodes,
  detailSeason,
  onSelectSeason,
  onBack,
  onPlay,
  onToggleFavorite,
  isItemFavorite,
  savedProgress,
  onOpenSimilar,
  onSelectGenreTag,
  onSelectYearTag,
  onSearchFromDetail,
  onOpenFilterSearch,
  onGoHome,
  onOpenAuthPage,
  onOpenBugReport,
  onOpenLegal,
  currentVersion,
  onNavigateVersion,
  jutsuNav,
  user = null,
  onSignOut,
}) => {
  const { lang, tr } = useI18n();
  const itemIsFav = isItemFavorite(item);
  const [upcomingNotice, setUpcomingNotice] = useState<string | null>(null);
  const upcomingNoticeTimerRef = useRef<number | null>(null);

  const episodeAvailabilityMap = useMemo(() => {
    const map = new Map<number, EpisodeAvailability>();
    for (const ep of episodes) {
      map.set(ep.episodeNumber, getEpisodeAvailability(ep, episodes, lang));
    }
    return map;
  }, [episodes, lang]);

  const ongoingSummary = useMemo(
    () => getSeasonOngoingSummary(episodes, lang),
    [episodes, lang]
  );

  const titleAvailability = useMemo(
    () =>
      getTitleReleaseAvailability(
        {
          releaseDate: meta?.releaseDate ?? item.release_date ?? item.first_air_date ?? null,
          status: meta?.status ?? null,
          isSeries: Boolean(
            meta?.isSeries ?? (item.media_type === 'tv' || (!item.title && item.name))
          ),
        },
        lang
      ),
    [
      meta?.releaseDate,
      meta?.status,
      meta?.isSeries,
      item.release_date,
      item.first_air_date,
      item.media_type,
      item.title,
      item.name,
      lang,
    ]
  );

  const showUpcomingNotice = (epNum: number, detail: string) => {
    if (upcomingNoticeTimerRef.current !== null) {
      window.clearTimeout(upcomingNoticeTimerRef.current);
    }
    setUpcomingNotice(`E${epNum}: ${detail}`);
    upcomingNoticeTimerRef.current = window.setTimeout(() => {
      setUpcomingNotice(null);
      upcomingNoticeTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    setUpcomingNotice(null);
    return () => {
      if (upcomingNoticeTimerRef.current !== null) {
        window.clearTimeout(upcomingNoticeTimerRef.current);
      }
    };
  }, [detailSeason, item.id]);

  const displayTitle = meta?.title || item.title || item.name || tr('Видео', 'Video');
  const originalTitle = meta?.originalTitle || item.original_title || item.original_name;
  const year = meta?.releaseYear || (item.release_date || item.first_air_date || '').slice(0, 4);
  const ratingTmdb = meta?.ratingTmdb || item.vote_average;
  const backdropUrl = buildOptimizedImgUrl(meta?.backdropPath, 780);
  const posterUrl = buildOptimizedImgUrl(meta?.posterPath || item.poster_path, 342);

  const [userRating, setUserRatingState] = useState<number | null>(() => getUserRating(item));
  const testDesign = useTestDesign();
  const seasonTabsRef = useRef<HTMLDivElement | null>(null);
  const scrollSeasonTabs = (dir: 'left' | 'right') => {
    const el = seasonTabsRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -320 : 320, behavior: 'smooth' });
  };

  useEffect(() => {
    const container = seasonTabsRef.current;
    if (!container) return;
    const activeTab = container.querySelector('.vdp-season-tab.active') as HTMLElement | null;
    if (activeTab) {
      activeTab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' as ScrollBehavior });
    }
  }, [detailSeason, meta?.seasons]);

  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const detailRef = useRef<HTMLElement | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const el = detailRef.current;
    if (!el) return;
    const onScroll = () => setShowScrollTop(el.scrollTop > 600);
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [loading, item.id]);

  const togetherRoom = useOptionalTogetherRoom();
  const canRoomControl = Boolean(togetherRoom?.activeRoomCode && togetherRoom.canControl);
  const roomDisplayName = togetherRoom?.room?.name || togetherRoom?.activeRoomCode || '';
  const [roomStreams, setRoomStreams] = useState<ResolvedTorrentStream[]>([]);
  const [roomStreamsLoading, setRoomStreamsLoading] = useState(false);
  const [roomStreamMenuOpen, setRoomStreamMenuOpen] = useState(false);
  const [selectedRoomHash, setSelectedRoomHash] = useState<string | null>(null);
  const streamMenuWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRoomStreams([]);
    setRoomStreamMenuOpen(false);
    setSelectedRoomHash(null);
  }, [item.id, detailSeason]);

  useEffect(() => {
    if (!roomStreamMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (streamMenuWrapRef.current && !streamMenuWrapRef.current.contains(e.target as Node)) {
        setRoomStreamMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [roomStreamMenuOpen]);

  const handleShareMovie = async () => {
    try {
      const shareType = isSeries ? 'tv' : 'movie';
      const shareUrl = `${window.location.origin}/?mode=detail&id=${encodeURIComponent(String(item.id))}&type=${shareType}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };
  const similarRowRef = useRef<HTMLDivElement | null>(null);
  const suppressSimilarClickRef = useRef(false);

  useEffect(() => {
    const el = similarRowRef.current;
    if (!el) return;

    let isDown = false;
    let hasMoved = false;
    let startX = 0;
    let startScrollLeft = 0;

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const dx = e.pageX - startX;
      if (!hasMoved && Math.abs(dx) > 5) {
        hasMoved = true;
        el.classList.add('is-dragging');
      }
      if (hasMoved) {
        e.preventDefault();
        el.scrollLeft = startScrollLeft - dx;
      }
    };

    const onMouseUp = () => {
      if (!isDown) return;
      isDown = false;
      el.classList.remove('is-dragging');
      if (hasMoved) {
        suppressSimilarClickRef.current = true;
        window.setTimeout(() => {
          suppressSimilarClickRef.current = false;
        }, 60);
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      isDown = true;
      hasMoved = false;
      startX = e.pageX;
      startScrollLeft = el.scrollLeft;
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    };

    el.addEventListener('mousedown', onMouseDown);
    return () => {
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      el.classList.remove('is-dragging');
    };
  }, [loading, meta?.similar]);

  const scrollSimilarRow = (direction: 'left' | 'right') => {
    const el = similarRowRef.current;
    if (!el) return;
    const offset = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy({
      left: direction === 'right' ? offset : -offset,
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    setUserRatingState(getUserRating(item));
    setHoverRating(null);
  }, [item]);

  const activeStarValue = hoverRating ?? userRating ?? 0;

  const computeStarRating = (e: React.MouseEvent<HTMLButtonElement>, starIndex: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const isLeftHalf = e.clientX - rect.left < rect.width / 2;
    return isLeftHalf ? starIndex * 2 - 1 : starIndex * 2;
  };

  const potatoMode =
    typeof document !== 'undefined' &&
    document.documentElement.dataset.vdpPotato === 'true';
  const menuLayout =
    typeof document !== 'undefined' &&
    document.documentElement.dataset.vdpMenuLayout === 'floating'
      ? 'floating'
      : 'attached';

  const topHeaderNode = (
    <TopHeader
      menuLayout={menuLayout}
      potatoMode={potatoMode}
      searchQuery=""
      onSearchChange={(q) => onSearchFromDetail?.(q)}
      onOpenFilterSearch={() => onOpenFilterSearch?.()}
      onGoHome={() => (onGoHome ? onGoHome() : onBack())}
      onOpenAuthPage={(mode) => onOpenAuthPage?.(mode)}
      user={user}
      onSignOut={onSignOut}
    />
  );

  // Show loading screen while metadata / initial episodes are being fetched
  if (loading) {
    return (
      <main className="vdp-detail">
        {topHeaderNode}
        <header className="vdp-detail-header">
          <button
            type="button"
            className="vdp-detail-back-btn vdp-detail-close-btn"
            onClick={onBack}
            aria-label={tr('Назад в каталог', 'Back to catalog')}
            title={tr('Назад в каталог', 'Back to catalog')}
          >
            <IconArrowLeft size={17} stroke={1.85} />
          </button>
        </header>
        <div className="vdp-catalog-state" style={{ marginTop: 120 }}>
          <div className="vdp-spinner" style={{ margin: '0 auto 16px' }} />
          {tr('Загрузка информации...', 'Loading details...')}
        </div>
      </main>
    );
  }

  if (notFound || meta?.notFound) {
    return (
      <main className="vdp-detail">
        {topHeaderNode}
        <header className="vdp-detail-header">
          <button
            type="button"
            className="vdp-detail-back-btn vdp-detail-close-btn"
            onClick={onBack}
            aria-label={tr('Назад в каталог', 'Back to catalog')}
            title={tr('Назад в каталог', 'Back to catalog')}
          >
            <IconArrowLeft size={17} stroke={1.85} />
          </button>
        </header>
        <div className="vdp-catalog-state" style={{ marginTop: 120, maxWidth: 460, marginInline: 'auto', padding: '0 20px' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: '#fff', marginBottom: 8 }}>
            {tr('Контент не найден', 'Content not found')}
          </h1>
          <p style={{ marginBottom: 20, opacity: 0.8 }}>
            {tr(
              'Запрошенный фильм или сериал не найден или ссылка содержит некорректный идентификатор.',
              'The requested movie or series was not found or the link contains an invalid ID.'
            )}
          </p>
          <button
            type="button"
            className="vdp-btn-primary"
            onClick={onGoHome || onBack}
            style={{ margin: '0 auto' }}
          >
            <IconArrowLeft size={16} stroke={2} />
            <span>{tr('Вернуться в каталог', 'Back to catalog')}</span>
          </button>
        </div>
      </main>
    );
  }

  // Determine what season/episode to play when clicking the main watch button
  const isSeries = Boolean(meta?.isSeries);
  let playSeason = 1;
  let playEpisode = 1;
  let playStartSec = 0;

  const firstReleasedEp =
    episodes.find((ep) => episodeAvailabilityMap.get(ep.episodeNumber)?.released !== false)
      ?.episodeNumber ?? 1;

  if (savedProgress) {
    if (isSeries) {
      playSeason = savedProgress.season;
      playEpisode = savedProgress.episode;
      playStartSec = savedProgress.currentTime;
      if (playSeason === detailSeason) {
        const avail = episodeAvailabilityMap.get(playEpisode);
        if (avail && !avail.released) {
          const lastReleased =
            [...episodes]
              .reverse()
              .find((ep) => episodeAvailabilityMap.get(ep.episodeNumber)?.released !== false)
              ?.episodeNumber ?? firstReleasedEp;
          playEpisode = lastReleased;
          playStartSec = 0;
        }
      }
    } else {
      playStartSec = savedProgress.currentTime;
    }
  } else if (isSeries) {
    playSeason = detailSeason;
    playEpisode = firstReleasedEp;
    playStartSec = 0;
  }

  return (
    <main className="vdp-detail" ref={detailRef}>
      {topHeaderNode}
      <header className="vdp-detail-header">
        <button
          type="button"
          className="vdp-detail-back-btn vdp-detail-close-btn"
          onClick={onBack}
          aria-label={tr('Назад в каталог', 'Back to catalog')}
          title={tr('Назад в каталог', 'Back to catalog')}
        >
          <IconArrowLeft size={17} stroke={1.85} />
        </button>
      </header>

      {/* Hero Banner Section */}
      <div className="vdp-detail-hero">
        {backdropUrl && (
          <div className="vdp-detail-backdrop-wrap">
            <img
              src={backdropUrl}
              alt=""
              className="vdp-detail-backdrop"
              decoding="async"
              onLoad={handleImageLoad}
              onError={(e) => handleImageError(e, 780)}
            />
            <div className="vdp-detail-backdrop-gradient" />
          </div>
        )}

        <div className="vdp-detail-hero-content">
          <div className="vdp-detail-poster-wrap">
            {posterUrl ? (
              <img
                src={posterUrl}
                alt={displayTitle}
                className="vdp-detail-poster"
                decoding="async"
                onLoad={handleImageLoad}
                onError={(e) => handleImageError(e, 342)}
              />
            ) : (
              <div className="vdp-card-no-poster">
                <IconMovie size={36} stroke={1.5} />
              </div>
            )}
          </div>

          <div className="vdp-detail-info">
            <h1 className="vdp-detail-title">{displayTitle}</h1>

            <div className="vdp-detail-meta-row">
              {originalTitle && originalTitle !== displayTitle && (
                <span className="vdp-detail-orig-title">{originalTitle}</span>
              )}
              {year && (
                <button
                  type="button"
                  className="vdp-detail-meta-pill vdp-detail-meta-pill-btn"
                  onClick={() => onSelectYearTag?.(year)}
                  title={tr(`Искать фильмы за ${year} год`, `Search titles from ${year}`)}
                >
                  {year}
                </button>
              )}
              {meta?.runtimeMinutes && (
                <span className="vdp-detail-meta-pill">
                  {tr(`${meta.runtimeMinutes} мин.`, `${meta.runtimeMinutes} min`)}
                </span>
              )}
              {meta?.isSeries && (
                <span className="vdp-detail-meta-pill">
                  {tr(`${meta.seasons.length} сез.`, `${meta.seasons.length} seas.`)}
                </span>
              )}
              {!titleAvailability.released && (
                <span
                  className="vdp-detail-meta-pill vdp-detail-upcoming-pill"
                  title={titleAvailability.detailText}
                >
                  <IconClock size={13} stroke={2} />
                  <span>{titleAvailability.badgeText}</span>
                </span>
              )}
            </div>

            {/* Ratings */}
            <div className="vdp-detail-ratings">
              {ratingTmdb ? (
                <span className="vdp-rating-badge tmdb">
                  <IconStar
                    size={13}
                    style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }}
                  />
                  {Number(ratingTmdb).toFixed(1)}
                </span>
              ) : null}
              {meta?.ratingImdb ? (
                <span className="vdp-rating-badge imdb">IMDb {meta.ratingImdb.toFixed(1)}</span>
              ) : null}
              {meta?.ratingKp ? (
                <span className="vdp-rating-badge kp">
                  {tr('КП', 'KP')} {meta.ratingKp.toFixed(1)}
                </span>
              ) : null}

              <div
                className="vdp-user-stars"
                onMouseLeave={() => setHoverRating(null)}
                aria-label={tr('Ваша оценка', 'Your rating')}
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const fillPercent =
                    activeStarValue >= star * 2
                      ? 100
                      : activeStarValue >= star * 2 - 1
                      ? 50
                      : 0;
                  return (
                    <button
                      key={star}
                      type="button"
                      className="vdp-user-star-btn"
                      onMouseMove={(e) => setHoverRating(computeStarRating(e, star))}
                      onClick={(e) => {
                        if (!user) {
                          onOpenAuthPage?.('login');
                          return;
                        }
                        const clicked = computeStarRating(e, star);
                        const next = userRating === clicked ? null : clicked;
                        setUserRatingState(next);
                        setUserRating(item, next);
                      }}
                      title={
                        hoverRating
                          ? tr(`Оценить на ${hoverRating} из 10`, `Rate ${hoverRating} out of 10`)
                          : userRating
                          ? tr(`Ваша оценка: ${userRating} из 10`, `Your rating: ${userRating}/10`)
                          : tr('Поставить оценку', 'Rate this title')
                      }
                      aria-label={tr(`Оценить на ${star * 2} из 10`, `Rate ${star * 2} out of 10`)}
                    >
                      <span className="vdp-user-star-empty">
                        <IconStar size={18} stroke={1.75} />
                      </span>
                      <span
                        className="vdp-user-star-fill"
                        style={{ width: `${fillPercent}%` }}
                      >
                        <IconStarFilled size={18} />
                      </span>
                    </button>
                  );
                })}
                {(hoverRating !== null || userRating !== null) && (
                  <span className="vdp-user-stars-value">
                    {hoverRating ?? userRating}/10
                  </span>
                )}
                {userRating !== null && (
                  <button
                    type="button"
                    className="vdp-user-stars-clear"
                    onClick={() => {
                      setUserRatingState(null);
                      setHoverRating(null);
                      setUserRating(item, null);
                    }}
                    title={tr('Убрать оценку', 'Clear rating')}
                    aria-label={tr('Убрать оценку', 'Clear rating')}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            {/* Genres */}
            {meta?.genres && meta.genres.length > 0 && (
              <div className="vdp-detail-genres">
                {meta.genres.map((g) => (
                  <button
                    key={g}
                    type="button"
                    className="vdp-genre-tag vdp-genre-tag-btn"
                    onClick={() => onSelectGenreTag?.(g)}
                    title={tr(`Искать по тегу: ${g}`, `Search by genre: ${g}`)}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}

            {/* Unreleased Title Banner (Play button stays clickable) */}
            {!titleAvailability.released && (
              <div className="vdp-ongoing-banner vdp-detail-upcoming-banner" role="status">
                <IconClock size={16} stroke={2} />
                <span>{titleAvailability.detailText}</span>
              </div>
            )}

            {/* Action Buttons Row */}
            <div className="vdp-detail-actions">
              {canRoomControl && togetherRoom ? (
                <>
                  <button
                    type="button"
                    className="vdp-btn-primary"
                    disabled={Boolean(togetherRoom.resolvingItemKey)}
                    onClick={() =>
                      void togetherRoom.launchCatalogItemInRoom(item, {
                        season: isSeries ? playSeason : 1,
                        episode: isSeries ? playEpisode : 1,
                        mode: 'play',
                        preferredStreamHash: selectedRoomHash,
                      })
                    }
                  >
                    <IconPlayerPlayFilled size={18} />
                    <span>
                      {togetherRoom.resolvingItemKey ===
                      getRoomResolvingKey(
                        item,
                        isSeries ? playSeason : 1,
                        isSeries ? playEpisode : 1
                      )
                        ? tr('Подбор раздачи...', 'Picking stream...')
                        : isSeries
                          ? tr(
                              `В комнату: S${playSeason}:E${playEpisode}`,
                              `Watch in room: S${playSeason}:E${playEpisode}`
                            )
                          : tr(
                              `Смотреть в комнате «${roomDisplayName}»`,
                              `Watch in «${roomDisplayName}»`
                            )}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="vdp-btn-secondary"
                    disabled={Boolean(togetherRoom.resolvingItemKey)}
                    onClick={() =>
                      void togetherRoom.launchCatalogItemInRoom(item, {
                        season: isSeries ? playSeason : 1,
                        episode: isSeries ? playEpisode : 1,
                        mode: 'queue',
                        preferredStreamHash: selectedRoomHash,
                      })
                    }
                  >
                    <IconPlus size={16} stroke={2} />
                    <span>{tr('В очередь комнаты', 'Add to room queue')}</span>
                  </button>

                  <div className="vdp-detail-room-stream-wrap" ref={streamMenuWrapRef}>
                    <button
                      type="button"
                      className={`vdp-btn-secondary${selectedRoomHash ? ' active' : ''}`}
                      onClick={() => {
                        const nextOpen = !roomStreamMenuOpen;
                        setRoomStreamMenuOpen(nextOpen);
                        if (nextOpen && roomStreams.length === 0 && !roomStreamsLoading) {
                          setRoomStreamsLoading(true);
                          void togetherRoom
                            .loadStreamsForItem(
                              item,
                              isSeries ? playSeason : 1,
                              isSeries ? playEpisode : 1
                            )
                            .then((res) => {
                              setRoomStreams(res.streams);
                            })
                            .catch(() => setRoomStreams([]))
                            .finally(() => setRoomStreamsLoading(false));
                        }
                      }}
                    >
                      <IconUsers size={15} stroke={2} />
                      <span>
                        {selectedRoomHash
                          ? tr('Раздача выбрана', 'Stream picked')
                          : tr('Раздача: Авто', 'Stream: Auto')}
                      </span>
                      <IconChevronDown size={14} />
                    </button>

                    {roomStreamMenuOpen && (
                      <div className="vdp-detail-room-stream-menu">
                        <button
                          type="button"
                          className={`vdp-detail-room-stream-opt${!selectedRoomHash ? ' active' : ''}`}
                          onClick={() => {
                            setSelectedRoomHash(null);
                            setRoomStreamMenuOpen(false);
                          }}
                        >
                          <span>{tr('⚡ Авто (лучшая кэш-раздача)', '⚡ Auto (best cached stream)')}</span>
                        </button>
                        {roomStreamsLoading ? (
                          <div style={{ padding: '8px 10px', fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>
                            {tr('Загрузка раздач...', 'Loading streams...')}
                          </div>
                        ) : roomStreams.length === 0 ? (
                          <div style={{ padding: '8px 10px', fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>
                            {tr('Управляемые раздачи не найдены', 'No controllable streams found')}
                          </div>
                        ) : (
                          roomStreams.slice(0, 12).map((s) => (
                            <button
                              key={s.infoHash}
                              type="button"
                              className={`vdp-detail-room-stream-opt${selectedRoomHash === s.infoHash ? ' active' : ''}`}
                              onClick={() => {
                                setSelectedRoomHash(s.infoHash);
                                setRoomStreamMenuOpen(false);
                              }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {s.isDebridCached ? '⚡ ' : ''}[{s.quality}] {s.title}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="vdp-btn-secondary"
                    onClick={() => onPlay(item, playSeason, playEpisode, playStartSec)}
                    title={tr('Смотреть локально вне комнаты', 'Watch solo outside room')}
                  >
                    <span>{tr('Смотреть одному', 'Watch solo')}</span>
                  </button>
                </>
              ) : savedProgress ? (
                <>
                  <button
                    type="button"
                    className="vdp-btn-primary"
                    onClick={() =>
                      onPlay(
                        item,
                        playSeason,
                        playEpisode,
                        playStartSec,
                        savedProgress.preferredLang,
                        savedProgress.preferredQuality,
                        savedProgress.preferredAudioIndex,
                        savedProgress.preferredVoiceover,
                        savedProgress.preferredStreamHash
                      )
                    }
                  >
                    <IconPlayerPlayFilled size={18} />
                    <span>
                      {isSeries
                        ? playStartSec > 0
                          ? tr(
                              `Продолжить: S${playSeason}:E${playEpisode} (${formatTime(playStartSec)})`,
                              `Continue: S${playSeason}:E${playEpisode} (${formatTime(playStartSec)})`
                            )
                          : tr(
                              `Смотреть: S${playSeason}:E${playEpisode}`,
                              `Watch: S${playSeason}:E${playEpisode}`
                            )
                        : tr(
                            `Продолжить с ${formatTime(playStartSec)}`,
                            `Resume at ${formatTime(playStartSec)}`
                          )}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="vdp-btn-secondary"
                    onClick={() => onPlay(item, detailSeason, 1, 0)}
                    title={tr('Смотреть с начала', 'Watch from start')}
                  >
                    <IconRotateClockwise size={16} stroke={2} />
                    <span>{tr('С начала', 'From start')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="vdp-btn-primary"
                  onClick={() => onPlay(item, detailSeason, 1, 0)}
                >
                  <IconPlayerPlayFilled size={18} />
                  <span>
                    {isSeries
                      ? tr(`Смотреть S${detailSeason}:E1`, `Watch S${detailSeason}:E1`)
                      : tr('Смотреть фильм', 'Watch movie')}
                  </span>
                </button>
              )}

              <button
                type="button"
                className={`vdp-btn-secondary ${itemIsFav ? 'active' : ''}`}
                onClick={(e) => onToggleFavorite(e, item)}
              >
                {itemIsFav ? (
                  <IconBookmarkFilled size={16} />
                ) : (
                  <IconBookmark size={16} stroke={2} />
                )}
                <span>
                  {itemIsFav ? tr('В избранном', 'In favorites') : tr('В избранное', 'Favorite')}
                </span>
              </button>

              <WatchStatusDropdown
                item={item}
                isAuthenticated={Boolean(user)}
                onRequireAuth={() => onOpenAuthPage?.('login')}
              />

              <button
                type="button"
                className={`vdp-btn-secondary${shareCopied ? ' active' : ''}`}
                onClick={() => void handleShareMovie()}
                title={
                  shareCopied
                    ? tr('Ссылка скопирована', 'Link copied')
                    : tr('Поделиться фильмом', 'Share')
                }
                aria-label={tr('Поделиться', 'Share')}
              >
                {shareCopied ? (
                  <IconCheck size={16} stroke={2.2} />
                ) : (
                  <IconShare size={16} stroke={1.85} />
                )}
                <span>
                  {shareCopied ? tr('Скопировано', 'Copied') : tr('Поделиться', 'Share')}
                </span>
              </button>
            </div>

            {/* Overview */}
            {meta?.overview && <p className="vdp-detail-overview">{meta.overview}</p>}
          </div>
        </div>
      </div>

      {/* Seasons & Episodes Section (for series) */}
      {isSeries && meta && meta.seasons.length > 0 && (
        <section className="vdp-detail-episodes-section">
          <h2 className="vdp-detail-section-title">{tr('Сезоны и серии', 'Seasons & Episodes')}</h2>

          {/* Season Tabs */}
          <div className="vdp-season-tabs-bar">
            <div className="vdp-season-tabs" ref={seasonTabsRef}>
              {meta.seasons.map((s) => (
                <button
                  key={s.seasonNumber}
                  type="button"
                  className={`vdp-season-tab ${detailSeason === s.seasonNumber ? 'active' : ''}`}
                  onClick={() => onSelectSeason(s.seasonNumber)}
                >
                  {s.name || tr(`Сезон ${s.seasonNumber}`, `Season ${s.seasonNumber}`)}
                  <span className="vdp-season-count">
                    {tr(`${s.episodeCount} сер.`, `${s.episodeCount} ep`)}
                  </span>
                </button>
              ))}
            </div>
            {testDesign && meta.seasons.length >= 3 && (
              <div className="vdp-td-season-arrows">
                <button
                  type="button"
                  className="vdp-row-arrow-btn"
                  onClick={() => scrollSeasonTabs('left')}
                  aria-label={tr('Предыдущие сезоны', 'Previous seasons')}
                >
                  <IconChevronLeft size={15} stroke={2} />
                </button>
                <button
                  type="button"
                  className="vdp-row-arrow-btn"
                  onClick={() => scrollSeasonTabs('right')}
                  aria-label={tr('Следующие сезоны', 'Next seasons')}
                >
                  <IconChevronRight size={15} stroke={2} />
                </button>
              </div>
            )}
          </div>

          {/* Ongoing Season Status Banner */}
          {ongoingSummary.hasUnreleased && (
            <div className="vdp-ongoing-banner" role="status">
              <IconClock size={16} stroke={2} />
              <span>
                {tr(
                  `Онгоинг: вышло ${ongoingSummary.releasedCount} из ${ongoingSummary.totalCount} сер.`,
                  `Ongoing: ${ongoingSummary.releasedCount} of ${ongoingSummary.totalCount} eps released`
                )}
                {ongoingSummary.nextUnreleased && (
                  <>
                    {' • '}
                    {tr(
                      `Серия ${ongoingSummary.nextUnreleased.episodeNumber}: ${ongoingSummary.nextUnreleased.detailText}`,
                      `Ep ${ongoingSummary.nextUnreleased.episodeNumber}: ${ongoingSummary.nextUnreleased.detailText}`
                    )}
                  </>
                )}
              </span>
            </div>
          )}

          {upcomingNotice && (
            <div className="vdp-upcoming-toast" role="alert">
              <IconClock size={15} stroke={2} />
              <span>{upcomingNotice}</span>
            </div>
          )}

          {/* Episodes Grid */}
          <div className="vdp-episodes-grid">
            {episodes.map((ep) => {
              const epKey = `${detailSeason}:${ep.episodeNumber}`;
              const epProg = savedProgress?.episodesProgress?.[epKey];
              const epPercent =
                epProg && epProg.duration > 0
                  ? Math.min(100, (epProg.currentTime / epProg.duration) * 100)
                  : 0;
              const stillUrl = buildOptimizedImgUrl(ep.stillPath, 300);
              const avail = episodeAvailabilityMap.get(ep.episodeNumber) ?? {
                released: true,
                airDate: null,
                daysUntil: 0,
                badgeText: '',
                detailText: '',
              };

              const activateEpisode = () => {
                if (!avail.released) {
                  showUpcomingNotice(ep.episodeNumber, avail.detailText);
                  return;
                }
                if (canRoomControl && togetherRoom) {
                  void togetherRoom.launchCatalogItemInRoom(item, {
                    season: detailSeason,
                    episode: ep.episodeNumber,
                    mode: 'play',
                    preferredStreamHash: selectedRoomHash,
                  });
                  return;
                }
                onPlay(
                  item,
                  detailSeason,
                  ep.episodeNumber,
                  epProg && epPercent < 94 ? epProg.currentTime : 0,
                  savedProgress?.preferredLang,
                  savedProgress?.preferredQuality,
                  savedProgress?.preferredAudioIndex,
                  savedProgress?.preferredVoiceover,
                  savedProgress?.preferredStreamHash
                );
              };

              return (
                <div
                  key={ep.episodeNumber}
                  className={`vdp-episode-card${!avail.released ? ' is-upcoming' : ''}`}
                  onClick={activateEpisode}
                  role="button"
                  tabIndex={0}
                  aria-disabled={!avail.released}
                  title={!avail.released ? avail.detailText : undefined}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      activateEpisode();
                    }
                  }}
                >
                  <div className="vdp-episode-thumb-wrap">
                    {stillUrl ? (
                      <img
                        ref={syncImageLoadedState}
                        src={stillUrl}
                        alt={ep.name}
                        className="vdp-episode-thumb"
                        loading="lazy"
                        decoding="async"
                        onLoad={handleImageLoad}
                        onError={(e) => handleImageError(e, 300)}
                      />
                    ) : (
                      <div className="vdp-episode-no-thumb">
                        {!avail.released ? (
                          <IconClock size={22} stroke={1.6} />
                        ) : (
                          <IconMovie size={22} stroke={1.5} />
                        )}
                      </div>
                    )}
                    <span className="vdp-episode-badge">E{ep.episodeNumber}</span>
                    {avail.released && epPercent >= 90 && (
                      <span
                        className="vdp-episode-watched-badge"
                        title={tr('Просмотрено', 'Watched')}
                        aria-label={tr('Просмотрено', 'Watched')}
                      >
                        <IconCheck size={12} stroke={2.6} />
                      </span>
                    )}
                    {!avail.released ? (
                      <span className="vdp-episode-upcoming-badge">
                        <IconClock size={11} stroke={2} />
                        <span>{avail.badgeText}</span>
                      </span>
                    ) : (
                      ep.runtime && (
                        <span className="vdp-episode-runtime">
                          {tr(`${ep.runtime} мин`, `${ep.runtime} min`)}
                        </span>
                      )
                    )}
                    <div className="vdp-episode-play-icon">
                      {!avail.released ? (
                        <IconClock size={18} stroke={1.9} />
                      ) : (
                        <IconPlayerPlayFilled size={18} />
                      )}
                    </div>
                    {canRoomControl && togetherRoom && avail.released && (
                      <button
                        type="button"
                        className="vdp-episode-queue-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          void togetherRoom.launchCatalogItemInRoom(item, {
                            season: detailSeason,
                            episode: ep.episodeNumber,
                            mode: 'queue',
                            preferredStreamHash: selectedRoomHash,
                          });
                        }}
                        title={tr('Добавить серию в очередь комнаты', 'Add episode to room queue')}
                      >
                        + {tr('В очередь', 'Queue')}
                      </button>
                    )}
                    {avail.released && epPercent > 0 && (
                      <div className="vdp-card-progress">
                        <div
                          className="vdp-card-progress-bar"
                          style={{ width: `${epPercent}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="vdp-episode-info">
                    <div className="vdp-episode-title">
                      {ep.episodeNumber}. {ep.name}
                    </div>
                    {avail.released && ep.airDate && (
                      <div className="vdp-episode-airdate">
                        {(() => {
                          const d = new Date(ep.airDate);
                          return Number.isNaN(d.getTime())
                            ? ep.airDate
                            : d.toLocaleDateString(getDateLocale(lang), {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              });
                        })()}
                      </div>
                    )}
                    {!avail.released ? (
                      <div className="vdp-episode-desc is-upcoming">{avail.detailText}</div>
                    ) : (
                      ep.overview && <div className="vdp-episode-desc">{ep.overview}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Similar Titles Section */}
      {meta?.similar && meta.similar.length > 0 && (
        <section className="vdp-detail-similar-section">
          <div className="vdp-row-header">
            <h2 className="vdp-detail-section-title" style={{ marginBottom: 0 }}>
              {tr('Похожее', 'Similar')}
            </h2>
            <div className="vdp-row-arrows">
              <button
                type="button"
                className="vdp-row-arrow-btn"
                onClick={() => scrollSimilarRow('left')}
                aria-label={tr('Листать влево', 'Scroll left')}
              >
                <IconChevronLeft size={16} stroke={2} />
              </button>
              <button
                type="button"
                className="vdp-row-arrow-btn"
                onClick={() => scrollSimilarRow('right')}
                aria-label={tr('Листать вправо', 'Scroll right')}
              >
                <IconChevronRight size={16} stroke={2} />
              </button>
            </div>
          </div>
          <div
            className="vdp-detail-similar-row"
            ref={similarRowRef}
            onClickCapture={(e) => {
              if (suppressSimilarClickRef.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onDragStart={(e) => e.preventDefault()}
          >
            {meta.similar.map((sim) => {
              const simTitle = sim.title || sim.name || tr('Без названия', 'Untitled');
              const simYear = (sim.release_date || sim.first_air_date || '').slice(0, 4);
              const simAvailability = getTitleReleaseAvailability(
                {
                  releaseDate: sim.release_date || sim.first_air_date || null,
                  isSeries: Boolean(sim.media_type === 'tv' || (!sim.title && sim.name)),
                },
                lang
              );

              return (
                <div
                  key={`${sim.id}-${simTitle}`}
                  className="vdp-card"
                  onClick={() => onOpenSimilar(sim)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenSimilar(sim);
                    }
                  }}
                  title={simTitle}
                >
                  <div className="vdp-card-poster-wrap">
                    {sim.poster_path ? (
                      <img
                        ref={syncImageLoadedState}
                        src={buildOptimizedImgUrl(sim.poster_path, 342) || undefined}
                        alt={simTitle}
                        className="vdp-card-poster"
                        loading="lazy"
                        decoding="async"
                        onLoad={handleImageLoad}
                        onError={(e) => handleImageError(e, 342)}
                      />
                    ) : (
                      <div className="vdp-card-no-poster">
                        <IconMovie size={28} stroke={1.5} />
                      </div>
                    )}
                    {!simAvailability.released && (
                      <span
                        className="vdp-card-upcoming-badge"
                        title={simAvailability.detailText}
                      >
                        <IconClock size={11} stroke={2.2} />
                        <span>{simAvailability.badgeText}</span>
                      </span>
                    )}
                  </div>
                  <div className="vdp-card-info">
                    <div className="vdp-card-title">{simTitle}</div>
                    {simYear && <div className="vdp-card-meta">{simYear}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Universe / Franchise Chronological List */}
      {meta?.universeItems && meta.universeItems.length > 0 && (
        <section className="vdp-detail-universe-section">
          <h2 className="vdp-detail-section-title vdp-universe-heading">
            {tr('Другие произведения вселенной', 'More in this franchise')}
            <span className="vdp-universe-count"> · {meta.universeItems.length}</span>
          </h2>
          <div className="vdp-universe-list">
            {meta.universeItems.map((uItem) => {
              const uTitle = uItem.title || uItem.name || tr('Без названия', 'Untitled');
              const uYear = (uItem.release_date || uItem.first_air_date || '').slice(0, 4);
              const uRatingNum =
                typeof uItem.vote_average === 'number' && uItem.vote_average > 0
                  ? uItem.vote_average
                  : null;
              const uRating = uRatingNum !== null ? uRatingNum.toFixed(1) : null;
              const ratingTier =
                uRatingNum === null
                  ? ''
                  : uRatingNum >= 8.3
                    ? 'high'
                    : uRatingNum >= 7.0
                      ? 'mid'
                      : 'low';
              const currentMediaType = meta.isSeries ? 'tv' : 'movie';
              const uMediaType =
                uItem.media_type === 'tv' || uItem.first_air_date ? 'tv' : 'movie';
              const uTypeLabel = uMediaType === 'tv' ? tr('Сериал', 'Series') : tr('Фильм', 'Movie');
              const uSubline = uYear ? `${uTypeLabel} · ${uYear}` : uTypeLabel;
              const isCurrent = uItem.id === item.id && uMediaType === currentMediaType;
              const uAvailability = getTitleReleaseAvailability(
                {
                  releaseDate: uItem.release_date || uItem.first_air_date || null,
                  isSeries: uMediaType === 'tv',
                },
                lang
              );

              return (
                <button
                  key={`universe-${uMediaType}-${uItem.id}`}
                  type="button"
                  className={`vdp-universe-row${isCurrent ? ' active' : ''}`}
                  onClick={() => {
                    if (!isCurrent) onOpenSimilar(uItem);
                  }}
                  aria-current={isCurrent ? 'true' : undefined}
                >
                  <div className="vdp-universe-left">
                    <div className="vdp-universe-poster-wrap">
                      {uItem.poster_path ? (
                        <img
                          src={buildOptimizedImgUrl(uItem.poster_path, 154) || undefined}
                          alt={uTitle}
                          className="vdp-universe-poster"
                          loading="lazy"
                          decoding="async"
                          onLoad={handleImageLoad}
                          onError={(e) => handleImageError(e, 154)}
                        />
                      ) : (
                        <div className="vdp-universe-poster-fallback">
                          <IconMovie size={18} stroke={1.6} />
                        </div>
                      )}
                    </div>
                    <div className="vdp-universe-text">
                      <div className="vdp-universe-title">{uTitle}</div>
                      <div className="vdp-universe-subline">
                        {uSubline}
                        {isCurrent && (
                          <span className="vdp-universe-current-dot">
                            {' '}
                            · {tr('Сейчас открыто', 'Currently viewing')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="vdp-universe-right">
                    {!uAvailability.released && (
                      <span
                        className="vdp-universe-upcoming-badge"
                        title={uAvailability.detailText}
                      >
                        <IconClock size={12} stroke={2} />
                        <span>{uAvailability.badgeText}</span>
                      </span>
                    )}
                    {uRating && (
                      <span className={`vdp-universe-rating ${ratingTier}`}>{uRating}</span>
                    )}
                    {!isCurrent && (
                      <IconChevronRight
                        size={18}
                        stroke={1.85}
                        className="vdp-universe-chevron"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {showScrollTop && (
        <button
          type="button"
          className="vdp-scroll-top-btn"
          onClick={() => {
            detailRef.current?.scrollTo({
              top: 0,
              behavior: potatoMode ? 'auto' : 'smooth',
            });
          }}
          aria-label={tr('Вернуться наверх', 'Back to top')}
          title={tr('Вернуться наверх', 'Back to top')}
        >
          <IconArrowUp size={18} stroke={2} />
          <span>{tr('Наверх', 'Top')}</span>
        </button>
      )}

      <div className="vdp-detail-footer-wrap">
        <SiteFooter
          onOpenLegal={() => onOpenLegal?.()}
          onOpenBugReport={() => onOpenBugReport?.()}
          currentVersion={currentVersion}
          onNavigateVersion={onNavigateVersion}
          jutsuNav={jutsuNav}
        />
      </div>
    </main>
  );
};


const WATCH_STATUS_OPTIONS = [
  { key: 'watching', label: 'Смотрю', labelEn: 'Watching', labelPl: 'Oglądam', labelUk: 'Дивлюся', icon: <IconEye size={16} stroke={1.85} /> },
  { key: 'planned', label: 'Хочу посмотреть', labelEn: 'Plan to watch', labelPl: 'Planowane', labelUk: 'Хочу подивитися', icon: <IconClock size={16} stroke={1.85} /> },
  { key: 'completed', label: 'Просмотрено', labelEn: 'Completed', labelPl: 'Obejrzane', labelUk: 'Переглянуто', icon: <IconCheck size={16} stroke={2} /> },
  { key: 'dropped', label: 'Брошено', labelEn: 'Dropped', labelPl: 'Porzucone', labelUk: 'Кинуто', icon: <IconBan size={16} stroke={1.85} /> },
] as const;

type WatchStatusLabel = (typeof WATCH_STATUS_OPTIONS)[number]['label'];

function readItemWatchStatus(item: CubCatalogItem): WatchStatusLabel | null {
  if (!item?.id) return null;
  const key = getMediaKey(item);
  const categories = getFavoriteCategories();
  for (const opt of WATCH_STATUS_OPTIONS) {
    const cat = categories.find(
      (c) => c.name.trim().toLowerCase() === opt.label.toLowerCase()
    );
    if (cat && cat.items.some((i) => getMediaKey(i) === key)) {
      return opt.label;
    }
  }
  return null;
}

const WatchStatusDropdown: React.FC<{
  item: CubCatalogItem;
  isAuthenticated?: boolean;
  onRequireAuth?: () => void;
}> = ({ item, isAuthenticated = true, onRequireAuth }) => {
  const { tr, pick } = useI18n();
  const [open, setOpen] = useState(false);
  const [activeStatus, setActiveStatus] = useState<WatchStatusLabel | null>(() =>
    isAuthenticated ? readItemWatchStatus(item) : null
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveStatus(isAuthenticated ? readItemWatchStatus(item) : null);
    setOpen(false);
    if (!isAuthenticated) return;
    return subscribeStorageChange((domain) => {
      if (domain === 'favorites') {
        setActiveStatus(readItemWatchStatus(item));
      }
    });
  }, [item, isAuthenticated]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleSelect = (label: WatchStatusLabel) => {
    const categories = getFavoriteCategories();
    const isSame = activeStatus === label;

    for (const opt of WATCH_STATUS_OPTIONS) {
      const cat = categories.find(
        (c) => c.name.trim().toLowerCase() === opt.label.toLowerCase()
      );
      if (cat && (opt.label !== label || isSame)) {
        removeItemFromFavoriteCategory(item, cat.id);
      }
    }

    if (isSame) {
      setActiveStatus(null);
      setOpen(false);
      return;
    }

    const targetCat = getFavoriteCategories().find(
      (c) => c.name.trim().toLowerCase() === label.toLowerCase()
    );
    if (targetCat) {
      addItemToFavoriteCategory(item, targetCat.id);
    } else {
      createFavoriteCategory(label, item);
    }
    setActiveStatus(label);
    setOpen(false);
  };

  const activeStatusDisplay = activeStatus
    ? (() => {
        const found = WATCH_STATUS_OPTIONS.find((o) => o.label === activeStatus);
        return found ? pick(found.label, found.labelEn, found.labelPl, found.labelUk) : activeStatus;
      })()
    : tr('Отметить', 'Track');

  return (
    <div className="vdp-status-dropdown" ref={wrapRef}>
      <button
        type="button"
        className={`vdp-btn-secondary vdp-status-trigger${activeStatus ? ' active' : ''}${open ? ' open' : ''}`}
        onClick={() => {
          if (!isAuthenticated) {
            onRequireAuth?.();
            return;
          }
          setOpen((prev) => !prev);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span>{activeStatusDisplay}</span>
        <IconChevronDown size={15} stroke={2} className="vdp-status-chevron" />
      </button>

      {open && (
        <div
          className="vdp-status-popover"
          role="menu"
          aria-label={tr('Статус просмотра', 'Watch status')}
        >
          {WATCH_STATUS_OPTIONS.map((opt) => {
            const isSelected = activeStatus === opt.label;
            return (
              <button
                key={opt.key}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                className={`vdp-status-option${isSelected ? ' selected' : ''}`}
                onClick={() => handleSelect(opt.label)}
              >
                {opt.icon}
                <span>{pick(opt.label, opt.labelEn, opt.labelPl, opt.labelUk)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
