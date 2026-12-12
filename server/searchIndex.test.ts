import { describe, expect, it } from 'vitest';
import { CatalogSearchIndex, phoneticFold } from './searchIndex.js';

describe('CatalogSearchIndex (typo-tolerant phonetic + trigram search)', () => {
  const buildSampleIndex = () => {
    const idx = new CatalogSearchIndex();
    const samples = [
      { id: 808, media_type: 'movie', title: 'Шрек', original_title: 'Shrek', release_date: '2001-05-18', popularity: 150, vote_count: 17000, poster_path: '/shrek.jpg' },
      { id: 157336, media_type: 'movie', title: 'Интерстеллар', original_title: 'Interstellar', release_date: '2014-11-05', popularity: 220, vote_count: 35000, poster_path: '/inter.jpg' },
      { id: 19995, media_type: 'movie', title: 'Аватар', original_title: 'Avatar', release_date: '2009-12-15', popularity: 180, vote_count: 31000, poster_path: '/avatar.jpg' },
      { id: 872585, media_type: 'movie', title: 'Оппенгеймер', original_title: 'Oppenheimer', release_date: '2023-07-19', popularity: 200, vote_count: 9000, poster_path: '/opp.jpg' },
      { id: 634649, media_type: 'movie', title: 'Человек-паук: Нет пути домой', original_title: 'Spider-Man: No Way Home', release_date: '2021-12-15', popularity: 210, vote_count: 20000, poster_path: '/spidey.jpg' },
      { id: 1396, media_type: 'tv', title: 'Во все тяжкие', original_title: 'Breaking Bad', release_date: '2008-01-20', popularity: 300, vote_count: 14000, poster_path: '/bb.jpg' },
      { id: 438631, media_type: 'movie', title: 'Дюна', original_title: 'Dune', release_date: '2021-09-15', popularity: 190, vote_count: 12000, poster_path: '/dune21.jpg' },
      { id: 841, media_type: 'movie', title: 'Дюна', original_title: 'Dune', release_date: '1984-12-14', popularity: 40, vote_count: 2800, poster_path: '/dune84.jpg' },
    ];
    for (const s of samples) idx.upsertItem(s, { markDirty: false });
    return idx;
  };

  it('folds common Russian typos to identical phonetic keys', () => {
    expect(phoneticFold('шрэк')).toBe(phoneticFold('Шрек'));
    expect(phoneticFold('интирстилар')).toBe(phoneticFold('Интерстеллар'));
    expect(phoneticFold('аватор')).toBe(phoneticFold('Аватар'));
    expect(phoneticFold('опенгеймер')).toBe(phoneticFold('Оппенгеймер'));
  });

  it('finds movies instantly despite heavy typos', () => {
    const idx = buildSampleIndex();
    expect(idx.search('шрэк').items[0]?.id).toBe(808);
    expect(idx.search('интирстилар').items[0]?.id).toBe(157336);
    expect(idx.search('аватор').items[0]?.id).toBe(19995);
    expect(idx.search('опенгеймер').items[0]?.id).toBe(872585);
  });

  it('understands Russian slang, wrong keyboard layout, translit, and year boost', () => {
    const idx = buildSampleIndex();
    expect(idx.search('чел паук').items[0]?.id).toBe(634649);
    expect(idx.search('брейкинг бэд').items[0]?.id).toBe(1396);
    expect(idx.search('bynthcntkkfh').items[0]?.id).toBe(157336);
    expect(idx.search('дюна 1984').items[0]?.id).toBe(841);
    expect(idx.search('дюна 2021').items[0]?.id).toBe(438631);
  });

  it('rejects person entries during upsertItem', () => {
    const idx = new CatalogSearchIndex();
    expect(
      idx.upsertItem(
        { id: 1136406, media_type: 'person', name: 'Том Холланд', profile_path: '/th.jpg', gender: 2 },
        { markDirty: false }
      )
    ).toBe(false);
    expect(idx.search('Том Холланд').items).toHaveLength(0);
  });
});
