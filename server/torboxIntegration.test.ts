import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore
import { handleTorrentRequest, shiftWebVttTimestamps } from './torrentStreamer.js';
// @ts-ignore
import { parseFfmpegStderrHeader, probeCache } from './mediaProbe.js';
// @ts-ignore
import {
  debridUrlCache,
  findExternalSubtitleFilesForEpisode,
  isAllowedDebridUrl,
  resetTorboxCachesForTests,
  torboxGetMyList,
  torboxRequestDownloadUrl,
} from './torboxClient.js';

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = '';
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  return {
    statusCode: 200,
    headers,
    writableEnded: false,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    write(chunk: string | Uint8Array) {
      body += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    },
    end(chunk?: string | Uint8Array) {
      if (chunk) {
        body += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      }
      this.writableEnded = true;
      resolveDone();
    },
    on() {},
    once() {},
    getBody() {
      return body;
    },
    done,
  };
}

function createMockReq(method: string, urlStr: string, origin?: string) {
  const headers: Record<string, string> = { host: 'api-vdp.thehati.com' };
  if (origin) headers.origin = origin;
  return {
    method,
    url: urlStr,
    headers,
    socket: { remoteAddress: '127.0.0.1' },
    on() {},
  };
}

describe('torboxClient + mediaProbe + torrentStreamer integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetTorboxCachesForTests();
    probeCache.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('handles /api/torrent/checkcached without blocking on cold mylist and uses warm mylist + CORS whitelist', async () => {
    const hashCold = 'a'.repeat(40);
    const hashWarm = 'd'.repeat(40);
    let myListCalls = 0;
    let checkCachedUrls: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/torrents/mylist')) {
        myListCalls += 1;
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ id: 101, hash: hashWarm, download_present: true, files: [{ id: 0, name: 'ep.mkv', size: 1000 }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/torrents/checkcached')) {
        checkCachedUrls.push(url);
        const data = url.includes(hashCold) ? [{ hash: hashCold, cached: true }] : [];
        return new Response(JSON.stringify({ success: true, data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    // 1. Cold myListCache: /api/torrent/checkcached must NOT block on /torrents/mylist and must use list_files=false
    const urlCold = new URL(`http://api-vdp.thehati.com/api/torrent/checkcached?hashes=${hashCold}&tbKey=test_key_1`);
    const reqAllowed = createMockReq('GET', urlCold.pathname + urlCold.search, 'https://vdp.thehati.com');
    const resAllowed = createMockRes();
    await handleTorrentRequest(reqAllowed, resAllowed, urlCold);
    await resAllowed.done;

    const json1 = JSON.parse(resAllowed.getBody());
    expect(json1.ok).toBe(true);
    expect(json1.cached[hashCold]).toEqual({ cached: true, inMyList: false });
    expect(myListCalls).toBe(0);
    expect(checkCachedUrls[0]).toContain('list_files=false');
    expect(resAllowed.getHeader('access-control-allow-origin')).toBe('https://vdp.thehati.com');
    expect(resAllowed.getHeader('vary')).toBe('Origin');

    // Disallowed origin must not receive Access-Control-Allow-Origin
    const reqBlocked = createMockReq('GET', urlCold.pathname + urlCold.search, 'https://evil.example.com');
    const resBlocked = createMockRes();
    await handleTorrentRequest(reqBlocked, resBlocked, urlCold);
    await resBlocked.done;
    expect(resBlocked.getHeader('access-control-allow-origin')).toBeUndefined();
    expect(resBlocked.getHeader('vary')).toBe('Origin');

    // 2. Parallel torboxGetMyList calls share singleflight + 60s TTL cache, and warm checkcached reads it synchronously
    await Promise.all([torboxGetMyList('test_key_1'), torboxGetMyList('test_key_1')]);
    expect(myListCalls).toBe(1);

    const urlWarm = new URL(`http://api-vdp.thehati.com/api/torrent/checkcached?hashes=${hashWarm}&tbKey=test_key_1`);
    const resWarm = createMockRes();
    await handleTorrentRequest(createMockReq('GET', urlWarm.pathname + urlWarm.search, 'https://vdp.thehati.com'), resWarm, urlWarm);
    await resWarm.done;
    expect(JSON.parse(resWarm.getBody()).cached[hashWarm]).toEqual({ cached: true, inMyList: true, torrentId: 101 });
    expect(myListCalls).toBe(1);
  });

  it('deduplicates concurrent torboxRequestDownloadUrl calls and reuses probeCache across CDN URL rotations via mediaKey', async () => {
    const hash = 'e'.repeat(40);
    let requestDlCalls = 0;
    let urlCounter = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/torrents/requestdl')) {
        requestDlCalls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return new Response(
          JSON.stringify({ success: true, data: `https://edge${++urlCounter}.tb-cdn.st/dl/file.mkv` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/torrents/mylist')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ id: 505, hash, download_present: true, files: [{ id: 7, name: 'Anime.S01E01.mkv', size: 800_000_000 }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const [dl1, dl2] = await Promise.all([
      torboxRequestDownloadUrl(505, 7, 'test_key_dl'),
      torboxRequestDownloadUrl(505, 7, 'test_key_dl'),
    ]);
    expect(dl1).toBe(dl2);
    expect(requestDlCalls).toBe(1);

    // Pre-seed probeCache by stable mediaKey, then wipe debridUrlCache to simulate CDN URL rotation
    probeCache.set('tb:505:7', {
      duration: 1420,
      videoCodec: 'hevc',
      pixFmt: 'yuv420p10le',
      videoProfile: 'main 10',
      audioStreams: [{ audioIndex: 0, codec: 'aac', lang: 'rus', channels: 2, title: 'AniLibria' }],
      subtitleStreams: [],
      chapters: [],
    });
    debridUrlCache.clear();

    const metaUrl = new URL(`http://api-vdp.thehati.com/api/torrent/meta?infoHash=${hash}&s=1&e=1&caps=hevc,hi10&tbKey=test_key_dl`);
    const resMeta = createMockRes();
    await handleTorrentRequest(createMockReq('GET', metaUrl.pathname + metaUrl.search, 'https://vdp.thehati.com'), resMeta, metaUrl);
    await resMeta.done;
    const metaJson = JSON.parse(resMeta.getBody());
    expect(metaJson.ok).toBe(true);
    expect(metaJson.duration).toBe(1420);
    expect(metaJson.needsTranscode).toBe(false);
  });

  it('handles /api/torrent/prepare for uncached torrent without ReferenceError', async () => {
    const hash = 'b'.repeat(40);
    let addedMagnet = false;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/torrents/mylist')) {
        const data = addedMagnet
          ? [
              {
                id: 202,
                hash,
                download_present: false,
                progress: 0.42,
                download_speed: 1024 * 1024,
                size: 100 * 1024 * 1024,
                download_state: 'downloading',
              },
            ]
          : [];
        return new Response(JSON.stringify({ success: true, data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/torrents/checkcached')) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/torrents/createtorrent') && init?.method === 'POST') {
        addedMagnet = true;
        return new Response(JSON.stringify({ success: true, data: { torrent_id: 202 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const url = new URL(`http://api-vdp.thehati.com/api/torrent/prepare?infoHash=${hash}&tbKey=test_key_2`);
    const req = createMockReq('GET', url.pathname + url.search, 'https://vdp.thehati.com');
    const res = createMockRes();
    await handleTorrentRequest(req, res, url);
    await res.done;

    const payload = JSON.parse(res.getBody());
    expect(addedMagnet).toBe(true);
    expect(payload.ok).toBe(true);
    expect(payload.state).toBe('downloading');
    expect(payload.progress).toBeCloseTo(0.42, 2);
  });

  it('handles /api/torrent/meta end-to-end using torboxRequestDownloadUrl and probeCache', async () => {
    const hash = 'c'.repeat(40);
    const cdnUrl = 'https://edge1.tb-cdn.st/dl/Show.S01E01.1080p.mkv';

    probeCache.set(cdnUrl, {
      duration: 1440,
      videoCodec: 'h264',
      pixFmt: 'yuv420p',
      videoProfile: 'high',
      audioStreams: [{ audioIndex: 0, codec: 'aac', lang: 'rus', channels: 2, title: 'AniLibria' }],
      subtitleStreams: [{ subIndex: 2, codec: 'ass', lang: 'rus', title: 'Full' }],
      chapters: [],
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/torrents/mylist')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 303,
                hash,
                download_present: true,
                files: [{ id: 0, name: 'Show/Show.S01E01.1080p.mkv', size: 500_000_000 }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/torrents/requestdl')) {
        return new Response(JSON.stringify({ success: true, data: cdnUrl }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const url = new URL(`http://api-vdp.thehati.com/api/torrent/meta?infoHash=${hash}&s=1&e=1&tbKey=test_key_3`);
    const req = createMockReq('GET', url.pathname + url.search, 'https://vdp.thehati.com');
    const res = createMockRes();
    await handleTorrentRequest(req, res, url);
    await res.done;

    const meta = JSON.parse(res.getBody());
    expect(meta.ok).toBe(true);
    expect(meta.name).toBe('Show.S01E01.1080p.mkv');
    expect(meta.needsTranscode).toBe(false);
    expect(meta.audioStreams[0].channels).toBe(2);
    expect(isAllowedDebridUrl(cdnUrl)).toBe(true);
  });

  it('shifts WebVTT timestamps cleanly on seek without spawning ffmpeg', () => {
    const sampleVtt = [
      'WEBVTT',
      '',
      '1',
      '00:01:00.000 --> 00:01:05.000',
      'Too early',
      '',
      '2',
      '00:01:58.500 --> 00:02:03.250 align:middle',
      'Overlapping seek boundary',
      '',
      '3',
      '00:02:10.000 --> 00:02:14.500',
      'After seek',
    ].join('\n');

    const shifted = shiftWebVttTimestamps(sampleVtt, 120);
    expect(shifted).toContain('WEBVTT');
    expect(shifted).not.toContain('Too early');
    expect(shifted).toContain('00:00:00.000 --> 00:00:03.250 align:middle');
    expect(shifted).toContain('00:00:10.000 --> 00:00:14.500');
  });

  it('parses audio channels from ffmpeg stderr header', () => {
    const stderr = [
      'Input #0, matroska,webm, from \'test.mkv\':',
      '  Duration: 00:24:00.00, start: 0.000000, bitrate: 2000 kb/s',
      '    Stream #0:0(jpn): Video: h264 (High), yuv420p(progressive), 1920x1080',
      '    Stream #0:1(rus): Audio: aac (LC), 48000 Hz, stereo, fltp (default)',
      '    Stream #0:2(eng): Audio: ac3, 48000 Hz, 5.1(side), fltp, 448 kb/s',
    ].join('\n');

    const parsed = parseFfmpegStderrHeader(stderr);
    expect(parsed).not.toBeNull();
    expect(parsed.audioStreams[0].channels).toBe(2);
    expect(parsed.audioStreams[1].channels).toBe(6);
  });

  it('discovers sidecar .srt/.ass subtitle files inside a TorBox torrent pack', () => {
    const stats = [
      { id: 0, path: 'Show/Kuroko 51.mkv', length: 500_000_000 },
      { id: 1, path: 'Show/Kuroko 52.mkv', length: 500_000_000 },
      { id: 2, path: 'Show/Subs/Kuroko 51.rus.ass', length: 42_000 },
      { id: 3, path: 'Show/Subs/Kuroko 51.deu.srt', length: 38_000 },
      { id: 4, path: 'Show/Subs/Kuroko 52.rus.ass', length: 41_000 },
    ];
    const subs = findExternalSubtitleFilesForEpisode(stats, stats[0], 3, 1, 51);
    expect(subs).toHaveLength(2);
    expect(subs[0]).toMatchObject({ subIndex: 1002, lang: 'ru', codec: 'ass', isExternal: true });
    expect(subs[1]).toMatchObject({ subIndex: 1003, lang: 'de', codec: 'srt', isExternal: true });
  });
});
