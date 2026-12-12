import { describe, expect, it } from 'vitest';
import { mapJacredItemToStream } from './jacred';
import { groupStreamsByVoiceover } from './voiceover';
// @ts-ignore
import { matchesJacredSeason, matchesJacredYear, parseMagnetInfo } from '../../server/jacredProxy.js';

describe('JacRed integration', () => {
  it('maps Kuroko Season 3 AniDUB release into a recognized AniDUB voiceover group', () => {
    const mapped = mapJacredItemToStream(
      {
        infoHash: '48E8528A28F9D9761F8E2DFB2DD579D0421F4B99',
        tracker: 'kinozal',
        title:
          'Баскетбол Куроко (3 сезон: 1-25 серии из 25) / Kuroko no Basuke / 2015 / ЛД (AniDub) / HEVC / WEBRip (1080p)',
        size: 8117488189,
        sizeName: '7.56 ГБ',
        seeders: 1,
        quality: 1080,
        voices: ['AniDUB'],
        seasons: [3],
      },
      true
    );

    expect(mapped).not.toBeNull();
    expect(mapped?.infoHash).toBe('48e8528a28f9d9761f8e2dfb2dd579d0421f4b99');
    expect(mapped?.quality).toBe('1080p');
    expect(mapped?.languages).toContain('ru');
    expect(mapped?.hasConfirmedRuAudio).toBe(true);

    const groups = groupStreamsByVoiceover([mapped!], 'ru');
    expect(groups.map((g) => g.label)).toContain('AniDUB');
  });

  it('parses hex and base32 magnet links with trackers', () => {
    const hexMagnet =
      'magnet:?xt=urn:btih:48E8528A28F9D9761F8E2DFB2DD579D0421F4B99&tr=http%3A%2F%2Fbt.t-ru.org%2Fann';
    const parsed = parseMagnetInfo(hexMagnet);
    expect(parsed?.infoHash).toBe('48e8528a28f9d9761f8e2dfb2dd579d0421f4b99');
    expect(parsed?.trackers).toEqual(['http://bt.t-ru.org/ann']);
  });

  it('filters seasons accurately for explicit seasons array, ranges, and title markers', () => {
    expect(
      matchesJacredSeason(
        { seasons: [1, 2, 3], title: 'Баскетбол Куроко (1-3 сезона)' },
        true,
        3
      )
    ).toBe(true);

    expect(
      matchesJacredSeason(
        { seasons: [2], title: 'Баскетбол Куроко (2 сезон)' },
        true,
        3
      )
    ).toBe(false);

    expect(
      matchesJacredSeason(
        { seasons: [], title: "Баскетбол Куроко 3 / Kuroko no Basuke 3 [TV] [25 из 25]" },
        true,
        3
      )
    ).toBe(true);

    expect(
      matchesJacredSeason(
        { seasons: [], title: "Баскетбол Куроко (ТВ-2) / Kuroko no Basuke 2 [TV]" },
        true,
        3
      )
    ).toBe(false);

    expect(
      matchesJacredSeason(
        { seasons: [1], title: 'Сериал (1 сезон)' },
        false,
        1
      )
    ).toBe(false);
  });

  it('filters mismatched series remake years while preserving multi-year packs and later seasons', () => {
    // One Piece (1999) S1 should reject Netflix live-action 2023 release
    expect(
      matchesJacredYear(
        { title: 'ONE PIECE 2023 S01E01 1080p', relased: 2023 },
        true,
        1,
        1999
      )
    ).toBe(false);

    // Multi-season ongoing range "1999-2024" should be preserved
    expect(
      matchesJacredYear(
        { title: 'One Piece / Ван-Пис (1999-2024) S01', relased: 2024 },
        true,
        1,
        1999
      )
    ).toBe(true);

    // Later seasons released in later years should be preserved
    expect(
      matchesJacredYear(
        { title: 'Breaking Bad S02 2009 1080p', relased: 2009 },
        true,
        2,
        2008
      )
    ).toBe(true);
  });
});
