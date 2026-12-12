import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconBookmark,
  IconChartBar,
  IconCheck,
  IconCrown,
  IconEdit,
  IconEye,
  IconFlame,
  IconFolderStar,
  IconGripVertical,
  IconHeartHandshake,
  IconHistory,
  IconLayoutGridAdd,
  IconListDetails,
  IconMinus,
  IconMovie,
  IconNote,
  IconPhoto,
  IconPlayerPlayFilled,
  IconPlus,
  IconQuote,
  IconRotateClockwise,
  IconSearch,
  IconStarFilled,
  IconTags,
  IconTrophy,
  IconUpload,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import type { CubCatalogItem } from '../utils/torrentResolver';
import { buildTmdbQueryUrl } from '../utils/catalogApi';
import type { FriendsFeedEntry, FriendRecord } from '../utils/friendsSync';
import {
  DEFAULT_PROFILE_HOME_BLOCKS,
  ProfileBestWorkData,
  ProfileBlockType,
  ProfileHomeBlock,
  PublicHistorySummaryItem,
  PublicProfileGenreStat,
  PublicProfileStats,
  PublicRatingSummaryItem,
  PublicWatchingNowItem,
  saveProfileHomeBlocks,
} from '../utils/profileSync';
import {
  buildOptimizedImgUrl,
  formatTime,
  handleImageError,
  handleImageLoad,
} from '../utils/helpers';
import { localizeBuiltInCategoryName, useI18n } from '../utils/i18n';
import {
  resolveLocalizedItemPoster,
  resolveLocalizedItemTitle,
  useLocalizedTitlesPrefetch,
} from '../utils/localizedTitles';
import { FriendAvatar, FriendsFeedCard, getFeedItemDisplayTitle } from './FriendsFeedCard';

const TMDB_GENRE_NAMES: Record<number, { ru: string; en: string }> = {
  28: { ru: 'Боевик', en: 'Action' },
  12: { ru: 'Приключения', en: 'Adventure' },
  16: { ru: 'Мультфильм', en: 'Animation' },
  35: { ru: 'Комедия', en: 'Comedy' },
  80: { ru: 'Криминал', en: 'Crime' },
  99: { ru: 'Документальный', en: 'Documentary' },
  18: { ru: 'Драма', en: 'Drama' },
  10751: { ru: 'Семейный', en: 'Family' },
  14: { ru: 'Фэнтези', en: 'Fantasy' },
  36: { ru: 'История', en: 'History' },
  27: { ru: 'Ужасы', en: 'Horror' },
  10402: { ru: 'Музыка', en: 'Music' },
  9648: { ru: 'Детектив', en: 'Mystery' },
  10749: { ru: 'Мелодрама', en: 'Romance' },
  878: { ru: 'Фантастика', en: 'Sci-Fi' },
  10770: { ru: 'ТВ-фильм', en: 'TV Movie' },
  53: { ru: 'Триллер', en: 'Thriller' },
  10752: { ru: 'Военный', en: 'War' },
  37: { ru: 'Вестерн', en: 'Western' },
  10759: { ru: 'Боевик и Приключения', en: 'Action & Adventure' },
  10762: { ru: 'Детский', en: 'Kids' },
  10763: { ru: 'Новости', en: 'News' },
  10764: { ru: 'Реалити', en: 'Reality' },
  10765: { ru: 'НФ и Фэнтези', en: 'Sci-Fi & Fantasy' },
  10766: { ru: 'Мыльная опера', en: 'Soap' },
  10767: { ru: 'Ток-шоу', en: 'Talk' },
  10768: { ru: 'Война и Политика', en: 'War & Politics' },
};

interface BlockCatalogMeta {
  type: ProfileBlockType;
  labelRu: string;
  labelEn: string;
  descRu: string;
  descEn: string;
  defaultSpan: 'half' | 'full';
  allowMultiple?: boolean;
  icon: React.FC<{ size?: number; stroke?: number }>;
}

const BLOCK_CATALOG: BlockCatalogMeta[] = [
  {
    type: 'weekly_activity',
    labelRu: 'Активность за неделю',
    labelEn: 'Weekly activity',
    descRu: 'График просмотров по дням недели и время',
    descEn: 'Daily watch chart and weekly time',
    defaultSpan: 'half',
    icon: IconChartBar,
  },
  {
    type: 'lists',
    labelRu: 'Списки',
    labelEn: 'Lists',
    descRu: 'Смотрю, в планах, просмотрено и брошено',
    descEn: 'Watching, planned, completed, dropped',
    defaultSpan: 'half',
    icon: IconListDetails,
  },
  {
    type: 'favorites',
    labelRu: 'Любимое',
    labelEn: 'Favorites',
    descRu: 'Постеры тайтлов с оценкой 10/10',
    descEn: 'Posters of titles rated 10/10',
    defaultSpan: 'half',
    icon: IconStarFilled,
  },
  {
    type: 'rating_distribution',
    labelRu: 'Распределение оценок',
    labelEn: 'Rating distribution',
    descRu: 'Гистограмма ваших оценок от 1 до 10',
    descEn: 'Histogram of your 1–10 ratings',
    defaultSpan: 'half',
    icon: IconChartBar,
  },
  {
    type: 'achievements',
    labelRu: 'Достижения',
    labelEn: 'Achievements',
    descRu: 'Открытые значки и прогресс наград',
    descEn: 'Unlocked badges and progress',
    defaultSpan: 'half',
    icon: IconTrophy,
  },
  {
    type: 'streak',
    labelRu: 'Серия дней',
    labelEn: 'Watch streak',
    descRu: 'Текущая серия дней и цель следующего ранга',
    descEn: 'Current streak and next milestone',
    defaultSpan: 'half',
    icon: IconFlame,
  },
  {
    type: 'history',
    labelRu: 'История',
    labelEn: 'History',
    descRu: 'Последние просмотренные фильмы и серии',
    descEn: 'Recently watched movies and episodes',
    defaultSpan: 'half',
    icon: IconHistory,
  },
  {
    type: 'friends_watching',
    labelRu: 'Что смотрят друзья',
    labelEn: 'Friends are watching',
    descRu: 'Лента просмотров друзей за неделю',
    descEn: 'What your friends watched this week',
    defaultSpan: 'full',
    icon: IconEye,
  },
  {
    type: 'friends_list',
    labelRu: 'Список друзей',
    labelEn: 'Friends list',
    descRu: 'Аватары друзей и их онлайн-статус',
    descEn: 'Friend avatars and online status',
    defaultSpan: 'half',
    icon: IconUsers,
  },
  {
    type: 'quote',
    labelRu: 'Цитата',
    labelEn: 'Quote',
    descRu: 'Любимая фраза из фильма или личный девиз',
    descEn: 'Favorite movie quote or personal motto',
    defaultSpan: 'half',
    allowMultiple: true,
    icon: IconQuote,
  },
  {
    type: 'best_work',
    labelRu: 'Лучшее произведение',
    labelEn: 'Favorite title #1',
    descRu: 'Главный фильм или сериал с вашим комментарием',
    descEn: 'Your #1 spotlight movie or series with a note',
    defaultSpan: 'half',
    icon: IconCrown,
  },
  {
    type: 'watching_now',
    labelRu: 'Сейчас смотрю',
    labelEn: 'Watching now',
    descRu: 'Тайтлы из статуса «Смотрю»',
    descEn: 'Titles currently in Watching status',
    defaultSpan: 'half',
    icon: IconMovie,
  },
  {
    type: 'watching_latest',
    labelRu: 'Сейчас смотрю (последнее)',
    labelEn: 'Watching now (latest)',
    descRu: 'Баннер последнего произведения, которое вы смотрите',
    descEn: 'Hero banner of the latest title you are watching',
    defaultSpan: 'full',
    icon: IconPlayerPlayFilled,
  },
  {
    type: 'want_to_watch',
    labelRu: 'Хочу посмотреть',
    labelEn: 'Want to watch',
    descRu: 'Тайтлы из списка «В планах»',
    descEn: 'Titles from your Planned watchlist',
    defaultSpan: 'half',
    icon: IconBookmark,
  },
  {
    type: 'custom_lists',
    labelRu: 'Кастомные списки',
    labelEn: 'Custom lists',
    descRu: 'Ваши собственные подборки и коллекции',
    descEn: 'Your custom collections & lists',
    defaultSpan: 'half',
    icon: IconFolderStar,
  },
  {
    type: 'photo',
    labelRu: 'Фотография',
    labelEn: 'Photo',
    descRu: 'Картинка, мем или постер с подписью',
    descEn: 'Custom image or photo with optional caption',
    defaultSpan: 'half',
    allowMultiple: true,
    icon: IconPhoto,
  },
  {
    type: 'top_genres',
    labelRu: 'Любимые жанры',
    labelEn: 'Top genres',
    descRu: 'Топ-5 жанров по вашей библиотеке',
    descEn: 'Top 5 genres across your library',
    defaultSpan: 'half',
    icon: IconTags,
  },
  {
    type: 'taste_match',
    labelRu: 'Совместимость вкусов',
    labelEn: 'Taste match',
    descRu: 'Процент совпадения и общие фильмы для гостей',
    descEn: 'Taste overlap % and shared titles for visitors',
    defaultSpan: 'half',
    icon: IconHeartHandshake,
  },
  {
    type: 'custom_note',
    labelRu: 'Свободная заметка',
    labelEn: 'Custom note',
    descRu: 'Произвольный блок: о себе, ссылки, топ ожидаемого',
    descEn: 'Freeform text block: links, watchlist, bio note',
    defaultSpan: 'half',
    allowMultiple: true,
    icon: IconNote,
  },
  {
    type: 'divider',
    labelRu: 'Разделитель',
    labelEn: 'Divider',
    descRu: 'Тонкая прямая линия для разделения блоков',
    descEn: 'Thin straight line to separate blocks',
    defaultSpan: 'full',
    allowMultiple: true,
    icon: IconMinus,
  },
];

export interface FriendWithStatusRow {
  friend: FriendRecord;
  name: string;
  slug: string;
  statusKind: 'watching' | 'online' | 'offline';
  statusText: string;
}

export interface ProfileBlocksGridProps {
  isOwner: boolean;
  currentUser: User | null;
  savedBlocks?: ProfileHomeBlock[];
  onBlocksSaved: (next: ProfileHomeBlock[]) => void;
  stats: PublicProfileStats | null;
  weeklyActivity: number[];
  maxWeeklyMinutes: number;
  topTenRatedItems: PublicRatingSummaryItem[];
  ownerRatedItems: PublicRatingSummaryItem[];
  ratingDistribution: number[];
  maxRatingCount: number;
  viewerRatingsMap: Record<string, number>;
  recentHistory: PublicHistorySummaryItem[];
  watchingNowItems: PublicWatchingNowItem[];
  wantToWatchItems: PublicWatchingNowItem[];
  topGenres: PublicProfileGenreStat[];
  friendsWeeklyFeed: FriendsFeedEntry[];
  friendsWithStatus: FriendWithStatusRow[];
  friendsLoaded?: boolean;
  canViewHistory: boolean;
  canViewRatings: boolean;
  canViewFriends: boolean;
  testDesign: boolean;
  // Pre-rendered existing achievements list (reuses ProfileScreen's badge/tier icons)
  renderAchievementsContent: () => React.ReactNode;
  // Candidate items for Best Work picker
  bestWorkCandidates: ProfileBestWorkData[];
  formatMinutes: (mins: number) => string;
  getPluralDaysLabel: (n: number) => string;
  weekdayLabels: string[];
  onOpenDetail: (item: CubCatalogItem) => void;
  onOpenProfile?: (slug: string) => void;
  onSelectTab: (tab: 'history' | 'ratings' | 'achievements' | 'friends') => void;
}

function renderLinkifiedText(text: string): React.ReactNode {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="vdp-profile-note-link"
        >
          {part.replace(/^https?:\/\//, '')}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const ProfileBlocksGrid: React.FC<ProfileBlocksGridProps> = ({
  isOwner,
  currentUser,
  savedBlocks,
  onBlocksSaved,
  stats,
  weeklyActivity,
  maxWeeklyMinutes,
  topTenRatedItems,
  ownerRatedItems,
  ratingDistribution,
  maxRatingCount,
  viewerRatingsMap,
  recentHistory,
  watchingNowItems,
  wantToWatchItems,
  topGenres,
  friendsWeeklyFeed,
  friendsWithStatus,
  friendsLoaded = true,
  canViewHistory,
  canViewRatings,
  canViewFriends,
  testDesign,
  renderAchievementsContent,
  bestWorkCandidates,
  formatMinutes,
  getPluralDaysLabel,
  weekdayLabels,
  onOpenDetail,
  onOpenProfile,
  onSelectTab,
}) => {
  const { lang, tr } = useI18n();

  const prefetchItems = useMemo(() => {
    const out: CubCatalogItem[] = [];
    for (const r of topTenRatedItems) if (r.item) out.push(r.item);
    for (const h of recentHistory) if (h.item) out.push(h.item);
    for (const w of watchingNowItems) if (w.item) out.push(w.item);
    for (const w of wantToWatchItems) if (w.item) out.push(w.item);
    for (const b of bestWorkCandidates) if (b.item) out.push(b.item);
    return out;
  }, [topTenRatedItems, recentHistory, watchingNowItems, wantToWatchItems, bestWorkCandidates]);

  useLocalizedTitlesPrefetch(prefetchItems, true);

  const resolvedSavedBlocks = useMemo<ProfileHomeBlock[]>(
    () => (Array.isArray(savedBlocks) && savedBlocks.length > 0 ? savedBlocks : DEFAULT_PROFILE_HOME_BLOCKS),
    [savedBlocks]
  );

  const [isEditing, setIsEditing] = useState(false);
  const [draftBlocks, setDraftBlocks] = useState<ProfileHomeBlock[]>(resolvedSavedBlocks);
  const [showAddCatalog, setShowAddCatalog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragOverCell, setDragOverCell] = useState<{ col: number; row: number } | null>(null);
  const [resizingBlockId, setResizingBlockId] = useState<string | null>(null);
  const [bestWorkSearchById, setBestWorkSearchById] = useState<Record<string, string>>({});
  const [latestWatchingMeta, setLatestWatchingMeta] = useState<{
    key: string;
    backdrop_path?: string;
    overview?: string;
    vote_average?: number;
    release_date?: string;
    first_air_date?: string;
  } | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const latestWatchingSource = useMemo<{
    mediaKey: string;
    item: CubCatalogItem;
    isSeries: boolean;
    season?: number;
    episode?: number;
  } | null>(() => {
    if (canViewHistory && recentHistory.length > 0 && recentHistory[0]?.item) {
      const h = recentHistory[0];
      return {
        mediaKey: h.mediaKey,
        item: h.item,
        isSeries: Boolean(h.isSeries || h.item.media_type === 'tv' || (!h.item.title && h.item.name)),
        season: h.season,
        episode: h.episode,
      };
    }
    if (watchingNowItems.length > 0 && watchingNowItems[0]?.item) {
      const w = watchingNowItems[0];
      return {
        mediaKey: w.mediaKey,
        item: w.item,
        isSeries: Boolean(w.isSeries || w.item.media_type === 'tv' || (!w.item.title && w.item.name)),
      };
    }
    return null;
  }, [canViewHistory, recentHistory, watchingNowItems]);

  const hasWatchingLatestBlock = useMemo(() => {
    const list = isEditing ? draftBlocks : resolvedSavedBlocks;
    return list.some((b) => b.type === 'watching_latest');
  }, [draftBlocks, isEditing, resolvedSavedBlocks]);

  useEffect(() => {
    if (!hasWatchingLatestBlock || !latestWatchingSource) return;
    const { item, isSeries, mediaKey } = latestWatchingSource;
    if (!item?.id) return;
    const needsBackdrop = !item.backdrop_path;
    const needsOverview = !item.overview?.trim();
    const cacheKey = `${mediaKey}:${lang}`;
    if (!needsBackdrop && !needsOverview) return;
    if (latestWatchingMeta?.key === cacheKey) return;

    let cancelled = false;
    const tmdbLang = lang === 'en' ? 'en-US' : lang === 'uk' ? 'uk-UA' : lang === 'pl' ? 'pl-PL' : 'ru-RU';
    const url = buildTmdbQueryUrl(`/${isSeries ? 'tv' : 'movie'}/${item.id}`, {
      language: tmdbLang,
    });
    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setLatestWatchingMeta({
          key: cacheKey,
          backdrop_path: typeof data.backdrop_path === 'string' ? data.backdrop_path : undefined,
          overview: typeof data.overview === 'string' ? data.overview : undefined,
          vote_average: typeof data.vote_average === 'number' ? data.vote_average : undefined,
          release_date: typeof data.release_date === 'string' ? data.release_date : undefined,
          first_air_date: typeof data.first_air_date === 'string' ? data.first_air_date : undefined,
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [hasWatchingLatestBlock, lang, latestWatchingMeta?.key, latestWatchingSource]);

  const compressPhotoFile = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read_failed'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('decode_failed'));
        img.onload = () => {
          const maxDim = 960;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(String(reader.result || '').slice(0, 155000));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          let out = canvas.toDataURL('image/webp', 0.82);
          if (out.length > 150000) {
            out = canvas.toDataURL('image/jpeg', 0.72);
          }
          resolve(out.slice(0, 158000));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const getColSpan = (b: ProfileHomeBlock): 1 | 2 | 3 | 4 => {
    if (typeof b.colSpan === 'number') {
      return Math.max(1, Math.min(4, Math.round(b.colSpan))) as 1 | 2 | 3 | 4;
    }
    return b.span === 'full' ? 4 : 2;
  };

  const getRowSpan = (b: ProfileHomeBlock): 1 | 2 | 3 => {
    if (typeof b.rowSpan === 'number') {
      return Math.max(1, Math.min(3, Math.round(b.rowSpan))) as 1 | 2 | 3;
    }
    if (
      b.type === 'weekly_activity' ||
      b.type === 'lists' ||
      b.type === 'favorites' ||
      b.type === 'achievements' ||
      b.type === 'friends_watching' ||
      b.type === 'watching_latest'
    ) {
      return 2;
    }
    return 1;
  };

  const resolvePlacedBlocks = (blocks: ProfileHomeBlock[]): ProfileHomeBlock[] => {
    const occupied = new Set<string>();
    const fits = (col: number, row: number, cs: number, rs: number) => {
      if (col < 1 || col + cs - 1 > 4 || row < 1) return false;
      for (let r = row; r < row + rs; r++) {
        for (let c = col; c < col + cs; c++) {
          if (occupied.has(`${c},${r}`)) return false;
        }
      }
      return true;
    };
    const mark = (col: number, row: number, cs: number, rs: number) => {
      for (let r = row; r < row + rs; r++) {
        for (let c = col; c < col + cs; c++) {
          occupied.add(`${c},${r}`);
        }
      }
    };

    const result: ProfileHomeBlock[] = [];
    for (const b of blocks) {
      const cs = getColSpan(b);
      const rs = getRowSpan(b);
      if (typeof b.colStart === 'number' && typeof b.rowStart === 'number') {
        const c = Math.max(1, Math.min(5 - cs, Math.round(b.colStart))) as 1 | 2 | 3 | 4;
        let r = Math.max(1, Math.round(b.rowStart));
        while (!fits(c, r, cs, rs)) r += 1;
        mark(c, r, cs, rs);
        result.push({ ...b, colSpan: cs, rowSpan: rs, colStart: c, rowStart: r });
      } else {
        let placed = false;
        for (let r = 1; r <= 60 && !placed; r++) {
          for (let c = 1; c <= 5 - cs; c++) {
            if (fits(c, r, cs, rs)) {
              mark(c, r, cs, rs);
              result.push({
                ...b,
                colSpan: cs,
                rowSpan: rs,
                colStart: c as 1 | 2 | 3 | 4,
                rowStart: r,
              });
              placed = true;
              break;
            }
          }
        }
      }
    }
    return result;
  };

  const placeBlockAt = (
    blocks: ProfileHomeBlock[],
    blockId: string,
    targetCol: number,
    targetRow: number
  ): ProfileHomeBlock[] => {
    const resolved = resolvePlacedBlocks(blocks);
    const moving = resolved.find((b) => b.id === blockId);
    if (!moving) return resolved;
    const cs = getColSpan(moving);
    const rs = getRowSpan(moving);
    const clampedCol = Math.max(1, Math.min(5 - cs, targetCol)) as 1 | 2 | 3 | 4;
    const clampedRow = Math.max(1, targetRow);

    const movedBlock: ProfileHomeBlock = {
      ...moving,
      colStart: clampedCol,
      rowStart: clampedRow,
    };
    const others = resolved.filter((b) => b.id !== blockId);
    // Resolve movedBlock first so it claims the exact target cell, then place others around it
    const reordered = resolvePlacedBlocks([movedBlock, ...others]);
    // Preserve original array order for stable React keys/controls
    const byId = new Map(reordered.map((b) => [b.id, b]));
    return resolved.map((b) => byId.get(b.id) || b);
  };

  const startResize = (
    e: React.PointerEvent<HTMLDivElement>,
    block: ProfileHomeBlock,
    axis: 'x' | 'y' | 'xy'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const gridEl = gridRef.current;
    if (!gridEl) return;
    const gridRect = gridEl.getBoundingClientRect();
    const gap = 24;
    const colUnit = Math.max(60, (gridRect.width - gap * 3) / 4 + gap);
    const rowUnit = Math.max(120, 156 + 20);

    const startX = e.clientX;
    const startY = e.clientY;
    const startCols = getColSpan(block);
    const startRows = getRowSpan(block);
    const curColStart = block.colStart || 1;

    setResizingBlockId(block.id);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const maxColsFromStart = 5 - curColStart;
      const nextCols =
        axis === 'x' || axis === 'xy'
          ? (Math.max(1, Math.min(maxColsFromStart, Math.round(startCols + dx / colUnit))) as
              | 1
              | 2
              | 3
              | 4)
          : startCols;
      const nextRows =
        axis === 'y' || axis === 'xy'
          ? (Math.max(1, Math.min(3, Math.round(startRows + dy / rowUnit))) as 1 | 2 | 3)
          : startRows;

      setDraftBlocks((prev) =>
        resolvePlacedBlocks(
          prev.map((item) => {
            if (item.id !== block.id) return item;
            if (item.colSpan === nextCols && item.rowSpan === nextRows) return item;
            return {
              ...item,
              colSpan: nextCols,
              rowSpan: nextRows,
              span: nextCols >= 3 ? 'full' : 'half',
            };
          })
        )
      );
    };

    const onUp = () => {
      setResizingBlockId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const activeBlocks = useMemo(
    () => resolvePlacedBlocks(isEditing ? draftBlocks : resolvedSavedBlocks),
    [isEditing, draftBlocks, resolvedSavedBlocks]
  );

  const totalGridRows = useMemo(() => {
    let maxRow = 4;
    for (const b of activeBlocks) {
      const endRow = (b.rowStart || 1) + getRowSpan(b) - 1;
      if (endRow > maxRow) maxRow = endRow;
    }
    return isEditing ? maxRow + 2 : maxRow;
  }, [activeBlocks, isEditing]);

  const startEditing = () => {
    setDraftBlocks(
      resolvePlacedBlocks(
        resolvedSavedBlocks.map((b) => ({
          ...b,
          bestWork: b.bestWork ? { ...b.bestWork } : b.bestWork,
        }))
      )
    );
    setSaveError(null);
    setShowAddCatalog(false);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setShowAddCatalog(false);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!currentUser) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveProfileHomeBlocks(currentUser, draftBlocks);
      onBlocksSaved(saved);
      setIsEditing(false);
      setShowAddCatalog(false);
    } catch {
      setSaveError(tr('Не удалось сохранить раскладку блоков.', 'Failed to save block layout.'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddBlock = (meta: BlockCatalogMeta) => {
    if (draftBlocks.length >= 20) return;
    if (!meta.allowMultiple && draftBlocks.some((b) => b.type === meta.type)) return;
    const uniqueId = meta.allowMultiple ? `${meta.type}-${Date.now().toString(36)}` : meta.type;
    const defaultCol: 1 | 2 | 3 | 4 =
      meta.defaultSpan === 'full' ? 4 : meta.type === 'streak' ? 1 : 2;
    const defaultRow: 1 | 2 | 3 =
      meta.type === 'weekly_activity' ||
      meta.type === 'lists' ||
      meta.type === 'favorites' ||
      meta.type === 'achievements' ||
      meta.type === 'friends_watching'
        ? 2
        : 1;
    const next: ProfileHomeBlock = {
      id: uniqueId,
      type: meta.type,
      span: defaultCol >= 3 ? 'full' : 'half',
      colSpan: defaultCol,
      rowSpan: defaultRow,
      ...(meta.type === 'quote' ? { quoteText: '', quoteAuthor: '' } : {}),
      ...(meta.type === 'custom_note' ? { noteTitle: '', noteBody: '' } : {}),
      ...(meta.type === 'best_work' ? { bestWork: bestWorkCandidates[0] || null } : {}),
    };
    setDraftBlocks((prev) => [...prev, next]);
  };

  const handleRemoveBlock = (id: string) => {
    setDraftBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleMoveCell = (block: ProfileHomeBlock, dCol: number, dRow: number) => {
    const curCol = block.colStart || 1;
    const curRow = block.rowStart || 1;
    setDraftBlocks((prev) => placeBlockAt(prev, block.id, curCol + dCol, curRow + dRow));
  };

  const handleToggleSpan = (id: string) => {
    setDraftBlocks((prev) =>
      resolvePlacedBlocks(
        prev.map((b) => {
          if (b.id !== id) return b;
          const cur = getColSpan(b);
          const nextCols = ((cur % 4) + 1) as 1 | 2 | 3 | 4;
          const nextColStart = b.colStart
            ? (Math.min(b.colStart, 5 - nextCols) as 1 | 2 | 3 | 4)
            : undefined;
          return {
            ...b,
            colSpan: nextCols,
            colStart: nextColStart,
            span: nextCols >= 3 ? 'full' : 'half',
          };
        })
      )
    );
  };

  const handleUpdateBlock = (id: string, patch: Partial<ProfileHomeBlock>) => {
    setDraftBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const handleDropSwap = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setDraftBlocks((prev) => {
      const resolved = resolvePlacedBlocks(prev);
      const a = resolved[fromIdx];
      const b = resolved[toIdx];
      if (!a || !b) return resolved;
      const aCol = a.colStart || 1;
      const aRow = a.rowStart || 1;
      const bCol = b.colStart || 1;
      const bRow = b.rowStart || 1;
      const swapped = resolved.map((item, idx) => {
        if (idx === fromIdx) return { ...item, colStart: bCol, rowStart: bRow };
        if (idx === toIdx) return { ...item, colStart: aCol, rowStart: aRow };
        return item;
      });
      return resolvePlacedBlocks(swapped);
    });
  };

  // Lists percentages
  const totalListItems =
    (stats?.watchingCount || 0) +
    (stats?.plannedCount || 0) +
    (stats?.completedCount || 0) +
    (stats?.droppedCount || 0);
  const watchingPct = totalListItems ? ((stats?.watchingCount || 0) / totalListItems) * 100 : 0;
  const plannedPct = totalListItems ? ((stats?.plannedCount || 0) / totalListItems) * 100 : 0;
  const completedPct = totalListItems ? ((stats?.completedCount || 0) / totalListItems) * 100 : 0;
  const droppedPct = totalListItems ? ((stats?.droppedCount || 0) / totalListItems) * 100 : 0;

  // Average rating
  const avgRating = useMemo(() => {
    if (ownerRatedItems.length === 0) return null;
    const sum = ownerRatedItems.reduce((acc, r) => acc + r.score, 0);
    return (sum / ownerRatedItems.length).toFixed(1);
  }, [ownerRatedItems]);

  // Taste compatibility (viewer vs profile owner)
  const tasteMatch = useMemo(() => {
    if (isOwner) return null;
    const ownerMap = new Map<string, PublicRatingSummaryItem>();
    for (const r of ownerRatedItems) ownerMap.set(r.mediaKey, r);
    const shared: { mediaKey: string; title: string; ownerScore: number; viewerScore: number; item: CubCatalogItem | null }[] = [];
    let scoreSum = 0;
    for (const [mk, viewerScore] of Object.entries(viewerRatingsMap)) {
      if (typeof viewerScore !== 'number' || viewerScore < 1) continue;
      const o = ownerMap.get(mk);
      if (!o) continue;
      const diff = Math.abs(o.score - viewerScore);
      scoreSum += Math.max(0, 1 - diff / 9);
      shared.push({
        mediaKey: mk,
        title: o.title,
        ownerScore: o.score,
        viewerScore,
        item: o.item,
      });
    }
    shared.sort((a, b) => b.ownerScore + b.viewerScore - (a.ownerScore + a.viewerScore));
    const percent = shared.length > 0 ? Math.round((scoreSum / shared.length) * 100) : null;
    return { percent, shared: shared.slice(0, 4), totalShared: shared.length };
  }, [isOwner, ownerRatedItems, viewerRatingsMap]);

  const renderBlockInner = (block: ProfileHomeBlock): React.ReactNode => {
    switch (block.type) {
      case 'weekly_activity':
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">
                {tr('Активность за неделю', 'Weekly activity')}
              </h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('history')}
              >
                {tr('Вся история →', 'Full history →')}
              </button>
            </div>
            <div className="vdp-profile-weekly-summary">
              <div>
                <div className="vdp-profile-weekly-val">
                  {formatMinutes(stats?.weekMinutes || 0)}
                </div>
                <div className="vdp-profile-weekly-lbl">{tr('за неделю', 'this week')}</div>
              </div>
              <div>
                <div className="vdp-profile-weekly-val">
                  {stats?.activeDays || 0} {getPluralDaysLabel(stats?.activeDays || 0)}
                </div>
                <div className="vdp-profile-weekly-lbl">{tr('с просмотром', 'active')}</div>
              </div>
              <div>
                <div className="vdp-profile-weekly-val gold">
                  {stats?.streakDays || 0} {getPluralDaysLabel(stats?.streakDays || 0)}
                </div>
                <div className="vdp-profile-weekly-lbl">{tr('подряд', 'streak')}</div>
              </div>
            </div>
            <div className="vdp-profile-weekly-chart">
              {weekdayLabels.map((day, idx) => {
                const mins = weeklyActivity[idx] || 0;
                const heightPct =
                  mins > 0 ? Math.max(12, Math.round((mins / maxWeeklyMinutes) * 100)) : 0;
                return (
                  <div
                    key={day}
                    className="vdp-profile-weekly-col"
                    title={`${day}: ${formatMinutes(mins)}`}
                  >
                    <div className="vdp-profile-weekly-bar-wrap">
                      <div
                        className={`vdp-profile-weekly-bar${mins === 0 ? ' zero' : ''}`}
                        style={mins > 0 ? { height: `${heightPct}%` } : undefined}
                      />
                    </div>
                    <span className="vdp-profile-weekly-axis">{day}</span>
                  </div>
                );
              })}
            </div>
          </>
        );

      case 'lists':
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Списки', 'Lists')}</h2>
            <div className="vdp-profile-segments-bar" aria-hidden="true">
              {totalListItems === 0 ? (
                <div className="vdp-profile-seg empty" style={{ width: '100%' }} />
              ) : (
                <>
                  {(stats?.watchingCount || 0) > 0 && (
                    <div className="vdp-profile-seg watching" style={{ width: `${watchingPct}%` }} />
                  )}
                  {(stats?.plannedCount || 0) > 0 && (
                    <div className="vdp-profile-seg planned" style={{ width: `${plannedPct}%` }} />
                  )}
                  {(stats?.completedCount || 0) > 0 && (
                    <div className="vdp-profile-seg completed" style={{ width: `${completedPct}%` }} />
                  )}
                  {(stats?.droppedCount || 0) > 0 && (
                    <div className="vdp-profile-seg dropped" style={{ width: `${droppedPct}%` }} />
                  )}
                </>
              )}
            </div>
            <div className="vdp-profile-kv-list">
              <div className="vdp-profile-kv-row">
                <span className="vdp-profile-kv-left">
                  <span className="vdp-profile-dot watching" />
                  <span>{tr('Смотрю', 'Watching')}</span>
                </span>
                <span className="vdp-profile-kv-right">
                  <strong>{stats?.watchingCount || 0}</strong>
                </span>
              </div>
              <div className="vdp-profile-kv-row">
                <span className="vdp-profile-kv-left">
                  <span className="vdp-profile-dot planned" />
                  <span>{tr('В планах', 'Planned')}</span>
                </span>
                <span className="vdp-profile-kv-right">
                  <strong>{stats?.plannedCount || 0}</strong>
                </span>
              </div>
              <div className="vdp-profile-kv-row">
                <span className="vdp-profile-kv-left">
                  <span className="vdp-profile-dot completed" />
                  <span>{tr('Просмотрено', 'Completed')}</span>
                </span>
                <span className="vdp-profile-kv-right">
                  <strong>{stats?.completedCount || 0}</strong>
                </span>
              </div>
              <div className="vdp-profile-kv-row">
                <span className="vdp-profile-kv-left">
                  <span className="vdp-profile-dot dropped" />
                  <span>{tr('Брошено', 'Dropped')}</span>
                </span>
                <span className="vdp-profile-kv-right">
                  <strong>{stats?.droppedCount || 0}</strong>
                </span>
              </div>
            </div>
          </>
        );

      case 'favorites':
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">
                {tr('Любимые • оценка 10', 'Favorites • rated 10')}
              </h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('ratings')}
              >
                {tr('Все оценки →', 'All ratings →')}
              </button>
            </div>
            {topTenRatedItems.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Пока нет тайтлов с оценкой 10.', 'No titles rated 10 yet.')}
              </div>
            ) : (
              <div className="vdp-profile-fav10-grid">
                {topTenRatedItems.map((entry) => {
                  const localizedPoster = resolveLocalizedItemPoster(entry.item, lang);
                  const posterUrl = localizedPoster
                    ? buildOptimizedImgUrl(localizedPoster, 342)
                    : null;
                  return (
                    <button
                      key={entry.mediaKey}
                      type="button"
                      className="vdp-profile-fav10-card"
                      disabled={!entry.item}
                      onClick={() => entry.item && onOpenDetail(entry.item)}
                    >
                      {posterUrl && (
                        <img
                          src={posterUrl}
                          alt={entry.item ? resolveLocalizedItemTitle(entry.item, lang, entry.title) : entry.title}
                          onLoad={handleImageLoad}
                          onError={handleImageError}
                        />
                      )}
                      <div className="vdp-profile-fav10-overlay">
                        <span>{entry.item ? resolveLocalizedItemTitle(entry.item, lang, entry.title) : entry.title}</span>
                      </div>
                    </button>
                  );
                })}
                {!testDesign && topTenRatedItems.length < 4 && (
                  <button
                    type="button"
                    className="vdp-profile-fav10-placeholder"
                    onClick={() => onSelectTab('ratings')}
                  >
                    {tr(
                      `Оцените ещё ${Math.max(1, 10 - ownerRatedItems.length)}, чтобы собрать топ-10`,
                      `Rate ${Math.max(1, 10 - ownerRatedItems.length)} more to build your Top 10`
                    )}
                  </button>
                )}
              </div>
            )}
          </>
        );

      case 'rating_distribution':
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">
                {tr('Распределение оценок', 'Rating distribution')}
              </h2>
              {avgRating && (
                <span className="vdp-profile-muted-right">
                  {tr(`Средняя: ${avgRating}`, `Avg: ${avgRating}`)} · {ownerRatedItems.length}
                </span>
              )}
            </div>
            {!canViewRatings ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Оценки скрыты настройками приватности.', 'Ratings are hidden by privacy settings.')}
              </div>
            ) : ownerRatedItems.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Пока нет выставленных оценок.', 'No ratings yet.')}
              </div>
            ) : (
              <div className="vdp-pb-rating-hist">
                {ratingDistribution.map((cnt, idx) => {
                  const score = idx + 1;
                  const pct = cnt > 0 ? Math.max(10, Math.round((cnt / maxRatingCount) * 100)) : 0;
                  return (
                    <div key={score} className="vdp-pb-hist-col" title={`${score}/10: ${cnt}`}>
                      <span className="vdp-pb-hist-count">{cnt > 0 ? cnt : ''}</span>
                      <div className="vdp-pb-hist-bar-wrap">
                        <div
                          className={`vdp-pb-hist-bar${cnt === 0 ? ' zero' : ''}`}
                          style={cnt > 0 ? { height: `${pct}%` } : undefined}
                        />
                      </div>
                      <span className="vdp-pb-hist-axis">{score}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        );

      case 'achievements':
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">{tr('Достижения', 'Achievements')}</h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('achievements')}
              >
                {tr('Все →', 'All →')}
              </button>
            </div>
            {renderAchievementsContent()}
          </>
        );

      case 'streak': {
        const streak = stats?.streakDays || 0;
        const milestones = [7, 14, 30, 90, 365];
        const nextGoal = milestones.find((m) => streak < m) || 365;
        const pct = Math.min(100, Math.round((streak / nextGoal) * 100));
        const isCompact1x1 = getColSpan(block) === 1 && getRowSpan(block) === 1;

        if (isCompact1x1) {
          const radius = 46;
          const circumference = 2 * Math.PI * radius;
          const dashOffset = circumference * (1 - pct / 100);
          const gradId = `vdp-streak-grad-${block.id}`;
          return (
            <div className={`vdp-pb-streak-1x1${streak > 0 ? ' has-streak' : ''}`}>
              <div className="vdp-pb-streak-1x1-ring-wrap">
                <svg
                  className="vdp-pb-streak-1x1-svg"
                  viewBox="0 0 112 112"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#fde047" />
                      <stop offset="55%" stopColor="#fb923c" />
                      <stop offset="100%" stopColor="#f97316" />
                    </linearGradient>
                  </defs>
                  <circle
                    className="vdp-pb-streak-1x1-track"
                    cx="56"
                    cy="56"
                    r={radius}
                    fill="none"
                    strokeWidth="5.8"
                  />
                  <circle
                    className="vdp-pb-streak-1x1-progress"
                    cx="56"
                    cy="56"
                    r={radius}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth="5.8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <div className="vdp-pb-streak-1x1-center">
                  <IconFlame size={26} stroke={2} className="vdp-pb-streak-1x1-flame" />
                  <span className="vdp-pb-streak-1x1-num">{streak}</span>
                  <span className="vdp-pb-streak-1x1-unit">{getPluralDaysLabel(streak)}</span>
                </div>
              </div>
              <div className="vdp-pb-streak-1x1-goal">
                <span>{tr('Серия', 'Streak')}</span>
                <span className="vdp-pb-streak-1x1-sep">·</span>
                <span>
                  {streak}/{nextGoal}
                </span>
              </div>
            </div>
          );
        }

        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">{tr('Серия дней', 'Watch streak')}</h2>
              <span className="vdp-profile-muted-right">
                {tr(`Цель: ${nextGoal} дн.`, `Goal: ${nextGoal}d`)}
              </span>
            </div>
            <div className="vdp-pb-streak-box">
              <div className="vdp-pb-streak-hero">
                <IconFlame size={28} stroke={1.9} className="vdp-pb-streak-icon" />
                <div>
                  <div className="vdp-pb-streak-num">
                    {streak} <span>{getPluralDaysLabel(streak)}</span>
                  </div>
                  <div className="vdp-pb-streak-sub">
                    {streak > 0
                      ? tr('Непрерывная серия просмотров', 'Consecutive watching streak')
                      : tr('Посмотрите что-нибудь сегодня, чтобы начать серию', 'Watch something today to start a streak')}
                  </div>
                </div>
              </div>
              <div className="vdp-profile-ach-progress" style={{ marginTop: 14 }}>
                <div className="vdp-profile-ach-progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </>
        );
      }

      case 'history': {
        const items = recentHistory.slice(0, block.span === 'full' ? 6 : 4);
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">{tr('История', 'History')}</h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('history')}
              >
                {tr('Вся история →', 'Full history →')}
              </button>
            </div>
            {!canViewHistory ? (
              <div className="vdp-profile-dashed-empty">
                {tr('История скрыта настройками приватности.', 'History is hidden by privacy settings.')}
              </div>
            ) : items.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('История просмотров пока пуста.', 'Watch history is empty.')}
              </div>
            ) : (
              <div className="vdp-pb-history-list">
                {items.map((entry) => {
                  const title = resolveLocalizedItemTitle(
                    entry.item,
                    lang,
                    getFeedItemDisplayTitle(entry.item)
                  );
                  const localizedPoster = resolveLocalizedItemPoster(entry.item, lang);
                  const poster = localizedPoster ? buildOptimizedImgUrl(localizedPoster, 154) : '';
                  const pct =
                    entry.duration > 0
                      ? Math.min(100, Math.round((entry.currentTime / entry.duration) * 100))
                      : 0;
                  return (
                    <button
                      key={`${entry.mediaKey}-${entry.updatedAt}`}
                      type="button"
                      className="vdp-pb-history-row"
                      onClick={() => onOpenDetail(entry.item)}
                    >
                      <div className="vdp-pb-history-thumb">
                        {poster ? (
                          <img src={poster} alt={title} onLoad={handleImageLoad} onError={handleImageError} />
                        ) : (
                          <IconMovie size={16} stroke={1.6} />
                        )}
                      </div>
                      <div className="vdp-pb-history-info">
                        <div className="vdp-pb-history-title">{title}</div>
                        <div className="vdp-pb-history-meta">
                          {entry.isSeries && entry.season > 0 && entry.episode > 0
                            ? `S${entry.season}:E${entry.episode} · `
                            : ''}
                          {formatTime(entry.currentTime)}
                          {pct > 0 ? ` (${pct}%)` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        );
      }

      case 'friends_watching': {
        const visibleFeed = friendsWeeklyFeed.filter((entry) => {
          const t = getFeedItemDisplayTitle(entry.item).trim().toLowerCase();
          return Boolean(entry.item.poster_path) || (t !== 'видео' && t !== 'без названия');
        });
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">
                {tr('Что смотрят друзья', 'Friends are watching')}
              </h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('friends')}
              >
                {tr('Все друзья →', 'All friends →')}
              </button>
            </div>
            {!canViewFriends ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Список друзей скрыт.', 'Friends list is private.')}
              </div>
            ) : visibleFeed.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('За последнюю неделю друзья ещё ничего не смотрели.', 'No friend activity this week.')}
              </div>
            ) : (
              <div className="vdp-category-row">
                {visibleFeed.map((entry) => (
                  <FriendsFeedCard
                    key={entry.mediaKey}
                    entry={entry}
                    onOpenDetail={onOpenDetail}
                  />
                ))}
              </div>
            )}
          </>
        );
      }

      case 'friends_list':
        return (
          <>
            <div className="vdp-profile-card-head">
              <h2 className="vdp-profile-card-title">
                {tr('Список друзей', 'Friends')} · {friendsWithStatus.length}
              </h2>
              <button
                type="button"
                className="vdp-profile-inline-link"
                onClick={() => onSelectTab('friends')}
              >
                {tr('Открыть →', 'Open →')}
              </button>
            </div>
            {!canViewFriends ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Список друзей скрыт.', 'Friends list is private.')}
              </div>
            ) : !friendsLoaded ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Загрузка списка друзей...', 'Loading friends...')}
              </div>
            ) : friendsWithStatus.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Список друзей пока пуст.', 'No friends yet.')}
              </div>
            ) : (
              <div className="vdp-profile-friends-tiles">
                {friendsWithStatus.slice(0, block.span === 'full' ? 12 : 6).map(({ friend, name, slug, statusKind, statusText }) => (
                  <div key={friend.uid} className="vdp-profile-friend-tile">
                    <button
                      type="button"
                      className="vdp-profile-friend-tile-main"
                      onClick={() => onOpenProfile?.(slug)}
                      title={`${name} — ${statusText}`}
                    >
                      <div className={`vdp-profile-friend-av-wrap${statusKind === 'watching' ? ' is-watching' : ''}`}>
                        <FriendAvatar photoURL={friend.profile?.photoURL} name={name} />
                        <span className={`vdp-profile-friend-dot ${statusKind}`} />
                      </div>
                      <div className="vdp-profile-friend-tile-name">{name}</div>
                      <div className={`vdp-profile-friend-tile-status${statusKind === 'watching' ? ' is-watch' : statusKind === 'online' ? ' is-on' : ''}`}>
                        {statusText}
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        );

      case 'quote':
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Цитата', 'Quote')}</h2>
            {isEditing ? (
              <div className="vdp-pb-inline-form">
                <textarea
                  className="vdp-profile-input vdp-pb-textarea"
                  rows={3}
                  maxLength={280}
                  placeholder={tr('Введите любимую цитату из фильма или девиз...', 'Enter a favorite movie quote or motto...')}
                  value={block.quoteText || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { quoteText: e.target.value })}
                />
                <input
                  type="text"
                  className="vdp-profile-input"
                  maxLength={80}
                  placeholder={tr('Автор или фильм (необязательно)', 'Author or movie (optional)')}
                  value={block.quoteAuthor || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { quoteAuthor: e.target.value })}
                />
              </div>
            ) : block.quoteText?.trim() ? (
              <blockquote className="vdp-pb-quote">
                <p className="vdp-pb-quote-text">«{block.quoteText.trim()}»</p>
                {block.quoteAuthor?.trim() && (
                  <footer className="vdp-pb-quote-author">— {block.quoteAuthor.trim()}</footer>
                )}
              </blockquote>
            ) : (
              <div className="vdp-profile-dashed-empty">
                {tr('Цитата пока не добавлена.', 'No quote added yet.')}
              </div>
            )}
          </>
        );

      case 'best_work': {
        const bw = block.bestWork;
        const searchQ = (bestWorkSearchById[block.id] || '').trim().toLowerCase();
        const filteredCandidates = bestWorkCandidates
          .filter((c) => !searchQ || c.title.toLowerCase().includes(searchQ))
          .slice(0, 8);
        const [bwRawType, bwRawId] = (bw?.mediaKey || '').split(':');
        const bwMatched = bw ? bestWorkCandidates.find((c) => c.mediaKey === bw.mediaKey)?.item : undefined;
        const bwItem: CubCatalogItem | null =
          bwMatched ||
          (bw && Number(bwRawId) > 0
            ? {
                id: Number(bwRawId),
                media_type: bwRawType === 'tv' ? 'tv' : 'movie',
                title: bwRawType !== 'tv' ? bw.title : undefined,
                name: bwRawType === 'tv' ? bw.title : undefined,
                poster_path: bw.posterPath,
              }
            : null);
        const bwTitle = bw ? resolveLocalizedItemTitle(bwItem, lang, bw.title) : '';
        const bwLocalizedPoster = bwItem ? resolveLocalizedItemPoster(bwItem, lang) : bw?.posterPath;
        const bwPoster = bwLocalizedPoster ? buildOptimizedImgUrl(bwLocalizedPoster, 342) : '';
        return (
          <>
            <h2 className="vdp-profile-card-title">
              {tr('Лучшее произведение', 'Favorite title #1')}
            </h2>
            {isEditing ? (
              <div className="vdp-pb-inline-form">
                <div className="vdp-pb-search-row">
                  <IconSearch size={14} />
                  <input
                    type="text"
                    className="vdp-profile-input"
                    placeholder={tr('Поиск по вашей библиотеке и оценкам...', 'Search your library & ratings...')}
                    value={bestWorkSearchById[block.id] || ''}
                    onChange={(e) =>
                      setBestWorkSearchById((prev) => ({ ...prev, [block.id]: e.target.value }))
                    }
                  />
                </div>
                {filteredCandidates.length > 0 && (
                  <div className="vdp-pb-candidate-chips">
                    {filteredCandidates.map((cand) => {
                      const selected = bw?.mediaKey === cand.mediaKey;
                      return (
                        <button
                          key={cand.mediaKey}
                          type="button"
                          className={`vdp-pb-candidate-chip${selected ? ' active' : ''}`}
                          onClick={() =>
                            handleUpdateBlock(block.id, {
                              bestWork: { ...cand, note: bw?.note || '' },
                            })
                          }
                        >
                          <span>{cand.title}</span>
                          {cand.score ? <span className="vdp-pb-cand-score">{cand.score}/10</span> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
                {bw && (
                  <textarea
                    className="vdp-profile-input vdp-pb-textarea"
                    rows={2}
                    maxLength={240}
                    placeholder={tr('Почему именно это произведение? (необязательно)', 'Why is this your #1? (optional)')}
                    value={bw.note || ''}
                    onChange={(e) =>
                      handleUpdateBlock(block.id, { bestWork: { ...bw, note: e.target.value } })
                    }
                  />
                )}
              </div>
            ) : bw ? (
              <div
                className="vdp-pb-best-work"
                role={bw.item ? 'button' : undefined}
                tabIndex={bw.item ? 0 : undefined}
                onClick={() => bw.item && onOpenDetail(bw.item)}
                onKeyDown={(e) => {
                  if (bw.item && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onOpenDetail(bw.item);
                  }
                }}
              >
                <div className="vdp-pb-best-poster">
                  {bwPoster ? (
                    <img src={bwPoster} alt={bwTitle} onLoad={handleImageLoad} onError={handleImageError} />
                  ) : (
                    <IconMovie size={26} stroke={1.5} />
                  )}
                </div>
                <div className="vdp-pb-best-info">
                  <div className="vdp-pb-best-badge">
                    <IconCrown size={13} stroke={2} />
                    <span>{tr('Выбор #1', '#1 Pick')}</span>
                  </div>
                  <div className="vdp-pb-best-title">{bwTitle}</div>
                  <div className="vdp-pb-best-meta">
                    {bw.year ? <span>{bw.year}</span> : null}
                    {bw.score ? <span>★ {bw.score}/10</span> : null}
                  </div>
                  {bw.note?.trim() && <p className="vdp-pb-best-note">{bw.note.trim()}</p>}
                </div>
              </div>
            ) : (
              <div className="vdp-profile-dashed-empty">
                {tr('Произведение ещё не выбрано.', 'No title selected yet.')}
              </div>
            )}
          </>
        );
      }

      case 'watching_now':
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Сейчас смотрю', 'Watching now')}</h2>
            {watchingNowItems.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('В статусе «Смотрю» пока нет тайтлов.', 'No titles in Watching status.')}
              </div>
            ) : (
              <div className="vdp-profile-fav10-grid">
                {watchingNowItems.slice(0, getColSpan(block) >= 3 ? 6 : 4).map((w) => {
                  const localizedPoster = w.item ? resolveLocalizedItemPoster(w.item, lang) : w.posterPath;
                  const posterUrl = localizedPoster ? buildOptimizedImgUrl(localizedPoster, 342) : null;
                  const wTitle = w.item ? resolveLocalizedItemTitle(w.item, lang, w.title) : w.title;
                  return (
                    <button
                      key={w.mediaKey}
                      type="button"
                      className="vdp-profile-fav10-card"
                      onClick={() => onOpenDetail(w.item)}
                    >
                      {posterUrl && (
                        <img
                          src={posterUrl}
                          alt={wTitle}
                          onLoad={handleImageLoad}
                          onError={handleImageError}
                        />
                      )}
                      <div className="vdp-profile-fav10-overlay">
                        <span>{wTitle}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        );

      case 'watching_latest': {
        if (!latestWatchingSource) {
          return (
            <>
              <h2 className="vdp-profile-card-title">
                {tr('Сейчас смотрю', 'Watching now')}
              </h2>
              <div className="vdp-profile-dashed-empty">
                {tr(
                  'Пока нет начатых просмотров. Откройте любой фильм или сериал, и он появится здесь.',
                  'No active watches yet. Start any movie or series and it will appear here.'
                )}
              </div>
            </>
          );
        }

        const { item, isSeries, season, episode, mediaKey } = latestWatchingSource;
        const cacheKey = `${mediaKey}:${lang}`;
        const enriched = latestWatchingMeta?.key === cacheKey ? latestWatchingMeta : null;
        const heroTitle = resolveLocalizedItemTitle(
          item,
          lang,
          item.title || item.name || item.original_title || item.original_name || ''
        );
        const heroBackdropPath =
          item.backdrop_path || enriched?.backdrop_path || resolveLocalizedItemPoster(item, lang) || item.poster_path;
        const heroBackdropUrl = heroBackdropPath ? buildOptimizedImgUrl(heroBackdropPath, 1280) : null;
        const rawRating =
          typeof item.vote_average === 'number' && item.vote_average > 0
            ? item.vote_average
            : typeof enriched?.vote_average === 'number' && enriched.vote_average > 0
            ? enriched.vote_average
            : 0;
        const heroRating = rawRating > 0 ? rawRating.toFixed(1) : '';
        const heroYear = (
          item.release_date ||
          item.first_air_date ||
          enriched?.release_date ||
          enriched?.first_air_date ||
          ''
        ).slice(0, 4);
        const heroOverview = (item.overview || enriched?.overview || '').trim();
        const epLabel =
          isSeries && typeof season === 'number' && season > 0 && typeof episode === 'number' && episode > 0
            ? `S${season} · E${episode}`
            : '';

        return (
          <div className="vdp-pb-watching-hero">
            {heroBackdropUrl && (
              <img
                src={heroBackdropUrl}
                alt={heroTitle}
                className="vdp-pb-watching-hero-img"
                onLoad={handleImageLoad}
                onError={(e) => handleImageError(e, 1280)}
              />
            )}
            <div className="vdp-pb-watching-hero-scrim" />
            <div className="vdp-pb-watching-hero-content">
              <div className="vdp-pb-watching-hero-meta">
                {heroRating && (
                  <span className="vdp-pb-watching-hero-rating">
                    <IconStarFilled size={13} />
                    {heroRating}
                  </span>
                )}
                {heroYear && <span>{heroYear}</span>}
                <span>{isSeries ? tr('Сериал', 'Series') : tr('Фильм', 'Movie')}</span>
                {epLabel && <span>{epLabel}</span>}
              </div>
              <h2 className="vdp-pb-watching-hero-title">{heroTitle}</h2>
              {heroOverview && (
                <p className="vdp-pb-watching-hero-overview">{heroOverview}</p>
              )}
              <div className="vdp-pb-watching-hero-actions">
                <button
                  type="button"
                  className="vdp-pb-watching-hero-btn-primary"
                  onClick={() => onOpenDetail(item)}
                >
                  <IconPlayerPlayFilled size={14} />
                  <span>{tr('Смотреть', 'Watch')}</span>
                </button>
                <button
                  type="button"
                  className="vdp-pb-watching-hero-btn-secondary"
                  onClick={() => onOpenDetail(item)}
                >
                  <span>{tr('Подробнее', 'Details')}</span>
                </button>
              </div>
            </div>
          </div>
        );
      }

      case 'want_to_watch':
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Хочу посмотреть', 'Want to watch')}</h2>
            {wantToWatchItems.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('В списке «В планах» пока нет тайтлов.', 'Your Planned watchlist is empty.')}
              </div>
            ) : (
              <div className="vdp-profile-fav10-grid">
                {wantToWatchItems.slice(0, getColSpan(block) >= 3 ? 6 : 4).map((w) => {
                  const localizedPoster = w.item ? resolveLocalizedItemPoster(w.item, lang) : w.posterPath;
                  const posterUrl = localizedPoster ? buildOptimizedImgUrl(localizedPoster, 342) : null;
                  const wTitle = w.item ? resolveLocalizedItemTitle(w.item, lang, w.title) : w.title;
                  return (
                    <button
                      key={w.mediaKey}
                      type="button"
                      className="vdp-profile-fav10-card"
                      onClick={() => onOpenDetail(w.item)}
                    >
                      {posterUrl && (
                        <img
                          src={posterUrl}
                          alt={wTitle}
                          onLoad={handleImageLoad}
                          onError={handleImageError}
                        />
                      )}
                      <div className="vdp-profile-fav10-overlay">
                        <span>{wTitle}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        );

      case 'custom_lists': {
        const customCats = (stats?.categoriesSummary || []).filter((cat) => {
          const n = cat.name.trim().toLowerCase();
          const isStatusOrDefault =
            cat.id === 'default' ||
            n === 'избранное' ||
            /просмотрен|watched|completed|смотрю|watching|продолж|брошен|dropped|drop|в планах|хочу посмотреть|план|planned|plan/i.test(
              n
            );
          return !isStatusOrDefault;
        });
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Кастомные списки', 'Custom lists')}</h2>
            {customCats.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Пользовательских списков пока нет.', 'No custom lists created yet.')}
              </div>
            ) : (
              <div className="vdp-pb-custom-lists">
                {customCats.map((cat) => (
                  <div key={cat.id} className="vdp-pb-custom-list-row">
                    <div className="vdp-pb-custom-list-posters">
                      {cat.previewPosters && cat.previewPosters.length > 0 ? (
                        cat.previewPosters.slice(0, 3).map((p, idx) => (
                          <img
                            key={`${cat.id}-p-${idx}`}
                            src={buildOptimizedImgUrl(p, 154)}
                            alt=""
                            className="vdp-pb-custom-list-mini"
                            onLoad={handleImageLoad}
                            onError={handleImageError}
                          />
                        ))
                      ) : (
                        <span className="vdp-pb-custom-list-empty-icon">
                          <IconFolderStar size={16} stroke={1.7} />
                        </span>
                      )}
                    </div>
                    <div className="vdp-pb-custom-list-name">{localizeBuiltInCategoryName(cat.name, lang)}</div>
                    <span className="vdp-pb-custom-list-count">{cat.count}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      }

      case 'photo':
        return (
          <>
            {(isEditing || block.photoCaption?.trim()) && (
              <h2 className="vdp-profile-card-title">
                {isEditing
                  ? tr('Фотография', 'Photo')
                  : block.photoCaption?.trim()}
              </h2>
            )}
            {isEditing ? (
              <div className="vdp-pb-inline-form">
                <div className="vdp-pb-photo-upload-row">
                  <label className="vdp-pb-bar-btn primary-soft" style={{ cursor: 'pointer' }}>
                    <IconUpload size={14} />
                    <span>{tr('Загрузить фото', 'Upload photo')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressPhotoFile(file);
                          handleUpdateBlock(block.id, { photoUrl: dataUrl });
                        } catch {}
                      }}
                    />
                  </label>
                  {block.photoUrl && (
                    <button
                      type="button"
                      className="vdp-pb-bar-btn"
                      onClick={() => handleUpdateBlock(block.id, { photoUrl: '' })}
                    >
                      {tr('Убрать фото', 'Remove')}
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  className="vdp-profile-input"
                  placeholder={tr('Или вставьте ссылку на картинку (https://...)', 'Or paste image URL (https://...)')}
                  value={block.photoUrl?.startsWith('data:') ? '' : block.photoUrl || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { photoUrl: e.target.value })}
                />
                <input
                  type="text"
                  className="vdp-profile-input"
                  maxLength={120}
                  placeholder={tr('Подпись к фото (необязательно)', 'Caption (optional)')}
                  value={block.photoCaption || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { photoCaption: e.target.value })}
                />
                {block.photoUrl && (
                  <div className="vdp-pb-photo-frame is-preview">
                    <img src={block.photoUrl} alt={block.photoCaption || ''} />
                  </div>
                )}
              </div>
            ) : block.photoUrl ? (
              <div className="vdp-pb-photo-frame">
                <img src={block.photoUrl} alt={block.photoCaption || ''} />
              </div>
            ) : (
              <div className="vdp-profile-dashed-empty">
                {tr('Фотография пока не выбрана.', 'No photo selected yet.')}
              </div>
            )}
          </>
        );

      case 'top_genres': {
        const list = topGenres.slice(0, 5);
        const maxCount = Math.max(1, ...list.map((g) => g.count));
        return (
          <>
            <h2 className="vdp-profile-card-title">{tr('Любимые жанры', 'Top genres')}</h2>
            {list.length === 0 ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Недостаточно данных о жанрах.', 'Not enough genre data yet.')}
              </div>
            ) : (
              <div className="vdp-pb-genres-list">
                {list.map((g) => {
                  const meta = TMDB_GENRE_NAMES[g.id];
                  const label = meta ? (lang === 'en' ? meta.en : meta.ru) : `#${g.id}`;
                  const pct = Math.max(10, Math.round((g.count / maxCount) * 100));
                  return (
                    <div key={g.id} className="vdp-pb-genre-row">
                      <div className="vdp-pb-genre-head">
                        <span>{label}</span>
                        <span className="vdp-pb-genre-count">{g.count}</span>
                      </div>
                      <div className="vdp-profile-ach-progress">
                        <div className="vdp-profile-ach-progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        );
      }

      case 'taste_match':
        return (
          <>
            <h2 className="vdp-profile-card-title">
              {tr('Совместимость вкусов', 'Taste compatibility')}
            </h2>
            {isOwner ? (
              <div className="vdp-pb-taste-owner-hint">
                <IconHeartHandshake size={20} stroke={1.75} />
                <span>
                  {tr(
                    'Гости вашего профиля увидят здесь процент совпадения оценок и ваши общие любимые фильмы.',
                    'Visitors to your profile will see your rating compatibility % and shared favorites here.'
                  )}
                </span>
              </div>
            ) : !currentUser ? (
              <div className="vdp-profile-dashed-empty">
                {tr('Войдите в аккаунт, чтобы сравнить вкусы.', 'Sign in to compare tastes.')}
              </div>
            ) : tasteMatch && tasteMatch.percent !== null ? (
              <div className="vdp-pb-taste-result">
                <div className="vdp-pb-taste-pct">{tasteMatch.percent}%</div>
                <div className="vdp-pb-taste-meta">
                  {tr(
                    `Совпадение по ${tasteMatch.totalShared} общим оценкам`,
                    `Based on ${tasteMatch.totalShared} shared ratings`
                  )}
                </div>
                {tasteMatch.shared.length > 0 && (
                  <div className="vdp-pb-taste-shared">
                    {tasteMatch.shared.map((s) => (
                      <button
                        key={s.mediaKey}
                        type="button"
                        className="vdp-pb-taste-chip"
                        disabled={!s.item}
                        onClick={() => s.item && onOpenDetail(s.item)}
                      >
                        <span>{s.title}</span>
                        <span className="vdp-pb-cand-score">
                          {s.ownerScore} / {s.viewerScore}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="vdp-profile-dashed-empty">
                {tr(
                  'Пока нет общих оценённых тайтлов для сравнения.',
                  'No shared rated titles to compare yet.'
                )}
              </div>
            )}
          </>
        );

      case 'custom_note':
        return (
          <>
            <h2 className="vdp-profile-card-title">
              {isEditing
                ? tr('Свободная заметка', 'Custom note')
                : block.noteTitle?.trim() || tr('Заметка', 'Note')}
            </h2>
            {isEditing ? (
              <div className="vdp-pb-inline-form">
                <input
                  type="text"
                  className="vdp-profile-input"
                  maxLength={80}
                  placeholder={tr('Заголовок блока', 'Block title')}
                  value={block.noteTitle || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { noteTitle: e.target.value })}
                />
                <textarea
                  className="vdp-profile-input vdp-pb-textarea"
                  rows={4}
                  maxLength={600}
                  placeholder={tr('Текст, ссылки, список ожидаемого...', 'Text, links, watchlist...')}
                  value={block.noteBody || ''}
                  onChange={(e) => handleUpdateBlock(block.id, { noteBody: e.target.value })}
                />
              </div>
            ) : block.noteBody?.trim() ? (
              <p className="vdp-pb-note-body">{renderLinkifiedText(block.noteBody.trim())}</p>
            ) : (
              <div className="vdp-profile-dashed-empty">
                {tr('Заметка пуста.', 'Note is empty.')}
              </div>
            )}
          </>
        );

      case 'divider': {
        const isVertical = getColSpan(block) === 1 && getRowSpan(block) > 1;
        return (
          <div
            className={`vdp-pb-divider-wrap${isVertical ? ' is-vertical' : ''}`}
            aria-hidden="true"
          >
            <span className="vdp-pb-divider-line" />
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="vdp-pb-wrapper">
      {/* Owner Edit Toolbar */}
      {isOwner && (
        <div className="vdp-pb-toolbar">
          {!isEditing ? (
            <button
              type="button"
              className="vdp-pb-edit-trigger"
              onClick={startEditing}
            >
              <IconEdit size={15} stroke={1.9} />
              <span>{tr('Настроить блоки', 'Customize blocks')}</span>
            </button>
          ) : (
            <div className="vdp-pb-edit-bar">
              <div className="vdp-pb-edit-bar-left">
                <button
                  type="button"
                  className="vdp-pb-bar-btn primary-soft"
                  onClick={() => setShowAddCatalog((v) => !v)}
                >
                  <IconLayoutGridAdd size={15} stroke={2} />
                  <span>{tr('Добавить блок', 'Add block')}</span>
                </button>
                <button
                  type="button"
                  className="vdp-pb-bar-btn"
                  onClick={() => setDraftBlocks(DEFAULT_PROFILE_HOME_BLOCKS)}
                  title={tr('Вернуть стандартные 4 блока', 'Reset to default 4 blocks')}
                >
                  <IconRotateClockwise size={14} stroke={2} />
                  <span>{tr('Сбросить', 'Reset')}</span>
                </button>
              </div>
              <div className="vdp-pb-edit-bar-right">
                <button
                  type="button"
                  className="vdp-pb-bar-btn"
                  disabled={saving}
                  onClick={cancelEditing}
                >
                  {tr('Отмена', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="vdp-profile-gold-btn sm"
                  disabled={saving}
                  onClick={() => void handleSave()}
                >
                  <IconCheck size={15} stroke={2.2} />
                  <span>{saving ? tr('Сохранение...', 'Saving...') : tr('Сохранить', 'Save')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {saveError && <div className="vdp-pb-error">{saveError}</div>}

      {/* Block Catalog Picker */}
      {isEditing && showAddCatalog && (
        <div className="vdp-pb-catalog">
          <div className="vdp-pb-catalog-head">
            <span>{tr('Выберите блок для добавления', 'Choose a block to add')}</span>
            <button
              type="button"
              className="vdp-pb-icon-btn"
              onClick={() => setShowAddCatalog(false)}
              aria-label={tr('Закрыть', 'Close')}
            >
              <IconX size={15} />
            </button>
          </div>
          <div className="vdp-pb-catalog-grid">
            {BLOCK_CATALOG.map((meta) => {
              const IconComp = meta.icon;
              const alreadyAdded = !meta.allowMultiple && draftBlocks.some((b) => b.type === meta.type);
              return (
                <button
                  key={meta.type}
                  type="button"
                  className={`vdp-pb-catalog-item${alreadyAdded ? ' is-added' : ''}`}
                  disabled={alreadyAdded || draftBlocks.length >= 20}
                  onClick={() => handleAddBlock(meta)}
                >
                  <div className="vdp-pb-catalog-icon">
                    <IconComp size={17} stroke={1.85} />
                  </div>
                  <div className="vdp-pb-catalog-text">
                    <div className="vdp-pb-catalog-title">
                      {lang === 'en' ? meta.labelEn : meta.labelRu}
                    </div>
                    <div className="vdp-pb-catalog-desc">
                      {lang === 'en' ? meta.descEn : meta.descRu}
                    </div>
                  </div>
                  <span className="vdp-pb-catalog-badge">
                    {alreadyAdded ? (
                      <IconCheck size={14} stroke={2.4} />
                    ) : (
                      <IconPlus size={14} stroke={2.2} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Modular 2-column Grid */}
      {activeBlocks.length === 0 ? (
        <div className="vdp-profile-dashed-empty">
          {isEditing
            ? tr('Нажмите «Добавить блок», чтобы собрать главную страницу профиля.', 'Click "Add block" to build your profile home page.')
            : tr('На главной странице профиля пока нет блоков.', 'No blocks on this profile yet.')}
        </div>
      ) : (
        <div
          ref={gridRef}
          className={`vdp-pb-grid${isEditing ? ' is-editing' : ''}${resizingBlockId ? ' is-resizing-any' : ''}`}
        >
          {/* Empty 4-col × N-row Drop Slots visible in Edit Mode for free placement */}
          {isEditing &&
            Array.from({ length: totalGridRows * 4 }, (_, cellIdx) => {
              const row = Math.floor(cellIdx / 4) + 1;
              const col = (cellIdx % 4) + 1;
              return (
                <div
                  key={`cell-${col}-${row}`}
                  className="vdp-pb-grid-cell"
                  style={{ gridColumn: col, gridRow: row }}
                  onDragOver={(e) => {
                    if (dragIndex === null || resizingBlockId) return;
                    e.preventDefault();
                    if (!dragOverCell || dragOverCell.col !== col || dragOverCell.row !== row) {
                      setDragOverCell({ col, row });
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && activeBlocks[dragIndex]) {
                      const dragged = activeBlocks[dragIndex];
                      setDraftBlocks((prev) => placeBlockAt(prev, dragged.id, col, row));
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                    setDragOverCell(null);
                  }}
                />
              );
            })}

          {/* Drop footprint preview */}
          {isEditing &&
            dragIndex !== null &&
            dragOverCell &&
            activeBlocks[dragIndex] &&
            (() => {
              const dragged = activeBlocks[dragIndex];
              const cs = getColSpan(dragged);
              const rs = getRowSpan(dragged);
              const previewCol = Math.max(1, Math.min(5 - cs, dragOverCell.col));
              return (
                <div
                  className="vdp-pb-drop-preview"
                  style={{
                    gridColumn: `${previewCol} / span ${cs}`,
                    gridRow: `${dragOverCell.row} / span ${rs}`,
                  }}
                  aria-hidden="true"
                />
              );
            })()}

          {activeBlocks.map((block, idx) => {
            const colSpan = getColSpan(block);
            const rowSpan = getRowSpan(block);
            const colStart = block.colStart || 1;
            const rowStart = block.rowStart || 1;
            const isThisResizing = resizingBlockId === block.id;
            return (
              <section
                key={block.id}
                className={`vdp-profile-card vdp-pb-card vdp-pb-col-${colSpan} vdp-pb-row-${rowSpan}${
                  block.type === 'watching_latest' ? ' vdp-pb-card-hero' : ''
                }${block.type === 'divider' ? ' vdp-pb-card-divider' : ''}${
                  dragOverIndex === idx ? ' is-drag-over' : ''
                }${isThisResizing ? ' is-resizing' : ''}`}
                style={
                  {
                    '--pb-col-span': colSpan,
                    '--pb-row-span': rowSpan,
                    gridColumn: `${colStart} / span ${colSpan}`,
                    gridRow: `${rowStart} / span ${rowSpan}`,
                  } as React.CSSProperties
                }
                draggable={isEditing && !resizingBlockId}
                onDragStart={() => {
                  if (resizingBlockId) return;
                  setDragIndex(idx);
                }}
                onDragOver={(e) => {
                  if (!isEditing || resizingBlockId) return;
                  e.preventDefault();
                  if (dragOverIndex !== idx) setDragOverIndex(idx);
                  if (dragOverCell) setDragOverCell(null);
                }}
                onDragLeave={() => {
                  if (dragOverIndex === idx) setDragOverIndex(null);
                }}
                onDrop={(e) => {
                  if (resizingBlockId) return;
                  e.preventDefault();
                  if (dragIndex !== null) handleDropSwap(dragIndex, idx);
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDragOverCell(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDragOverCell(null);
                }}
              >
                {isEditing && (
                  <div className="vdp-pb-card-controls">
                    <div className="vdp-pb-ctrl-left">
                      <span className="vdp-pb-drag-handle" title={tr('Перетащить на любую ячейку', 'Drag to any cell')}>
                        <IconGripVertical size={15} stroke={1.9} />
                      </span>
                      <button
                        type="button"
                        className="vdp-pb-size-badge"
                        onClick={() => handleToggleSpan(block.id)}
                        title={tr(
                          'Размер (колонки × строки) — тяните за край или нажмите',
                          'Size (cols × rows) — drag edge or click'
                        )}
                      >
                        {colSpan}×{rowSpan}
                      </button>
                    </div>
                    <div className="vdp-pb-ctrl-actions">
                      <button
                        type="button"
                        className="vdp-pb-icon-btn"
                        disabled={colStart <= 1}
                        onClick={() => handleMoveCell(block, -1, 0)}
                        title={tr('Сдвинуть влево', 'Move left')}
                      >
                        <IconArrowLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="vdp-pb-icon-btn"
                        disabled={colStart + colSpan - 1 >= 4}
                        onClick={() => handleMoveCell(block, 1, 0)}
                        title={tr('Сдвинуть вправо', 'Move right')}
                      >
                        <IconArrowRight size={14} />
                      </button>
                      <button
                        type="button"
                        className="vdp-pb-icon-btn"
                        disabled={rowStart <= 1}
                        onClick={() => handleMoveCell(block, 0, -1)}
                        title={tr('Сдвинуть выше', 'Move up')}
                      >
                        <IconArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="vdp-pb-icon-btn"
                        onClick={() => handleMoveCell(block, 0, 1)}
                        title={tr('Сдвинуть ниже', 'Move down')}
                      >
                        <IconArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="vdp-pb-icon-btn"
                        onClick={() => handleToggleSpan(block.id)}
                        title={tr('Изменить ширину (1–4 колонки)', 'Cycle width (1–4 cols)')}
                      >
                        {colSpan === 4 ? (
                          <IconArrowsMinimize size={14} />
                        ) : (
                          <IconArrowsMaximize size={14} />
                        )}
                      </button>
                      <button
                        type="button"
                        className="vdp-pb-icon-btn danger"
                        onClick={() => handleRemoveBlock(block.id)}
                        title={tr('Удалить блок', 'Remove block')}
                      >
                        <IconX size={14} />
                      </button>
                    </div>
                  </div>
                )}

                <div className="vdp-pb-card-body">{renderBlockInner(block)}</div>

                {/* Window-like Edge & Corner Resize Handles in Edit Mode */}
                {isEditing && (
                  <>
                    <div
                      className="vdp-pb-resize-e"
                      onPointerDown={(e) => startResize(e, block, 'x')}
                      title={tr('Тяните вправо/влево (1–4 колонки)', 'Drag horizontally (1–4 cols)')}
                    />
                    <div
                      className="vdp-pb-resize-s"
                      onPointerDown={(e) => startResize(e, block, 'y')}
                      title={tr('Тяните вверх/вниз (1–3 строки)', 'Drag vertically (1–3 rows)')}
                    />
                    <div
                      className="vdp-pb-resize-se"
                      onPointerDown={(e) => startResize(e, block, 'xy')}
                      title={tr('Тяните за угол, чтобы менять размер', 'Drag corner to resize')}
                    />
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
