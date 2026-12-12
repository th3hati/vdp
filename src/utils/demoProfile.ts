import type { CubCatalogItem } from './torrentResolver';
import type { PublicUserProfile } from './profileSync';
import type { FriendRecord } from './friendsSync';

export const DEMO_QWERTY_UID = 'demo-qwerty';
export const DEMO_QWERTY_USERNAME = 'qwerty';

const makeSvgAvatar = (bg1: string, bg2: string, glyph: string, textColor = '#ffffff'): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><text x="60" y="72" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="44" fill="${textColor}">${glyph}</text></svg>`
  )}`;

const DEMO_ITEMS: Record<string, CubCatalogItem> = {
  aot: {
    id: 1429,
    name: 'Атака титанов',
    original_name: 'Attack on Titan',
    media_type: 'tv',
    poster_path: '/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg',
    first_air_date: '2013-04-07',
    vote_average: 8.7,
  },
  frieren: {
    id: 209867,
    name: 'Провожающая в последний путь Фрирен',
    original_name: "Frieren: Beyond Journey's End",
    media_type: 'tv',
    poster_path: '/dqZENchTd7lp5zht7BdlqM7RBhD.jpg',
    first_air_date: '2023-09-29',
    vote_average: 8.9,
  },
  jjk: {
    id: 95479,
    name: 'Магическая битва',
    original_name: 'Jujutsu Kaisen',
    media_type: 'tv',
    poster_path: '/hFWP5HkbVEe40hrXgtCeQxoccHE.jpg',
    first_air_date: '2020-10-03',
    vote_average: 8.6,
  },
  dune2: {
    id: 693134,
    title: 'Дюна: Часть вторая',
    original_title: 'Dune: Part Two',
    media_type: 'movie',
    poster_path: '/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    release_date: '2024-02-27',
    vote_average: 8.2,
  },
  interstellar: {
    id: 157336,
    title: 'Интерстеллар',
    original_title: 'Interstellar',
    media_type: 'movie',
    poster_path: '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    release_date: '2014-11-05',
    vote_average: 8.4,
  },
  spiderverse: {
    id: 569094,
    title: 'Человек-паук: Паутина вселенных',
    original_title: 'Spider-Man: Across the Spider-Verse',
    media_type: 'movie',
    poster_path: '/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg',
    release_date: '2023-05-31',
    vote_average: 8.4,
  },
  ratatouille: {
    id: 2062,
    title: 'Рататуй',
    original_title: 'Ratatouille',
    media_type: 'movie',
    poster_path: '/t3vaWRPSf6WjDSamIkKDs1iQWna.jpg',
    release_date: '2007-06-28',
    vote_average: 7.8,
  },
  breakingBad: {
    id: 1396,
    name: 'Во все тяжкие',
    original_name: 'Breaking Bad',
    media_type: 'tv',
    poster_path: '/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg',
    first_air_date: '2008-01-20',
    vote_average: 8.9,
  },
  inception: {
    id: 27205,
    title: 'Начало',
    original_title: 'Inception',
    media_type: 'movie',
    poster_path: '/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg',
    release_date: '2010-07-15',
    vote_average: 8.4,
  },
  darkKnight: {
    id: 155,
    title: 'Тёмный рыцарь',
    original_title: 'The Dark Knight',
    media_type: 'movie',
    poster_path: '/qJ2tW6WMUDux911r6m7haRef0WH.jpg',
    release_date: '2008-07-16',
    vote_average: 8.5,
  },
  arcane: {
    id: 94605,
    name: 'Аркейн',
    original_name: 'Arcane',
    media_type: 'tv',
    poster_path: '/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg',
    first_air_date: '2021-11-06',
    vote_average: 8.7,
  },
  cyberpunk: {
    id: 105248,
    name: 'Киберпанк: Бегущие по краю',
    original_name: 'Cyberpunk: Edgerunners',
    media_type: 'tv',
    poster_path: '/7jSWOc6jWSw5hZ78HB8Hw3pJxuk.jpg',
    first_air_date: '2022-09-13',
    vote_average: 8.6,
  },
};

export function isDemoQwertyIdentifier(idOrUsername?: string | null): boolean {
  const norm = String(idOrUsername || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  return norm === DEMO_QWERTY_USERNAME || norm === DEMO_QWERTY_UID;
}

export function isDemoFriendUid(uid?: string | null): boolean {
  return Boolean(uid && uid.startsWith('demo-friend-'));
}

export function buildDemoQwertyProfile(): PublicUserProfile {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  return {
    uid: DEMO_QWERTY_UID,
    username: DEMO_QWERTY_USERNAME,
    displayName: 'Qwerty',
    photoURL: makeSvgAvatar('#f5b400', '#9333ea', 'Q'),
    bannerURL: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 320"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3b2667"/><stop offset="100%" stop-color="#17171b"/></linearGradient></defs><rect width="1200" height="320" fill="url(#b)"/></svg>'
    )}`,
    bio: 'Демо-профиль со всеми открытыми достижениями, друзьями, списками и оценками.',
    createdAt: now - 400 * day,
    updatedAt: now - 15 * 1000,
    online: true,
    privacy: {
      showHistory: true,
      showRatings: true,
      showFriends: true,
    },
    stats: {
      episodesWatched: 412,
      achievementsCount: 16,
      watchHours: 184,
      titlesCount: 218,
      favoritesCount: 24,
      ratingsCount: 54,
      watchingCount: 12,
      plannedCount: 38,
      completedCount: 156,
      droppedCount: 12,
      activeDays: 140,
      streakDays: 365,
      weekMinutes: 465,
      weeklyActivity: [45, 90, 30, 110, 65, 80, 45],
      categoriesSummary: [
        { id: 'demo-cat-1', name: 'Шедевры', count: 14 },
        { id: 'demo-cat-2', name: 'На выходные', count: 10 },
      ],
      hasTenRating: true,
      hasNightWatch: true,
      hasEarlyWatch: true,
      visitedCreator: true,
    },
    recentHistory: [
      {
        mediaKey: 'tv:209867',
        item: DEMO_ITEMS.frieren,
        isSeries: true,
        season: 1,
        episode: 20,
        currentTime: 1120,
        duration: 1440,
        updatedAt: now - 25 * 60 * 1000,
      },
      {
        mediaKey: 'movie:693134',
        item: DEMO_ITEMS.dune2,
        isSeries: false,
        season: 1,
        episode: 1,
        currentTime: 6420,
        duration: 9960,
        updatedAt: now - 4 * hour,
      },
      {
        mediaKey: 'tv:1429',
        item: DEMO_ITEMS.aot,
        isSeries: true,
        season: 4,
        episode: 12,
        currentTime: 1410,
        duration: 1440,
        updatedAt: now - day - 2 * hour,
      },
      {
        mediaKey: 'movie:157336',
        item: DEMO_ITEMS.interstellar,
        isSeries: false,
        season: 1,
        episode: 1,
        currentTime: 9900,
        duration: 10140,
        updatedAt: now - 2 * day,
      },
      {
        mediaKey: 'tv:94605',
        item: DEMO_ITEMS.arcane,
        isSeries: true,
        season: 2,
        episode: 6,
        currentTime: 2210,
        duration: 2460,
        updatedAt: now - 3 * day,
      },
      {
        mediaKey: 'movie:569094',
        item: DEMO_ITEMS.spiderverse,
        isSeries: false,
        season: 1,
        episode: 1,
        currentTime: 8200,
        duration: 8400,
        updatedAt: now - 5 * day,
      },
    ],
    recentRatings: [
      { mediaKey: 'movie:157336', score: 10, item: DEMO_ITEMS.interstellar, title: 'Интерстеллар', isSeries: false },
      { mediaKey: 'tv:209867', score: 10, item: DEMO_ITEMS.frieren, title: 'Провожающая в последний путь Фрирен', isSeries: true },
      { mediaKey: 'tv:1396', score: 10, item: DEMO_ITEMS.breakingBad, title: 'Во все тяжкие', isSeries: true },
      { mediaKey: 'movie:569094', score: 10, item: DEMO_ITEMS.spiderverse, title: 'Человек-паук: Паутина вселенных', isSeries: false },
      { mediaKey: 'tv:1429', score: 9, item: DEMO_ITEMS.aot, title: 'Атака титанов', isSeries: true },
      { mediaKey: 'movie:693134', score: 9, item: DEMO_ITEMS.dune2, title: 'Дюна: Часть вторая', isSeries: false },
      { mediaKey: 'tv:94605', score: 9, item: DEMO_ITEMS.arcane, title: 'Аркейн', isSeries: true },
      { mediaKey: 'movie:155', score: 8, item: DEMO_ITEMS.darkKnight, title: 'Тёмный рыцарь', isSeries: false },
      { mediaKey: 'movie:27205', score: 8, item: DEMO_ITEMS.inception, title: 'Начало', isSeries: false },
      { mediaKey: 'tv:105248', score: 8, item: DEMO_ITEMS.cyberpunk, title: 'Киберпанк: Бегущие по краю', isSeries: true },
      { mediaKey: 'tv:95479', score: 7, item: DEMO_ITEMS.jjk, title: 'Магическая битва', isSeries: true },
      { mediaKey: 'movie:2062', score: 6, item: DEMO_ITEMS.ratatouille, title: 'Рататуй', isSeries: false },
    ],
  };
}

export function buildDemoQwertyFriends(): FriendRecord[] {
  const now = Date.now();
  const min = 60 * 1000;
  const hour = 60 * min;
  const day = 24 * hour;

  const baseStats = {
    episodesWatched: 84,
    achievementsCount: 3,
    watchHours: 46,
    titlesCount: 42,
    favoritesCount: 8,
    ratingsCount: 11,
    watchingCount: 4,
    plannedCount: 12,
    completedCount: 24,
    droppedCount: 2,
    activeDays: 14,
    streakDays: 4,
    weekMinutes: 190,
    weeklyActivity: [20, 35, 15, 40, 25, 30, 25],
    categoriesSummary: [],
  };

  return [
    {
      uid: 'demo-friend-k3zflit',
      addedAt: now - 45 * day,
      profile: {
        uid: 'demo-friend-k3zflit',
        username: 'k3zflit_demo',
        displayName: 'k3ZFLIT',
        photoURL: makeSvgAvatar('#27272f', '#121216', 'K'),
        bannerURL: 'linear-gradient(135deg, #2d1b2e 0%, #141418 100%)',
        bio: 'Смотрю аниме и сериалы.',
        createdAt: now - 90 * day,
        updatedAt: now - 30 * 1000,
        online: true,
        stats: baseStats,
        recentHistory: [
          {
            mediaKey: 'tv:1429',
            item: DEMO_ITEMS.aot,
            isSeries: true,
            season: 4,
            episode: 12,
            currentTime: 840,
            duration: 1440,
            updatedAt: now - 60 * 1000,
          },
          {
            mediaKey: 'tv:209867',
            item: DEMO_ITEMS.frieren,
            isSeries: true,
            season: 1,
            episode: 19,
            currentTime: 1320,
            duration: 1440,
            updatedAt: now - 2 * day,
          },
        ],
        recentRatings: [],
        privacy: { showHistory: true, showRatings: true, showFriends: true },
      },
    },
    {
      uid: 'demo-friend-lev',
      addedAt: now - 30 * day,
      profile: {
        uid: 'demo-friend-lev',
        username: 'lev_demo',
        displayName: 'Lev',
        photoURL: makeSvgAvatar('#0ea5e9', '#1d4ed8', 'L'),
        bannerURL: 'linear-gradient(135deg, #0f2942 0%, #141418 100%)',
        bio: 'Люблю фэнтези и научную фантастику.',
        createdAt: now - 80 * day,
        updatedAt: now - 45 * 1000,
        online: true,
        stats: baseStats,
        recentHistory: [
          {
            mediaKey: 'tv:209867',
            item: DEMO_ITEMS.frieren,
            isSeries: true,
            season: 1,
            episode: 20,
            currentTime: 610,
            duration: 1440,
            updatedAt: now - 90 * 1000,
          },
          {
            mediaKey: 'movie:693134',
            item: DEMO_ITEMS.dune2,
            isSeries: false,
            season: 1,
            episode: 1,
            currentTime: 9800,
            duration: 9960,
            updatedAt: now - 3 * day,
          },
        ],
        recentRatings: [],
        privacy: { showHistory: true, showRatings: true, showFriends: true },
      },
    },
    {
      uid: 'demo-friend-akira',
      addedAt: now - 25 * day,
      profile: {
        uid: 'demo-friend-akira',
        username: 'akira_demo',
        displayName: 'Akira',
        photoURL: makeSvgAvatar('#6366f1', '#4338ca', 'A'),
        bannerURL: 'linear-gradient(135deg, #272255 0%, #141418 100%)',
        bio: 'В поисках хорошего тайтла на вечер.',
        createdAt: now - 70 * day,
        updatedAt: now - 20 * 1000,
        online: true,
        stats: baseStats,
        recentHistory: [
          {
            mediaKey: 'tv:95479',
            item: DEMO_ITEMS.jjk,
            isSeries: true,
            season: 2,
            episode: 8,
            currentTime: 1380,
            duration: 1440,
            updatedAt: now - day,
          },
          {
            mediaKey: 'tv:1429',
            item: DEMO_ITEMS.aot,
            isSeries: true,
            season: 4,
            episode: 11,
            currentTime: 1400,
            duration: 1440,
            updatedAt: now - 2 * day,
          },
        ],
        recentRatings: [],
        privacy: { showHistory: true, showRatings: true, showFriends: true },
      },
    },
    {
      uid: 'demo-friend-smallter',
      addedAt: now - 18 * day,
      profile: {
        uid: 'demo-friend-smallter',
        username: 'smallter_demo',
        displayName: 'smallter',
        photoURL: makeSvgAvatar('#f59e0b', '#b45309', 'S'),
        bannerURL: 'linear-gradient(135deg, #422b0b 0%, #141418 100%)',
        bio: 'Киноман.',
        createdAt: now - 60 * day,
        updatedAt: now - 3 * hour,
        online: false,
        stats: baseStats,
        recentHistory: [
          {
            mediaKey: 'movie:693134',
            item: DEMO_ITEMS.dune2,
            isSeries: false,
            season: 1,
            episode: 1,
            currentTime: 7200,
            duration: 9960,
            updatedAt: now - 3 * hour,
          },
        ],
        recentRatings: [],
        privacy: { showHistory: true, showRatings: true, showFriends: true },
      },
    },
    {
      uid: 'demo-friend-mira',
      addedAt: now - 10 * day,
      profile: {
        uid: 'demo-friend-mira',
        username: 'mira_demo',
        displayName: 'Mira_K',
        photoURL: makeSvgAvatar('#ec4899', '#be185d', 'M'),
        bannerURL: 'linear-gradient(135deg, #471630 0%, #141418 100%)',
        bio: 'Люблю мультфильмы и драмы.',
        createdAt: now - 50 * day,
        updatedAt: now - 2 * day,
        online: false,
        stats: baseStats,
        recentHistory: [
          {
            mediaKey: 'movie:693134',
            item: DEMO_ITEMS.dune2,
            isSeries: false,
            season: 1,
            episode: 1,
            currentTime: 9600,
            duration: 9960,
            updatedAt: now - 2 * day,
          },
        ],
        recentRatings: [],
        privacy: { showHistory: true, showRatings: true, showFriends: true },
      },
    },
  ];
}

export function findDemoProfileByIdOrSlug(idOrUsername?: string | null): PublicUserProfile | null {
  if (isDemoQwertyIdentifier(idOrUsername)) {
    return buildDemoQwertyProfile();
  }
  const norm = String(idOrUsername || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  if (!norm) return null;
  const friend = buildDemoQwertyFriends().find(
    (f) => f.uid.toLowerCase() === norm || f.profile?.username?.toLowerCase() === norm
  );
  return friend?.profile || null;
}
