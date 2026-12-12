import { describe, expect, it } from 'vitest';
import { normalizeAniSkipResults, parseChaptersToSkipSegments } from './animeSkip';

describe('normalizeAniSkipResults', () => {
  it('drops mixed-op when exact op exists and deduplicates overlapping op/ed at episode end', () => {
    const segments = normalizeAniSkipResults(
      [
        {
          skipId: 'op-1',
          skipType: 'op',
          interval: { startTime: 1330.766, endTime: 1422 },
        },
        {
          skipId: 'ed-1',
          skipType: 'ed',
          interval: { startTime: 1331.104, endTime: 1421.104 },
        },
        {
          skipId: 'mixed-op-1',
          skipType: 'mixed-op',
          interval: { startTime: 105.291, endTime: 195.291 },
        },
      ],
      1440
    );

    expect(segments).toHaveLength(1);
    expect(segments[0].type).toBe('ed');
    expect(segments[0].startTime).toBeCloseTo(1331.104);
  });

  it('keeps mixed-op when no exact op is present', () => {
    const segments = normalizeAniSkipResults(
      [
        {
          skipId: 'mixed-op-1',
          skipType: 'mixed-op',
          interval: { startTime: 60, endTime: 150 },
        },
      ],
      1440
    );

    expect(segments).toHaveLength(1);
    expect(segments[0].type).toBe('mixed-op');
  });
});

describe('parseChaptersToSkipSegments', () => {
  it('parses OP and ED chapters within valid duration range', () => {
    const segments = parseChaptersToSkipSegments([
      { startTime: 0, endTime: 90, title: 'Opening' },
      { startTime: 90, endTime: 1300, title: 'Part A' },
      { startTime: 1300, endTime: 1390, title: 'Ending' },
    ]);

    expect(segments).toHaveLength(2);
    expect(segments[0].type).toBe('op');
    expect(segments[1].type).toBe('ed');
  });
});
