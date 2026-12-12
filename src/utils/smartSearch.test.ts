import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFallbackQueries,
  convertKeyboardLayout,
  extractYearFromQuery,
  fuzzySimilarity,
  normalizeSearchText,
  scoreSearchItem,
  searchCatalogPage,
  transliterateLatinToRu,
} from './smartSearch';

describe('smartSearch helpers', () => {
  it('normalizes punctuation and ё -> е', () => {
    expect(normalizeSearchText('Человек-паук: Нет пути домой!')).toBe('человек паук нет пути домой');
    expect(normalizeSearchText('Ёжик в тумане')).toBe('ежик в тумане');
  });

  it('extracts standalone year when title text is present, but preserves year-only titles', () => {
    expect(extractYearFromQuery('Дюна 2021')).toEqual({ text: 'Дюна', year: 2021 });
    expect(extractYearFromQuery('2022 Batman')).toEqual({ text: 'Batman', year: 2022 });
    expect(extractYearFromQuery('2012')).toEqual({ text: '2012', year: null });
    expect(extractYearFromQuery('1917')).toEqual({ text: '1917', year: null });
  });

  it('converts wrong keyboard layouts both ways', () => {
    expect(convertKeyboardLayout('bynthcntkkfh', 'en2ru')).toBe('интерстеллар');
    expect(convertKeyboardLayout('ифеьфт', 'ru2en')).toBe('batman');
    expect(convertKeyboardLayout('вгту', 'ru2en')).toBe('dune');
  });

  it('transliterates Latin queries to Cyrillic', () => {
    expect(transliterateLatinToRu('garri potter')).toBe('гарри поттер');
    expect(transliterateLatinToRu('dyuna')).toBe('дюна');
    expect(transliterateLatinToRu('shrek')).toBe('шрек');
  });

  it('generates fallback candidates for typos, layout, and multi-word queries', () => {
    const layoutFb = buildFallbackQueries('bynthcntkkfh');
    expect(layoutFb).toContain('интерстеллар');

    const typoFb = buildFallbackQueries('интирстеллар');
    expect(typoFb.some((q) => q.startsWith('интир'))).toBe(true);

    const multiFb = buildFallbackQueries('человек паук нет пути');
    expect(multiFb).toContain('человек паук');
  });

  it('scores exact title and matching year higher than partial low-popularity matches', () => {
    const dune2021 = {
      id: 438631,
      title: 'Дюна',
      original_title: 'Dune',
      release_date: '2021-09-15',
      poster_path: '/dune.jpg',
      popularity: 120,
      vote_count: 11000,
    } as any;
    const dune1984 = {
      id: 841,
      title: 'Дюна',
      original_title: 'Dune',
      release_date: '1984-12-14',
      poster_path: '/dune84.jpg',
      popularity: 30,
      vote_count: 2500,
    } as any;

    expect(scoreSearchItem(dune2021, 'дюна', 2021)).toBeGreaterThan(
      scoreSearchItem(dune1984, 'дюна', 2021)
    );
    expect(fuzzySimilarity('интерстеллар', 'интирстелар')).toBeGreaterThan(0.75);
  });
});

describe('searchCatalogPage person filtering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('excludes person entries returned by cub.red while keeping movies and tv series', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/cub/search') || url.includes('cub.red/api/catalog/search')) {
        return {
          ok: true,
          json: async () => ({
            results: [
              { id: 10950, media_type: 'movie', title: 'Я - Сэм', release_date: '2001-12-28', poster_path: '/sam.jpg' },
              { id: 5200, media_type: 'tv', name: 'Пожарный Сэм', first_air_date: '1987-11-17', poster_path: '/fire.jpg' },
              { id: 4783, media_type: 'person', name: 'Сэм Нилл', profile_path: '/neill.jpg' },
              { id: 65731, media_type: 'person', name: 'Сэм Уортингтон', profile_path: '/worth.jpg' },
              { id: 99999, name: 'Сэм без типа', profile_path: '/anon.jpg' },
            ],
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          total_pages: 1,
          results: [
            { id: 10950, media_type: 'movie', title: 'Я - Сэм', release_date: '2001-12-28', poster_path: '/sam.jpg' },
          ],
        }),
      } as Response;
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await searchCatalogPage('Сэм', 'ru', 1);
    const ids = res.items.map((item) => item.id);
    expect(ids).toContain(10950);
    expect(ids).toContain(5200);
    expect(ids).not.toContain(4783);
    expect(ids).not.toContain(65731);
    expect(ids).not.toContain(99999);
    expect(res.items.every((item) => item.media_type === 'movie' || item.media_type === 'tv')).toBe(true);
  });

  it('filters out person entries returned by backend /api/search', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/search')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            page: 1,
            totalPages: 1,
            items: [
              { id: 1136406, media_type: 'person', name: 'Том Холланд', profile_path: '/th.jpg', known_for_department: 'Acting', gender: 2 },
              { id: 2441, media_type: 'person', name: 'Том Холландер', profile_path: '/th2.jpg', gender: 2 },
              { id: 5917, media_type: 'movie', title: 'Том Хорн', release_date: '1980-03-28', poster_path: '/horn.jpg' },
            ],
          }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    });

    vi.stubGlobal('fetch', fetchMock);

    const res = await searchCatalogPage('Том Холланд', 'ru', 1);
    expect(res.items.map((item) => item.id)).toEqual([5917]);
  });
});
