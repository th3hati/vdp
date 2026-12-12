import React from 'react';
import type { FloatingReaction } from './types';

interface FloatingReactionsOverlayProps {
  reactions: FloatingReaction[];
}

export const FloatingReactionsOverlay: React.FC<FloatingReactionsOverlayProps> = ({ reactions }) => {
  if (!reactions || reactions.length === 0) return null;

  return (
    <div className="vdp-together-reactions-overlay" aria-hidden="true">
      {reactions.map((rx) => (
        <div
          key={rx.id}
          className="vdp-together-floating-reaction"
          style={{ left: `${rx.x}%` }}
        >
          <span className="vdp-together-floating-reaction-emoji">{rx.emoji}</span>
          <span className="vdp-together-floating-reaction-name">{rx.senderName}</span>
        </div>
      ))}
    </div>
  );
};
