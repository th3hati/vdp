import React, { useMemo, useState } from 'react';
import {
  IconAlertCircle,
  IconBolt,
  IconKey,
  IconLogin,
  IconMovie,
  IconPlayerPlayFilled,
  IconPlus,
  IconShield,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { buildOptimizedImgUrl } from '../utils/helpers';
import { type SiteLanguage, getSiteLanguage, useI18n } from '../utils/i18n';
import {
  resolveLocalizedItemTitle,
  useLocalizedTitlesPrefetch,
} from '../utils/localizedTitles';
import type { WatchProgressEntry } from '../utils/storage';
import type { CubCatalogItem } from '../utils/torrentResolver';
import { createTogetherRoom, getTogetherRoom } from './roomService';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from './syncMath';
import type { ControlMode, RoomInvite, TogetherUserIdentity } from './types';

interface TogetherLobbyProps {
  user: TogetherUserIdentity;
  incomingInvites: RoomInvite[];
  initialError?: string | null;
  favoritesList: CubCatalogItem[];
  userHistoryList: WatchProgressEntry[];
  onEnterRoom: (roomCode: string) => void;
  onQuickStartWithItem: (item: CubCatalogItem, roomCode: string) => Promise<boolean>;
  onDismissInvite: (inviteId: string) => void;
}

function getCatalogTitle(item: CubCatalogItem, fallback: string, lang?: SiteLanguage): string {
  return resolveLocalizedItemTitle(item, lang ?? getSiteLanguage(), fallback);
}

export const TogetherLobby: React.FC<TogetherLobbyProps> = ({
  user,
  incomingInvites,
  initialError = null,
  favoritesList,
  userHistoryList,
  onEnterRoom,
  onQuickStartWithItem,
  onDismissInvite,
}) => {
  const { tr, lang } = useI18n();

  const [roomName, setRoomName] = useState('');
  const [controlMode, setControlMode] = useState<ControlMode>('everyone');
  const [isCreating, setIsCreating] = useState(false);
  const [quickStartId, setQuickStartId] = useState<number | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(initialError);

  const quickStartItems = useMemo(() => {
    const seen = new Set<string>();
    const result: CubCatalogItem[] = [];
    const pushIfNew = (item: CubCatalogItem) => {
      if (!item?.id) return;
      const key = `${item.media_type || (item.name && !item.title ? 'tv' : 'movie')}:${item.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(item);
    };
    for (const fav of favoritesList) {
      pushIfNew(fav);
      if (result.length >= 4) break;
    }
    if (result.length < 4) {
      for (const h of userHistoryList) {
        pushIfNew(h.item);
        if (result.length >= 4) break;
      }
    }
    return result;
  }, [favoritesList, userHistoryList]);

  useLocalizedTitlesPrefetch(quickStartItems, true);

  const createUniqueRoom = async (customName?: string): Promise<string> => {
    let createdCode: string | null = null;
    let lastError: any = null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const autoCode = generateRoomCode();
      try {
        await createTogetherRoom({
          roomCode: autoCode,
          name: (customName ?? roomName).trim() || tr(`Комната ${autoCode}`, `Room ${autoCode}`),
          controlMode,
          host: user,
        });
        createdCode = autoCode;
        break;
      } catch (err: any) {
        lastError = err;
        if (!String(err?.message || '').includes('уже существует')) {
          throw err;
        }
      }
    }

    if (!createdCode) {
      throw (
        lastError ||
        new Error(tr('Не удалось сгенерировать уникальный код комнаты', 'Failed to generate a unique room code'))
      );
    }
    return createdCode;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    setCreateError(null);

    try {
      const createdCode = await createUniqueRoom();
      onEnterRoom(createdCode);
    } catch (err: any) {
      setCreateError(err?.message || tr('Не удалось создать комнату', 'Failed to create room'));
    } finally {
      setIsCreating(false);
    }
  };

  const handleQuickStart = async (item: CubCatalogItem) => {
    if (isCreating || quickStartId !== null) return;
    setQuickStartId(item.id);
    setCreateError(null);
    try {
      const title = getCatalogTitle(item, '', lang);
      const createdCode = await createUniqueRoom(title || undefined);
      await onQuickStartWithItem(item, createdCode);
      onEnterRoom(createdCode);
    } catch (err: any) {
      setCreateError(err?.message || tr('Не удалось создать комнату', 'Failed to create room'));
    } finally {
      setQuickStartId(null);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeRoomCode(joinCode);
    if (!cleanCode) {
      setJoinError(tr('Введите код комнаты', 'Enter a room code'));
      return;
    }
    if (!isValidRoomCode(cleanCode)) {
      setJoinError(tr('Введите корректный код комнаты', 'Enter a valid room code'));
      return;
    }

    setIsJoining(true);
    setJoinError(null);
    try {
      const found = await getTogetherRoom(cleanCode);
      if (!found) {
        setJoinError(tr(`Комната ${cleanCode} не найдена`, `Room ${cleanCode} not found`));
        return;
      }
      onEnterRoom(cleanCode);
    } catch (err: any) {
      setJoinError(err?.message || tr('Не удалось войти в комнату', 'Failed to join room'));
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="vdp-together-lobby-wrap">
      <div className="vdp-together-lobby-hero">
        <h1>{tr('Смотреть вместе', 'Watch Together')}</h1>
        <p>
          {tr(
            'Приватные комнаты для синхронного просмотра фильмов и сериалов: общая временная шкала, индивидуальный выбор озвучки и субтитров, чат и реакции.',
            'Private rooms for synchronized movie and series nights: shared timeline, personal audio/subtitles, live chat and reactions.'
          )}
        </p>
      </div>

      <div className="vdp-together-lobby-grid">
        {/* Левая карточка: Создание комнаты (главный акцент) */}
        <form className="vdp-together-card vdp-together-lobby-card" onSubmit={handleCreate}>
          <div>
            <div className="vdp-together-card-head">
              <h2>
                <IconPlus size={20} stroke={1.9} />
                <span>{tr('Создать комнату', 'Create a room')}</span>
              </h2>
              <span className="vdp-together-card-tag">{tr('Приватная по ссылке', 'Private by link')}</span>
            </div>
            <p className="vdp-together-card-sub">
              {tr(
                'Код и пригласительная ссылка создадутся автоматически, а фильм можно выбрать сразу на сайте.',
                'Invite code and link are generated automatically, and you can pick any title from the catalog.'
              )}
            </p>

            <div className="vdp-together-field">
              <label htmlFor="together-room-name">{tr('Название комнаты', 'Room name')}</label>
              <input
                id="together-room-name"
                type="text"
                maxLength={80}
                className="vdp-together-input"
                placeholder={tr('Например: Киновечер в пятницу', 'e.g. Friday Movie Night')}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
              />
            </div>

            <div className="vdp-together-field">
              <label>{tr('Кто управляет плеером', 'Playback control')}</label>
              <div className="vdp-together-mode-pills">
                <button
                  type="button"
                  className={`vdp-together-mode-pill ${controlMode === 'everyone' ? 'active' : ''}`}
                  onClick={() => setControlMode('everyone')}
                >
                  <strong>
                    <IconUsers size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                    {tr('Все участники', 'Everyone')}
                  </strong>
                  <span>{tr('Свободная пауза, перемотка и очередь', 'Anyone can pause, seek & queue')}</span>
                </button>

                <button
                  type="button"
                  className={`vdp-together-mode-pill ${controlMode === 'host_only' ? 'active' : ''}`}
                  onClick={() => setControlMode('host_only')}
                >
                  <strong>
                    <IconShield size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                    {tr('Только ведущий', 'Host only')}
                  </strong>
                  <span>{tr('Пауза и очередь только у вас', 'Only you control playback & queue')}</span>
                </button>
              </div>
            </div>

            {createError && (
              <div className="vdp-together-error">
                <IconAlertCircle size={15} />
                <span>{createError}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="vdp-together-btn vdp-together-btn-primary"
            style={{ width: '100%' }}
            disabled={isCreating || quickStartId !== null}
          >
            <IconPlus size={16} />
            <span>{isCreating ? tr('Создание...', 'Creating...') : tr('Создать и войти', 'Create & Join')}</span>
          </button>
        </form>

        {/* Правая карточка: Вход по коду + приглашения (вторичный визуальный вес, равная высота) */}
        <form className="vdp-together-card vdp-together-lobby-card" onSubmit={handleJoin} noValidate>
          <div>
            <h2>
              <IconKey size={20} stroke={1.9} />
              <span>{tr('Войти по коду', 'Join by code')}</span>
            </h2>
            <p className="vdp-together-card-sub">
              {tr(
                'Введите код комнаты от друга или примите входящее приглашение.',
                'Enter a friend’s room code or accept an incoming invite.'
              )}
            </p>

            <div className="vdp-together-field">
              <label htmlFor="together-join-code">{tr('Код комнаты', 'Room code')}</label>
              <input
                id="together-join-code"
                type="text"
                maxLength={24}
                className="vdp-together-input vdp-together-input-code"
                placeholder="ROOM-4821"
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(normalizeRoomCode(e.target.value));
                  if (joinError) setJoinError(null);
                }}
              />
            </div>

            {joinError && (
              <div className="vdp-together-error" role="alert">
                <IconAlertCircle size={15} />
                <span>{joinError}</span>
              </div>
            )}

            {incomingInvites.length > 0 && (
              <div className="vdp-together-invites-box">
                <div className="vdp-together-section-label">
                  {tr('Входящие приглашения', 'Incoming invites')}
                </div>
                {incomingInvites.map((inv) => (
                  <div key={inv.id} className="vdp-together-invite-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {inv.fromName} → {inv.roomName}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted, #8e8e98)' }}>
                        {inv.roomCode}
                        {inv.mediaTitle ? ` • ${inv.mediaTitle}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="vdp-together-btn vdp-together-btn-active-soft vdp-together-btn-sm"
                        onClick={() => {
                          onDismissInvite(inv.id);
                          onEnterRoom(inv.roomCode);
                        }}
                      >
                        {tr('Войти', 'Join')}
                      </button>
                      <button
                        type="button"
                        className="vdp-together-btn vdp-together-btn-sm"
                        onClick={() => onDismissInvite(inv.id)}
                        aria-label={tr('Отклонить', 'Dismiss')}
                      >
                        <IconX size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            className="vdp-together-btn"
            style={{ width: '100%' }}
            disabled={isJoining}
          >
            <IconLogin size={16} />
            <span>{isJoining ? tr('Подключение...', 'Joining...') : tr('Войти по коду', 'Join room')}</span>
          </button>
        </form>
      </div>

      {/* Быстрый старт из Избранного / Истории */}
      {quickStartItems.length > 0 && (
        <div className="vdp-together-card vdp-together-quickstart-card">
          <div className="vdp-together-quickstart-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              <IconBolt size={15} color="#fbbf24" />
              {tr('Быстрый старт — создать комнату сразу с фильмом', 'Quick start — create a room with a title')}
            </span>
            <span style={{ fontSize: 12, color: 'var(--muted, #8e8e98)' }}>
              {tr('Из Избранного и Истории', 'From Favorites & History')}
            </span>
          </div>

          <div className="vdp-together-quickstart-grid">
            {quickStartItems.map((item) => {
              const title = getCatalogTitle(item, tr('Без названия', 'Untitled'), lang);
              const year = (item.release_date || item.first_air_date || '').slice(0, 4);
              const posterUrl = item.poster_path ? buildOptimizedImgUrl(item.poster_path, 185) : '';
              const isBusy = quickStartId === item.id;
              return (
                <button
                  key={`${item.media_type || 'm'}-${item.id}`}
                  type="button"
                  className="vdp-together-quickstart-item"
                  disabled={isCreating || quickStartId !== null}
                  onClick={() => void handleQuickStart(item)}
                >
                  {posterUrl ? (
                    <img src={posterUrl} alt={title} className="vdp-together-thumb-sm" loading="lazy" />
                  ) : (
                    <div className="vdp-together-thumb-sm vdp-together-thumb-placeholder">
                      <IconMovie size={15} />
                    </div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="vdp-together-media-title">{title}</div>
                    <div className="vdp-together-media-sub">
                      {isBusy
                        ? tr('Подготовка...', 'Starting...')
                        : `${year ? `${year} • ` : ''}${tr('Запустить', 'Launch')}`}
                    </div>
                  </div>
                  <IconPlayerPlayFilled size={13} style={{ opacity: 0.72, flexShrink: 0 }} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
