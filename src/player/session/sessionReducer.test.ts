import { describe, expect, it } from 'vitest';
import type { ResolvedTorrentStream } from '../../utils/torrentResolver';
import {
  EMPTY_CONTAINER_TRACKS,
  INITIAL_SESSION_STATE,
  sessionReducer,
  type ContainerTracksState,
} from './sessionReducer';

function makeStream(hash: string, title = 'Movie.2024.1080p.WEB-DL'): ResolvedTorrentStream {
  return {
    title,
    fullTitle: title,
    infoHash: hash,
    quality: '1080p',
    sizeText: '4 GB',
    sizeGb: 4,
    seeders: 50,
    languages: ['ru', 'en'],
    trackers: [],
    isMp4: true,
    isDebridCached: false,
  };
}

const SAMPLE_TRACKS: ContainerTracksState = {
  audio: [{ audioIndex: 0, lang: 'ru', title: 'Дубляж', codec: 'aac' }],
  subtitles: [{ subIndex: 0, lang: 'ru', title: 'Русские', codec: 'subrip' }],
  chapters: [{ startTime: 0, endTime: 90, title: 'OP' }],
  probedLangs: ['ru'],
};

describe('sessionReducer', () => {
  it('clears container tracks and subtitle selection when switching to a different stream hash', () => {
    const s1 = makeStream('aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111');
    const s2 = makeStream('bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222');

    let state = sessionReducer(INITIAL_SESSION_STATE, {
      type: 'STREAM_STARTED',
      stream: s1,
      source: { url: '/api/torrent/stream?1', mode: 'direct', offsetSec: 0, startAtSec: 0, generation: 1 },
      lang: 'ru',
      quality: '1080p',
      audioIndex: null,
      voiceover: null,
      startedAt: 1000,
    });
    state = sessionReducer(state, {
      type: 'META_SYNCED',
      container: SAMPLE_TRACKS,
      duration: 5400,
      mode: 'direct',
    });
    state = sessionReducer(state, { type: 'SUBTITLE_SELECTED', subtitleIndex: 0 });
    expect(state.container.audio).toHaveLength(1);
    expect(state.subtitleIndex).toBe(0);

    // Same hash keeps container tracks
    state = sessionReducer(state, {
      type: 'STREAM_STARTED',
      stream: s1,
      source: { url: '/api/torrent/stream?1b', mode: 'remux', offsetSec: 120, startAtSec: 0, generation: 2 },
      lang: 'ru',
      quality: '1080p',
      audioIndex: 0,
      voiceover: null,
      startedAt: 2000,
    });
    expect(state.container.audio).toHaveLength(1);
    expect(state.subtitleIndex).toBe(0);

    // Different hash resets container tracks and subtitleIndex
    state = sessionReducer(state, {
      type: 'STREAM_STARTED',
      stream: s2,
      source: { url: '/api/torrent/stream?2', mode: 'remux', offsetSec: 120, startAtSec: 0, generation: 3 },
      lang: 'ru',
      quality: '1080p',
      audioIndex: null,
      voiceover: null,
      startedAt: 3000,
    });
    expect(state.container).toEqual(EMPTY_CONTAINER_TRACKS);
    expect(state.subtitleIndex).toBeNull();
  });

  it('tracks failed hashes without duplicates and clears source on SET_ERROR', () => {
    let state = sessionReducer(INITIAL_SESSION_STATE, { type: 'MARK_FAILED', infoHash: 'abc' });
    state = sessionReducer(state, { type: 'MARK_FAILED', infoHash: 'abc' });
    expect(state.failedHashes).toEqual(['abc']);

    state = sessionReducer(state, { type: 'SET_ERROR' });
    expect(state.status).toBe('error');
    expect(state.source).toBeNull();
  });

  it('tracks forcedTranscodeHashes without duplicates and resets on BEGIN_RESOLVE', () => {
    let state = sessionReducer(INITIAL_SESSION_STATE, { type: 'MARK_TRANSCODE', infoHash: 'abc' });
    state = sessionReducer(state, { type: 'MARK_TRANSCODE', infoHash: 'abc' });
    expect(state.forcedTranscodeHashes).toEqual(['abc']);

    state = sessionReducer(state, { type: 'BEGIN_RESOLVE', requestId: 2 });
    expect(state.forcedTranscodeHashes).toEqual([]);
  });

  it('updates durationHint monotonically and updates source mode from meta', () => {
    const s1 = makeStream('aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111');
    let state = sessionReducer(INITIAL_SESSION_STATE, {
      type: 'STREAM_STARTED',
      stream: s1,
      source: { url: '/api/torrent/stream?1', mode: 'direct', offsetSec: 0, startAtSec: 300, generation: 1 },
      lang: 'ru',
      quality: '1080p',
      audioIndex: null,
      voiceover: null,
      startedAt: 1000,
    });

    state = sessionReducer(state, {
      type: 'META_SYNCED',
      container: SAMPLE_TRACKS,
      duration: 3600,
      mode: 'remux',
    });
    expect(state.durationHint).toBe(3600);
    expect(state.source?.mode).toBe('remux');

    state = sessionReducer(state, { type: 'DURATION_UPDATED', duration: 3500 });
    expect(state.durationHint).toBe(3600);
  });

  it('persists transcodeMaxHeight across episode resolves and keeps transcode mode on META_SYNCED', () => {
    const s1 = makeStream('aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111');
    let state = sessionReducer(INITIAL_SESSION_STATE, {
      type: 'STREAM_STARTED',
      stream: s1,
      source: { url: '/api/torrent/hls/playlist.m3u8?transcode=1&maxHeight=360', mode: 'transcode', offsetSec: 0, startAtSec: 0, generation: 1 },
      lang: 'ru',
      quality: '1080p',
      transcodeMaxHeight: 360,
      audioIndex: null,
      voiceover: null,
      startedAt: 1000,
    });
    expect(state.transcodeMaxHeight).toBe(360);

    // Even if probe metadata would normally suggest remux, forced maxHeight stays in transcode
    state = sessionReducer(state, {
      type: 'META_SYNCED',
      container: SAMPLE_TRACKS,
      duration: 1500,
      mode: 'remux',
    });
    expect(state.source?.mode).toBe('transcode');

    // Episode switch preserves slow-internet transcodeMaxHeight
    state = sessionReducer(state, { type: 'BEGIN_RESOLVE', requestId: 2 });
    expect(state.transcodeMaxHeight).toBe(360);

    // Explicit switch back to original clears transcodeMaxHeight
    state = sessionReducer(state, {
      type: 'STREAM_STARTED',
      stream: s1,
      source: { url: '/api/torrent/stream?1', mode: 'direct', offsetSec: 0, startAtSec: 0, generation: 2 },
      lang: 'ru',
      quality: '1080p',
      transcodeMaxHeight: null,
      audioIndex: null,
      voiceover: null,
      startedAt: 2000,
    });
    expect(state.transcodeMaxHeight).toBeNull();
  });
});
