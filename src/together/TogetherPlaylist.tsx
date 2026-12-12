import React, { useState } from 'react';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronUp,
  IconCompass,
  IconHistory,
  IconPlayerPlayFilled,
  IconTrash,
} from '@tabler/icons-react';
import { buildOptimizedImgUrl } from '../utils/helpers';
import { useI18n } from '../utils/i18n';
import type { RoomMediaItem, WatchedRoomMediaItem } from './types';

interface TogetherPlaylistProps {
  currentMedia: RoomMediaItem | null;
  playlist: RoomMediaItem[];
  history: WatchedRoomMediaItem[];
  canControl: boolean;
  onBrowseCatalog: () => void;
  onSetCurrentMedia: (media: RoomMediaItem) => Promise<void>;
  onRemoveFromPlaylist: (mediaId: string) => Promise<void>;
  onReorderPlaylist: (newOrderIds: string[]) => Promise<void>;
  onPlayNext: () => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const TogetherPlaylist: React.FC<TogetherPlaylistProps> = ({
  currentMedia,
  playlist,
  history,
  canControl,
  onBrowseCatalog,
  onSetCurrentMedia,
  onRemoveFromPlaylist,
  onReorderPlaylist,
  onPlayNext,
  onClearHistory,
}) => {
  const { tr } = useI18n();
  const [historyOpen, setHistoryOpen] = useState(false);

  const handleMove = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= playlist.length) return;
    const ids = playlist.map((p) => p.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    void onReorderPlaylist(ids);
  };

  return (
    <div className="vdp-together-panel-body">
      <div className="vdp-together-scroll">
        {!canControl && (
          <div className="vdp-together-warning" style={{ margin: 0 }}>
            <IconAlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>
              {tr(
                'Активен режим «Только ведущий». Переключать видео и очередь может только ведущий.',
                'Host-only mode is active. Only the host can change media or manage the queue.'
              )}
            </span>
          </div>
        )}

        {canControl && (
          <button
            type="button"
            className="vdp-together-btn vdp-together-btn-primary"
            style={{ width: '100%' }}
            onClick={onBrowseCatalog}
          >
            <IconCompass size={16} />
            <span>{tr('Подобрать на сайте VDP', 'Browse VDP catalog')}</span>
          </button>
        )}

        {currentMedia && (
          <div>
            <div className="vdp-together-section-label">{tr('Сейчас играет', 'Now playing')}</div>
            <div className="vdp-together-media-card active">
              {currentMedia.poster ? (
                <img
                  src={buildOptimizedImgUrl(currentMedia.poster, 185)}
                  alt={currentMedia.title}
                  className="vdp-together-thumb"
                />
              ) : (
                <div className="vdp-together-thumb" />
              )}
              <div className="vdp-together-media-info">
                <div className="vdp-together-media-title">{currentMedia.title}</div>
                <div className="vdp-together-media-sub">
                  {currentMedia.mediaType === 'tv' && currentMedia.season && currentMedia.episode
                    ? `S${currentMedia.season}:E${currentMedia.episode} • `
                    : ''}
                  {currentMedia.addedByName}
                </div>
              </div>
              {playlist.length > 0 && canControl && (
                <button
                  type="button"
                  className="vdp-together-btn vdp-together-btn-sm vdp-together-btn-active-soft"
                  onClick={() => void onPlayNext()}
                >
                  {tr('Далее', 'Next')}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="vdp-together-section-header">
          <span className="vdp-together-section-label" style={{ margin: 0 }}>
            {tr('Далее в очереди', 'Up next')} ({playlist.length})
          </span>
        </div>

        {playlist.length === 0 ? (
          <div className="vdp-together-empty-queue">
            {canControl
              ? tr(
                  'Очередь пока пуста. Нажмите «Подобрать на сайте VDP», чтобы добавить фильм или серию в очередь.',
                  'Queue is empty. Click "Browse VDP catalog" to add a movie or episode.'
                )
              : tr('Очередь комнаты пока пуста.', 'Room queue is empty.')}
          </div>
        ) : (
          playlist.map((item, idx) => (
            <div key={item.id} className="vdp-together-media-card">
              {item.poster ? (
                <img
                  src={buildOptimizedImgUrl(item.poster, 185)}
                  alt={item.title}
                  className="vdp-together-thumb"
                  loading="lazy"
                />
              ) : (
                <div className="vdp-together-thumb" />
              )}
              <div className="vdp-together-media-info">
                <div className="vdp-together-media-title">{item.title}</div>
                <div className="vdp-together-media-sub">
                  {item.mediaType === 'tv' && item.season && item.episode
                    ? `S${item.season}:E${item.episode} • `
                    : ''}
                  {item.addedByName}
                </div>
              </div>
              {canControl && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="vdp-together-btn vdp-together-btn-sm"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    aria-label={tr('Вверх', 'Move up')}
                  >
                    <IconArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="vdp-together-btn vdp-together-btn-sm"
                    disabled={idx === playlist.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    aria-label={tr('Вниз', 'Move down')}
                  >
                    <IconArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    className="vdp-together-btn vdp-together-btn-sm vdp-together-btn-active-soft"
                    onClick={() => void onSetCurrentMedia(item)}
                    aria-label={tr('Запустить сейчас', 'Play now')}
                    title={tr('Запустить сейчас', 'Play now')}
                  >
                    <IconPlayerPlayFilled size={13} />
                  </button>
                  <button
                    type="button"
                    className="vdp-together-btn vdp-together-btn-danger vdp-together-btn-sm"
                    onClick={() => void onRemoveFromPlaylist(item.id)}
                    aria-label={tr('Удалить', 'Remove')}
                    title={tr('Удалить', 'Remove')}
                  >
                    <IconTrash size={13} />
                  </button>
                </div>
              )}
            </div>
          ))
        )}

        {/* Компактный сворачиваемый блок истории комнаты */}
        <div className="vdp-together-history-collapse">
          <button
            type="button"
            className="vdp-together-history-toggle"
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconHistory size={14} />
              <span>{tr('История комнаты', 'Room history')} ({history.length})</span>
            </span>
            {historyOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>

          {historyOpen && (
            <div className="vdp-together-history-body">
              {canControl && history.length > 0 && (
                <button
                  type="button"
                  className="vdp-together-btn vdp-together-btn-danger vdp-together-btn-sm"
                  style={{ alignSelf: 'flex-end' }}
                  onClick={() => void onClearHistory()}
                >
                  {tr('Очистить историю', 'Clear history')}
                </button>
              )}

              {history.length === 0 ? (
                <div className="vdp-together-empty-queue">
                  {tr('История просмотров комнаты пока пуста.', 'Room watch history is empty.')}
                </div>
              ) : (
                history.map((item) => (
                  <div key={`${item.id}-${item.watchedAt}`} className="vdp-together-media-card">
                    {item.poster ? (
                      <img
                        src={buildOptimizedImgUrl(item.poster, 185)}
                        alt={item.title}
                        className="vdp-together-thumb"
                        loading="lazy"
                      />
                    ) : (
                      <div className="vdp-together-thumb" />
                    )}
                    <div className="vdp-together-media-info">
                      <div className="vdp-together-media-title">{item.title}</div>
                      <div className="vdp-together-media-sub">
                        {item.mediaType === 'tv' && item.season && item.episode
                          ? `S${item.season}:E${item.episode} • `
                          : ''}
                        {new Date(item.watchedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    {canControl && (
                      <button
                        type="button"
                        className="vdp-together-btn vdp-together-btn-sm vdp-together-btn-active-soft"
                        onClick={() => void onSetCurrentMedia(item)}
                        aria-label={tr('Повторить', 'Replay')}
                        title={tr('Запустить снова', 'Replay')}
                      >
                        <IconPlayerPlayFilled size={13} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
