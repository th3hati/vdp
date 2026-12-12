import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { resolveMediaMetadata } from '../utils/catalogApi';
import { useI18n } from '../utils/i18n';
import { getDefaultAudioLang, getDefaultVideoQuality } from '../utils/storage';
import {
  type CubCatalogItem,
  type ResolvedMediaMetadata,
  type ResolvedTorrentStream,
  fetchTorrentStreams,
  pickBestStream,
} from '../utils/torrentResolver';
import { setRoomCurrentMedia } from './roomService';
import { isSupportedRoomSource, normalizeRoomCode } from './syncMath';
import type { RoomMediaItem, TogetherUserIdentity } from './types';
import { type UseTogetherRoomApi, useTogetherRoom } from './useTogetherRoom';
import './together.css';

export interface RoomNotice {
  text: string;
  tone: 'info' | 'warning' | 'error';
}

export interface LaunchCatalogItemOptions {
  season?: number;
  episode?: number;
  mode?: 'play' | 'queue';
  preferredStreamHash?: string | null;
  targetRoomCode?: string;
}

export interface TogetherRoomContextValue extends UseTogetherRoomApi {
  activeRoomCode: string | null;
  identity: TogetherUserIdentity;
  isRoomScreenVisible: boolean;
  lobbyError: string | null;
  clearLobbyError: () => void;
  unreadChatCount: number;
  resolvingItemKey: string | null;
  roomNotice: RoomNotice | null;
  dismissRoomNotice: () => void;
  enterRoom: (roomCode: string) => void;
  browseCatalog: () => void;
  leaveAndExit: () => Promise<void>;
  launchCatalogItemInRoom: (
    item: CubCatalogItem,
    opts?: LaunchCatalogItemOptions
  ) => Promise<boolean>;
  loadStreamsForItem: (
    item: CubCatalogItem,
    season?: number,
    episode?: number
  ) => Promise<{
    meta: ResolvedMediaMetadata;
    streams: ResolvedTorrentStream[];
    bestHash: string | null;
  }>;
}

const TogetherRoomContext = createContext<TogetherRoomContextValue | null>(null);

interface TogetherRoomProviderProps {
  user: User | null;
  profileDisplayName: string | null;
  profilePhotoURL: string | null;
  activeRoomCode: string | null;
  isRoomScreenVisible: boolean;
  onEnterRoom: (roomCode: string) => void;
  onLeaveToLobby: () => void;
  onBrowseCatalog: () => void;
  children: React.ReactNode;
}

function getItemDisplayTitle(item: CubCatalogItem): string {
  return item.title || item.name || item.original_title || item.original_name || 'Без названия';
}

function inferIsSeries(item: CubCatalogItem): boolean {
  return Boolean(item.media_type === 'tv' || (!item.title && item.name));
}

function checkItemIsAnime(meta: ResolvedMediaMetadata | null, item: CubCatalogItem): boolean {
  return Boolean(
    meta?.genres?.some((g) => /аниме|anime/i.test(g)) ||
      (item.genre_ids?.includes(16) &&
        (meta?.originalLanguage === 'ja' || item.original_language === 'ja'))
  );
}

export function getRoomResolvingKey(item: CubCatalogItem, season?: number, episode?: number): string {
  const mediaType = inferIsSeries(item) ? 'tv' : 'movie';
  return `${mediaType}:${item.id}:${season ?? 1}:${episode ?? 1}`;
}

export const TogetherRoomProvider: React.FC<TogetherRoomProviderProps> = ({
  user,
  profileDisplayName,
  profilePhotoURL,
  activeRoomCode,
  isRoomScreenVisible,
  onEnterRoom,
  onLeaveToLobby,
  onBrowseCatalog,
  children,
}) => {
  const { tr } = useI18n();
  const normalizedCode = user && activeRoomCode ? normalizeRoomCode(activeRoomCode) : null;

  const identity = useMemo<TogetherUserIdentity>(
    () => ({
      uid: user?.uid || '',
      displayName:
        profileDisplayName?.trim() ||
        user?.displayName?.trim() ||
        user?.email?.split('@')[0] ||
        tr('Зритель', 'Viewer'),
      photoURL: profilePhotoURL || user?.photoURL || null,
    }),
    [profileDisplayName, profilePhotoURL, tr, user]
  );

  const roomApi = useTogetherRoom({
    roomCode: normalizedCode,
    user: identity,
  });

  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [resolvingItemKey, setResolvingItemKey] = useState<string | null>(null);
  const [roomNotice, setRoomNotice] = useState<RoomNotice | null>(null);

  const lastSeenChatLenRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string, tone: RoomNotice['tone'] = 'info') => {
    setRoomNotice({ text, tone });
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setRoomNotice(null);
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Сброс состояния при выходе или смене комнаты
  useEffect(() => {
    if (!normalizedCode) {
      setUnreadChatCount(0);
      lastSeenChatLenRef.current = 0;
    }
  }, [normalizedCode]);

  // Если комната неожиданно закрыта или не найдена — возвращаем в лобби с ошибкой
  useEffect(() => {
    if (roomApi.notFound && normalizedCode) {
      setLobbyError(
        tr(
          `Комната ${normalizedCode} не найдена или была закрыта`,
          `Room ${normalizedCode} not found or closed`
        )
      );
      onLeaveToLobby();
    }
  }, [normalizedCode, onLeaveToLobby, roomApi.notFound, tr]);

  // Отслеживание непрочитанных сообщений, когда пользователь выбирает фильмы на сайте
  useEffect(() => {
    const len = roomApi.chat.length;
    if (isRoomScreenVisible || !normalizedCode) {
      lastSeenChatLenRef.current = len;
      setUnreadChatCount(0);
      return;
    }
    if (len > lastSeenChatLenRef.current) {
      const added = roomApi.chat.slice(lastSeenChatLenRef.current);
      const freshCount = added.filter(
        (m) => !m.isSystem && m.senderId !== identity.uid
      ).length;
      if (freshCount > 0) {
        setUnreadChatCount((prev) => prev + freshCount);
      }
      lastSeenChatLenRef.current = len;
    } else if (len < lastSeenChatLenRef.current) {
      lastSeenChatLenRef.current = len;
    }
  }, [identity.uid, isRoomScreenVisible, normalizedCode, roomApi.chat]);

  const enterRoom = useCallback(
    (code: string) => {
      setLobbyError(null);
      onEnterRoom(normalizeRoomCode(code));
    },
    [onEnterRoom]
  );

  const leaveAndExit = useCallback(async () => {
    setLobbyError(null);
    await roomApi.leaveRoom();
    onLeaveToLobby();
  }, [onLeaveToLobby, roomApi]);

  const loadStreamsForItem = useCallback(
    async (item: CubCatalogItem, season = 1, episode = 1) => {
      const meta = await resolveMediaMetadata(item);
      const isTv = Boolean(meta.isSeries || inferIsSeries(item));
      const validSeason = isTv ? Math.max(1, season) : 1;
      const validEpisode = isTv ? Math.max(1, episode) : 1;
      const searchTitles = Array.from(
        new Set([meta.title, meta.originalTitle, getItemDisplayTitle(item)].filter(Boolean))
      );
      const isAnime = checkItemIsAnime(meta, item);
      const rawStreams = await fetchTorrentStreams(
        meta.imdbId || String(item.id),
        isTv,
        validSeason,
        validEpisode,
        searchTitles,
        isAnime
      );
      const supported = rawStreams.filter((s) =>
        isSupportedRoomSource({
          streamInfoHash: s.infoHash,
          directUrl: s.debridUrl || null,
        })
      );
      const best =
        pickBestStream(supported, getDefaultAudioLang(), getDefaultVideoQuality()) ||
        supported.find((s) => s.isDebridCached) ||
        supported[0] ||
        null;
      return {
        meta,
        streams: supported,
        bestHash: best?.infoHash ?? null,
      };
    },
    []
  );

  const launchCatalogItemInRoom = useCallback(
    async (item: CubCatalogItem, opts?: LaunchCatalogItemOptions): Promise<boolean> => {
      const targetCode = opts?.targetRoomCode
        ? normalizeRoomCode(opts.targetRoomCode)
        : normalizedCode;
      if (!targetCode || !identity.uid) return false;
      if (!opts?.targetRoomCode && !roomApi.canControl) {
        showNotice(
          tr(
            'Управлять воспроизведением и очередью может только ведущий комнаты',
            'Only the room host can control playback and the queue'
          ),
          'warning'
        );
        return false;
      }

      const mode = opts?.mode ?? 'play';
      const key = getRoomResolvingKey(item, opts?.season, opts?.episode);
      setResolvingItemKey(key);

      try {
        const { meta, streams, bestHash } = await loadStreamsForItem(
          item,
          opts?.season ?? 1,
          opts?.episode ?? 1
        );

        if (streams.length === 0) {
          showNotice(
            tr(
              'Для этого релиза нет торрент-раздач (внешний плеер Kodik не поддерживает синхронный просмотр)',
              'No controllable torrent streams found (external Kodik player does not support sync)'
            ),
            'warning'
          );
          return false;
        }

        const chosen =
          (opts?.preferredStreamHash
            ? streams.find((s) => s.infoHash === opts.preferredStreamHash)
            : undefined) ||
          (bestHash ? streams.find((s) => s.infoHash === bestHash) : undefined) ||
          streams[0];

        if (!chosen) {
          showNotice(
            tr('Не удалось подобрать подходящий поток', 'Failed to pick a playable stream'),
            'warning'
          );
          return false;
        }

        const isTv = Boolean(meta.isSeries || inferIsSeries(item));
        const validSeason = isTv ? Math.max(1, opts?.season ?? 1) : null;
        const validEpisode = isTv ? Math.max(1, opts?.episode ?? 1) : null;

        const mediaItem: RoomMediaItem = {
          id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          tmdbId: Number(item.id),
          imdbId: meta.imdbId ?? item.imdb_id ?? null,
          mediaType: isTv ? 'tv' : 'movie',
          title: meta.title || getItemDisplayTitle(item),
          poster: meta.posterPath || item.poster_path || null,
          season: validSeason,
          episode: validEpisode,
          episodeTitle: null,
          streamInfoHash: chosen.infoHash,
          streamTitle: chosen.fullTitle || chosen.title,
          directUrl: null,
          isAnime: checkItemIsAnime(meta, item),
          addedBy: identity.uid,
          addedByName: identity.displayName,
        };

        if (opts?.targetRoomCode) {
          await setRoomCurrentMedia(targetCode, identity, mediaItem);
          showNotice(
            tr(`▶ Запущено в комнате: ${mediaItem.title}`, `▶ Now playing in room: ${mediaItem.title}`),
            'info'
          );
          return true;
        }

        if (mode === 'queue') {
          await roomApi.addToPlaylist(mediaItem);
          showNotice(
            tr(`+ В очереди комнаты: ${mediaItem.title}`, `+ Added to queue: ${mediaItem.title}`),
            'info'
          );
          return true;
        }

        await roomApi.setCurrentMedia(mediaItem);
        showNotice(
          tr(`▶ Запущено в комнате: ${mediaItem.title}`, `▶ Now playing in room: ${mediaItem.title}`),
          'info'
        );
        onEnterRoom(targetCode);
        return true;
      } catch {
        showNotice(
          tr('Не удалось загрузить поток для комнаты', 'Failed to resolve stream for room'),
          'error'
        );
        return false;
      } finally {
        setResolvingItemKey((prev) => (prev === key ? null : prev));
      }
    },
    [identity, loadStreamsForItem, normalizedCode, onEnterRoom, roomApi, showNotice, tr]
  );

  const value = useMemo<TogetherRoomContextValue>(
    () => ({
      ...roomApi,
      activeRoomCode: normalizedCode,
      identity,
      isRoomScreenVisible,
      lobbyError,
      clearLobbyError: () => setLobbyError(null),
      unreadChatCount,
      resolvingItemKey,
      roomNotice,
      dismissRoomNotice: () => setRoomNotice(null),
      enterRoom,
      browseCatalog: onBrowseCatalog,
      leaveAndExit,
      launchCatalogItemInRoom,
      loadStreamsForItem,
    }),
    [
      enterRoom,
      identity,
      isRoomScreenVisible,
      launchCatalogItemInRoom,
      leaveAndExit,
      loadStreamsForItem,
      lobbyError,
      normalizedCode,
      onBrowseCatalog,
      resolvingItemKey,
      roomApi,
      roomNotice,
      unreadChatCount,
    ]
  );

  return <TogetherRoomContext.Provider value={value}>{children}</TogetherRoomContext.Provider>;
};

export function useOptionalTogetherRoom(): TogetherRoomContextValue | null {
  return useContext(TogetherRoomContext);
}

export function useTogetherRoomContext(): TogetherRoomContextValue {
  const ctx = useContext(TogetherRoomContext);
  if (!ctx) {
    throw new Error('useTogetherRoomContext must be used inside TogetherRoomProvider');
  }
  return ctx;
}
