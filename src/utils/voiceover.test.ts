import { describe, expect, it } from 'vitest';
import {
  deriveTrackVoiceoverHint,
  extractVoiceoverLabel,
  inferSingleStudioFromStreamTitle,
} from './voiceover';

describe('extractVoiceoverLabel', () => {
  it('recognises Cyrillic studio names', () => {
    expect(extractVoiceoverLabel('Магическая битва [Анилибрия]', 'ru')).toBe('AniLibria');
    expect(extractVoiceoverLabel('Магическая битва (Шиза)', 'ru')).toBe('SHIZA Project');
  });

  it('still recognises Latin names and does not split words', () => {
    expect(extractVoiceoverLabel('Show [AniLibria] 1080p', 'ru')).toBe('AniLibria');
    expect(extractVoiceoverLabel('Анилибрияшка', 'ru')).not.toBe('AniLibria');
  });

  it('does not treat the English word "deep" as the DEEP studio', () => {
    expect(extractVoiceoverLabel('Deep Sea Adventure 1080p', 'ru')).not.toBe('DEEP');
  });

  it('recognises German dub studios, tags and fallback label', () => {
    expect(extractVoiceoverLabel('Frieren S01E01 1080p Peppermint Anime', 'de')).toBe('Peppermint Anime');
    expect(extractVoiceoverLabel('Attack on Titan [KAZÉ] 1080p', 'de')).toBe('KAZÉ');
    expect(extractVoiceoverLabel('Dune.2021.German.DL.1080p.BluRay', 'de')).toBe('German DL');
    expect(extractVoiceoverLabel('Anime S01E01 GerDub 1080p', 'de')).toBe('Немецкий дубляж');
    expect(extractVoiceoverLabel('Dark.S01E01.GERMAN.1080p', 'de')).toBe('Немецкая озвучка');
  });

  it('uses Оригинал as the fallback label for Russian untagged releases', () => {
    expect(extractVoiceoverLabel('Some.Movie.2024.1080p.WEB-DL', 'ru')).toBe('Оригинал');
  });
});

describe('deriveTrackVoiceoverHint & inferSingleStudioFromStreamTitle', () => {
  it('preserves known and unrecognized studio track names across episodes', () => {
    expect(deriveTrackVoiceoverHint('AniLibria', 'ru')).toBe('AniLibria');
    expect(deriveTrackVoiceoverHint('02. КОМНАТА ДИДИ (AAC 2.0)', 'ru')).toBe('КОМНАТА ДИДИ');
    expect(deriveTrackVoiceoverHint('Ultradox [AC3]', 'ru')).toBe('Ultradox');
    expect(deriveTrackVoiceoverHint('Дубляж Пифагор', 'ru')).toBe('Пифагор');
    expect(deriveTrackVoiceoverHint('Дубляж', 'ru')).toBe('Дубляж');
  });

  it('falls back to single studio in stream title only when unambiguous', () => {
    expect(
      deriveTrackVoiceoverHint('Russian', 'ru', 'Steel Ball Run S01E01 [Dream Cast] 1080p')
    ).toBe('Dream Cast');
    expect(
      deriveTrackVoiceoverHint(
        'Russian (AAC 2.0)',
        'ru',
        'Multi-Dub [AniLibria / SHIZA / Dream Cast] 1080p'
      )
    ).toBeNull();
    expect(inferSingleStudioFromStreamTitle('Frieren [AniLibria] 1080p', 'ru')).toBe('AniLibria');
    expect(
      inferSingleStudioFromStreamTitle('Frieren [AniLibria + Студийная Банда]', 'ru')
    ).toBeNull();
  });
});
