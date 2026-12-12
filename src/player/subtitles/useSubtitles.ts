import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTorrentSubtitleUrl,
  type ContainerSubtitleTrack,
  type ResolvedTorrentStream,
} from '../../utils/torrentResolver';
import { getTorboxApiKey } from '../../utils/storage';
import { useI18n } from '../../utils/i18n';
import {
  decodeSubtitleBuffer,
  extractSubtitleReleaseMeta,
  parseSubtitles,
} from './subtitleParser';
import {
  buildSubtitleMediaKey,
  loadEpisodeSubtitlePref,
  loadSubtitleStyle,
  roundSubtitleOffset,
  saveEpisodeSubtitlePref,
  saveSubtitleStyle,
} from './subtitleStorage';
import {
  DEFAULT_SUBTITLE_STYLE,
  type ActiveSubtitleTrack,
  type ExternalSubtitleItem,
  type SubtitleCue,
  type SubtitleStyleSettings,
} from './subtitleTypes';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function buildSubtitleProxyUrl(path: string, params: URLSearchParams): string {
  const qs = params.toString();
  return API_BASE_URL ? `${API_BASE_URL}${path}?${qs}` : `${path}?${qs}`;
}

export interface UseSubtitlesOptions {
  imdbId: string | null | undefined;
  tmdbId: number | null | undefined;
  isSeries: boolean;
  season: number;
  episode: number;
  absoluteEpisode?: number;
  activeStream: ResolvedTorrentStream | null;
  embeddedTracks: ContainerSubtitleTrack[];
  currentVoiceover?: string | null;
  onNotify?: (msg: string) => void;
}

export interface UseSubtitlesResult {
  cues: SubtitleCue[];
  activeTrack: ActiveSubtitleTrack | null;
  offsetSec: number;
  style: SubtitleStyleSettings;
  externalTracks: ExternalSubtitleItem[];
  embeddedTracks: ContainerSubtitleTrack[];
  hasSearchedExternal: boolean;
  isSearchingExternal: boolean;
  isLoadingTrack: boolean;
  error: string | null;
  searchExternalSubtitles: (force?: boolean) => Promise<void>;
  selectExternalTrack: (item: ExternalSubtitleItem) => Promise<boolean>;
  loadLocalFile: (file: File) => Promise<boolean>;
  selectEmbeddedTrack: (subIndex: number) => Promise<boolean>;
  disableSubtitles: () => void;
  toggleSubtitles: () => void;
  setOffsetSec: (nextOffset: number) => void;
  nudgeOffset: (deltaSec: number) => void;
  snapCueToTime: (cue: SubtitleCue, targetTimeSec: number) => void;
  resetOffset: () => void;
  updateStyle: (patch: Partial<SubtitleStyleSettings>) => void;
  resetStyle: () => void;
}

export function useSubtitles({
  imdbId,
  tmdbId,
  isSeries,
  season,
  episode,
  absoluteEpisode,
  activeStream,
  embeddedTracks,
  currentVoiceover,
  onNotify,
}: UseSubtitlesOptions): UseSubtitlesResult {
  const { tr } = useI18n();
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [activeTrack, setActiveTrack] = useState<ActiveSubtitleTrack | null>(null);
  const [offsetSec, setOffsetSecState] = useState<number>(0);
  const [style, setStyle] = useState<SubtitleStyleSettings>(() => loadSubtitleStyle());
  const [externalTracks, setExternalTracks] = useState<ExternalSubtitleItem[]>([]);
  const [hasSearchedExternal, setHasSearchedExternal] = useState(false);
  const [isSearchingExternal, setIsSearchingExternal] = useState(false);
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaKey = useMemo(
    () => buildSubtitleMediaKey(imdbId, tmdbId, isSeries, season, episode),
    [episode, imdbId, isSeries, season, tmdbId]
  );

  const mediaKeyRef = useRef(mediaKey);
  mediaKeyRef.current = mediaKey;
  const activeTrackRef = useRef<ActiveSubtitleTrack | null>(null);
  activeTrackRef.current = activeTrack;
  const lastTrackRef = useRef<{ track: ActiveSubtitleTrack; cues: SubtitleCue[] } | null>(null);
  const searchPromiseRef = useRef<{ key: string; promise: Promise<ExternalSubtitleItem[]> } | null>(
    null
  );
  const textCacheRef = useRef<Map<string, SubtitleCue[]>>(new Map());
  const autoRestoreKeyRef = useRef<string | null>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // Reset per-episode subtitle state when changing media/episode
  useEffect(() => {
    setCues([]);
    setActiveTrack(null);
    setOffsetSecState(0);
    setExternalTracks([]);
    setHasSearchedExternal(false);
    setIsSearchingExternal(false);
    setIsLoadingTrack(false);
    setError(null);
    lastTrackRef.current = null;
    autoRestoreKeyRef.current = null;
  }, [mediaKey]);

  const persistPref = useCallback(
    (track: ActiveSubtitleTrack | null, nextOffset: number) => {
      if (!mediaKeyRef.current) return;
      if (!track) {
        saveEpisodeSubtitlePref(mediaKeyRef.current, {
          trackKey: null,
          offsetSec: 0,
        });
        return;
      }
      if (track.kind === 'local') {
        // Local File objects cannot be re-opened across reloads, keep trackKey non-persistent but remember offset if same session
        return;
      }
      saveEpisodeSubtitlePref(mediaKeyRef.current, {
        trackKey: track.key,
        kind: track.kind,
        lang: track.lang,
        label: track.label,
        externalId: track.externalId,
        subIndex: track.subIndex,
        offsetSec: nextOffset,
      });
    },
    []
  );

  const searchExternalSubtitles = useCallback(
    async (force = false) => {
      if (!mediaKey) return;
      const validImdb = imdbId && /^tt\d+$/i.test(imdbId.trim()) ? imdbId.trim() : '';
      const validTmdb = typeof tmdbId === 'number' && tmdbId > 0 ? String(tmdbId) : '';
      if (!validImdb && !validTmdb) {
        setHasSearchedExternal(true);
        setExternalTracks([]);
        return;
      }

      if (!force && hasSearchedExternal && searchPromiseRef.current?.key === mediaKey) {
        return;
      }
      if (!force && searchPromiseRef.current?.key === mediaKey) {
        await searchPromiseRef.current.promise.catch(() => {});
        return;
      }

      setIsSearchingExternal(true);
      setError(null);
      const targetKey = mediaKey;

      const promise = (async (): Promise<ExternalSubtitleItem[]> => {
        const params = new URLSearchParams();
        if (validImdb) params.set('imdbId', validImdb);
        if (validTmdb) params.set('tmdbId', validTmdb);
        params.set('type', isSeries ? 'series' : 'movie');
        if (isSeries) {
          params.set('season', String(Math.max(1, season)));
          params.set('episode', String(Math.max(1, episode)));
        }

        const res = await fetch(buildSubtitleProxyUrl('/api/subtitles/search', params));
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as { ok?: boolean; items?: ExternalSubtitleItem[] };
        const rawItems = Array.isArray(data.items) ? data.items : [];
        return rawItems.map((item) => {
          const meta = extractSubtitleReleaseMeta(item.fileName);
          return {
            ...item,
            voiceoverTag: item.voiceoverTag || meta.voiceoverTag,
            releaseLabel: item.releaseLabel || meta.releaseLabel,
            isHearingImpaired: item.isHearingImpaired || meta.isHearingImpaired,
          };
        });
      })();

      searchPromiseRef.current = { key: targetKey, promise };
      try {
        const items = await promise;
        if (mediaKeyRef.current !== targetKey) return;
        setExternalTracks(items);
        setHasSearchedExternal(true);
      } catch {
        if (mediaKeyRef.current !== targetKey) return;
        setHasSearchedExternal(true);
        setError(tr('Не удалось загрузить каталог субтитров', 'Failed to search subtitles'));
      } finally {
        if (mediaKeyRef.current === targetKey) {
          setIsSearchingExternal(false);
        }
      }
    },
    [episode, hasSearchedExternal, imdbId, isSeries, mediaKey, season, tmdbId, tr]
  );

  const activateTrackWithCues = useCallback(
    (track: ActiveSubtitleTrack, parsedCues: SubtitleCue[], restoreSavedOffset = true) => {
      const savedPref = loadEpisodeSubtitlePref(mediaKeyRef.current);
      const nextOffset =
        restoreSavedOffset && savedPref && savedPref.trackKey === track.key
          ? savedPref.offsetSec
          : 0;
      setCues(parsedCues);
      setActiveTrack(track);
      setOffsetSecState(nextOffset);
      lastTrackRef.current = { track, cues: parsedCues };
      persistPref(track, nextOffset);
    },
    [persistPref]
  );

  const selectExternalTrack = useCallback(
    async (item: ExternalSubtitleItem): Promise<boolean> => {
      const targetKey = mediaKeyRef.current;
      const track: ActiveSubtitleTrack = {
        kind: 'external',
        key: `ext:${item.id}`,
        label: item.releaseLabel ? `${item.langLabel} · ${item.releaseLabel}` : item.langLabel,
        lang: item.lang,
        provider: item.provider,
        fileName: item.fileName,
        externalId: item.id,
        url: item.downloadUrl,
      };

      const cached = textCacheRef.current.get(item.downloadUrl);
      if (cached) {
        activateTrackWithCues(track, cached, true);
        setError(null);
        return true;
      }

      setIsLoadingTrack(true);
      setError(null);
      try {
        const params = new URLSearchParams({ url: item.downloadUrl });
        const res = await fetch(buildSubtitleProxyUrl('/api/subtitles/fetch', params));
        if (!res.ok) {
          throw new Error(`Subtitle fetch HTTP ${res.status}`);
        }
        const text = await res.text();
        const parsed = parseSubtitles(text, item.format);
        if (parsed.length === 0) {
          throw new Error('Empty subtitle track');
        }
        textCacheRef.current.set(item.downloadUrl, parsed);
        if (mediaKeyRef.current !== targetKey) return false;
        activateTrackWithCues(track, parsed, true);
        return true;
      } catch {
        if (mediaKeyRef.current === targetKey) {
          const msg = tr('Не удалось загрузить субтитры', 'Failed to load subtitles');
          setError(msg);
          onNotifyRef.current?.(msg);
        }
        return false;
      } finally {
        if (mediaKeyRef.current === targetKey) {
          setIsLoadingTrack(false);
        }
      }
    },
    [activateTrackWithCues, tr]
  );

  const loadLocalFile = useCallback(
    async (file: File): Promise<boolean> => {
      setIsLoadingTrack(true);
      setError(null);
      try {
        const buffer = await file.arrayBuffer();
        const text = decodeSubtitleBuffer(buffer);
        const lower = file.name.toLowerCase();
        const hint = lower.endsWith('.ass') || lower.endsWith('.ssa')
          ? 'ass'
          : lower.endsWith('.vtt')
            ? 'vtt'
            : 'srt';
        const parsed = parseSubtitles(text, hint);
        if (parsed.length === 0) {
          throw new Error('No subtitle cues parsed');
        }
        const track: ActiveSubtitleTrack = {
          kind: 'local',
          key: `local:${file.name}:${file.size}`,
          label: file.name.replace(/\.(?:srt|vtt|ass|ssa)$/i, ''),
          lang: 'local',
          fileName: file.name,
        };
        activateTrackWithCues(track, parsed, false);
        onNotifyRef.current?.(
          tr(`Субтитры: ${track.label}`, `Subtitles: ${track.label}`)
        );
        return true;
      } catch {
        const msg = tr(
          'Не удалось прочитать файл субтитров',
          'Failed to parse subtitle file'
        );
        setError(msg);
        onNotifyRef.current?.(msg);
        return false;
      } finally {
        setIsLoadingTrack(false);
      }
    },
    [activateTrackWithCues, tr]
  );

  const selectEmbeddedTrack = useCallback(
    async (subIndex: number): Promise<boolean> => {
      if (!activeStream) return false;
      const targetKey = mediaKeyRef.current;
      const metaTrack = embeddedTracks.find((t) => t.subIndex === subIndex);
      const label =
        metaTrack?.title ||
        metaTrack?.lang?.toUpperCase() ||
        tr(`Дорожка #${subIndex + 1}`, `Track #${subIndex + 1}`);
      const subUrl = buildTorrentSubtitleUrl(
        activeStream,
        subIndex,
        0,
        isSeries ? season : undefined,
        isSeries ? episode : undefined,
        absoluteEpisode
      );
      const track: ActiveSubtitleTrack = {
        kind: 'embedded',
        key: `emb:${subIndex}`,
        label,
        lang: metaTrack?.lang || 'und',
        subIndex,
        url: subUrl,
      };

      const cached = textCacheRef.current.get(subUrl);
      if (cached) {
        activateTrackWithCues(track, cached, true);
        setError(null);
        return true;
      }

      setIsLoadingTrack(true);
      setError(null);
      const customKey = getTorboxApiKey();
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 50_000);
      try {
        const res = await fetch(subUrl, {
          headers: customKey ? { 'X-Torbox-Key': customKey } : undefined,
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Embedded subtitle HTTP ${res.status}`);
        }
        const rawSubText = await res.text();
        const parsed = parseSubtitles(rawSubText);
        if (parsed.length === 0) {
          throw new Error('Empty embedded subtitle track');
        }
        textCacheRef.current.set(subUrl, parsed);
        if (mediaKeyRef.current !== targetKey) return false;
        activateTrackWithCues(track, parsed, true);
        return true;
      } catch {
        if (mediaKeyRef.current === targetKey) {
          const msg = tr('Не удалось загрузить субтитры', 'Failed to load subtitles');
          setError(msg);
          onNotifyRef.current?.(msg);
        }
        return false;
      } finally {
        window.clearTimeout(timeoutId);
        if (mediaKeyRef.current === targetKey) {
          setIsLoadingTrack(false);
        }
      }
    },
    [absoluteEpisode, activeStream, activateTrackWithCues, embeddedTracks, episode, isSeries, season, tr]
  );

  const disableSubtitles = useCallback(() => {
    setActiveTrack(null);
    setCues([]);
    setOffsetSecState(0);
    setError(null);
    persistPref(null, 0);
  }, [persistPref]);

  const toggleSubtitles = useCallback(() => {
    if (activeTrackRef.current) {
      disableSubtitles();
      onNotifyRef.current?.(tr('Субтитры: Выкл', 'Subtitles: Off'));
      return;
    }
    const last = lastTrackRef.current;
    if (last && last.cues.length > 0) {
      activateTrackWithCues(last.track, last.cues, true);
      onNotifyRef.current?.(
        tr(`Субтитры: ${last.track.label}`, `Subtitles: ${last.track.label}`)
      );
      return;
    }
    onNotifyRef.current?.(tr('Откройте CC для выбора субтитров', 'Open CC to choose subtitles'));
  }, [activateTrackWithCues, disableSubtitles, tr]);

  const setOffsetSec = useCallback(
    (nextOffset: number) => {
      const clamped = roundSubtitleOffset(Math.max(-3600, Math.min(3600, nextOffset)));
      setOffsetSecState(clamped);
      if (activeTrackRef.current) {
        persistPref(activeTrackRef.current, clamped);
      }
    },
    [persistPref]
  );

  const nudgeOffset = useCallback(
    (deltaSec: number) => {
      setOffsetSecState((prev) => {
        const next = roundSubtitleOffset(Math.max(-3600, Math.min(3600, prev + deltaSec)));
        if (activeTrackRef.current) {
          persistPref(activeTrackRef.current, next);
        }
        return next;
      });
    },
    [persistPref]
  );

  const snapCueToTime = useCallback(
    (cue: SubtitleCue, targetTimeSec: number) => {
      if (!Number.isFinite(targetTimeSec)) return;
      setOffsetSec(targetTimeSec - cue.startSec);
    },
    [setOffsetSec]
  );

  const resetOffset = useCallback(() => {
    setOffsetSec(0);
  }, [setOffsetSec]);

  const updateStyle = useCallback((patch: Partial<SubtitleStyleSettings>) => {
    setStyle((prev) => {
      const next: SubtitleStyleSettings = {
        ...prev,
        ...patch,
        bottomMargin:
          patch.bottomMargin !== undefined
            ? Math.max(0, Math.min(140, Math.round(patch.bottomMargin)))
            : prev.bottomMargin,
      };
      saveSubtitleStyle(next);
      return next;
    });
  }, []);

  const resetStyle = useCallback(() => {
    const next = { ...DEFAULT_SUBTITLE_STYLE };
    setStyle(next);
    saveSubtitleStyle(next);
  }, []);

  // Restore saved external/embedded preference lazily on episode open
  useEffect(() => {
    if (!mediaKey || activeTrackRef.current) return;
    if (autoRestoreKeyRef.current === mediaKey) return;
    const pref = loadEpisodeSubtitlePref(mediaKey);
    if (!pref || !pref.trackKey) return;

    if (pref.kind === 'embedded' && typeof pref.subIndex === 'number') {
      if (!activeStream || embeddedTracks.length === 0) return;
      const match = embeddedTracks.find((t) => t.subIndex === pref.subIndex);
      if (match) {
        autoRestoreKeyRef.current = mediaKey;
        void selectEmbeddedTrack(match.subIndex);
      }
      return;
    }

    if (pref.kind === 'external') {
      autoRestoreKeyRef.current = mediaKey;
      void searchExternalSubtitles();
    }
  }, [activeStream, embeddedTracks, mediaKey, searchExternalSubtitles, selectEmbeddedTrack]);

  // Once externalTracks load, auto-activate the saved external track if applicable
  useEffect(() => {
    if (!mediaKey || activeTrackRef.current || externalTracks.length === 0) return;
    const pref = loadEpisodeSubtitlePref(mediaKey);
    if (!pref || pref.kind !== 'external' || !pref.trackKey) return;
    const match =
      externalTracks.find((item) => `ext:${item.id}` === pref.trackKey) ||
      (pref.externalId ? externalTracks.find((item) => item.id === pref.externalId) : undefined);
    if (match) {
      void selectExternalTrack(match);
    }
  }, [externalTracks, mediaKey, selectExternalTrack]);

  // Note voiceover changes cleanly without breaking existing selection
  void currentVoiceover;

  return {
    cues,
    activeTrack,
    offsetSec,
    style,
    externalTracks,
    embeddedTracks,
    hasSearchedExternal,
    isSearchingExternal,
    isLoadingTrack,
    error,
    searchExternalSubtitles,
    selectExternalTrack,
    loadLocalFile,
    selectEmbeddedTrack,
    disableSubtitles,
    toggleSubtitles,
    setOffsetSec,
    nudgeOffset,
    snapCueToTime,
    resetOffset,
    updateStyle,
    resetStyle,
  };
}
