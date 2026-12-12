import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IconArrowDown, IconCornerDownRight, IconSend, IconX } from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';
import type { ChatMessage, ChatMessageReply } from './types';

const QUICK_REACTIONS = ['❤️', '🔥', '😂', '👏', '🍿', '🥳', '😱', '👍'];

interface TogetherChatProps {
  chat: ChatMessage[];
  myUid: string;
  onSendMessage: (text: string, replyTo?: ChatMessageReply | null) => Promise<void>;
  onSendReaction: (emoji: string) => Promise<void>;
}

export const TogetherChat: React.FC<TogetherChatProps> = ({
  chat,
  myUid,
  onSendMessage,
  onSendReaction,
}) => {
  const { tr } = useI18n();
  const [text, setText] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessageReply | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [unreadWhileScrolled, setUnreadWhileScrolled] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevChatLenRef = useRef<number>(chat.length);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    setUnreadWhileScrolled(0);
    setShowScrollBottom(false);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    const prevLen = prevChatLenRef.current;
    prevChatLenRef.current = chat.length;

    if (!el) {
      scrollToBottom(false);
      return;
    }
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) {
      scrollToBottom(true);
    } else if (chat.length > prevLen) {
      const added = chat.slice(prevLen).filter((m) => !m.isSystem && m.senderId !== myUid).length;
      if (added > 0) {
        setUnreadWhileScrolled((prev) => prev + added);
      }
      setShowScrollBottom(true);
    }
  }, [chat, myUid, scrollToBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const isFar = el.scrollHeight - el.scrollTop - el.clientHeight > 140;
    setShowScrollBottom(isFar);
    if (!isFar) {
      setUnreadWhileScrolled(0);
    }
  };

  const handleStartReply = (msg: ChatMessage) => {
    if (msg.isSystem) return;
    setReplyingTo({
      id: msg.id,
      senderName: msg.senderName,
      text: msg.text,
    });
    window.setTimeout(() => inputRef.current?.focus(), 40);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    const reply = replyingTo;
    setReplyingTo(null);
    await onSendMessage(trimmed, reply).catch(() => {});
  };

  return (
    <div className="vdp-together-panel-body">
      <div className="vdp-together-chat-list" ref={listRef} onScroll={handleScroll}>
        {chat.length === 0 && (
          <div className="vdp-together-chat-sys">
            {tr('Сообщений пока нет. Напишите первым!', 'No messages yet. Say hello!')}
          </div>
        )}

        {chat.map((msg) => {
          if (msg.isSystem) {
            return (
              <div key={msg.id} className="vdp-together-chat-sys">
                {msg.text}
              </div>
            );
          }

          const isMe = msg.senderId === myUid;
          const timeStr = new Date(msg.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });

          return (
            <div
              key={msg.id}
              className="vdp-together-chat-msg"
              onDoubleClick={() => handleStartReply(msg)}
              title={tr('Двойной клик для ответа', 'Double-click to reply')}
            >
              <div className="vdp-together-avatar">
                {msg.senderPhotoURL ? (
                  <img src={msg.senderPhotoURL} alt={msg.senderName} />
                ) : (
                  <span>{(msg.senderName || '?').slice(0, 1).toUpperCase()}</span>
                )}
              </div>

              <div className="vdp-together-chat-content">
                <div className="vdp-together-chat-meta">
                  <span
                    className="vdp-together-chat-author"
                    style={isMe ? { color: '#ffffff' } : undefined}
                  >
                    {msg.senderName}
                  </span>
                  <span className="vdp-together-chat-time">{timeStr}</span>
                  <button
                    type="button"
                    onClick={() => handleStartReply(msg)}
                    style={{
                      marginLeft: 'auto',
                      border: 'none',
                      background: 'transparent',
                      color: 'rgba(255,255,255,0.45)',
                      cursor: 'pointer',
                      padding: 2,
                    }}
                    title={tr('Ответить', 'Reply')}
                    aria-label={tr('Ответить', 'Reply')}
                  >
                    <IconCornerDownRight size={13} />
                  </button>
                </div>

                {msg.replyTo && (
                  <div className="vdp-together-reply-preview">
                    <strong>{msg.replyTo.senderName}:</strong> {msg.replyTo.text}
                  </div>
                )}

                <div className="vdp-together-chat-text">{msg.text}</div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />

        {showScrollBottom && (
          <button
            type="button"
            className="vdp-together-btn vdp-together-btn-primary vdp-together-btn-sm"
            style={{ position: 'sticky', bottom: 6, alignSelf: 'center' }}
            onClick={() => scrollToBottom(true)}
          >
            <IconArrowDown size={13} />
            <span>
              {unreadWhileScrolled > 0
                ? tr(`К новым (${unreadWhileScrolled})`, `Latest (${unreadWhileScrolled})`)
                : tr('К новым', 'Latest')}
            </span>
          </button>
        )}
      </div>

      <div className="vdp-together-reactions-bar" aria-label={tr('Быстрые реакции', 'Quick reactions')}>
        {QUICK_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="vdp-together-emoji-btn"
            onClick={() => void onSendReaction(emoji)}
            title={tr('Отправить реакцию', 'Send reaction')}
          >
            {emoji}
          </button>
        ))}
      </div>

      <form className="vdp-together-chat-form" onSubmit={handleSubmit}>
        {replyingTo && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '5px 9px',
              borderRadius: 9,
              background: 'rgba(255, 255, 255, 0.08)',
              fontSize: 11,
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {tr('Ответ для', 'Reply to')} <strong>{replyingTo.senderName}</strong>:{' '}
              {replyingTo.text}
            </span>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#fff',
                cursor: 'pointer',
                padding: 2,
              }}
              aria-label={tr('Отменить ответ', 'Cancel reply')}
            >
              <IconX size={13} />
            </button>
          </div>
        )}

        <div className="vdp-together-chat-input-row">
          <input
            ref={inputRef}
            type="text"
            maxLength={1000}
            className="vdp-together-input"
            placeholder={tr('Написать сообщение...', 'Type a message...')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="submit"
            className="vdp-together-btn vdp-together-btn-primary"
            disabled={!text.trim()}
            aria-label={tr('Отправить', 'Send')}
          >
            <IconSend size={16} />
          </button>
        </div>
      </form>
    </div>
  );
};
