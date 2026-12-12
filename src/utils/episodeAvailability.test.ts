import { describe, expect, it } from 'vitest';
import {
  getEpisodeAvailability,
  getSeasonOngoingSummary,
  getTitleReleaseAvailability,
} from './episodeAvailability';
import type { SeasonEpisodeItem } from './catalogApi';

const mkEp = (
  episodeNumber: number,
  airDate: string,
  extra: Partial<SeasonEpisodeItem> = {}
): SeasonEpisodeItem => ({
  episodeNumber,
  name: `Episode ${episodeNumber}`,
  overview: '',
  runtime: extra.runtime ?? null,
  stillPath: extra.stillPath ?? null,
  airDate,
});

describe('episodeAvailability', () => {
  const fixedNow = Date.parse('2026-11-25T10:00:00Z'); // Tokyo: 2026-11-25

  it('treats past and today airDates (in Tokyo TZ) as released', () => {
    const past = mkEp(1, '2026-11-18', { runtime: 24 });
    const today = mkEp(2, '2026-11-25');
    expect(getEpisodeAvailability(past, [past, today], 'ru', fixedNow).released).toBe(true);
    expect(getEpisodeAvailability(today, [past, today], 'ru', fixedNow).released).toBe(true);
  });

  it('marks future airDates as unreleased with countdown and localized badge', () => {
    const ep10 = mkEp(10, '2026-12-02');
    const avail = getEpisodeAvailability(ep10, [ep10], 'ru', fixedNow);
    expect(avail.released).toBe(false);
    expect(avail.daysUntil).toBe(7);
    expect(avail.badgeText).toContain('Скоро');
    expect(avail.detailText).toContain('через 7 дн.');
  });

  it('marks undated TBA episodes in active ongoing seasons as unreleased, but not completed shows', () => {
    const ep9 = mkEp(9, '2026-11-20', { runtime: 24 });
    const ep10 = mkEp(10, '');
    expect(getEpisodeAvailability(ep10, [ep9, ep10], 'ru', fixedNow).released).toBe(false);

    const oldEp1 = mkEp(1, '2020-01-10');
    const oldEp2 = mkEp(2, '');
    expect(getEpisodeAvailability(oldEp2, [oldEp1, oldEp2], 'ru', fixedNow).released).toBe(true);
  });

  it('computes season ongoing summary with released count and next unreleased episode', () => {
    const eps = [
      mkEp(1, '2026-11-04', { runtime: 24 }),
      mkEp(2, '2026-11-18', { runtime: 24 }),
      mkEp(3, '2026-12-02'),
      mkEp(4, '2026-12-09'),
    ];
    const summary = getSeasonOngoingSummary(eps, 'ru', fixedNow);
    expect(summary.hasUnreleased).toBe(true);
    expect(summary.releasedCount).toBe(2);
    expect(summary.totalCount).toBe(4);
    expect(summary.nextUnreleased?.episodeNumber).toBe(3);
  });
});

describe('getTitleReleaseAvailability', () => {
  const fixedNow = Date.parse('2026-12-05T18:00:00Z');

  it('treats past and today release dates as released', () => {
    expect(
      getTitleReleaseAvailability({ releaseDate: '2026-12-01', isSeries: false }, 'ru', fixedNow)
        .released
    ).toBe(true);
    expect(
      getTitleReleaseAvailability({ releaseDate: '2026-12-05', isSeries: false }, 'ru', fixedNow)
        .released
    ).toBe(true);
  });

  it('marks future movie release date as unreleased with countdown', () => {
    const avail = getTitleReleaseAvailability(
      { releaseDate: '2026-12-10', isSeries: false },
      'ru',
      fixedNow
    );
    expect(avail.released).toBe(false);
    expect(avail.daysUntil).toBe(5);
    expect(avail.badgeText).toContain('Скоро');
    expect(avail.detailText).toContain('Фильм ещё не вышел');
    expect(avail.detailText).toContain('через 5 дн.');
  });

  it('marks future series premiere date with series wording', () => {
    const avail = getTitleReleaseAvailability(
      { releaseDate: '2026-12-12', isSeries: true },
      'en',
      fixedNow
    );
    expect(avail.released).toBe(false);
    expect(avail.daysUntil).toBe(7);
    expect(avail.badgeText).toContain('Soon');
    expect(avail.detailText).toContain('Series not released yet');
  });

  it('falls back to TMDB unreleased status when releaseDate is missing', () => {
    const avail = getTitleReleaseAvailability(
      { releaseDate: null, status: 'Post Production', isSeries: false },
      'ru',
      fixedNow
    );
    expect(avail.released).toBe(false);
    expect(avail.badgeText).toBe('Скоро');
    expect(avail.detailText).toContain('дата премьеры уточняется');

    expect(
      getTitleReleaseAvailability(
        { releaseDate: null, status: 'Released', isSeries: false },
        'ru',
        fixedNow
      ).released
    ).toBe(true);
  });
});
