import { describe, expect, it } from 'vitest';
import {
  decodeSubtitleBuffer,
  extractSubtitleReleaseMeta,
  findActiveCues,
  matchesCurrentVoiceover,
  parseSubtitles,
} from './subtitleParser';

describe('subtitleParser', () => {
  it('parses SRT with BOM, multiline text, comma/dot timestamps, and strips HTML tags', () => {
    const srt = `\uFEFF1
00:00:01,500 --> 00:00:04,200
<i>Привет</i>, мир!
Вторая строка

2
00:00:05.000 --> 00:00:07.500
<b>Внимание</b> &amp; тест
`;
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      id: 1,
      startSec: 1.5,
      endSec: 4.2,
      text: 'Привет, мир!\nВторая строка',
    });
    expect(cues[1]).toEqual({
      id: 2,
      startSec: 5,
      endSec: 7.5,
      text: 'Внимание & тест',
    });
  });

  it('parses WebVTT skipping NOTE/STYLE/REGION blocks and handling short MM:SS.mmm timestamps', () => {
    const vtt = `WEBVTT - Demo

NOTE This comment must be ignored

STYLE
::cue { color: white; }

01:02.250 --> 01:05.500 align:center position:50%
Первая реплика
`;
    const cues = parseSubtitles(vtt);
    expect(cues).toHaveLength(1);
    expect(cues[0]).toEqual({
      id: 1,
      startSec: 62.25,
      endSec: 65.5,
      text: 'Первая реплика',
    });
  });

  it('parses ASS/SSA Dialogue events, strips override tags and converts \\N to newlines', () => {
    const ass = `[Script Info]
Title: Test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:01:10.50,0:01:13.25,Default,,0,0,0,,{\\an8}{\\i1}Первая строка\\NВторая строка{\\i0}
`;
    const cues = parseSubtitles(ass);
    expect(cues).toHaveLength(1);
    expect(cues[0].startSec).toBeCloseTo(70.5, 2);
    expect(cues[0].endSec).toBeCloseTo(73.25, 2);
    expect(cues[0].text).toBe('Первая строка\nВторая строка');
  });

  it('decodes UTF-8 and falls back to Windows-1251 for Cyrillic bytes', () => {
    const utf8Bytes = new TextEncoder().encode('\uFEFFПривет');
    expect(decodeSubtitleBuffer(utf8Bytes.buffer)).toBe('Привет');

    // "Привет" in Windows-1251: 0xCF 0xF0 0xE8 0xE2 0xE5 0xF2
    const win1251 = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(decodeSubtitleBuffer(win1251.buffer)).toBe('Привет');
  });

  it('finds active and overlapping cues with positive and negative offsetSec', () => {
    const cues = parseSubtitles(`1
00:00:10,000 --> 00:00:13,000
First line

2
00:00:11,000 --> 00:00:14,000
Overlapping line

3
00:00:20,000 --> 00:00:22,000
Later line
`);

    expect(findActiveCues(cues, 11.5, 0).map((c) => c.id)).toEqual([1, 2]);
    // With +2.0s offset, cue 1 plays from 12.0s to 15.0s
    expect(findActiveCues(cues, 10.5, 2.0)).toHaveLength(0);
    expect(findActiveCues(cues, 12.0, 2.0).map((c) => c.id)).toEqual([1]);
    // With -5.0s offset, cue 3 plays from 15.0s to 17.0s
    expect(findActiveCues(cues, 16.0, -5.0).map((c) => c.id)).toEqual([3]);
  });

  it('extracts voiceover/release tags and matches current voiceover', () => {
    const lf = extractSubtitleReleaseMeta('Breaking.Bad.S02E09.1080p.WEB-DL.LostFilm.rus.srt');
    expect(lf.voiceoverTag).toBe('LostFilm');
    expect(lf.tags).toContain('WEB-DL');
    expect(lf.isHearingImpaired).toBe(false);

    const kubik = extractSubtitleReleaseMeta('Show.Kubik.v.Kube.SDH.srt');
    expect(kubik.voiceoverTag).toBe('Кубик в кубе');
    expect(kubik.isHearingImpaired).toBe(true);

    const nf = extractSubtitleReleaseMeta('Series.S01E01.Netflix.WEBRip.vtt');
    expect(nf.voiceoverTag).toBe('Netflix');

    const anidub = extractSubtitleReleaseMeta('Kuroko.no.Basuke.51.AniDUB.ass');
    expect(anidub.voiceoverTag).toBe('AniDUB');

    expect(
      matchesCurrentVoiceover(
        { fileName: 'Kuroko.51.AniDUB.srt', voiceoverTag: 'AniDUB', releaseLabel: 'AniDUB' },
        'AniDUB'
      )
    ).toBe(true);
    expect(
      matchesCurrentVoiceover(
        { fileName: 'Show.LostFilm.srt', voiceoverTag: 'LostFilm', releaseLabel: 'LostFilm' },
        'HDRezka'
      )
    ).toBe(false);
  });
});
