import { describe, expect, it } from 'vitest';
import {
  buildKodikIframeUrl,
  filterMissingKodikOptions,
  formatKodikOptionDisplayLabel,
  isAllowedKodikEmbedUrl,
  normalizeKodikTranslationLabel,
  type KodikTranslationOption,
} from './kodik';
// @ts-ignore
import { sanitizeKodikEmbedUrl, selectKodikResultsForTarget } from '../../server/kodikProxy.js';

describe('Kodik fallback utilities', () => {
  it('normalizes studio labels and filters out voiceovers already present in native streams', () => {
    expect(normalizeKodikTranslationLabel('AniLibria.TV')).toBe('AniLibria');
    expect(normalizeKodikTranslationLabel('AniDUB')).toBe('AniDUB');
    expect(normalizeKodikTranslationLabel('Persona99')).toBe('Persona99');

    const kodikOptions: KodikTranslationOption[] = [
      {
        id: '1',
        translationId: 609,
        translationTitle: 'AniDUB',
        translationType: 'voice',
        normalizedLabel: 'AniDUB',
        embedUrl: 'https://kodik.info/serial/12345/hash/720p?season=1&episode=1&only_translations=609',
      },
      {
        id: '2',
        translationId: 610,
        translationTitle: 'AniLibria.TV',
        translationType: 'voice',
        normalizedLabel: 'AniLibria',
        embedUrl: 'https://kodik.info/serial/12346/hash/720p?season=1&episode=1&only_translations=610',
      },
      {
        id: '3',
        translationId: 800,
        translationTitle: 'Crunchyroll',
        translationType: 'subtitles',
        normalizedLabel: 'Crunchyroll',
        embedUrl: 'https://kodik.info/serial/12347/hash/720p?season=1&episode=1&only_translations=800',
      },
    ];

    // AniLibria and generic "Оригинал" exist in Torrentio; AniDUB + Subtitles are missing
    const missing = filterMissingKodikOptions(kodikOptions, ['AniLibria', 'Оригинал']);
    expect(missing.map((m) => `${m.normalizedLabel}:${m.translationType}`)).toEqual([
      'AniDUB:voice',
      'Crunchyroll:subtitles',
    ]);
    expect(formatKodikOptionDisplayLabel(missing[1], 'ru')).toBe('Crunchyroll (Субтитры)');
  });

  it('validates allowed Kodik embed hosts and appends start_from safely', () => {
    expect(isAllowedKodikEmbedUrl('https://kodik.info/serial/1/abc/720p')).toBe(true);
    expect(isAllowedKodikEmbedUrl('https://evil.example.com/serial/1/abc/720p')).toBe(false);
    expect(isAllowedKodikEmbedUrl('javascript:alert(1)')).toBe(false);

    expect(buildKodikIframeUrl('https://kodik.info/serial/1/abc/720p?season=1&episode=2', 125)).toBe(
      'https://kodik.info/serial/1/abc/720p?season=1&episode=2&start_from=125'
    );

    expect(
      sanitizeKodikEmbedUrl('//kodik.info/serial/100/xyz/720p', {
        isSeries: true,
        season: 1,
        episode: 5,
        translationId: 609,
      })
    ).toBe('https://kodik.info/serial/100/xyz/720p?season=1&episode=5&only_translations=609');
  });

  it('resolves split-season anime entries on Kodik (e.g. Kuroko Season 3 stored as separate 2015 entry)', () => {
    const rawItems = [
      {
        id: 'k-s1',
        type: 'anime-serial',
        title: 'Баскетбол Куроко',
        title_orig: 'Kuroko no Basuke',
        shikimori_id: '11771',
        year: 2012,
        link: '//kodik.info/serial/111/aaa/720p',
        translation: { id: 609, title: 'AniDUB', type: 'voice' },
        seasons: { '1': { link: '//kodik.info/serial/111/aaa/720p', episodes: { '1': '//kodik.info/e1' } } },
      },
      {
        id: 'k-s2',
        type: 'anime-serial',
        title: 'Баскетбол Куроко 2',
        title_orig: 'Kuroko no Basuke 2nd Season',
        shikimori_id: '16894',
        year: 2013,
        link: '//kodik.info/serial/222/bbb/720p',
        translation: { id: 609, title: 'AniDUB', type: 'voice' },
        seasons: { '1': { link: '//kodik.info/serial/222/bbb/720p', episodes: { '1': '//kodik.info/e1' } } },
      },
      {
        id: 'k-s3-voice',
        type: 'anime-serial',
        title: 'Баскетбол Куроко 3',
        title_orig: 'Kuroko no Basuke 3rd Season',
        shikimori_id: '24415',
        year: 2015,
        quality: 'BDRip 720p',
        link: '//kodik.info/serial/333/ccc/720p',
        translation: { id: 609, title: 'AniDUB', type: 'voice' },
        seasons: { '1': { link: '//kodik.info/serial/333/ccc/720p', episodes: { '1': '//kodik.info/e1' } } },
      },
      {
        id: 'k-s3-sub',
        type: 'anime-serial',
        title: 'Баскетбол Куроко 3',
        title_orig: 'Kuroko no Basuke 3rd Season',
        shikimori_id: '24415',
        year: 2015,
        link: '//kodik.info/serial/334/ddd/720p',
        translation: { id: 812, title: 'Субтитры', type: 'subtitles' },
        seasons: { '1': { link: '//kodik.info/serial/334/ddd/720p', episodes: { '1': '//kodik.info/e1' } } },
      },
    ];

    const selected = selectKodikResultsForTarget(rawItems, {
      isSeries: true,
      season: 3,
      episode: 1,
      searchTitles: ['Баскетбол Куроко', 'Kuroko no Basuke'],
      seasonYear: 2015,
    });

    expect(selected).toHaveLength(2);
    expect(selected[0]).toMatchObject({
      id: 'k-s3-voice',
      translationId: 609,
      translationTitle: 'AniDUB',
      translationType: 'voice',
      kodikSeason: 1,
      kodikEpisode: 1,
      embedUrl: 'https://kodik.info/serial/333/ccc/720p?season=1&episode=1&only_translations=609',
    });
    expect(selected[1]).toMatchObject({
      id: 'k-s3-sub',
      translationType: 'subtitles',
    });
  });

  it('rejects unrelated titles when requireTitleMatch is enabled on Kodik title-search fallback', () => {
    const unrelatedItems = [
      {
        id: 'k-zom100',
        type: 'anime-serial',
        title: 'Предсмертный список зомби',
        title_orig: 'Zom 100: Zombie ni Naru made ni Shitai 100 no Koto',
        year: 2023,
        link: '//kodik.info/serial/999/zzz/720p',
        translation: { id: 609, title: 'AniDUB', type: 'voice' },
        seasons: { '1': { link: '//kodik.info/serial/999/zzz/720p', episodes: { '1': '//kodik.info/e1' } } },
      },
    ];

    const selected = selectKodikResultsForTarget(unrelatedItems, {
      isSeries: true,
      season: 1,
      episode: 1,
      searchTitles: [
        '100 девушек, которые очень-очень-очень-очень-очень сильно тебя любят',
        'The 100 Girlfriends Who Really, Really, Really, Really, Really Love You',
      ],
      seasonYear: 2023,
      requireTitleMatch: true,
    });

    expect(selected).toEqual([]);
  });
});
