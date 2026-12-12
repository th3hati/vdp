import React, { useEffect, useState } from 'react';
import {
  IconCrown,
  IconShield,
  IconUserPlus,
  IconUsers,
} from '@tabler/icons-react';
import { fetchUserFriends, type FriendRecord } from '../utils/friendsSync';
import { formatTime } from '../utils/helpers';
import { useI18n } from '../utils/i18n';
import { isRoomMemberDesynced } from './syncMath';
import type { ControlMode, RoomMember, TogetherPlaybackState } from './types';

interface TogetherMembersProps {
  members: RoomMember[];
  hostId: string;
  myUid: string;
  isHost: boolean;
  controlMode: ControlMode;
  roomPlayback?: TogetherPlaybackState | null;
  hasMedia?: boolean;
  onControlModeChange: (mode: ControlMode) => Promise<void>;
  onInviteFriend: (friendUid: string) => Promise<void>;
  defaultShowFriends?: boolean;
  compact?: boolean;
}

export const TogetherMembers: React.FC<TogetherMembersProps> = ({
  members,
  hostId,
  myUid,
  isHost,
  controlMode,
  roomPlayback = null,
  hasMedia = false,
  onControlModeChange,
  onInviteFriend,
  defaultShowFriends = false,
  compact = false,
}) => {
  const { tr } = useI18n();
  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [showFriends, setShowFriends] = useState(defaultShowFriends);
  const [invitedUids, setInvitedUids] = useState<Record<string, boolean>>({});
  const [loadingFriends, setLoadingFriends] = useState(false);

  useEffect(() => {
    setShowFriends(defaultShowFriends);
  }, [defaultShowFriends]);

  useEffect(() => {
    if (!showFriends || !myUid) return;
    let cancelled = false;
    setLoadingFriends(true);
    void fetchUserFriends(myUid)
      .then((list) => {
        if (!cancelled) setFriends(list);
      })
      .catch(() => {
        if (!cancelled) setFriends([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingFriends(false);
      });
    return () => {
      cancelled = true;
    };
  }, [myUid, showFriends]);

  const handleInvite = async (friendUid: string) => {
    try {
      await onInviteFriend(friendUid);
      setInvitedUids((prev) => ({ ...prev, [friendUid]: true }));
    } catch {
      // ignore
    }
  };

  return (
    <div className={compact ? 'vdp-together-members-compact' : 'vdp-together-scroll'}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
          <IconUsers size={15} />
          <span>{tr('Участники', 'Members')} ({members.length})</span>
        </div>

        <button
          type="button"
          className={`vdp-together-btn vdp-together-btn-sm ${showFriends ? 'vdp-together-btn-active-soft' : ''}`}
          onClick={() => setShowFriends((v) => !v)}
        >
          <IconUserPlus size={14} />
          <span>{tr('Пригласить друзей', 'Invite friends')}</span>
        </button>
      </div>

      {/* Режим управления */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 10px',
          borderRadius: 11,
          background: 'rgba(0,0,0,0.28)',
          border: '1px solid rgba(255,255,255,0.07)',
          fontSize: 12,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.72)' }}>
          <IconShield size={14} />
          {tr('Управление:', 'Control:')}
        </span>

        {isHost ? (
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className={`vdp-together-btn vdp-together-btn-sm ${
                controlMode === 'everyone' ? 'vdp-together-btn-active-soft' : ''
              }`}
              onClick={() => void onControlModeChange('everyone')}
            >
              {tr('Все', 'Everyone')}
            </button>
            <button
              type="button"
              className={`vdp-together-btn vdp-together-btn-sm ${
                controlMode === 'host_only' ? 'vdp-together-btn-active-soft' : ''
              }`}
              onClick={() => void onControlModeChange('host_only')}
            >
              {tr('Только хост', 'Host only')}
            </button>
          </div>
        ) : (
          <span style={{ fontWeight: 600, color: 'var(--white, #f5f5f7)' }}>
            {controlMode === 'host_only' ? tr('Только ведущий', 'Host only') : tr('Все участники', 'Everyone')}
          </span>
        )}
      </div>

      {/* Пригласить друзей VDP */}
      {showFriends && (
        <div
          style={{
            padding: 10,
            borderRadius: 12,
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--white, #f5f5f7)' }}>
            {tr('Пригласить из друзей VDP', 'Invite VDP friends')}
          </div>
          {loadingFriends ? (
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>
              {tr('Загрузка списка друзей...', 'Loading friends...')}
            </div>
          ) : friends.length === 0 ? (
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>
              {tr('Список друзей пока пуст.', 'Your friends list is empty.')}
            </div>
          ) : (
            friends.map((fr) => {
              const inRoom = members.some((m) => m.uid === fr.uid);
              const sent = Boolean(invitedUids[fr.uid]);
              const name = fr.profile?.displayName || fr.profile?.username || fr.uid;
              return (
                <div key={fr.uid} className="vdp-together-member-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <div className="vdp-together-avatar">
                      {fr.profile?.photoURL ? (
                        <img src={fr.profile.photoURL} alt={name} />
                      ) : (
                        <span>{name.slice(0, 1).toUpperCase()}</span>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {name}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="vdp-together-btn vdp-together-btn-sm vdp-together-btn-active-soft"
                    disabled={inRoom || sent}
                    onClick={() => void handleInvite(fr.uid)}
                  >
                    {inRoom
                      ? tr('В комнате', 'In room')
                      : sent
                        ? tr('Отправлено', 'Sent')
                        : tr('Пригласить', 'Invite')}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Список участников */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {members.map((m) => {
          const memberIsHost = m.uid === hostId;
          const isMe = m.uid === myUid;
          const desynced = isRoomMemberDesynced(m, roomPlayback, Date.now(), hasMedia);
          return (
            <div key={m.uid} className="vdp-together-member-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                <div className="vdp-together-avatar">
                  {m.photoURL ? (
                    <img src={m.photoURL} alt={m.displayName} />
                  ) : (
                    <span>{(m.displayName || '?').slice(0, 1).toUpperCase()}</span>
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m.displayName}
                    </span>
                    {isMe && (
                      <span style={{ fontSize: 11, color: 'var(--muted, #8e8e98)' }}>({tr('Вы', 'You')})</span>
                    )}
                    {memberIsHost && (
                      <span
                        role="img"
                        aria-label={tr('Ведущий комнаты', 'Room host')}
                        title={tr('Ведущий комнаты', 'Room host')}
                        style={{ display: 'inline-flex', alignItems: 'center' }}
                      >
                        <IconCrown size={14} color="#fbbf24" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  {typeof m.currentTime === 'number' && (
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.52)' }}>
                      {m.isPlaying ? '▶ ' : '⏸ '}
                      {formatTime(m.currentTime)}
                    </div>
                  )}
                </div>
              </div>

              <span className={desynced ? 'vdp-together-badge-desync' : 'vdp-together-badge-sync'}>
                {desynced ? tr('Рассинхрон', 'Desync') : tr('Синхронно', 'In sync')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
