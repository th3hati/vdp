import type { ChatMessage, RoomMember, TogetherPlaybackState } from './types';

export const NATIVE_DRIFT_THRESHOLD_SEC = 1.0;
export const SERVER_DRIFT_THRESHOLD_SEC = 1.5;
export const SERVER_SEEK_COOLDOWN_MS = 4000;
export const DESYNC_INDICATOR_THRESHOLD_SEC = 2.5;
export const MEMBER_STALE_MS = 45_000;

const ROOM_CODE_REGEX = /^[A-Z0-9_-]{4,24}$/;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Нормализует введённый пользователем код комнаты: обрезает пробелы,
 * переводит в верхний регистр и оставляет допустимые символы.
 */
export function normalizeRoomCode(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

/**
 * Проверяет соответствие кода комнаты формату `^[A-Z0-9_-]{4,24}$`.
 */
export function isValidRoomCode(code: string): boolean {
  return ROOM_CODE_REGEX.test(code);
}

/**
 * Генерирует читаемый код приватной комнаты вида `ROOM-XXXX`.
 */
export function generateRoomCode(): string {
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return `ROOM-${suffix}`;
}

/**
 * Вычисляет эталонную временную позицию комнаты с учётом прошедшего времени
 * при активном воспроизведении и скорости потока.
 */
export function computeExpectedTime(
  playback: TogetherPlaybackState,
  nowMs: number,
  duration?: number
): number {
  const base = Number.isFinite(playback.currentTime) ? Math.max(0, playback.currentTime) : 0;
  const rate =
    Number.isFinite(playback.playbackRate) && playback.playbackRate > 0
      ? playback.playbackRate
      : 1;
  const elapsedSec = playback.isPlaying
    ? Math.max(0, (nowMs - playback.updatedAt) / 1000) * rate
    : 0;
  const rawExpected = base + elapsedSec;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    return Math.min(duration, Math.max(0, rawExpected));
  }
  return Math.max(0, rawExpected);
}

export interface DriftEvaluationParams {
  localTime: number;
  expectedTime: number;
  canSeekNatively: boolean;
  lastRemoteSeekAtMs: number;
  nowMs: number;
}

export interface DriftEvaluationResult {
  shouldSeek: boolean;
  isDesynced: boolean;
  driftSec: number;
}

/**
 * Оценивает необходимость автокоррекции дрейфа и статус рассинхронизации.
 * Для нативных потоков порог составляет 1.0 с, для серверного remux/transcode — 1.5 с
 * с защитным интервалом 4 с между удалёнными seek-командами.
 */
export function evaluateDriftSync({
  localTime,
  expectedTime,
  canSeekNatively,
  lastRemoteSeekAtMs,
  nowMs,
}: DriftEvaluationParams): DriftEvaluationResult {
  const driftSec = Math.abs(localTime - expectedTime);
  const threshold = canSeekNatively ? NATIVE_DRIFT_THRESHOLD_SEC : SERVER_DRIFT_THRESHOLD_SEC;
  const isDesynced = driftSec > DESYNC_INDICATOR_THRESHOLD_SEC;

  if (driftSec <= threshold) {
    return { shouldSeek: false, isDesynced, driftSec };
  }

  if (!canSeekNatively && nowMs - lastRemoteSeekAtMs < SERVER_SEEK_COOLDOWN_MS) {
    return { shouldSeek: false, isDesynced, driftSec };
  }

  return { shouldSeek: true, isDesynced, driftSec };
}

/**
 * Определяет, следует ли применять входящее состояние воспроизведения от комнаты.
 */
export function shouldApplyRemotePlayback(
  prevRevision: number,
  incoming: TogetherPlaybackState,
  currentUid: string,
  isInitialSync: boolean
): boolean {
  if (isInitialSync) return true;
  if (incoming.revision <= prevRevision) return false;
  if (incoming.updatedBy === currentUid) return false;
  return true;
}

/**
 * Выбирает следующего ведущего среди активных участников по наименьшему `joinedAt`,
 * а при совпадении — по лексикографически минимальному `uid`.
 */
export function pickNextHostUid(
  members: RoomMember[],
  nowMs: number,
  staleMs = MEMBER_STALE_MS
): string | null {
  const active = members.filter((m) => nowMs - m.lastActive <= staleMs);
  if (active.length === 0) return null;

  const sorted = [...active].sort((a, b) => {
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    return a.uid.localeCompare(b.uid);
  });
  return sorted[0]?.uid ?? null;
}

/**
 * Проверяет, является ли источник управляемым видеопотоком для синхронного просмотра.
 * Внешние iframe-источники (например, Kodik) отклоняются.
 */
export function isSupportedRoomSource(source: {
  isIframe?: boolean;
  provider?: string;
  streamInfoHash?: string | null;
  directUrl?: string | null;
}): boolean {
  if (source.isIframe) return false;
  if (source.provider && source.provider.toLowerCase() === 'kodik') return false;
  const hasHash = Boolean(source.streamInfoHash && source.streamInfoHash.trim().length > 0);
  const hasDirect = Boolean(source.directUrl && source.directUrl.trim().length > 0);
  return hasHash || hasDirect;
}

/**
 * Подсчитывает количество новых пользовательских сообщений в чате,
 * пришедших после `sinceTimestamp` от других участников (игнорируя системные уведомления).
 */
export function countUnreadChatMessages(
  messages: ChatMessage[],
  sinceTimestamp: number,
  myUid: string
): number {
  let count = 0;
  for (const msg of messages) {
    if (msg.isSystem) continue;
    if (msg.senderId === myUid) continue;
    if ((msg.timestamp || 0) > sinceTimestamp) {
      count += 1;
    }
  }
  return count;
}

/**
 * Определяет, рассинхронизирован ли участник комнаты относительно эталонного состояния воспроизведения.
 */
export function isRoomMemberDesynced(
  member: Pick<RoomMember, 'isDesynced' | 'currentTime' | 'isPlaying'>,
  roomPlayback: TogetherPlaybackState | null | undefined,
  nowMs: number,
  hasMedia: boolean
): boolean {
  if (member.isDesynced) return true;
  if (!hasMedia || !roomPlayback) return false;
  if (typeof member.isPlaying === 'boolean' && member.isPlaying !== roomPlayback.isPlaying) {
    return true;
  }
  if (typeof member.currentTime === 'number' && Number.isFinite(member.currentTime)) {
    const expected = computeExpectedTime(roomPlayback, nowMs);
    if (Math.abs(member.currentTime - expected) > DESYNC_INDICATOR_THRESHOLD_SEC) {
      return true;
    }
  }
  return false;
}
