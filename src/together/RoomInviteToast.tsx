import React from 'react';
import { IconLogin, IconX } from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';
import type { RoomInvite } from './types';

interface RoomInviteToastProps {
  invites: RoomInvite[];
  onAccept: (invite: RoomInvite) => void;
  onDismiss: (inviteId: string) => void;
}

export const RoomInviteToast: React.FC<RoomInviteToastProps> = ({
  invites,
  onAccept,
  onDismiss,
}) => {
  const { tr } = useI18n();
  if (!invites || invites.length === 0) return null;

  return (
    <div className="vdp-together-invite-toast-stack" role="region" aria-label={tr('Приглашения в комнату', 'Room invites')}>
      {invites.slice(0, 3).map((inv) => (
        <div key={inv.id} className="vdp-together-invite-toast">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="vdp-together-avatar">
              {inv.fromPhotoURL ? (
                <img src={inv.fromPhotoURL} alt={inv.fromName} />
              ) : (
                <span>{(inv.fromName || '?').slice(0, 1).toUpperCase()}</span>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>
                {inv.fromName}{' '}
                <span style={{ fontWeight: 400, color: 'rgba(255,255,255,0.72)' }}>
                  {tr('приглашает смотреть вместе', 'invites you to watch together')}
                </span>
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--muted, #a1a1aa)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {inv.roomName}
                {inv.mediaTitle ? ` • ${inv.mediaTitle}` : ''}
              </div>
            </div>
            <button
              type="button"
              className="vdp-together-btn vdp-together-btn-sm"
              onClick={() => onDismiss(inv.id)}
              aria-label={tr('Скрыть приглашение', 'Dismiss invite')}
            >
              <IconX size={14} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="vdp-together-btn vdp-together-btn-primary vdp-together-btn-sm"
              style={{ flex: 1 }}
              onClick={() => onAccept(inv)}
            >
              <IconLogin size={15} />
              <span>{tr('Войти в комнату', 'Join room')}</span>
            </button>
            <button
              type="button"
              className="vdp-together-btn vdp-together-btn-sm"
              onClick={() => onDismiss(inv.id)}
            >
              {tr('Скрыть', 'Dismiss')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
