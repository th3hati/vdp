import { deflateRawSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  decodeSubtitleBytes,
  extractSubtitleFromZip,
  isAllowedSubtitleUrl,
  normalizeLanguageCode,
  normalizeOpenSubtitlesItems,
  normalizeSubDlItems,
  normalizeWyzieItems,
} from './subtitleProxy.js';

function buildSingleFileZip(fileName: string, content: Buffer, deflate = true): Buffer {
  const nameBuf = Buffer.from(fileName, 'utf8');
  const compBuf = deflate ? deflateRawSync(content) : content;
  const method = deflate ? 8 : 0;

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(method, 8);
  localHeader.writeUInt32LE(compBuf.length, 18);
  localHeader.writeUInt32LE(content.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const cdOffset = localHeader.length + compBuf.length;
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(method, 10);
  cdHeader.writeUInt32LE(compBuf.length, 20);
  cdHeader.writeUInt32LE(content.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt32LE(0, 42);
  nameBuf.copy(cdHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compBuf, cdHeader, eocd]);
}

describe('subtitleProxy', () => {
  it('enforces strict HTTPS provider allowlist against SSRF', () => {
    expect(isAllowedSubtitleUrl('https://subs5.strem.io/en/download/subtitles/123.srt')).toBe(true);
    expect(isAllowedSubtitleUrl('https://sub.wyzie.ru/c/abc.srt')).toBe(true);
    expect(isAllowedSubtitleUrl('https://dl.opensubtitles.org/en/download/file/1')).toBe(true);

    // Reject non-HTTPS, private/local hosts, credentials, and unknown domains
    expect(isAllowedSubtitleUrl('http://subs5.strem.io/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://127.0.0.1/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedSubtitleUrl('https://localhost:3001/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://[::1]/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://user:pass@subs5.strem.io/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://evil.example.com/sub.srt')).toBe(false);
    expect(isAllowedSubtitleUrl('https://strem.io.evil.com/sub.srt')).toBe(false);
  });

  it('decodes UTF-8, Windows-1251 Cyrillic, and gzipped subtitle buffers', () => {
    const win1251 = Buffer.from([0xef, 0xbb, 0xbf]); // just checking BOM strip on utf8 next
    expect(decodeSubtitleBytes(Buffer.concat([win1251, Buffer.from('Тест', 'utf8')]))).toBe('Тест');

    // "Привет" in Windows-1251
    const cp1251Bytes = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(decodeSubtitleBytes(cp1251Bytes)).toBe('Привет');

    const gzipped = gzipSync(Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nСубтитры\n', 'utf8'));
    expect(decodeSubtitleBytes(gzipped)).toContain('Субтитры');
  });

  it('normalizes language codes and OpenSubtitles / Wyzie payloads', () => {
    expect(normalizeLanguageCode('rus')).toEqual({ lang: 'ru', langLabel: 'Русский' });
    expect(normalizeLanguageCode('en-US')).toEqual({ lang: 'en', langLabel: 'English' });
    expect(normalizeLanguageCode('ukr')).toEqual({ lang: 'uk', langLabel: 'Українська' });

    const osItems = normalizeOpenSubtitlesItems({
      subtitles: [
        {
          id: '11',
          lang: 'rus',
          SubFileName: 'Breaking.Bad.S02E09.LostFilm.WEB-DL.srt',
          url: 'https://subs5.strem.io/rus/11.srt',
        },
        {
          id: '12',
          lang: 'eng',
          SubFileName: 'BadHost.srt',
          url: 'https://192.168.1.1/bad.srt',
        },
      ],
    });
    expect(osItems).toHaveLength(1);
    expect(osItems[0]).toMatchObject({
      provider: 'opensubtitles',
      lang: 'ru',
      langLabel: 'Русский',
      voiceoverTag: 'LostFilm',
      format: 'srt',
    });

    const wyzieItems = normalizeWyzieItems([
      {
        id: 'w1',
        language: 'en',
        display: 'English',
        fileName: 'Series.S01E01.Netflix.SDH.vtt',
        isHearingImpaired: true,
        format: 'vtt',
        url: 'https://sub.wyzie.io/c/w1.vtt',
      },
      {
        id: 'w2',
        language: 'ru',
        display: 'Russian',
        fileName: 'Series.S01E01',
        url: 'https://sub.wyzie.io/translate?id=tt0206512&target=Russian',
      },
    ]);
    expect(wyzieItems).toHaveLength(2);
    expect(wyzieItems[0]).toMatchObject({
      provider: 'wyzie',
      lang: 'en',
      voiceoverTag: 'Netflix',
      isHearingImpaired: true,
      isAutoTranslated: false,
      format: 'vtt',
    });
    expect(wyzieItems[1]).toMatchObject({
      provider: 'wyzie',
      lang: 'ru',
      isAutoTranslated: true,
    });

    // OpenSubtitles v3 Stremio camelCase fields
    const osCamel = normalizeOpenSubtitlesItems({
      subtitles: [
        {
          id: '99',
          lang: 'deu',
          subtitleFileName: 'Breaking.Bad.S02E09.720p.BluRay.x264-CLUE.srt',
          movieReleaseName: 'Breaking.Bad.S02E09.720p.BluRay.x264-CLUE',
          url: 'https://subs5.strem.io/en/download/file/99',
        },
      ],
    });
    expect(osCamel[0].fileName).toBe('Breaking.Bad.S02E09.720p.BluRay.x264-CLUE.srt');
    expect(osCamel[0].lang).toBe('de');
    expect(osCamel[0].releaseLabel).toContain('BluRay');

    // SubDL normalization
    const subdlItems = normalizeSubDlItems({
      subtitles: [
        {
          sd_id: 555,
          lang: 'German',
          release_name: 'SpongeBob.S01E01.WEB-DL.srt',
          url: '/subtitle/555.zip',
          hi: false,
        },
      ],
    });
    expect(subdlItems).toHaveLength(1);
    expect(subdlItems[0]).toMatchObject({
      provider: 'subdl',
      lang: 'de',
      downloadUrl: 'https://dl.subdl.com/subtitle/555.zip',
    });
  });

  it('extracts and decodes .srt files from PKZIP archives (SubDL)', () => {
    const srtBytes = Buffer.from('1\n00:00:01,000 --> 00:00:03,000\nHallo Schwammkopf!\n', 'utf8');
    const zipBuf = buildSingleFileZip('SpongeBob.de.srt', srtBytes, true);
    const extracted = extractSubtitleFromZip(zipBuf);
    expect(extracted).not.toBeNull();
    expect(decodeSubtitleBytes(zipBuf)).toContain('Hallo Schwammkopf!');
  });
});
