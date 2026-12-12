import { describe, expect, it } from 'vitest';
import {
  buildTorrentHlsUrl,
  buildTorrentStreamUrl,
  extractVoiceoverLabel,
  getAvailableLanguages,
  getAvailableTranscodeHeights,
  isHeavyCodecStream,
  LANGUAGE_LABELS,
  matchesContainerAudioLang,
  parseLanguages,
  pickBestStream,
  selectAniLibriaRelease,
  type ResolvedTorrentStream,
} from './torrentResolver';

describe('torrentResolver language detection', () => {
  it('labels ja as Японский without false (Оригинал) suffix', () => {
    expect(LANGUAGE_LABELS.ja).toBe('Японский');
    expect(extractVoiceoverLabel('Some.Movie.2024.JPN.1080p.mkv', 'ja')).toBe('Японский');
  });

  it('does not treat Dual Audio or generic group/title words as Japanese for non-anime movies', () => {
    expect(
      parseLanguages('Inception.2010.1080p.BluRay.Dual.Audio.x264', 'Inception.mkv', false)
    ).toEqual(['en']);

    expect(
      parseLanguages('🇷🇺 Интерстеллар Dual Audio Дубляж', 'Interstellar.mkv', false)
    ).toEqual(['ru', 'en']);

    expect(
      parseLanguages('City.of.Ember.2008.1080p.Multi.Subs', 'City.of.Ember.mkv', false)
    ).toEqual(['en']);

    expect(
      parseLanguages('Judas.and.the.Black.Messiah.2021.1080p.BluRay', 'Judas.mkv', false)
    ).toEqual(['en']);
  });

  it('detects Japanese for anime Dual Audio / anime trackers and explicit Japanese tags', () => {
    expect(
      parseLanguages('[SubsPlease] Frieren - 01 (1080p) [Multiple Subtitle]', 'Frieren.mkv', true)
    ).toEqual(['ja']);

    expect(
      parseLanguages('Anime.Movie.1080p.Dual.Audio.HEVC', 'Anime.mkv', true)
    ).toEqual(['ja', 'en']);

    expect(
      parseLanguages('Godzilla Minus One 2023 1080p 🇯🇵 JPN', 'Godzilla.mkv', false)
    ).toEqual(['ja']);

    expect(
      parseLanguages(
        '[Erai-raws] hyakkano - 01 ~ 12 [1080p][BATCH][Multiple Subtitle] [ENG][POR-BR][SPA-LA][SPA][ARA][FRE][GER][ITA][RUS][IND][MAY]\n👤 6 💾 1.32 GB ⚙️ NyaaSi\nMulti Subs / 🇬🇧 / 🇷🇺 / 🇩🇪',
        '[Erai-raws] hyakkano - 01 [1080p][Multiple Subtitle].mkv',
        true
      )
    ).toEqual(['ja']);

    expect(
      parseLanguages(
        '[Trix] Hyakkano S01 [Dual Audio] [Multi Subs] (1080p AV1)\n👤 42 💾 169 MB ⚙️ NyaaSi\nDubbed / Multi Subs / Dual Audio / 🇬🇧 / 🇷🇺 / 🇩🇪',
        '[Trix] Hyakkano - S01E01 [Dual Audio].mkv',
        true
      )
    ).toEqual(['ja', 'en']);

    expect(
      parseLanguages(
        'Сто девушек которые очень сильно тебя любят [RUS(ext/int) JAP+Sub] [2023 BDRip] [1080p]\n👤 28 💾 1.19 GB ⚙️ Rutracker\n🇬🇧 / 🇷🇺',
        'hyakkano 01.mkv',
        true
      )
    ).toContain('ru');
  });

  it('detects German dubs/releases and ignores German-subtitle-only releases', () => {
    expect(LANGUAGE_LABELS.de).toBe('Немецкий');

    expect(
      parseLanguages('Dune.Part.Two.2024.German.DL.1080p.WEB-DL.x264\n🇩🇪 / 🇬🇧', 'Dune.mkv', false)
    ).toEqual(['de', 'en']);

    expect(
      parseLanguages('Dark.S01E01.1080p.GERMAN.WEB.x264', 'Dark.S01E01.mkv', false)
    ).toEqual(['de']);

    expect(
      parseLanguages('Frieren.S01E01.1080p.GerDub.Multi.Subs.x264', 'Frieren.mkv', true)
    ).toEqual(['de']);

    expect(
      parseLanguages('Frieren.S01E01.1080p.Dual.Audio.GerDub.JPN', 'Frieren.mkv', true)
    ).toEqual(['de', 'ja']);

    expect(
      parseLanguages('[Group] Frieren - 01 [1080p][GerDub][GerSub]', 'Frieren.mkv', true)
    ).toEqual(['de']);

    expect(
      parseLanguages('[SubsPlease] Frieren - 01 (1080p) [GerSub]', 'Frieren.mkv', true)
    ).toEqual(['ja']);

    expect(
      parseLanguages('Movie.2024.1080p.BluRay.German.Subbed.x264', 'Movie.mkv', false)
    ).toEqual(['en']);

    expect(
      parseLanguages('Anime.S01E01.1080p.GerSub\n🇩🇪', 'Anime.mkv', true)
    ).toEqual(['en']);
  });

  it('matches German container audio tracks without false positives on Spanish "de"', () => {
    expect(matchesContainerAudioLang({ audioIndex: 0, codec: 'aac', lang: 'deu', title: '' }, 'de')).toBe(true);
    expect(matchesContainerAudioLang({ audioIndex: 1, codec: 'ac3', lang: 'de-DE', title: 'Deutsch' }, 'de')).toBe(true);
    expect(matchesContainerAudioLang({ audioIndex: 2, codec: 'aac', lang: 'und', title: 'Немецкий (Дубляж)' }, 'de')).toBe(true);
    expect(matchesContainerAudioLang({ audioIndex: 3, codec: 'aac', lang: 'spa', title: 'Audio de España' }, 'de')).toBe(false);
    expect(matchesContainerAudioLang({ audioIndex: 4, codec: 'aac', lang: 'deu', title: 'Peppermint (Внешняя)' }, 'ru')).toBe(false);

    expect(getAvailableLanguages([], ['pl', 'de', 'ru'])).toEqual(['ru', 'de', 'pl']);
  });
});

describe('selectAniLibriaRelease', () => {
  const tokyoRevengersReleases = [
    {
      id: 8965,
      year: 2021,
      season: { value: 'spring' },
      type: { value: 'TV' },
      name: { main: 'Токийские мстители', english: 'Tokyo Revengers' },
      alias: 'tokyo-revengers',
    },
    {
      id: 9331,
      year: 2023,
      season: { value: 'winter' },
      type: { value: 'TV' },
      name: {
        main: 'Токийские мстители: Рождественская битва',
        english: 'Tokyo Revengers: Seiya Kessen-hen',
      },
      alias: 'tokyo-revengers-seiya-kessen-hen',
    },
    {
      id: 9545,
      year: 2023,
      season: { value: 'autumn' },
      type: { value: 'TV' },
      name: {
        main: 'Токийские мстители: Поднебесье',
        english: 'Tokyo Revengers: Tenjiku-hen',
      },
      alias: 'tokyo-revengers-tenjiku-hen',
    },
    {
      id: 10303,
      year: 2026,
      season: { value: 'autumn' },
      type: { value: 'TV' },
      name: {
        main: 'Токийские мстители: Арка Трёх Небожителей',
        english: 'Tokyo Revengers: Santen Sensou-hen',
      },
      alias: 'tokyo-revengers-santen-sensou-hen',
    },
  ];

  it('matches each Tokyo Revengers season accurately by airDate or chronological order', () => {
    const titles = ['Tokyo Revengers', 'Токийские мстители'];
    expect(selectAniLibriaRelease(tokyoRevengersReleases, titles, true, 1, '2021-04-11')?.id).toBe(8965);
    expect(selectAniLibriaRelease(tokyoRevengersReleases, titles, true, 2, '2023-01-08')?.id).toBe(9331);
    expect(selectAniLibriaRelease(tokyoRevengersReleases, titles, true, 3, '2023-10-04')?.id).toBe(9545);
    expect(selectAniLibriaRelease(tokyoRevengersReleases, titles, true, 4)?.id).toBe(10303);
  });

  it('handles unordered AniLibria search results and filters out unrelated shows', () => {
    const demonSlayerReleases = [
      {
        id: 9406,
        year: 2023,
        season: { value: 'spring' },
        type: { value: 'TV' },
        name: {
          main: 'Клинок, Рассекающий Демонов: Деревня Кузнецов',
          english: 'Kimetsu no Yaiba: Katanakaji no Sato-hen',
        },
        alias: 'kimetsu-no-yaiba-katanakaji-no-sato-hen',
      },
      {
        id: 8325,
        year: 2019,
        season: { value: 'spring' },
        type: { value: 'TV' },
        name: { main: 'Клинок, рассекающий демонов', english: 'Kimetsu no Yaiba' },
        alias: 'kimetsu-no-yaiba',
      },
      {
        id: 9093,
        year: 2021,
        season: { value: 'autumn' },
        type: { value: 'TV' },
        name: {
          main: 'Клинок, Рассекающий Демонов: Квартал Красных Фонарей',
          english: 'Kimetsu no Yaiba: Yuukaku-hen',
        },
        alias: 'kimetsu-no-yaiba-yuukaku-hen',
      },
      {
        id: 8499,
        year: 2019,
        season: { value: 'autumn' },
        type: { value: 'TV' },
        name: { main: 'Клинок Бессмертного', english: 'Mugen no Juunin: Immortal' },
        alias: 'mugen-no-juunin-immortal',
      },
    ];
    const titles = ['Kimetsu no Yaiba', 'Клинок, рассекающий демонов'];
    expect(selectAniLibriaRelease(demonSlayerReleases, titles, true, 1)?.id).toBe(8325);
    expect(selectAniLibriaRelease(demonSlayerReleases, titles, true, 2)?.id).toBe(9093);
    expect(selectAniLibriaRelease(demonSlayerReleases, titles, true, 3)?.id).toBe(9406);
  });

  it('matches explicitly numbered seasons and never falls back to Season 1 when Season > 1 is missing', () => {
    const jjkReleases = [
      {
        id: 8789,
        year: 2020,
        season: { value: 'autumn' },
        type: { value: 'TV' },
        name: { main: 'Магическая битва', english: 'Jujutsu Kaisen' },
        alias: 'jujutsu-kaisen',
      },
      {
        id: 9470,
        year: 2023,
        season: { value: 'summer' },
        type: { value: 'TV' },
        name: { main: 'Магическая битва 2', english: 'JUJUTSU KAISEN Season 2' },
        alias: 'jujutsu-kaisen-season-2',
      },
    ];
    const titles = ['Jujutsu Kaisen', 'Магическая битва'];
    expect(selectAniLibriaRelease(jjkReleases, titles, true, 2)?.id).toBe(9470);
    expect(selectAniLibriaRelease([jjkReleases[0]], titles, true, 2)).toBeNull();
  });

  it('returns null when AniLibria returns unrelated titles from a loose query (e.g. Zom 100 for 100 Girlfriends)', () => {
    const unrelated100Releases = [
      {
        id: 2622,
        year: 2016,
        season: { value: 'summer' },
        type: { value: 'TV' },
        name: { main: 'Моб Психо 100', english: 'Mob Psycho 100' },
        alias: 'mob-psycho-100',
      },
      {
        id: 9484,
        year: 2023,
        season: { value: 'summer' },
        type: { value: 'TV' },
        name: {
          main: 'Предсмертный список зомби',
          english: 'Zom 100: Zombie ni Naru made ni Shitai 100 no Koto',
        },
        alias: 'zom-100-zombie-ni-naru-made-ni-shitai-100-no-koto',
      },
    ];
    const titles = [
      '100 девушек, которые очень-очень-очень-очень-очень сильно тебя любят',
      'The 100 Girlfriends Who Really, Really, Really, Really, Really Love You',
    ];
    expect(selectAniLibriaRelease(unrelated100Releases, titles, true, 1, '2023-10-08')).toBeNull();
    expect(selectAniLibriaRelease(unrelated100Releases, titles, true, 1)).toBeNull();
  });
});

describe('selectAniLibriaRelease JoJo parts', () => {
  const jojo = [
    { id: 8586, year: 2012, season: { value: 'autumn' }, type: { value: 'TV' }, name: { main: 'Невероятные приключения ДжоДжо', english: 'JoJo no Kimyou na Bouken [TV-1]' } },
    { id: 8682, year: 2014, season: { value: 'spring' }, type: { value: 'TV' }, name: { main: 'Невероятные приключения ДжоДжо: Рыцари звёздной пыли [ТВ-2]', english: 'JoJo no Kimyou na Bouken Part 3: Stardust Crusaders [TV-2]' } },
    { id: 7438, year: 2018, season: { value: 'autumn' }, type: { value: 'TV' }, name: { main: 'Невероятные приключения ДжоДжо: Золотой ветер', english: 'JoJo no Kimyou na Bouken: Ougon no Kaze' } },
    { id: 9097, year: 2021, season: { value: 'autumn' }, type: { value: 'ONA' }, name: { main: 'Невероятные приключения ДжоДжо: Каменный океан', english: 'JoJo no Kimyou na Bouken Part 6: Stone Ocean' } },
    { id: 10172, year: 2026, season: { value: 'spring' }, type: { value: 'ONA' }, name: { main: 'Невероятные приключения ДжоДжо: Гонка «Стальной шар»', english: 'Steel Ball Run: JoJo no Kimyou na Bouken' } },
  ];
  const titles = ["JoJo's Bizarre Adventure", 'JoJo no Kimyou na Bouken', 'Невероятные приключения ДжоДжо'];

  it('does not read "Part 6" as TMDB season 6', () => {
    expect(selectAniLibriaRelease(jojo, titles, true, 6)?.id).not.toBe(9097);
  });

  it('finds Steel Ball Run for season 6 by air date', () => {
    expect(selectAniLibriaRelease(jojo, titles, true, 6, '2026-04-10')?.id).toBe(10172);
  });
});

describe('pickBestStream lightness priority', () => {
  it('prefers light H.264/MP4 releases over HEVC/10bit releases at equal quality', () => {
    const hevcStream: ResolvedTorrentStream = {
      infoHash: '1'.repeat(40),
      title: 'Show S01E01 1080p HEVC 10bit x265',
      languages: ['ru'],
      quality: '1080p',
      seeders: 100,
      sizeText: '2.5 GB',
      sizeGb: 2.5,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };
    const h264Mp4Stream: ResolvedTorrentStream = {
      infoHash: '2'.repeat(40),
      title: 'Show S01E01 1080p WEB-DL H.264',
      languages: ['ru'],
      quality: '1080p',
      seeders: 30,
      sizeText: '1.4 GB',
      sizeGb: 1.4,
      isMp4: true,
      trackers: [],
      isDebridCached: true,
    };

    const picked = pickBestStream([hevcStream, h264Mp4Stream], 'ru', '1080p');
    expect(picked?.infoHash).toBe(h264Mp4Stream.infoHash);
  });

  it('prefers a 720p H.264 release over a 1080p HEVC one the server would have to transcode', () => {
    const hevc1080: ResolvedTorrentStream = {
      infoHash: '3'.repeat(40),
      title: '[VCB-Studio] Show 01 [BDRip 1080p x265 FLAC]',
      languages: ['ru'],
      quality: '1080p',
      seeders: 200,
      sizeText: '1.5 GB',
      sizeGb: 1.5,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };
    const h264720: ResolvedTorrentStream = {
      infoHash: '4'.repeat(40),
      title: 'Show - 01 (BDRip 720p x264)',
      languages: ['ru'],
      quality: '720p',
      seeders: 20,
      sizeText: '600 MB',
      sizeGb: 0.6,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };

    expect(pickBestStream([hevc1080, h264720], 'ru', '1080p')?.infoHash).toBe(h264720.infoHash);
  });

  it('prefers a cached HEVC release over an uncached H.264 one (TorBox download can take hours)', () => {
    const cachedHevc: ResolvedTorrentStream = {
      infoHash: '6'.repeat(40),
      title: 'Show 01 1080p x265',
      languages: ['ru'],
      quality: '1080p',
      seeders: 5,
      sizeText: '1 GB',
      sizeGb: 1,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
      debridUrl: 'https://torrentio.strem.fun/resolve/torbox/k/6/x/0/Show.01.mkv',
      hasConfirmedRuAudio: false,
      hasExternalAudio: true,
    };
    const uncachedH264: ResolvedTorrentStream = {
      infoHash: '7'.repeat(40),
      title: 'Show 01 1080p x264',
      languages: ['ru'],
      quality: '1080p',
      seeders: 50,
      sizeText: '1 GB',
      sizeGb: 1,
      isMp4: false,
      trackers: [],
      isDebridCached: false,
      hasConfirmedRuAudio: true,
    };
    expect(pickBestStream([uncachedH264, cachedHevc], 'ru', '1080p')?.infoHash).toBe(cachedHevc.infoHash);
  });

  it('still returns an HEVC release when nothing lighter exists', () => {
    const hevcOnly: ResolvedTorrentStream = {
      infoHash: '5'.repeat(40),
      title: 'Show 01 1080p HEVC',
      languages: ['ru'],
      quality: '1080p',
      seeders: 5,
      sizeText: '1 GB',
      sizeGb: 1,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };
    expect(pickBestStream([hevcOnly], 'ru', '1080p')?.infoHash).toBe(hevcOnly.infoHash);
  });

  it('flags AVC-YUV420P10 and hyphenated 10-bit releases as heavy and prefers lighter WEB-DL over 10GB+ BDRip', () => {
    const bd10bit: ResolvedTorrentStream = {
      infoHash: '8'.repeat(40),
      title: '[UQW] Toradora! - Ep08 [BD 1080p AVC-YUV420P10 FLAC].mkv',
      languages: ['ru'],
      quality: '1080p',
      seeders: 120,
      sizeText: '2.1 GB',
      sizeGb: 2.1,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };
    const bd10gb: ResolvedTorrentStream = {
      infoHash: '9'.repeat(40),
      title: 'Frozen.II.2019.BDRip.1080p.H.264.mkv',
      languages: ['ru'],
      quality: '1080p',
      seeders: 90,
      sizeText: '10.1 GB',
      sizeGb: 10.1,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };
    const webDlLight: ResolvedTorrentStream = {
      infoHash: 'a'.repeat(40),
      title: 'Frozen.II.2019.WEB-DL.1080p.H.264.mkv',
      languages: ['ru'],
      quality: '1080p',
      seeders: 40,
      sizeText: '3.9 GB',
      sizeGb: 3.9,
      isMp4: false,
      trackers: [],
      isDebridCached: true,
    };

    expect(isHeavyCodecStream(bd10bit)).toBe(true);
    expect(isHeavyCodecStream({ ...bd10bit, title: 'Show.1080p.10-bit.x264' })).toBe(true);
    expect(pickBestStream([bd10bit, webDlLight], 'ru', '1080p')?.infoHash).toBe(webDlLight.infoHash);
    expect(pickBestStream([bd10gb, webDlLight], 'ru', '1080p')?.infoHash).toBe(webDlLight.infoHash);
  });
});

describe('buildTorrentHlsUrl and buildTorrentStreamUrl maxHeight', () => {
  const sampleStream: ResolvedTorrentStream = {
    infoHash: 'a'.repeat(40),
    title: 'Movie 2026 1080p WEB-DL',
    languages: ['ru'],
    quality: '1080p',
    seeders: 42,
    sizeText: '4.2 GB',
    sizeGb: 4.2,
    isMp4: false,
    trackers: [],
    isDebridCached: true,
  };

  it('includes transcode=1 and maxHeight when forced quality reduction is requested', () => {
    const hls360 = buildTorrentHlsUrl(sampleStream, 'ru', 120, undefined, undefined, undefined, undefined, false, 360);
    expect(hls360).toContain('transcode=1');
    expect(hls360).toContain('maxHeight=360');
    expect(hls360).toContain('start=120');

    const stream480 = buildTorrentStreamUrl(sampleStream, 'ru', 0, undefined, undefined, undefined, undefined, false, 480);
    expect(stream480).toContain('transcode=1');
    expect(stream480).toContain('maxHeight=480');

    const hls144 = buildTorrentHlsUrl(sampleStream, 'ru', 0, undefined, undefined, undefined, undefined, false, 144);
    expect(hls144).toContain('transcode=1');
    expect(hls144).toContain('maxHeight=144');
  });

  it('omits maxHeight and transcode when maxHeight is null and forceTranscode is false', () => {
    const hlsOrig = buildTorrentHlsUrl(sampleStream, 'ru', 0, undefined, undefined, undefined, undefined, false, null);
    expect(hlsOrig).not.toContain('maxHeight=');
    expect(hlsOrig).not.toContain('transcode=1');
  });
});

describe('getAvailableTranscodeHeights', () => {
  it('offers all transcode presets when only 1080p/4K native releases exist', () => {
    expect(getAvailableTranscodeHeights(['4K', '1080p'])).toEqual([720, 480, 360, 240, 144]);
    expect(getAvailableTranscodeHeights(['1080p'])).toEqual([720, 480, 360, 240, 144]);
  });

  it('omits 720p transcode when a native 720p release already exists', () => {
    expect(getAvailableTranscodeHeights(['1080p', '720p'])).toEqual([480, 360, 240, 144]);
  });

  it('omits 720p and 480p transcode when a native 480p release already exists', () => {
    expect(getAvailableTranscodeHeights(['1080p', '480p'])).toEqual([360, 240, 144]);
    expect(getAvailableTranscodeHeights(['1080p', '720p', '480p'])).toEqual([360, 240, 144]);
  });
});

describe('pickBestStream strictQuality mode', () => {
  const mk = (hashChar: string, quality: '4K' | '1080p' | '720p', sizeText: string, cached = true): ResolvedTorrentStream => ({
    infoHash: hashChar.repeat(40),
    title: `Movie ${quality} WEB-DL H.264`,
    languages: ['ru'],
    quality,
    seeders: 50,
    sizeText,
    sizeGb: parseFloat(sizeText),
    isMp4: true,
    trackers: [],
    isDebridCached: cached,
  });

  it('returns distinct per-tier streams and sizes instead of collapsing to the cached 1080p release', () => {
    const s4k = mk('1', '4K', '14.5 GB', false);
    const s1080 = mk('2', '1080p', '4.02 GB', true);
    const s720 = mk('3', '720p', '1.85 GB', false);
    const pool = [s4k, s1080, s720];

    expect(pickBestStream(pool, 'ru', '4K', undefined, true)?.sizeText).toBe('14.5 GB');
    expect(pickBestStream(pool, 'ru', '1080p', undefined, true)?.sizeText).toBe('4.02 GB');
    expect(pickBestStream(pool, 'ru', '720p', undefined, true)?.sizeText).toBe('1.85 GB');
    expect(pickBestStream(pool, 'ru', '480p', undefined, true)).toBeNull();
  });
});
