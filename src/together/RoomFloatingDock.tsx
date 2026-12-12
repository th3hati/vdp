import React from 'react';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconMessage,
  IconX,
} from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';
import { useOptionalTogetherRoom } from './TogetherRoomContext';

interface RoomFloatingDockProps {
  hidden?: boolean;
}

export const RoomFloatingDock: React.FC<RoomFloatingDockProps> = ({ hidden = false }) => {
  const { tr } = useI18n();
  const ctx = useOptionalTogetherRoom();

  if (!ctx) return null;

  const {
    activeRoomCode,
    isRoomScreenVisible,
    room,
    members,
    unreadChatCount,
    resolvingItemKey,
    roomNotice,
    dismissRoomNotice,
    enterRoom,
  } = ctx;

  const showDock = Boolean(activeRoomCode && !isRoomScreenVisible && !hidden);

  if (!showDock && !roomNotice) return null;

  return (
    <div className="vdp-together-dock-anchor" aria-live="polite">
      {roomNotice && !isRoomScreenVisible && (
        <div className={`vdp-together-notice-pill tone-${roomNotice.tone}`} role="status">
          {roomNotice.tone !== 'info' && <IconAlertTriangle size={14} style={{ flexShrink: 0 }} />}
          <span>{roomNotice.text}</span>
          <button
            type="button"
            className="vdp-together-notice-close"
            onClick={dismissRoomNotice}
            aria-label={tr('Закрыть', 'Dismiss')}
          >
            <IconX size={13} />
          </button>
        </div>
      )}

      {showDock && activeRoomCode && (
        <div className="vdp-together-floating-dock">
          <div className="vdp-together-dock-left">
            <span className="vdp-together-dock-pulse" aria-hidden="true" />
            <div className="vdp-together-dock-text">
              <div className="vdp-together-dock-title">
                <span>{room?.name || activeRoomCode}</span>
                <span className="vdp-together-code-badge">{activeRoomCode}</span>
              </div>
              <div className="vdp-together-dock-sub">
                {resolvingItemKey
                  ? tr('Подбор лучшей раздачи для комнаты...', 'Selecting best stream for room...')
                  : room?.currentMedia
                    ? `${tr('Сейчас играет:', 'Now playing:')} ${room.currentMedia.title}`
                    : tr(
                        'Выберите фильм или серию на сайте для запуска',
                        'Pick any movie or episode on the site to launch'
                      )}
              </div>
            </div>
          </div>

          <div className="vdp-together-dock-right">
            {members.length > 0 && (
              <div
                className="vdp-together-avatar-stack"
                title={members.map((m) => m.displayName).join(', ')}
              >
                {members.slice(0, 4).map((m) => (
                  <div key={m.uid} className="vdp-together-avatar vdp-together-avatar-sm">
                    {m.photoURL ? (
                      <img src={m.photoURL} alt={m.displayName} />
                    ) : (
                      <span>{(m.displayName || '?').slice(0, 1).toUpperCase()}</span>
                    )}
                  </div>
                ))}
                {members.length > 4 && (
                  <div className="vdp-together-avatar vdp-together-avatar-sm vdp-together-avatar-extra">
                    +{members.length - 4}
                  </div>
                )}
              </div>
            )}

            {unreadChatCount > 0 && (
              <button
                type="button"
                className="vdp-together-dock-unread"
                onClick={() => enterRoom(activeRoomCode)}
                title={tr('Непрочитанные сообщения в чате', 'Unread chat messages')}
              >
                <IconMessage size={13} />
                <span>{unreadChatCount}</span>
              </button>
            )}

            <button
              type="button"
              className="vdp-together-btn vdp-together-btn-primary vdp-together-btn-sm"
              onClick={() => enterRoom(activeRoomCode)}
            >
              <span>{tr('Вернуться в зал', 'Return to room')}</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
