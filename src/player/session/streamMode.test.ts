import { describe, expect, it } from 'vitest';
import {
  buildStreamSource,
  detectProbedLanguages,
  resolveInitialStreamMode,
  resolveStreamModeFromMeta,
} from './streamMode';

describe('streamMode helpers', () => {
  it('resolves initial stream mode without extra requests', () => {
    expect(
      resolveInitialStreamMode({ isMp4: true, title: 'Movie.1080p.WEB-DL' }, 'https://cdn/file.mp4')
    ).toBe('external');

    expect(
      resolveInitialStreamMode({ isMp4: true, title: 'Movie.1080p.H264' }, '/api/torrent/stream?1')
    ).toBe('direct');

    expect(
      resolveInitialStreamMode({ isMp4: true, title: 'Movie.1080p.HEVC' }, '/api/torrent/stream?1')
    ).toBe('transcode');

    expect(
      resolveInitialStreamMode({ isMp4: false, title: 'Movie.1080p.mkv' }, '/api/torrent/stream?1')
    ).toBe('remux');

    expect(
      resolveInitialStreamMode({ isMp4: true, title: 'Movie.1080p' }, '/api/torrent/stream?1', 1)
    ).toBe('remux');
  });

  it('resolves authoritative mode from ffprobe metadata', () => {
    expect(
      resolveStreamModeFromMeta(
        { isMp4: true, videoCodec: 'h264', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }] },
        '/api/torrent/stream?1',
        null,
        null
      )
    ).toBe('direct');

    expect(
      resolveStreamModeFromMeta(
        { isMp4: true, videoCodec: 'hevc', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }] },
        '/api/torrent/stream?1',
        null,
        null
      )
    ).toBe('transcode');

    expect(
      resolveStreamModeFromMeta(
        { isMp4: true, videoCodec: 'h264', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'ac3' }] },
        '/api/torrent/stream?1',
        null,
        null
      )
    ).toBe('remux');

    expect(
      resolveStreamModeFromMeta(
        {
          isMp4: true,
          videoCodec: 'h264',
          pixFmt: 'yuv420p10le',
          videoProfile: 'high 10',
          needsTranscode: true,
          audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }],
        },
        '/api/torrent/stream?1',
        null,
        null
      )
    ).toBe('transcode');

    expect(
      resolveStreamModeFromMeta(
        { isMp4: true, videoCodec: 'h264', pixFmt: 'yuv420p', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }] },
        '/api/torrent/stream?transcode=1',
        0,
        null
      )
    ).toBe('transcode');

    expect(
      resolveStreamModeFromMeta(
        { isMp4: true, videoCodec: 'h264', pixFmt: 'yuv420p', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }] },
        '/api/torrent/stream?1',
        0,
        null
      )
    ).toBe('direct');
  });

  it('stays remux instead of transcode when browser caps support HEVC / 10-bit', () => {
    const capsAll = { hevc: true, hi10: true, av1: false };
    expect(
      resolveInitialStreamMode({ isMp4: false, title: 'Movie.1080p.HEVC.mkv' }, '/api/torrent/stream?1', null, null, capsAll)
    ).toBe('remux');
    expect(
      resolveInitialStreamMode({ isMp4: false, title: 'Anime.1080p.AVC-YUV420P10.mkv' }, '/api/torrent/stream?1', null, null, { hevc: true, hi10: false, av1: false })
    ).toBe('transcode');
    expect(
      resolveStreamModeFromMeta(
        { isMp4: false, videoCodec: 'hevc', pixFmt: 'yuv420p10le', videoProfile: 'main 10', audioStreams: [{ audioIndex: 0, lang: 'ru', title: '', codec: 'aac' }] },
        '/api/torrent/hls/playlist.m3u8?infoHash=abc',
        null,
        null,
        capsAll
      )
    ).toBe('remux');
  });

  it('builds StreamSource with startAtSec for native modes and offsetSec for remux', () => {
    const buildUrl = (s: number) => `/api/torrent/stream?start=${s}`;
    expect(buildStreamSource(buildUrl, 'direct', 240, 1)).toEqual({
      url: '/api/torrent/stream?start=0',
      mode: 'direct',
      offsetSec: 0,
      startAtSec: 240,
      generation: 1,
    });

    expect(buildStreamSource(buildUrl, 'remux', 240.8, 2)).toEqual({
      url: '/api/torrent/stream?start=240',
      mode: 'remux',
      offsetSec: 240,
      startAtSec: 0,
      generation: 2,
    });
  });

  it('detects languages from container audio tracks', () => {
    expect(
      detectProbedLanguages([
        { audioIndex: 0, lang: 'und', title: 'AniLibria', codec: 'aac' },
        { audioIndex: 1, lang: 'jpn', title: 'Japanese', codec: 'aac' },
        { audioIndex: 2, lang: 'de-DE', title: 'Deutsch', codec: 'ac3' },
      ])
    ).toEqual(['ru', 'ja', 'de']);
  });
});

describe('HLS stream URLs', () => {
  const hlsUrl = 'https://api/api/torrent/hls/playlist.m3u8?infoHash=abc';

  it('are never reclassified as external', () => {
    expect(resolveStreamModeFromMeta({ isMp4: false, videoCodec: 'h264' }, hlsUrl, null, null)).toBe('remux');
  });

  it('stay remux even for an MP4 with AAC audio', () => {
    const meta = { isMp4: true, videoCodec: 'h264', audioStreams: [{ audioIndex: 0, codec: 'aac', lang: 'rus', title: '' }] };
    expect(resolveStreamModeFromMeta(meta, hlsUrl, null, null)).toBe('remux');
  });
});
