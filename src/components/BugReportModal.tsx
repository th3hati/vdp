import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { IconCheck, IconPaperclip, IconPhoto, IconX } from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';
import { hasValidGifSignature } from '../utils/urlSafety';

export interface BugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: User | null;
}

export const BugReportModal: React.FC<BugReportModalProps> = ({ isOpen, onClose, user = null }) => {
  const { tr, pick } = useI18n();
  const [bugCategory, setBugCategory] = useState('Плеер / видео');
  const [bugMessage, setBugMessage] = useState('');
  const [bugContact, setBugContact] = useState('');
  const [bugAttachments, setBugAttachments] = useState<
    Array<{ id: string; name: string; dataUrl: string }>
  >([]);
  const bugFileInputRef = useRef<HTMLInputElement | null>(null);
  const [bugSending, setBugSending] = useState(false);
  const [bugSent, setBugSent] = useState(false);
  const [bugError, setBugError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setBugError(null);
      setBugSent(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bugSending) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, bugSending, onClose]);

  if (!isOpen) return null;

  const processBugImageFiles = async (files: FileList | File[]) => {
    const MAX_FILES = 3;
    const MAX_RAW_BYTES = 12 * 1024 * 1024;
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) {
      setBugError(
        tr(
          'Поддерживаются только изображения (PNG, JPG, WebP, GIF).',
          'Only images are supported (PNG, JPG, WebP, GIF).'
        )
      );
      return;
    }

    setBugError(null);
    const remainingSlots = Math.max(0, MAX_FILES - bugAttachments.length);
    if (remainingSlots === 0) {
      setBugError(tr('Можно прикрепить не более 3 фото.', 'Maximum 3 images can be attached.'));
      return;
    }

    const readAsDataUrl = (file: File) =>
      new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(new Error('read failed'));
        r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
        r.readAsDataURL(file);
      });

    const added: Array<{ id: string; name: string; dataUrl: string }> = [];
    for (const file of incoming.slice(0, remainingSlots)) {
      if (file.size > MAX_RAW_BYTES) {
        setBugError(
          tr('Файл слишком большой (макс. 12 МБ).', 'Image file is too large (max 12 MB).')
        );
        continue;
      }
      try {
        const rawUrl = await readAsDataUrl(file);
        if (!rawUrl) continue;

        if (
          file.type === 'image/gif' &&
          file.size <= 2 * 1024 * 1024 &&
          hasValidGifSignature(rawUrl)
        ) {
          added.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || 'screenshot.gif',
            dataUrl: rawUrl,
          });
          continue;
        }

        const compressedUrl = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onerror = () => reject(new Error('decode failed'));
          img.onload = () => {
            const maxDim = 1600;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('canvas unavailable'));
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let out = canvas.toDataURL('image/webp', 0.84);
            if (!out.startsWith('data:image/webp')) {
              out = canvas.toDataURL('image/jpeg', 0.85);
            }
            resolve(out);
          };
          img.src = rawUrl;
        });

        added.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || 'screenshot.webp',
          dataUrl: compressedUrl,
        });
      } catch {
        setBugError(
          tr('Не удалось обработать изображение.', 'Failed to process image attachment.')
        );
      }
    }

    if (added.length > 0) {
      setBugAttachments((prev) => [...prev, ...added].slice(0, MAX_FILES));
    }
  };

  const handleSubmitBugReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = bugMessage.trim();
    if (trimmed.length < 3 && bugAttachments.length === 0) {
      setBugError(
        tr(
          'Опишите проблему подробнее (минимум 3 символа) или прикрепите скриншот.',
          'Please describe the issue in more detail (at least 3 characters) or attach a screenshot.'
        )
      );
      return;
    }
    setBugSending(true);
    setBugError(null);
    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: bugCategory,
          message: trimmed,
          contact: bugContact.trim(),
          userEmail: user?.email || '',
          pageUrl: window.location.href,
          attachments: bugAttachments.map((a) => a.dataUrl),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || tr('Не удалось отправить сообщение.', 'Failed to send report.')
        );
      }
      setBugSent(true);
      setBugMessage('');
      setBugAttachments([]);
    } catch (err: any) {
      setBugError(
        err?.message ||
          tr(
            'Ошибка при отправке. Попробуйте позже.',
            'Error sending report. Please try again later.'
          )
      );
    } finally {
      setBugSending(false);
    }
  };

  return (
    <div
      className="vdp-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !bugSending) {
          onClose();
        }
      }}
    >
      <div
        className="vdp-modal-card vdp-random-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={tr('Сообщить об ошибке', 'Report a bug')}
        onPaste={(e) => {
          const items = e.clipboardData?.items;
          if (!items) return;
          const pastedImages: File[] = [];
          for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) pastedImages.push(file);
            }
          }
          if (pastedImages.length > 0) {
            e.preventDefault();
            void processBugImageFiles(pastedImages);
          }
        }}
      >
        <div className="vdp-modal-header">
          <div className="vdp-modal-header-left">
            <div className="vdp-modal-title-wrap">
              <h2 className="vdp-modal-title">{tr('Обратная связь', 'Feedback')}</h2>
              <div className="vdp-modal-subtitle">
                {tr(
                  'Уведомление придёт разработчику в Telegram и сохранится в панели',
                  'Your report will be sent to the developer via Telegram'
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="vdp-modal-icon-btn"
            onClick={() => !bugSending && onClose()}
            aria-label={tr('Закрыть', 'Close')}
          >
            <IconX size={18} stroke={1.85} />
          </button>
        </div>

        <form className="vdp-modal-body" onSubmit={handleSubmitBugReport}>
          <div className="vdp-settings-modal-field">
            <span className="vdp-settings-modal-label">{tr('Категория', 'Category')}</span>
            <div className="vdp-random-chips">
              {(
                [
                  ['Плеер / видео', 'Player / video', 'Odtwarzacz / wideo', 'Плеєр / відео'],
                  [
                    'Неверный фильм/серия',
                    'Wrong movie/episode',
                    'Zły film / odcinek',
                    'Невірний фільм/серія',
                  ],
                  ['Интерфейс', 'Interface', 'Interfejs', 'Інтерфейс'],
                  ['Другое', 'Other', 'Inne', 'Інше'],
                ] as const
              ).map(([cat, catEn, catPl, catUk]) => (
                <button
                  key={cat}
                  type="button"
                  className={`vdp-random-chip ${bugCategory === cat ? 'active' : ''}`}
                  onClick={() => setBugCategory(cat)}
                  disabled={bugSending}
                >
                  {pick(cat, catEn, catPl, catUk)}
                </button>
              ))}
            </div>
          </div>

          <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
            <label className="vdp-settings-modal-label" htmlFor="vdp-bug-message">
              {tr('Описание ошибки или предложения', 'Issue description or suggestion')}
            </label>
            <textarea
              id="vdp-bug-message"
              className="vdp-bug-textarea"
              placeholder={tr(
                'Что пошло не так? Укажите название фильма/серии и что вы нажимали...',
                'What went wrong? Mention the movie/episode title and what you clicked...'
              )}
              value={bugMessage}
              onChange={(e) => setBugMessage(e.target.value)}
              rows={4}
              maxLength={2000}
              disabled={bugSending}
            />
          </div>

          <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
            <span className="vdp-settings-modal-label">
              {tr('Фото или скриншот (необязательно)', 'Photo or screenshot (optional)')}
            </span>
            <input
              ref={bugFileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) {
                  void processBugImageFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <div className="vdp-bug-attach-bar">
              <button
                type="button"
                className="vdp-btn-secondary vdp-bug-attach-btn"
                disabled={bugSending || bugAttachments.length >= 3}
                onClick={() => bugFileInputRef.current?.click()}
              >
                <IconPaperclip size={15} stroke={1.9} />
                <span>
                  {tr(
                    `Прикрепить фото (${bugAttachments.length}/3)`,
                    `Attach photo (${bugAttachments.length}/3)`
                  )}
                </span>
              </button>
              <span className="vdp-bug-attach-hint">
                <IconPhoto size={14} stroke={1.75} />
                <span>
                  {tr(
                    'Можно вставить скриншот через Ctrl+V',
                    'Or paste screenshot via Ctrl+V'
                  )}
                </span>
              </span>
            </div>
            {bugAttachments.length > 0 && (
              <div className="vdp-bug-attachments-grid">
                {bugAttachments.map((att) => (
                  <div key={att.id} className="vdp-bug-attachment-thumb">
                    <img src={att.dataUrl} alt={att.name} />
                    <button
                      type="button"
                      className="vdp-bug-attachment-remove"
                      disabled={bugSending}
                      onClick={() =>
                        setBugAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                      aria-label={tr('Удалить фото', 'Remove photo')}
                      title={tr('Удалить', 'Remove')}
                    >
                      <IconX size={13} stroke={2.2} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="vdp-settings-modal-field" style={{ marginTop: 14 }}>
            <label className="vdp-settings-modal-label" htmlFor="vdp-bug-contact">
              {tr('Контакт для ответа (необязательно)', 'Contact for reply (optional)')}
            </label>
            <input
              id="vdp-bug-contact"
              type="text"
              className="vdp-settings-modal-input"
              placeholder={tr('@telegram или email', '@telegram or email')}
              value={bugContact}
              onChange={(e) => setBugContact(e.target.value)}
              maxLength={120}
              disabled={bugSending}
            />
          </div>

          {bugError && (
            <div
              className="vdp-auth-alert vdp-auth-alert-error"
              role="alert"
              style={{ marginTop: 12 }}
            >
              {bugError}
            </div>
          )}

          {bugSent && (
            <div
              className="vdp-auth-alert vdp-auth-alert-success"
              role="status"
              style={{ marginTop: 12 }}
            >
              <IconCheck size={16} stroke={2.2} />
              <span>
                {tr('Спасибо! Сообщение отправлено.', 'Thanks! Your report was sent.')}
              </span>
            </div>
          )}

          <div className="vdp-random-modal-actions">
            <button
              type="button"
              className="vdp-btn-secondary"
              onClick={onClose}
              disabled={bugSending}
            >
              {tr('Закрыть', 'Close')}
            </button>
            <button
              type="submit"
              className="vdp-btn-primary"
              disabled={bugSending || !bugMessage.trim()}
            >
              {bugSending ? tr('Отправка...', 'Sending...') : tr('Отправить', 'Send')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
