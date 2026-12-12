import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCompass,
  IconCopy,
  IconListDetails,
  IconLogout,
  IconMessage,
  IconMovie,
  IconPlayerPlayFilled,
  IconShield,
  IconUserPlus,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { Player } from '../player/ui/Player';
import { useStreamSession } from '../player/session/useStreamSession';
import { resolveMediaMetadata } from '../utils/catalogApi';
import { buildOptimizedImgUrl } from '../utils/helpers';
import { useI18n } from '../utils/i18n';
import {
  resolveLocalizedItemTitle,
  useLocalizedTitlesPrefetch,
} from '../utils/localizedTitles';
import {
  type WatchProgressEntry,
  getDefaultAudioLang,
  getDefaultVideoQuality,
  saveWatchProgress,
} from '../utils/storage';
import type { CubCatalogItem, ResolvedMediaMetadata } from '../utils/torrentResolver';
import { TogetherChat } from './TogetherChat';
import { TogetherMembers } from './TogetherMembers';
import { TogetherPlaylist } from './TogetherPlaylist';
import { useTogetherRoomContext } from './TogetherRoomContext';
import { computeExpectedTime, countUnreadChatMessages, isRoomMemberDesynced } from './syncMath';
import type { RoomMediaItem, TogetherPlayerBridge } from './types';

interface TogetherRoomViewProps {
  favoritesList: CubCatalogItem[];
  userHistoryList: WatchProgressEntry[];
}

function toCatalogItem(media: RoomMediaItem): CubCatalogItem {
  return {
    id: media.tmdbId,
    media_type: media.mediaType,
    title: media.mediaType === 'movie' ? media.title : undefined,
    name: media.mediaType === 'tv' ? media.title : undefined,
    poster_path: media.poster || undefined,
    imdb_id: media.imdbId || undefined,
  };
}

export const TogetherRoomView: React.FC<TogetherRoomViewProps> = ({
  favoritesList,
  userHistoryList,
}) => {
  const { tr, lang } = useI18n();
  const {
    activeRoomCode,
    identity,
    connected,
    loading,
    error,
    room,
    members,
    chat,
    floatingReactions,
    isHost,
    canControl,
    pingMs,
    roomNotice,
    dismissRoomNotice,
    resolvingItemKey,
    sendPlaybackUpdate,
    setCurrentMedia,
    removeFromPlaylist,
    reorderPlaylist,
    playNextFromPlaylist,
    clearRoomHistory,
    setControlMode,
    sendChatMessage,
    sendReaction,
    reportMemberProgress,
    inviteFriend,
    browseCatalog,
    leaveAndExit,
    launchCatalogItemInRoom,
  } = useTogetherRoomContext();

  const roomCode = activeRoomCode || '';

  const [activeTab, setActiveTab] = useState<'chat' | 'playlist' | 'members'>('chat');
  const [copiedLink, setCopiedLink] = useState(false);
  const [mediaMeta, setMediaMeta] = useState<ResolvedMediaMetadata | null>(null);
  const [membersPopoverOpen, setMembersPopoverOpen] = useState(false);
  const [popoverShowFriends, setPopoverShowFriends] = useState(false);
  const [isTheaterFullscreen, setIsTheaterFullscreen] = useState(false);
  const [isChatCollapsed, setIsChatCollapsed] = useState(false);
  const [playerControlsVisible, setPlayerControlsVisible] = useState(true);

  const stageBarRef = useRef<HTMLDivElement | null>(null);
  const roomTheaterRef = useRef<HTMLDivElement | null>(null);
  const chatCollapsedAtRef = useRef<number>(0);

  const handleTheaterFullscreenChange = useCallback((isFs: boolean) => {
    setIsTheaterFullscreen(isFs);
    if (isFs) {
      setActiveTab('chat');
      setMembersPopoverOpen(false);
      const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 768;
      setIsChatCollapsed(isNarrow);
      chatCollapsedAtRef.current = isNarrow ? Date.now() : 0;
    } else {
      setIsChatCollapsed(false);
      chatCollapsedAtRef.current = 0;
    }
  }, []);

  const handleCollapseChat = useCallback(() => {
    setIsChatCollapsed(true);
    chatCollapsedAtRef.current = Date.now();
  }, []);

  const handleExpandChat = useCallback(() => {
    setIsChatCollapsed(false);
    chatCollapsedAtRef.current = 0;
  }, []);

  const unreadChatCount = useMemo(() => {
    if (!isTheaterFullscreen || !isChatCollapsed) return 0;
    return countUnreadChatMessages(chat, chatCollapsedAtRef.current, identity.uid);
  }, [chat, identity.uid, isChatCollapsed, isTheaterFullscreen]);

  useEffect(() => {
    if (!membersPopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (stageBarRef.current && !stageBarRef.current.contains(e.target as Node)) {
        setMembersPopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMembersPopoverOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [membersPopoverOpen]);

  const currentMedia = room?.currentMedia ?? null;
  const mediaKey = currentMedia
    ? `${currentMedia.id}:${currentMedia.tmdbId}:${currentMedia.season ?? 0}:${currentMedia.episode ?? 0}:${currentMedia.streamInfoHash ?? currentMedia.directUrl ?? ''}`
    : '';

  const roomSession = useStreamSession({
    active: Boolean(currentMedia),
    tmdbId: currentMedia?.tmdbId ?? null,
    imdbId: mediaMeta?.imdbId ?? currentMedia?.imdbId ?? null,
    isSeries: currentMedia?.mediaType === 'tv',
    season: currentMedia?.season ?? 1,
    episode: currentMedia?.episode ?? 1,
    seasons: mediaMeta?.seasons ?? [],
    searchTitles: currentMedia
      ? Array.from(new Set([currentMedia.title, mediaMeta?.title || ''].filter(Boolean)))
      : [],
    isAnime: Boolean(currentMedia?.isAnime),
  });

  const loadedMediaKeyRef = useRef<string>('');
  const latestPlaybackRef = useRef(room?.playback ?? null);
  latestPlaybackRef.current = room?.playback ?? null;
  const roomSessionRef = useRef(roomSession);
  roomSessionRef.current = roomSession;

  // Загрузка потока при смене текущего медиа в комнате
  useEffect(() => {
    if (!currentMedia || !mediaKey) {
      loadedMediaKeyRef.current = '';
      setMediaMeta(null);
      return;
    }
    if (loadedMediaKeyRef.current === mediaKey) return;
    loadedMediaKeyRef.current = mediaKey;

    let cancelled = false;
    let completed = false;
    const loadCurrent = async () => {
      const startSec = latestPlaybackRef.current
        ? computeExpectedTime(latestPlaybackRef.current, Date.now())
        : 0;

      if (currentMedia.directUrl) {
        roomSessionRef.current.setDirectUrl(currentMedia.directUrl);
        completed = true;
        return;
      }

      roomSessionRef.current.beginResolving();
      try {
        const meta = await resolveMediaMetadata(toCatalogItem(currentMedia));
        if (cancelled) return;
        setMediaMeta(meta);
        const imdb = meta.imdbId || currentMedia.imdbId || String(currentMedia.tmdbId);
        await roomSessionRef.current.loadEpisode({
          imdbId: imdb,
          isSeries: currentMedia.mediaType === 'tv',
          season: currentMedia.season ?? 1,
          episode: currentMedia.episode ?? 1,
          preferredLang: getDefaultAudioLang(),
          preferredQuality: getDefaultVideoQuality(),
          preferredStreamHash: currentMedia.streamInfoHash,
          searchTitles: Array.from(
            new Set([meta.title, meta.originalTitle, currentMedia.title].filter(Boolean))
          ),
          isAnime: currentMedia.isAnime,
          startSec: Math.floor(startSec),
          durationHint: meta.runtimeMinutes ? meta.runtimeMinutes * 60 : undefined,
        });
        completed = true;
      } catch {
        if (!cancelled) roomSessionRef.current.fail();
      }
    };

    void loadCurrent();
    return () => {
      cancelled = true;
      if (!completed && loadedMediaKeyRef.current === mediaKey) {
        loadedMediaKeyRef.current = '';
      }
    };
  }, [currentMedia, mediaKey]);

  const handleCopyInviteLink = () => {
    if (!roomCode) return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    });
  };

  const handleSavePersonalProgress = useCallback(
    (curTime: number, dur: number) => {
      if (!currentMedia || curTime < 5) return;
      saveWatchProgress({
        item: toCatalogItem(currentMedia),
        isSeries: currentMedia.mediaType === 'tv',
        season: currentMedia.season ?? 1,
        episode: currentMedia.episode ?? 1,
        currentTime: curTime,
        duration: dur,
        preferredLang: roomSession.state.lang,
        preferredQuality: roomSession.state.quality,
        preferredAudioIndex: roomSession.state.audioIndex ?? null,
        preferredVoiceover: roomSession.state.voiceover ?? null,
        preferredStreamHash: currentMedia.streamInfoHash ?? roomSession.state.active?.infoHash ?? null,
      });
    },
    [currentMedia, roomSession.state]
  );

  const togetherSync = useMemo<TogetherPlayerBridge>(
    () => ({
      canControl,
      remotePlayback: room?.playback ?? null,
      floatingReactions,
      onUserPlaybackAction: (action) => {
        void sendPlaybackUpdate(action);
      },
      onPlaybackTick: (snapshot) => {
        reportMemberProgress(snapshot);
      },
      onMediaEnded: () => {
        if (isHost && (room?.playlist?.length ?? 0) > 0) {
          void playNextFromPlaylist();
        }
      },
      onSendReaction: (emoji) => {
        void sendReaction(emoji);
      },
    }),
    [
      canControl,
      floatingReactions,
      isHost,
      playNextFromPlaylist,
      reportMemberProgress,
      room?.playback,
      room?.playlist?.length,
      sendPlaybackUpdate,
      sendReaction,
    ]
  );

  const stageQuickStartItems = useMemo(() => {
    const seen = new Set<string>();
    const list: CubCatalogItem[] = [];
    const add = (it: CubCatalogItem) => {
      if (!it?.id) return;
      const key = `${it.media_type || (it.name && !it.title ? 'tv' : 'movie')}:${it.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(it);
    };
    for (const fav of favoritesList) {
      add(fav);
      if (list.length >= 3) break;
    }
    if (list.length < 3) {
      for (const h of userHistoryList) {
        add(h.item);
        if (list.length >= 3) break;
      }
    }
    return list;
  }, [favoritesList, userHistoryList]);

  useLocalizedTitlesPrefetch(stageQuickStartItems, true);

  const anyDesynced = members.some((m) =>
    isRoomMemberDesynced(m, room?.playback ?? null, Date.now(), Boolean(currentMedia))
  );

  if (loading && !room) {
    return (
      <div className="vdp-together-card" style={{ textAlign: 'center', padding: 48 }}>
        {tr('Подключение к комнате...', 'Connecting to room...')}
      </div>
    );
  }

  return (
    <div className="vdp-together-room-shell">
      {/* Шапка комнаты в 1 строку */}
      <div className="vdp-together-room-header">
        <div className="vdp-together-room-title">
          <h2>{room?.name || roomCode}</h2>
          <button
            type="button"
            className="vdp-together-code-badge vdp-together-code-btn"
            onClick={handleCopyInviteLink}
            title={tr('Нажмите, чтобы скопировать пригласительную ссылку', 'Click to copy invite link')}
          >
            <span>{roomCode}</span>
            {copiedLink ? <IconCheck size={12} color="#86efac" /> : <IconCopy size={12} />}
          </button>
          <span className="vdp-together-status-pill">
            <span className={`vdp-together-dot ${connected ? '' : 'offline'}`} />
            <span>
              {connected ? `${pingMs} ms` : tr('Переподключение...', 'Reconnecting...')}
            </span>
          </span>
        </div>

        <div className="vdp-together-room-actions">
          {canControl && (
            <button
              type="button"
              className="vdp-together-btn vdp-together-btn-primary vdp-together-btn-sm"
              onClick={browseCatalog}
            >
              <IconCompass size={15} />
              <span>{tr('Выбрать на сайте', 'Browse VDP')}</span>
            </button>
          )}

          <button
            type="button"
            className="vdp-together-btn vdp-together-btn-sm"
            onClick={() => {
              handleCopyInviteLink();
              setPopoverShowFriends(true);
              setMembersPopoverOpen(true);
            }}
          >
            {copiedLink ? <IconCheck size={15} /> : <IconUserPlus size={15} />}
            <span>{copiedLink ? tr('Скопировано', 'Copied') : tr('Пригласить', 'Invite')}</span>
          </button>

          <button
            type="button"
            className="vdp-together-btn vdp-together-btn-danger vdp-together-btn-sm"
            onClick={() => void leaveAndExit()}
          >
            <IconLogout size={15} />
            <span>{tr('Выйти', 'Leave')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="vdp-together-error">
          <IconAlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {roomNotice && (
        <div className={`vdp-together-room-notice tone-${roomNotice.tone}`} role="status">
          {roomNotice.tone !== 'info' && <IconAlertTriangle size={15} style={{ flexShrink: 0 }} />}
          <span style={{ flex: 1 }}>{roomNotice.text}</span>
          <button
            type="button"
            className="vdp-together-notice-close"
            onClick={dismissRoomNotice}
            aria-label={tr('Закрыть', 'Dismiss')}
          >
            <IconX size={14} />
          </button>
        </div>
      )}

      <div
        ref={roomTheaterRef}
        className={`vdp-together-room-grid${isTheaterFullscreen ? ' is-theater-fullscreen' : ''}${
          isTheaterFullscreen && isChatCollapsed ? ' is-chat-collapsed' : ''
        }`}
      >
        {/* Левая колонка: плеер + единая компактная полоса управления и участников */}
        <div className="vdp-together-stage">
          <div className="vdp-together-player-wrap">
            {currentMedia ? (
              <Player
                session={roomSession}
                media={{
                  title: currentMedia.title,
                  meta: mediaMeta,
                  tmdbId: currentMedia.tmdbId,
                  imdbId: mediaMeta?.imdbId ?? currentMedia.imdbId,
                  isAnime: currentMedia.isAnime,
                  isSeries: currentMedia.mediaType === 'tv',
                }}
                episodes={{
                  seasons: mediaMeta?.seasons ?? [],
                  season: currentMedia.season ?? 1,
                  episode: currentMedia.episode ?? 1,
                  onSwitchSeason: () => {},
                  onSwitchEpisode: () => {},
                }}
                onExit={() => void leaveAndExit()}
                onSaveProgress={handleSavePersonalProgress}
                togetherSync={togetherSync}
                currentUserId={identity.uid}
                embedded={true}
                fullscreenTargetRef={roomTheaterRef}
                onFullscreenChange={handleTheaterFullscreenChange}
                onControlsVisibilityChange={setPlayerControlsVisible}
              />
            ) : (
              <div className="vdp-together-empty-player">
                <div className="vdp-together-empty-icon">
                  <IconMovie size={26} stroke={1.7} />
                </div>
                <strong style={{ fontSize: 16 }}>
                  {tr('Выберите фильм или сериал на сайте VDP', 'Pick a movie or series on VDP')}
                </strong>
                <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', maxWidth: 440, lineHeight: 1.45 }}>
                  {canControl
                    ? tr(
                        'Комната останется активной — перейдите в каталог, откройте любой фильм или серию и нажмите «Смотреть в комнате».',
                        'Your room stays live — browse the catalog, open any movie or episode, and click "Watch in room".'
                      )
                    : tr(
                        'Ожидайте, пока ведущий выберет фильм или серию для совместного просмотра.',
                        'Waiting for the room host to pick a movie or episode.'
                      )}
                </span>

                {canControl && (
                  <>
                    <button
                      type="button"
                      className="vdp-together-btn vdp-together-btn-primary"
                      style={{ marginTop: 4 }}
                      onClick={browseCatalog}
                    >
                      <IconCompass size={16} />
                      <span>{tr('Перейти на Главную VDP →', 'Browse VDP Catalog →')}</span>
                    </button>

                    {stageQuickStartItems.length > 0 && (
                      <div className="vdp-together-stage-quickstart">
                        <div className="vdp-together-stage-quickstart-label">
                          {tr('Или быстрый старт из Избранного', 'Or quick start from Favorites')}
                        </div>
                        <div className="vdp-together-stage-quickstart-row">
                          {stageQuickStartItems.map((it) => {
                            const title = resolveLocalizedItemTitle(it, lang, tr('Фильм', 'Movie'));
                            const posterUrl = it.poster_path ? buildOptimizedImgUrl(it.poster_path, 185) : '';
                            return (
                              <button
                                key={`${it.media_type || 'm'}-${it.id}`}
                                type="button"
                                className="vdp-together-stage-qs-btn"
                                disabled={Boolean(resolvingItemKey)}
                                onClick={() => void launchCatalogItemInRoom(it, { mode: 'play' })}
                              >
                                {posterUrl ? (
                                  <img src={posterUrl} alt={title} className="vdp-together-thumb-xs" />
                                ) : (
                                  <div className="vdp-together-thumb-xs vdp-together-thumb-placeholder" />
                                )}
                                <span>{title}</span>
                                <IconPlayerPlayFilled size={11} style={{ opacity: 0.65, flexShrink: 0 }} />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Компактная нижняя полоса (Концепт 1): Now Playing + Права + Стек участников с поповером */}
          <div className="vdp-together-stage-bar" ref={stageBarRef}>
            <div className="vdp-together-stage-bar-left">
              <h3>
                {currentMedia
                  ? currentMedia.title
                  : tr('Ожидание выбора фильма...', 'Waiting for media...')}
              </h3>
              <div className="vdp-together-now-playing-meta">
                {currentMedia?.mediaType === 'tv' && currentMedia.season && currentMedia.episode
                  ? `${tr('Сезон', 'Season')} ${currentMedia.season}, ${tr('Серия', 'Episode')} ${currentMedia.episode} • `
                  : ''}
                {isHost ? (
                  <button
                    type="button"
                    className="vdp-together-inline-mode-btn"
                    onClick={() =>
                      void setControlMode(room?.controlMode === 'host_only' ? 'everyone' : 'host_only')
                    }
                    title={tr('Нажмите, чтобы переключить права управления', 'Click to toggle control mode')}
                  >
                    <IconShield size={12} />
                    <span>
                      {tr('Управление:', 'Control:')}{' '}
                      <strong>
                        {room?.controlMode === 'host_only'
                          ? tr('Только ведущий', 'Host only')
                          : tr('Все участники', 'Everyone')}
                      </strong>
                    </span>
                    <IconChevronDown size={12} />
                  </button>
                ) : (
                  <span>
                    {canControl
                      ? tr('Управляют все участники', 'Everyone controls playback')
                      : tr('Управляет только ведущий (озвучка локально)', 'Host-only playback (audio is local)')}
                  </span>
                )}
              </div>
            </div>

            <div className="vdp-together-stage-bar-right">
              <button
                type="button"
                className={`vdp-together-members-trigger ${membersPopoverOpen ? 'open' : ''}`}
                onClick={() => {
                  setPopoverShowFriends(false);
                  setMembersPopoverOpen((v) => !v);
                }}
              >
                <div className="vdp-together-avatar-stack">
                  {members.slice(0, 4).map((m) => (
                    <div key={m.uid} className="vdp-together-avatar vdp-together-avatar-sm">
                      {m.photoURL ? (
                        <img src={m.photoURL} alt={m.displayName} />
                      ) : (
                        <span>{(m.displayName || '?').slice(0, 1).toUpperCase()}</span>
                      )}
                    </div>
                  ))}
                </div>
                <span className={anyDesynced ? 'vdp-together-sync-warn' : 'vdp-together-sync-ok'}>
                  {members.length || 1} {anyDesynced ? tr('рассинхрон', 'desync') : tr('синхронно', 'in sync')}
                </span>
                <IconChevronDown size={14} style={{ opacity: 0.7 }} />
              </button>
            </div>

            {membersPopoverOpen && (
              <div className="vdp-together-members-popover">
                <TogetherMembers
                  compact
                  defaultShowFriends={popoverShowFriends}
                  members={members}
                  hostId={room?.hostId || ''}
                  myUid={identity.uid}
                  isHost={isHost}
                  controlMode={room?.controlMode || 'everyone'}
                  roomPlayback={room?.playback ?? null}
                  hasMedia={Boolean(currentMedia)}
                  onControlModeChange={setControlMode}
                  onInviteFriend={inviteFriend}
                />
              </div>
            )}
          </div>
        </div>

        {/* Правая колонка: Чат / Очередь (+ Участники в полном экране или на мобильных) */}
        <aside className="vdp-together-sidebar">
          {isTheaterFullscreen && !isChatCollapsed && (
            <button
              type="button"
              className="vdp-together-fs-chat-toggle"
              onClick={handleCollapseChat}
              title={tr('Спрятать чат', 'Hide chat')}
              aria-label={tr('Спрятать чат', 'Hide chat')}
            >
              <IconChevronRight size={16} stroke={2.1} />
            </button>
          )}

          <div className="vdp-together-tabs">
            <button
              type="button"
              className={`vdp-together-tab ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
            >
              <IconMessage size={14} />
              <span>{tr('Чат', 'Chat')}</span>
              {chat.length > 0 && <span className="vdp-together-tab-badge">{chat.length}</span>}
            </button>

            <button
              type="button"
              className={`vdp-together-tab ${activeTab === 'playlist' ? 'active' : ''}`}
              onClick={() => setActiveTab('playlist')}
            >
              <IconListDetails size={14} />
              <span>{tr('Очередь', 'Queue')}</span>
              {(room?.playlist?.length ?? 0) > 0 && (
                <span className="vdp-together-tab-badge">{room?.playlist?.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`vdp-together-tab${isTheaterFullscreen ? '' : ' vdp-together-mobile-only'} ${
                activeTab === 'members' ? 'active' : ''
              }`}
              onClick={() => setActiveTab('members')}
            >
              <IconUsers size={14} />
              <span>{members.length}</span>
            </button>
          </div>

          {activeTab === 'chat' && (
            <TogetherChat
              chat={chat}
              myUid={identity.uid}
              onSendMessage={sendChatMessage}
              onSendReaction={sendReaction}
            />
          )}

          {activeTab === 'playlist' && (
            <TogetherPlaylist
              currentMedia={currentMedia}
              playlist={room?.playlist ?? []}
              history={room?.history ?? []}
              canControl={canControl}
              onBrowseCatalog={browseCatalog}
              onSetCurrentMedia={setCurrentMedia}
              onRemoveFromPlaylist={removeFromPlaylist}
              onReorderPlaylist={reorderPlaylist}
              onPlayNext={playNextFromPlaylist}
              onClearHistory={clearRoomHistory}
            />
          )}

          {activeTab === 'members' && (
            <TogetherMembers
              members={members}
              hostId={room?.hostId || ''}
              myUid={identity.uid}
              isHost={isHost}
              controlMode={room?.controlMode || 'everyone'}
              roomPlayback={room?.playback ?? null}
              hasMedia={Boolean(currentMedia)}
              onControlModeChange={setControlMode}
              onInviteFriend={inviteFriend}
            />
          )}
        </aside>

        {isTheaterFullscreen && isChatCollapsed && (
          <button
            type="button"
            className={`vdp-together-fs-chat-reopen${
              playerControlsVisible || unreadChatCount > 0 ? ' is-visible' : ''
            }`}
            onClick={handleExpandChat}
            title={tr('Показать чат', 'Show chat')}
            aria-label={tr('Показать чат', 'Show chat')}
          >
            <IconChevronLeft size={16} stroke={2.1} />
            <IconMessage size={15} stroke={1.9} />
            {unreadChatCount > 0 && (
              <span className="vdp-together-fs-unread-badge">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
