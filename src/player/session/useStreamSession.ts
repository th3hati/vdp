import { useCallback, useEffect, useMemo, useReducer, useRef, type MutableRefObject } from 'react';
import {
  AudioLangCode,
  ContainerAudioTrack,
  ResolvedTorrentStream,
  SeriesSeasonInfo,
  TranscodeQualityHeight,
  VideoQualityTier,
  buildTorrentHlsUrl,
  buildTorrentStreamUrl,
  buildTorrentSubtitleUrl,
  deriveTrackVoiceoverHint,
  fetchSeasonEpisodes,
  fetchTorrentMeta,
  fetchTorrentStreams,
  getAvailableQualitiesForLang,
  getBrowserMediaCaps,
  groupStreamsByVoiceover,
  inferSingleStudioFromStreamTitle,
  isHeavyCodecStream,
  isLikelyH264Stream,
  isStaticHostingOnly,
  pickBestStream,
  preloadTorrentInBackend,
  resolveAbsoluteEpisodeNumber,
  shouldUseDebridForStream,
} from '../../utils/torrentResolver';
import { getEpisodeAvailability } from '../../utils/episodeAvailability';
import {
  INITIAL_SESSION_STATE,
  SessionState,
  sessionReducer,
} from './sessionReducer';
import {
  buildStreamSource,
  detectProbedLanguages,
  resolveInitialStreamMode,
  resolveStreamModeFromMeta,
} from './streamMode';
import type { StreamMode } from '../core/types';
import { getTorboxApiKey } from '../../utils/storage';
import { matchesContainerAudioLang } from '../../utils/voiceover';

export interface LoadEpisodeArgs {
  imdbId: string;
  isSeries: boolean;
  season: number;
  episode: number;
  preferredLang?: AudioLangCode;
  preferredQuality?: VideoQualityTier;
  startSec?: number;
  preferredAudioIdx?: number;
  preferredStream?: ResolvedTorrentStream;
  voiceoverPool?: ResolvedTorrentStream[];
  searchTitles?: string[];
  preferredVoiceover?: string | null;
  preferredStreamHash?: string | null;
  isAnime?: boolean;
  releaseYear?: number;
  durationHint?: number;
}

export interface StreamMediaContext {
  active: boolean;
  tmdbId?: number | null;
  imdbId: string | null;
  isSeries: boolean;
  season: number;
  episode: number;
  seasons: SeriesSeasonInfo[];
  searchTitles?: string[];
  isAnime: boolean;
  releaseYear?: number;
}

export interface StreamSessionApi {
  state: SessionState;
  streamGeneration: number;
  subtitleUrl: string | null;
  beginResolving: (durationHint?: number) => void;
  fail: () => void;
  loadEpisode: (args: LoadEpisodeArgs) => Promise<void>;
  switchEpisodeInSession: (
    season: number,
    episode: number,
    opts?: {
      imdbId?: string;
      searchTitles?: string[];
      isAnime?: boolean;
      durationHint?: number;
    }
  ) => Promise<void>;
  setDirectUrl: (url: string) => void;
  reloadAt: (absSec: number) => void;
  switchLanguage: (lang: AudioLangCode, currentPos: number) => void;
  selectAudioTrack: (track: ContainerAudioTrack, currentPos: number) => void;
  selectVoiceoverGroup: (
    stream: ResolvedTorrentStream,
    groupStreams: ResolvedTorrentStream[],
    currentPos: number,
    voiceoverLabel?: string
  ) => void;
  switchQuality: (quality: VideoQualityTier, currentPos: number) => boolean;
  switchTranscodeQuality: (maxHeight: TranscodeQualityHeight | null, currentPos: number) => boolean;
  selectSubtitle: (subIndex: number | null) => void;
  reportFailure: (currentPos: number, mediaErrorCode?: number) => void;
  syncMetadata: () => void;
  markSourceReady: () => void;
  updateDuration: (duration: number) => void;
  reset: () => void;
  /** Player sets this so session-initiated reloads resume at the live position, not a stale one. */
  positionGetterRef: MutableRefObject<(() => number) | null>;
}

export function useStreamSession(
  mediaContext?: StreamMediaContext,
  initialDirectUrl?: string | null
): StreamSessionApi {
  const [state, dispatch] = useReducer(
    sessionReducer,
    initialDirectUrl,
    (directUrl): SessionState =>
      directUrl
        ? {
            ...INITIAL_SESSION_STATE,
            status: 'connecting',
            requestId: 1,
            generation: 1,
            source: {
              url: directUrl,
              mode: 'external',
              offsetSec: 0,
              startAtSec: 0,
              generation: 1,
            },
          }
        : INITIAL_SESSION_STATE
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const requestIdRef = useRef(initialDirectUrl ? 1 : 0);
  const generationRef = useRef(initialDirectUrl ? 1 : 0);
  const metaTimerRef = useRef<number | null>(null);
  const positionGetterRef = useRef<(() => number) | null>(null);
  const fallbackToNextReleaseRef = useRef<(posSec: number) => void>(() => {});
  const switchToH264Ref = useRef<(posSec: number) => boolean>(() => false);
  const codecSwitchReqRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const episodeContextRef = useRef<{
    imdbId?: string | null;
    isSeries: boolean;
    season: number;
    episode: number;
  }>({
    imdbId: mediaContext?.imdbId ?? null,
    isSeries: false,
    season: 1,
    episode: 1,
  });

  const getAbsEpisodeArg = useCallback(
    (seasonNum?: number, episodeNum?: number): number | undefined => {
      if (!seasonNum || seasonNum <= 1 || !episodeNum || episodeNum <= 0) return undefined;
      return resolveAbsoluteEpisodeNumber(
        episodeContextRef.current.imdbId ?? mediaContext?.imdbId,
        seasonNum,
        episodeNum,
        mediaContext?.seasons
      );
    },
    [mediaContext?.imdbId, mediaContext?.seasons]
  );

  const clearMetaTimers = useCallback(() => {
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearMetaTimers, [clearMetaTimers]);

  const syncStreamMetadata = useCallback(
    (
      stream: ResolvedTorrentStream,
      seasonNum: number | undefined,
      episodeNum: number | undefined,
      reqId: number,
      attempt = 0
    ) => {
      const absEp = getAbsEpisodeArg(seasonNum, episodeNum);
      fetchTorrentMeta(stream, seasonNum, episodeNum, undefined, absEp)
        .then((meta) => {
          if (requestIdRef.current !== reqId) return;
          if (!meta || meta.ok === false || !meta.duration) {
            if (attempt < 3) {
              retryTimerRef.current = window.setTimeout(() => {
                if (requestIdRef.current !== reqId) return;
                syncStreamMetadata(stream, seasonNum, episodeNum, reqId, attempt + 1);
              }, 1500);
            }
            return;
          }

          const cur = stateRef.current;
          const audioStreams = Array.isArray(meta.audioStreams) ? meta.audioStreams : [];
          const subtitleStreams = Array.isArray(meta.subtitleStreams) ? meta.subtitleStreams : [];
          const chapters = Array.isArray(meta.chapters) ? meta.chapters : [];
          const probedLangs = detectProbedLanguages(audioStreams);

          const curUrl = cur.source?.url || '';
          const resolvedMode = resolveStreamModeFromMeta(
            meta,
            curUrl,
            cur.audioIndex,
            cur.voiceover,
            getBrowserMediaCaps()
          );

          dispatch({
            type: 'META_SYNCED',
            container: {
              audio: audioStreams,
              subtitles: subtitleStreams,
              chapters,
              probedLangs,
            },
            duration: typeof meta.duration === 'number' ? meta.duration : undefined,
            mode: resolvedMode,
          });

          // The title claimed this language, but every track is explicitly tagged as another one
          // (e.g. a "MULTi" web rip without Russian): play the next release instead of a foreign dub,
          // but only if this release actually claimed cur.lang AND another untried release for cur.lang exists.
          const failedSet = new Set(cur.failedHashes);
          const hasOtherReleaseForLang =
            Boolean(cur.active) &&
            cur.streams.some(
              (s) =>
                s.infoHash !== cur.active!.infoHash &&
                !failedSet.has(s.infoHash) &&
                s.languages.includes(cur.lang)
            );
          const lacksRequestedLang =
            cur.audioIndex === null &&
            Boolean(cur.active?.languages.includes(cur.lang)) &&
            hasOtherReleaseForLang &&
            audioStreams.length > 0 &&
            audioStreams.every((a: ContainerAudioTrack) => {
              const tag = (a.lang || '').trim().toLowerCase();
              return Boolean(tag) && tag !== 'und' && !matchesContainerAudioLang(a, cur.lang);
            });
          if (lacksRequestedLang && cur.active) {
            console.warn(
              `[VDP][LangFallback] В раздаче ${cur.active.infoHash} нет дорожки "${cur.lang}" — переключение на другую раздачу`
            );
            fallbackToNextReleaseRef.current(positionGetterRef.current?.() ?? 0);
            return;
          }

          // The probe found HEVC/10-bit the title didn't reveal: try once per load for an H.264 release
          if (
            meta.needsTranscode &&
            cur.audioIndex === null &&
            codecSwitchReqRef.current !== reqId &&
            cur.active
          ) {
            codecSwitchReqRef.current = reqId;
            if (switchToH264Ref.current(positionGetterRef.current?.() ?? 0)) return;
          }

          // If we optimistically started at start=0 expecting direct range-seek
          // for an initial resume position, but probe revealed remux/transcode,
          // reload directly at startAtSec so resume succeeds cleanly.
          if (
            cur.source &&
            cur.source.offsetSec === 0 &&
            cur.source.startAtSec > 0 &&
            resolvedMode !== 'direct' &&
            resolvedMode !== 'external' &&
            cur.active
          ) {
            const nextGen = ++generationRef.current;
            const sArg = episodeContextRef.current.isSeries
              ? episodeContextRef.current.season
              : undefined;
            const eArg = episodeContextRef.current.isSeries
              ? episodeContextRef.current.episode
              : undefined;
            const absArg = getAbsEpisodeArg(sArg, eArg);
            const nextSource = buildStreamSource(
              (start) =>
                (resolvedMode === 'remux' || resolvedMode === 'transcode'
                  ? buildTorrentHlsUrl
                  : buildTorrentStreamUrl)(
                  cur.active!,
                  cur.lang,
                  start,
                  sArg,
                  eArg,
                  cur.audioIndex ?? undefined,
                  cur.voiceover || undefined,
                  resolvedMode === 'transcode' ||
                    cur.forcedTranscodeHashes.includes(cur.active!.infoHash) ||
                    cur.transcodeMaxHeight !== null,
                  cur.transcodeMaxHeight,
                  absArg
                ),
              resolvedMode,
              // Probe can take up to ~20s; by then the viewer has moved past the original resume point
              Math.max(cur.source.startAtSec, positionGetterRef.current?.() ?? 0),
              nextGen
            );
            dispatch({
              type: 'SOURCE_RELOADED',
              source: nextSource,
              startedAt: Date.now(),
            });
          }
        })
        .catch(() => {
          if (attempt < 3) {
            retryTimerRef.current = window.setTimeout(() => {
              if (requestIdRef.current !== reqId) return;
              syncStreamMetadata(stream, seasonNum, episodeNum, reqId, attempt + 1);
            }, 1500);
          }
        });
    },
    [getAbsEpisodeArg]
  );

  const startStream = useCallback(
    (
      stream: ResolvedTorrentStream,
      lang: AudioLangCode,
      quality: VideoQualityTier,
      startSec = 0,
      seasonNum?: number,
      episodeNum?: number,
      audioIdx?: number | null,
      voiceover?: string | null,
      voiceoverPool?: ResolvedTorrentStream[],
      forcedMode?: StreamMode,
      retryKey?: string | null,
      transcodeMaxHeight?: TranscodeQualityHeight | null
    ) => {
      clearMetaTimers();
      const reqId = ++requestIdRef.current;
      const nextGen = ++generationRef.current;
      const effectiveAudioIdx = typeof audioIdx === 'number' ? audioIdx : null;
      const effectiveVoice = voiceover || null;
      const effectiveMaxHeight =
        transcodeMaxHeight !== undefined
          ? transcodeMaxHeight
          : stateRef.current.transcodeMaxHeight;
      const isForcedTranscode =
        forcedMode === 'transcode' ||
        effectiveMaxHeight !== null ||
        stateRef.current.forcedTranscodeHashes.includes(stream.infoHash);

      const absEpArg = getAbsEpisodeArg(seasonNum, episodeNum);
      const probeUrl = buildTorrentStreamUrl(
        stream,
        lang,
        0,
        seasonNum,
        episodeNum,
        effectiveAudioIdx ?? undefined,
        effectiveVoice || undefined,
        isForcedTranscode,
        effectiveMaxHeight,
        absEpArg
      );
      if (!probeUrl) {
        dispatch({ type: 'SET_ERROR' });
        return;
      }
      const commitStreamStart = () => {
        if (requestIdRef.current !== reqId) return;
        const mode: StreamMode =
          effectiveMaxHeight !== null && probeUrl.includes('/api/torrent/stream')
            ? 'transcode'
            : (forcedMode ??
              (isForcedTranscode
                ? 'transcode'
                : resolveInitialStreamMode(stream, probeUrl, effectiveAudioIdx, effectiveVoice)));
        const source = buildStreamSource(
          (start) =>
            (mode === 'remux' || mode === 'transcode'
              ? buildTorrentHlsUrl
              : buildTorrentStreamUrl)(
              stream,
              lang,
              start,
              seasonNum,
              episodeNum,
              effectiveAudioIdx ?? undefined,
              effectiveVoice || undefined,
              isForcedTranscode,
              effectiveMaxHeight,
              absEpArg
            ),
          mode,
          startSec,
          nextGen
        );

        dispatch({
          type: 'STREAM_STARTED',
          stream,
          source,
          lang,
          quality,
          transcodeMaxHeight: effectiveMaxHeight,
          audioIndex: effectiveAudioIdx,
          voiceover: effectiveVoice,
          voiceoverPool,
          retryKey,
          startedAt: Date.now(),
        });

        if (probeUrl.includes('/api/torrent/stream')) {
          metaTimerRef.current = window.setTimeout(() => {
            if (requestIdRef.current === reqId) {
              syncStreamMetadata(stream, seasonNum, episodeNum, reqId, 0);
            }
          }, 150);
        }
      };

      const needsCachePrepare =
        !isStaticHostingOnly() &&
        !stream.isDebridCached &&
        !stream.debridUrl &&
        probeUrl.includes('/api/torrent/stream');

      if (!needsCachePrepare) {
        commitStreamStart();
        return;
      }

      const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
      const prepParams = new URLSearchParams();
      prepParams.set('infoHash', stream.infoHash);
      for (const tr of stream.trackers.slice(0, 5)) {
        prepParams.append('tr', tr);
      }
      const prepareUrl = `${apiBase}/api/torrent/prepare?${prepParams.toString()}`;
      const customPrepareKey = getTorboxApiKey();

      void (async () => {
        const startedWaitAt = Date.now();
        let lastActiveAt = Date.now();
        const MAX_TOTAL_WAIT_MS = 5 * 60 * 1000;
        const STALL_TIMEOUT_MS = 25 * 1000;

        while (requestIdRef.current === reqId) {
          try {
            const resp = await fetch(prepareUrl, {
              headers: customPrepareKey ? { 'X-Torbox-Key': customPrepareKey } : undefined,
              signal: AbortSignal.timeout(12000),
            });
            if (requestIdRef.current !== reqId) return;
            if (!resp.ok) {
              commitStreamStart();
              return;
            }
            const data = await resp.json().catch(() => null);
            if (requestIdRef.current !== reqId) return;

            if (!data || !data.ok || data.state === 'error' || data.state === 'ready') {
              if (data?.state === 'ready') {
                stream.isDebridCached = true;
              }
              dispatch({ type: 'SET_CACHE_WAIT', cacheWait: null });
              commitStreamStart();
              return;
            }

            const progress = typeof data.progress === 'number' ? data.progress : 0;
            const downloadSpeed = typeof data.downloadSpeed === 'number' ? data.downloadSpeed : 0;
            if (progress > 0 || downloadSpeed > 0) {
              lastActiveAt = Date.now();
            }

            dispatch({
              type: 'SET_CACHE_WAIT',
              cacheWait: {
                infoHash: stream.infoHash,
                progress,
                etaSeconds: typeof data.etaSeconds === 'number' ? data.etaSeconds : null,
                downloadSpeed,
                totalSize: typeof data.totalSize === 'number' ? data.totalSize : 0,
              },
            });

            const now = Date.now();
            if (
              now - startedWaitAt > MAX_TOTAL_WAIT_MS ||
              (progress === 0 && downloadSpeed === 0 && now - lastActiveAt > STALL_TIMEOUT_MS)
            ) {
              dispatch({ type: 'SET_CACHE_WAIT', cacheWait: null });
              commitStreamStart();
              return;
            }
          } catch {
            if (requestIdRef.current !== reqId) return;
            dispatch({ type: 'SET_CACHE_WAIT', cacheWait: null });
            commitStreamStart();
            return;
          }

          await new Promise((r) => setTimeout(r, 2000));
        }
      })();
    },
    [clearMetaTimers, getAbsEpisodeArg, syncStreamMetadata]
  );

  const beginResolving = useCallback(
    (durationHint = 0) => {
      clearMetaTimers();
      const reqId = ++requestIdRef.current;
      dispatch({ type: 'BEGIN_RESOLVE', requestId: reqId, durationHint });
    },
    [clearMetaTimers]
  );

  const fail = useCallback(() => {
    clearMetaTimers();
    ++requestIdRef.current;
    dispatch({ type: 'SET_ERROR' });
  }, [clearMetaTimers]);

  const loadEpisode = useCallback(
    async (args: LoadEpisodeArgs) => {
      clearMetaTimers();
      const reqId = ++requestIdRef.current;
      episodeContextRef.current = {
        imdbId: args.imdbId,
        isSeries: args.isSeries,
        season: args.season,
        episode: args.episode,
      };

      dispatch({
        type: 'BEGIN_RESOLVE',
        requestId: reqId,
        durationHint: args.durationHint ?? 0,
        voiceoverPool: args.voiceoverPool ?? [],
        voiceover: args.preferredVoiceover ?? null,
      });

      try {
        const streams = await fetchTorrentStreams(
          args.imdbId,
          args.isSeries,
          args.season,
          args.episode,
          args.searchTitles,
          Boolean(args.isAnime),
          args.releaseYear
        );
        if (requestIdRef.current !== reqId) return;

        if (streams.length === 0 && !args.preferredStream) {
          dispatch({ type: 'SET_ERROR' });
          return;
        }

        const hasPreferredLang =
          args.preferredLang &&
          (args.preferredStream ||
            streams.some((s) => s.languages.includes(args.preferredLang!)));
        const hasRu = streams.some((s) => s.languages.includes('ru'));
        const nextLang: AudioLangCode = hasPreferredLang
          ? args.preferredLang!
          : hasRu
            ? 'ru'
            : 'en';

        const normalizedVoice = args.preferredVoiceover?.trim().toLowerCase() || '';
        const voiceoverGroups = normalizedVoice
          ? groupStreamsByVoiceover(streams, nextLang)
          : [];
        const voiceoverGroupMatch =
          !args.preferredStream && normalizedVoice
            ? voiceoverGroups.find((g) => g.label.toLowerCase() === normalizedVoice) ||
              voiceoverGroups.find(
                (g) =>
                  g.label.toLowerCase().includes(normalizedVoice) ||
                  normalizedVoice.includes(g.label.toLowerCase())
              )
            : undefined;
        const poolByVoiceTitle =
          !args.preferredStream && !voiceoverGroupMatch && normalizedVoice
            ? streams.filter((s) =>
                (s.fullTitle || s.title).toLowerCase().includes(normalizedVoice)
              )
            : [];
        const poolForQuality =
          voiceoverGroupMatch && voiceoverGroupMatch.streams.length > 0
            ? voiceoverGroupMatch.streams
            : poolByVoiceTitle.length > 0
              ? poolByVoiceTitle
              : streams;

        const nextVoiceoverPool =
          voiceoverGroupMatch && voiceoverGroupMatch.streams.length > 0
            ? voiceoverGroupMatch.streams
            : poolByVoiceTitle.length > 0
              ? poolByVoiceTitle
              : args.voiceoverPool ?? [];

        dispatch({
          type: 'SET_STREAMS',
          streams,
          voiceoverPool: nextVoiceoverPool,
        });

        const qualities = getAvailableQualitiesForLang(poolForQuality, nextLang);
        const nextQuality: VideoQualityTier = args.preferredStream
          ? args.preferredStream.quality
          : args.preferredQuality && qualities.includes(args.preferredQuality)
            ? args.preferredQuality
            : qualities.includes('1080p')
              ? '1080p'
              : qualities[0];

        const normTargetHash = args.preferredStreamHash?.trim().toLowerCase() || '';
        const savedHashStream =
          !args.preferredStream && normTargetHash
            ? streams.find((s) => s.infoHash === normTargetHash) || null
            : null;
        // When matching a voiceover, never compare against unrelated studios' releases.
        const altPool =
          normalizedVoice && (voiceoverGroupMatch?.streams.length || poolByVoiceTitle.length > 0)
            ? voiceoverGroupMatch?.streams || poolByVoiceTitle
            : normalizedVoice
              ? []
              : poolForQuality;
        const alternative = altPool.length > 0 ? pickBestStream(altPool, nextLang, nextQuality) : null;
        // Don't resume a saved release that is worse than what the same voiceover offers now:
        // uncached means waiting hours for TorBox, HEVC means a transcode slower than real time.
        // If an explicit track index was chosen (e.g. inside a multi-dub pack), keep the hash unless uncached.
        const savedCached = savedHashStream ? shouldUseDebridForStream(savedHashStream) : false;
        const altCached = alternative ? shouldUseDebridForStream(alternative) : false;
        const savedIsWorse =
          Boolean(savedHashStream && alternative) &&
          ((!savedCached && altCached) ||
            (typeof args.preferredAudioIdx !== 'number' &&
              savedCached === altCached &&
              isHeavyCodecStream(savedHashStream!) &&
              !isHeavyCodecStream(alternative!)));
        const exactHashMatch = savedIsWorse ? null : savedHashStream;

        const best =
          args.preferredStream ||
          exactHashMatch ||
          pickBestStream(poolForQuality, nextLang, nextQuality) ||
          pickBestStream(streams, nextLang, nextQuality);
        if (!best) {
          dispatch({ type: 'SET_ERROR' });
          return;
        }

        const allowSavedAudioIdx =
          typeof args.preferredAudioIdx === 'number' &&
          (args.preferredStream
            ? best.infoHash === args.preferredStream.infoHash
            : !normTargetHash || best.infoHash === normTargetHash);
        const effectiveAudioIdx = allowSavedAudioIdx ? args.preferredAudioIdx! : null;
        const effectiveVoiceover =
          args.preferredVoiceover?.trim() ||
          (effectiveAudioIdx === null
            ? inferSingleStudioFromStreamTitle(best.fullTitle || best.title, nextLang)
            : null);

        const sArg = args.isSeries ? args.season : undefined;
        const eArg = args.isSeries ? args.episode : undefined;
        startStream(
          best,
          nextLang,
          best.quality,
          args.startSec ?? 0,
          sArg,
          eArg,
          effectiveAudioIdx,
          effectiveVoiceover,
          nextVoiceoverPool
        );
      } catch (err) {
        console.error('[VDP][Loader] Ошибка при загрузке потоков:', err);
        if (requestIdRef.current === reqId) {
          dispatch({ type: 'SET_ERROR' });
        }
      }
    },
    [clearMetaTimers, startStream]
  );

  const switchEpisodeInSession = useCallback(
    async (
      season: number,
      episode: number,
      opts?: {
        imdbId?: string;
        searchTitles?: string[];
        isAnime?: boolean;
        durationHint?: number;
      }
    ) => {
      const imdbId = opts?.imdbId ?? mediaContext?.imdbId;
      if (!imdbId) return;
      const cur = stateRef.current;
      await loadEpisode({
        imdbId,
        isSeries: true,
        season,
        episode,
        preferredLang: cur.lang,
        preferredQuality: cur.quality,
        startSec: 0,
        preferredAudioIdx: cur.audioIndex ?? undefined,
        voiceoverPool: cur.voiceoverPool.length > 0 ? cur.voiceoverPool : undefined,
        searchTitles: opts?.searchTitles ?? mediaContext?.searchTitles,
        preferredVoiceover: cur.voiceover,
        preferredStreamHash: cur.active?.infoHash,
        isAnime: opts?.isAnime ?? mediaContext?.isAnime,
        releaseYear: mediaContext?.releaseYear,
        durationHint: opts?.durationHint,
      });
    },
    [
      loadEpisode,
      mediaContext?.imdbId,
      mediaContext?.isAnime,
      mediaContext?.releaseYear,
      mediaContext?.searchTitles,
    ]
  );

  const setDirectUrl = useCallback(
    (url: string) => {
      clearMetaTimers();
      ++requestIdRef.current;
      ++generationRef.current;
      dispatch({ type: 'SET_DIRECT_URL', url });
    },
    [clearMetaTimers]
  );

  const reloadAt = useCallback((absSec: number) => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const nextGen = ++generationRef.current;
    const { isSeries, season, episode } = episodeContextRef.current;
    const sArg = isSeries ? season : undefined;
    const eArg = isSeries ? episode : undefined;
    const absArg = getAbsEpisodeArg(sArg, eArg);

    const maxHeight = cur.transcodeMaxHeight;
    const useForcedTranscode =
      maxHeight !== null ||
      cur.source?.mode === 'transcode' ||
      cur.forcedTranscodeHashes.includes(cur.active.infoHash);
    const probeUrl = buildTorrentStreamUrl(
      cur.active,
      cur.lang,
      0,
      sArg,
      eArg,
      cur.audioIndex ?? undefined,
      cur.voiceover || undefined,
      useForcedTranscode,
      maxHeight,
      absArg
    );
    const currentMode = cur.source?.mode ?? 'remux';
    const nextMode: StreamMode =
      !probeUrl.includes('/api/torrent/stream')
        ? 'external'
        : useForcedTranscode
          ? 'transcode'
          : currentMode;

    const nextSource = buildStreamSource(
      (start) =>
        (nextMode === 'remux' || nextMode === 'transcode'
          ? buildTorrentHlsUrl
          : buildTorrentStreamUrl)(
          cur.active!,
          cur.lang,
          start,
          sArg,
          eArg,
          cur.audioIndex ?? undefined,
          cur.voiceover || undefined,
          useForcedTranscode,
          maxHeight,
          absArg
        ),
      nextMode,
      absSec,
      nextGen
    );

    dispatch({
      type: 'SOURCE_RELOADED',
      source: nextSource,
      startedAt: Date.now(),
    });
  }, [getAbsEpisodeArg]);

  const switchLanguage = useCallback(
    (lang: AudioLangCode, currentPos: number) => {
      const cur = stateRef.current;
      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;
      const failedSet = new Set(cur.failedHashes);

      if (
        cur.active &&
        !failedSet.has(cur.active.infoHash) &&
        cur.container.probedLangs.includes(lang)
      ) {
        startStream(
          cur.active,
          lang,
          cur.quality,
          currentPos,
          sArg,
          eArg,
          null,
          null,
          cur.voiceoverPool,
          'remux'
        );
        return;
      }

      const qualities = getAvailableQualitiesForLang(cur.streams, lang);
      const nextQuality = qualities.includes(cur.quality) ? cur.quality : qualities[0];
      const candidate = pickBestStream(cur.streams, lang, nextQuality, failedSet);
      if (candidate) {
        const nextPool = candidate.infoHash !== cur.active?.infoHash ? [] : cur.voiceoverPool;
        startStream(candidate, lang, candidate.quality, currentPos, sArg, eArg, null, null, nextPool);
      }
    },
    [startStream]
  );

  const selectAudioTrack = useCallback(
    (track: ContainerAudioTrack, currentPos: number) => {
      const cur = stateRef.current;
      if (!cur.active) return;

      const rawTrackLang = (track.lang || '').toLowerCase().trim();
      let nextLang: AudioLangCode = cur.lang;
      if (['ru', 'rus', 'russian'].includes(rawTrackLang)) nextLang = 'ru';
      else if (['uk', 'ukr', 'ua', 'ukrainian'].includes(rawTrackLang)) nextLang = 'uk';
      else if (['en', 'eng', 'english'].includes(rawTrackLang)) nextLang = 'en';
      else if (['de', 'deu', 'ger', 'german'].includes(rawTrackLang)) nextLang = 'de';
      else if (['pl', 'pol', 'polish'].includes(rawTrackLang)) nextLang = 'pl';
      else if (['ja', 'jpn', 'jap', 'japanese'].includes(rawTrackLang)) nextLang = 'ja';

      // Derive a durable voiceover hint (even for custom studio names) so the next episode
      // resolves the same dub when track indices or infoHashes change.
      const sameLangTrackCount = cur.container.audio.filter((a) =>
        matchesContainerAudioLang(a, nextLang)
      ).length;
      const nextVoice =
        deriveTrackVoiceoverHint(
          track.title || '',
          nextLang,
          sameLangTrackCount <= 1 ? cur.active?.fullTitle || cur.active?.title : undefined
        ) ?? (sameLangTrackCount <= 1 && nextLang === cur.lang ? cur.voiceover : null);

      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;

      startStream(
        cur.active,
        nextLang,
        cur.quality,
        currentPos,
        sArg,
        eArg,
        track.audioIndex,
        nextVoice,
        cur.voiceoverPool,
        cur.source?.mode === 'transcode' ? 'transcode' : 'remux'
      );
    },
    [startStream]
  );

  const selectVoiceoverGroup = useCallback(
    (
      stream: ResolvedTorrentStream,
      groupStreams: ResolvedTorrentStream[],
      currentPos: number,
      voiceoverLabel?: string
    ) => {
      const cur = stateRef.current;
      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;

      startStream(
        stream,
        cur.lang,
        stream.quality,
        currentPos,
        sArg,
        eArg,
        null,
        voiceoverLabel || null,
        groupStreams
      );
    },
    [startStream]
  );

  const switchQuality = useCallback(
    (quality: VideoQualityTier, currentPos: number): boolean => {
      const cur = stateRef.current;
      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;
      const failedSet = new Set(cur.failedHashes);

      const qualityPool = cur.voiceoverPool.length > 0 ? cur.voiceoverPool : cur.streams;
      const candidate = pickBestStream(qualityPool, cur.lang, quality, failedSet, true);
      if (candidate) {
        startStream(
          candidate,
          cur.lang,
          candidate.quality,
          currentPos,
          sArg,
          eArg,
          // Track N in another release is usually a different dub; let the server pick by voice
          candidate.infoHash === cur.active?.infoHash ? cur.audioIndex : null,
          cur.voiceover,
          cur.voiceoverPool,
          undefined,
          undefined,
          null
        );
        return true;
      }
      return false;
    },
    [startStream]
  );

  const switchTranscodeQuality = useCallback(
    (maxHeight: TranscodeQualityHeight | null, currentPos: number): boolean => {
      const cur = stateRef.current;
      if (!cur.active) return false;
      if (cur.transcodeMaxHeight === maxHeight) return false;
      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;

      startStream(
        cur.active,
        cur.lang,
        cur.quality,
        currentPos,
        sArg,
        eArg,
        cur.audioIndex,
        cur.voiceover,
        cur.voiceoverPool,
        maxHeight !== null ? 'transcode' : undefined,
        undefined,
        maxHeight
      );
      return true;
    },
    [startStream]
  );

  const selectSubtitle = useCallback((subIndex: number | null) => {
    dispatch({ type: 'SUBTITLE_SELECTED', subtitleIndex: subIndex });
  }, []);

  const fallbackToNextRelease = useCallback(
    (currentPos: number) => {
      const cur = stateRef.current;
      if (!cur.active) {
        dispatch({ type: 'SET_ERROR' });
        return;
      }
      if (cur.failedHashes.length >= 2) {
        console.warn('[VDP][Fallback] Превышен лимит попыток переключения раздач (2)');
        dispatch({ type: 'SET_ERROR' });
        return;
      }
      const failedHash = cur.active.infoHash;
      const posSec = Math.max(0, Math.floor(currentPos));
      const { isSeries, season, episode } = episodeContextRef.current;

      dispatch({ type: 'MARK_FAILED', infoHash: failedHash });
      const failedSet = new Set([...cur.failedHashes, failedHash]);
      // Stay within the chosen voiceover's releases before falling back to any release in the language
      const fromVoiceoverPool =
        cur.voiceoverPool.length > 0
          ? pickBestStream(cur.voiceoverPool, cur.lang, cur.quality, failedSet)
          : null;
      const nextCandidate =
        fromVoiceoverPool || pickBestStream(cur.streams, cur.lang, cur.quality, failedSet);

      if (nextCandidate) {
        console.warn(
          `[VDP][Fallback] Поток дал сбой, переключение на раздачу infoHash=${nextCandidate.infoHash}...`
        );
        const preserveAudioIdx =
          nextCandidate.infoHash === cur.active.infoHash ? cur.audioIndex : null;
        startStream(
          nextCandidate,
          cur.lang,
          nextCandidate.quality,
          posSec,
          isSeries ? season : undefined,
          isSeries ? episode : undefined,
          preserveAudioIdx,
          fromVoiceoverPool ? cur.voiceover : null,
          fromVoiceoverPool ? cur.voiceoverPool : []
        );
      } else {
        dispatch({ type: 'SET_ERROR' });
      }
    },
    [startStream]
  );
  fallbackToNextReleaseRef.current = fallbackToNextRelease;

  // Returns false (keep transcoding) when no release is clearly H.264: better slow than failing
  const switchToH264 = useCallback(
    (currentPos: number): boolean => {
      const cur = stateRef.current;
      if (!cur.active || cur.audioIndex !== null) return false;
      const excluded = new Set([...cur.failedHashes, cur.active.infoHash]);
      let pool: ResolvedTorrentStream[];
      if (cur.voiceoverPool.length > 0) {
        pool = cur.voiceoverPool;
      } else if (cur.voiceover) {
        pool =
          groupStreamsByVoiceover(cur.streams, cur.lang).find(
            (g) => g.label.toLowerCase() === cur.voiceover!.toLowerCase()
          )?.streams || [];
      } else {
        pool = cur.streams;
      }
      if (pool.length === 0) return false;
      const alt = pickBestStream(pool.filter(isLikelyH264Stream), cur.lang, cur.quality, excluded);
      if (!alt) return false;
      console.warn(
        `[VDP][CodecFallback] Раздача ${cur.active.infoHash} требует перекодирования — переключение на H.264 ${alt.infoHash}`
      );
      // Not marked failed: if the H.264 release breaks, the slow transcode is still a better last resort than an error
      const { isSeries, season, episode } = episodeContextRef.current;
      startStream(
        alt,
        cur.lang,
        alt.quality,
        Math.max(0, Math.floor(currentPos)),
        isSeries ? season : undefined,
        isSeries ? episode : undefined,
        null,
        cur.voiceover,
        cur.voiceoverPool
      );
      return true;
    },
    [startStream]
  );
  switchToH264Ref.current = switchToH264;

  const reportFailure = useCallback(
    (currentPos: number, mediaErrorCode?: number) => {
      const cur = stateRef.current;
      if (!cur.active) {
        dispatch({ type: 'SET_ERROR' });
        return;
      }

      const failedHash = cur.active.infoHash;
      const posSec = Math.max(0, Math.floor(currentPos));
      const { isSeries, season, episode } = episodeContextRef.current;
      const sArg = isSeries ? season : undefined;
      const eArg = isSeries ? episode : undefined;

      // Only upgrade remux -> transcode on actual decode errors (MEDIA_ERR_DECODE === 3).
      // HTTP 502/504 errors produce MEDIA_ERR_SRC_NOT_SUPPORTED (4) and should fall back to another release instead.
      if (
        mediaErrorCode === 3 &&
        cur.source?.mode === 'remux' &&
        !cur.forcedTranscodeHashes.includes(failedHash)
      ) {
        const transcodeKey = `${failedHash}:tx:${posSec}`;
        console.warn(
          `[VDP][DecodeFallback] Ошибка декодера (code=${mediaErrorCode}) в remux на ${posSec}s — переключение на безопасный transcode (yuv420p)...`
        );
        dispatch({ type: 'MARK_TRANSCODE', infoHash: failedHash });
        startStream(
          cur.active,
          cur.lang,
          cur.quality,
          posSec,
          sArg,
          eArg,
          cur.audioIndex,
          cur.voiceover,
          cur.voiceoverPool,
          'transcode',
          transcodeKey
        );
        return;
      }

      const retryKey = `${failedHash}:${posSec}`;
      const isSeekingOrEarlyFailure =
        posSec > 3 ||
        (cur.source?.offsetSec ?? 0) > 0 ||
        Date.now() - cur.streamStartedAt < 8000;

      // Do not loop on MEDIA_ERR_DECODE (3) or HTTP source errors (4) with identical URL
      if (
        mediaErrorCode !== 3 &&
        mediaErrorCode !== 4 &&
        isSeekingOrEarlyFailure &&
        cur.lastRetryKey !== retryKey
      ) {
        console.warn(`[VDP][SeekRetry] Повторное подключение к текущему потоку с позиции ${posSec}s...`);
        startStream(
          cur.active,
          cur.lang,
          cur.quality,
          posSec,
          sArg,
          eArg,
          cur.audioIndex,
          cur.voiceover,
          cur.voiceoverPool,
          cur.source?.mode === 'transcode' ? 'transcode' : undefined,
          retryKey
        );
        return;
      }

      fallbackToNextRelease(posSec);
    },
    [fallbackToNextRelease, startStream]
  );

  const syncMetadata = useCallback(() => {
    const cur = stateRef.current;
    if (!cur.active) return;
    const { isSeries, season, episode } = episodeContextRef.current;
    syncStreamMetadata(
      cur.active,
      isSeries ? season : undefined,
      isSeries ? episode : undefined,
      requestIdRef.current,
      0
    );
  }, [syncStreamMetadata]);

  const markSourceReady = useCallback(() => {
    dispatch({ type: 'SOURCE_READY' });
  }, []);

  const updateDuration = useCallback((duration: number) => {
    dispatch({ type: 'DURATION_UPDATED', duration });
  }, []);

  const reset = useCallback(() => {
    clearMetaTimers();
    const reqId = ++requestIdRef.current;
    ++generationRef.current;
    dispatch({ type: 'RESET', requestId: reqId });
  }, [clearMetaTimers]);

  // Watchdog for stalled connecting streams (e.g. hanging playlist.m3u8 or silent 502)
  useEffect(() => {
    if (state.status !== 'connecting' || state.cacheWait !== null) return;
    const timer = window.setTimeout(() => {
      if (stateRef.current.status !== 'connecting' || stateRef.current.cacheWait !== null) return;
      console.warn('[VDP][Watchdog] Таймаут подключения к потоку (18с)');
      const pos = positionGetterRef.current?.() ?? 0;
      reportFailure(pos, 4);
    }, 18_000);
    return () => window.clearTimeout(timer);
  }, [state.status, state.generation, state.cacheWait, reportFailure]);

  // Preload next episode + warm ffprobe metadata in background while watching
  useEffect(() => {
    if (
      !mediaContext?.active ||
      !mediaContext.isSeries ||
      !mediaContext.imdbId ||
      !state.source?.url ||
      state.status !== 'ready'
    ) {
      return;
    }

    const currentSeasonInfo = mediaContext.seasons.find(
      (s) => s.seasonNumber === mediaContext.season
    );
    const maxEp = currentSeasonInfo?.episodeCount || 999;
    const nextEp = mediaContext.episode < maxEp ? mediaContext.episode + 1 : 1;
    const nextSeason =
      mediaContext.episode < maxEp
        ? mediaContext.season
        : mediaContext.seasons.find((s) => s.seasonNumber > mediaContext.season)?.seasonNumber;
    if (!nextSeason) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        if (mediaContext.tmdbId) {
          const epList = await fetchSeasonEpisodes(
            mediaContext.tmdbId,
            nextSeason,
            mediaContext.seasons.find((s) => s.seasonNumber === nextSeason)?.episodeCount || 12,
            mediaContext.imdbId || undefined
          ).catch(() => []);
          const targetEpInfo = epList.find((e) => e.episodeNumber === nextEp);
          if (targetEpInfo && !getEpisodeAvailability(targetEpInfo, epList).released) {
            return;
          }
        }
        const streams = await fetchTorrentStreams(
          mediaContext.imdbId!,
          true,
          nextSeason,
          nextEp,
          mediaContext.searchTitles,
          mediaContext.isAnime,
          mediaContext.releaseYear
        );
        if (streams.length === 0) return;
        const targetHash = state.active?.infoHash;
        const sameHash = targetHash ? streams.find((s) => s.infoHash === targetHash) : undefined;
        const voicePool =
          state.voiceover && !sameHash
            ? groupStreamsByVoiceover(streams, state.lang).find(
                (g) => g.label.toLowerCase() === state.voiceover!.toLowerCase()
              )?.streams || streams
            : streams;
        const nextStream = sameHash || pickBestStream(voicePool, state.lang, state.quality);
        if (nextStream) {
          preloadTorrentInBackend(
            nextStream.infoHash,
            nextStream.trackers,
            shouldUseDebridForStream(nextStream) ? nextStream.debridUrl : undefined,
            nextSeason,
            nextEp,
            nextStream.fileIdx,
            nextStream.filename,
            resolveAbsoluteEpisodeNumber(
              mediaContext.imdbId,
              nextSeason,
              nextEp,
              mediaContext.seasons
            )
          );
        }
      })().catch(() => {});
    }, 4000);

    return () => window.clearTimeout(timer);
  }, [
    mediaContext?.active,
    mediaContext?.tmdbId,
    mediaContext?.imdbId,
    mediaContext?.isAnime,
    mediaContext?.isSeries,
    mediaContext?.searchTitles,
    mediaContext?.season,
    mediaContext?.episode,
    mediaContext?.seasons,
    state.active?.infoHash,
    state.lang,
    state.quality,
    state.source?.url,
    state.status,
    state.voiceover,
  ]);

  const subtitleUrl = useMemo(() => {
    if (!state.active || state.subtitleIndex === null) return null;
    const offset = state.source?.offsetSec ?? 0;
    const isSeries = episodeContextRef.current.isSeries;
    return buildTorrentSubtitleUrl(
      state.active,
      state.subtitleIndex,
      offset,
      isSeries ? episodeContextRef.current.season : undefined,
      isSeries ? episodeContextRef.current.episode : undefined,
      isSeries
        ? getAbsEpisodeArg(episodeContextRef.current.season, episodeContextRef.current.episode)
        : undefined
    );
  }, [getAbsEpisodeArg, state.active, state.source?.offsetSec, state.subtitleIndex]);

  return {
    state,
    streamGeneration: state.generation,
    subtitleUrl,
    beginResolving,
    fail,
    loadEpisode,
    switchEpisodeInSession,
    setDirectUrl,
    reloadAt,
    switchLanguage,
    selectAudioTrack,
    selectVoiceoverGroup,
    switchQuality,
    switchTranscodeQuality,
    selectSubtitle,
    reportFailure,
    syncMetadata,
    markSourceReady,
    updateDuration,
    reset,
    positionGetterRef,
  };
}
