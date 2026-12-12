import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isValidRoomCode, normalizeRoomCode } from './syncMath';
import type {
  ChatMessageReply,
  ControlMode,
  RoomMediaItem,
  TogetherPlaybackState,
  TogetherRoom,
  TogetherUserIdentity,
  WatchedRoomMediaItem,
} from './types';

const ROOMS_COLLECTION = 'togetherRooms';
const MAX_PLAYLIST_ITEMS = 50;
const MAX_HISTORY_ITEMS = 50;

function mediaMatchKey(item: RoomMediaItem): string {
  return `${item.tmdbId}:${item.mediaType}:${item.season ?? ''}:${item.episode ?? ''}:${item.streamInfoHash ?? item.directUrl ?? ''}`;
}

function appendToHistory(
  history: WatchedRoomMediaItem[],
  item: RoomMediaItem | null,
  watchedAt: number
): WatchedRoomMediaItem[] {
  if (!item) return history.slice(0, MAX_HISTORY_ITEMS);
  const key = mediaMatchKey(item);
  const filtered = history.filter((h) => mediaMatchKey(h) !== key);
  return [{ ...item, watchedAt }, ...filtered].slice(0, MAX_HISTORY_ITEMS);
}

/**
 * Создаёт приватную комнату совместного просмотра и регистрирует создателя в списке участников.
 */
export async function createTogetherRoom(params: {
  roomCode: string;
  name: string;
  controlMode: ControlMode;
  host: TogetherUserIdentity;
  initialMedia?: RoomMediaItem | null;
}): Promise<TogetherRoom> {
  const code = normalizeRoomCode(params.roomCode);
  if (!isValidRoomCode(code)) {
    throw new Error('Код комнаты должен содержать от 4 до 24 латинских букв, цифр, "-" или "_"');
  }

  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const existing = await getDoc(roomRef);
  if (existing.exists()) {
    throw new Error(`Комната с кодом ${code} уже существует`);
  }

  const now = Date.now();
  const cleanName = (params.name || '').trim().slice(0, 80) || `Комната ${code}`;
  const room: TogetherRoom = {
    id: code,
    name: cleanName,
    hostId: params.host.uid,
    controlMode: params.controlMode,
    currentMedia: params.initialMedia ?? null,
    playback: {
      isPlaying: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: now,
      updatedBy: params.host.uid,
      revision: 1,
    },
    playlist: [],
    history: params.initialMedia ? [{ ...params.initialMedia, watchedAt: now }] : [],
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(roomRef, room);
  await upsertRoomMember(code, {
    uid: params.host.uid,
    displayName: params.host.displayName,
    photoURL: params.host.photoURL,
    joinedAt: now,
    lastActive: now,
  });

  await postRoomSystemMessage(code, `${params.host.displayName} создал(а) комнату`);
  return room;
}

/**
 * Проверяет существование комнаты по коду и возвращает её снимок или null.
 */
export async function getTogetherRoom(roomCode: string): Promise<TogetherRoom | null> {
  const code = normalizeRoomCode(roomCode);
  if (!isValidRoomCode(code)) return null;
  const snap = await getDoc(doc(db, ROOMS_COLLECTION, code));
  if (!snap.exists()) return null;
  return snap.data() as TogetherRoom;
}

/**
 * Обновляет состояние воспроизведения комнаты с инкрементом `revision`.
 */
export async function updateRoomPlayback(
  roomCode: string,
  updaterUid: string,
  nextPlayback: {
    isPlaying: boolean;
    currentTime: number;
    playbackRate: number;
  }
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const prevRev = data.playback?.revision ?? 0;
    const safeRate = Math.min(2, Math.max(0.25, nextPlayback.playbackRate || 1));
    const safeTime = Math.max(0, Number.isFinite(nextPlayback.currentTime) ? nextPlayback.currentTime : 0);

    const playback: TogetherPlaybackState = {
      isPlaying: Boolean(nextPlayback.isPlaying),
      currentTime: safeTime,
      playbackRate: safeRate,
      updatedAt: now,
      updatedBy: updaterUid,
      revision: prevRev + 1,
    };

    tx.update(roomRef, {
      playback,
      updatedAt: now,
    });
  });
}

/**
 * Запускает выбранное медиа в комнате, перенося предыдущее в историю.
 */
export async function setRoomCurrentMedia(
  roomCode: string,
  user: TogetherUserIdentity,
  media: RoomMediaItem
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const prevRev = data.playback?.revision ?? 0;
    const nextHistory = appendToHistory(data.history || [], data.currentMedia, now);

    tx.update(roomRef, {
      currentMedia: media,
      history: nextHistory,
      playback: {
        isPlaying: true,
        currentTime: 0,
        playbackRate: data.playback?.playbackRate || 1,
        updatedAt: now,
        updatedBy: user.uid,
        revision: prevRev + 1,
      },
      updatedAt: now,
    });
  });

  const epLabel =
    media.mediaType === 'tv' && media.season && media.episode
      ? ` (S${media.season}:E${media.episode})`
      : '';
  await postRoomSystemMessage(code, `${user.displayName} запустил(а): ${media.title}${epLabel}`);
}

export async function addRoomPlaylistItem(
  roomCode: string,
  user: TogetherUserIdentity,
  media: RoomMediaItem
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const currentList = Array.isArray(data.playlist) ? data.playlist : [];
    const nextList = [...currentList, media].slice(0, MAX_PLAYLIST_ITEMS);
    tx.update(roomRef, {
      playlist: nextList,
      updatedAt: now,
    });
  });

  await postRoomSystemMessage(code, `${user.displayName} добавил(а) в очередь: ${media.title}`);
}

export async function removeRoomPlaylistItem(roomCode: string, mediaId: string): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const nextList = (data.playlist || []).filter((item) => item.id !== mediaId);
    tx.update(roomRef, {
      playlist: nextList,
      updatedAt: now,
    });
  });
}

export async function reorderRoomPlaylist(roomCode: string, newOrderIds: string[]): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const byId = new Map((data.playlist || []).map((item) => [item.id, item]));
    const reordered: RoomMediaItem[] = [];
    for (const id of newOrderIds) {
      const found = byId.get(id);
      if (found) {
        reordered.push(found);
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) {
      reordered.push(leftover);
    }
    tx.update(roomRef, {
      playlist: reordered.slice(0, MAX_PLAYLIST_ITEMS),
      updatedAt: now,
    });
  });
}

/**
 * Переключает комнату на первый элемент очереди и сохраняет текущее медиа в историю.
 */
export async function advanceRoomPlaylist(
  roomCode: string,
  user: TogetherUserIdentity
): Promise<RoomMediaItem | null> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();
  let nextItem: RoomMediaItem | null = null;

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    const list = Array.isArray(data.playlist) ? data.playlist : [];
    const nextHistory = appendToHistory(data.history || [], data.currentMedia, now);
    const prevRev = data.playback?.revision ?? 0;

    if (list.length === 0) {
      tx.update(roomRef, {
        history: nextHistory,
        playback: {
          isPlaying: false,
          currentTime: 0,
          playbackRate: data.playback?.playbackRate || 1,
          updatedAt: now,
          updatedBy: user.uid,
          revision: prevRev + 1,
        },
        updatedAt: now,
      });
      nextItem = null;
      return;
    }

    const [head, ...rest] = list;
    nextItem = head;
    tx.update(roomRef, {
      currentMedia: head,
      playlist: rest,
      history: nextHistory,
      playback: {
        isPlaying: true,
        currentTime: 0,
        playbackRate: data.playback?.playbackRate || 1,
        updatedAt: now,
        updatedBy: user.uid,
        revision: prevRev + 1,
      },
      updatedAt: now,
    });
  });

  if (nextItem) {
    await postRoomSystemMessage(code, `Следующее в очереди: ${(nextItem as RoomMediaItem).title}`);
  }
  return nextItem;
}

export async function clearTogetherRoomHistory(roomCode: string): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  await updateDoc(doc(db, ROOMS_COLLECTION, code), {
    history: [],
    updatedAt: Date.now(),
  });
}

export async function updateRoomControlMode(
  roomCode: string,
  user: TogetherUserIdentity,
  controlMode: ControlMode
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  await updateDoc(doc(db, ROOMS_COLLECTION, code), {
    controlMode,
    updatedAt: Date.now(),
  });
  const label = controlMode === 'host_only' ? 'Только ведущий' : 'Все участники';
  await postRoomSystemMessage(code, `${user.displayName} изменил(а) управление: ${label}`);
}

/**
 * Принимает права ведущего (Host Failover), если прежний ведущий покинул комнату.
 */
export async function claimRoomHost(
  roomCode: string,
  newHost: TogetherUserIdentity
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const roomRef = doc(db, ROOMS_COLLECTION, code);
  const now = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data() as TogetherRoom;
    if (data.hostId === newHost.uid) return;
    tx.update(roomRef, {
      hostId: newHost.uid,
      updatedAt: now,
    });
  });

  await postRoomSystemMessage(code, `${newHost.displayName} стал(а) новым ведущим комнаты`);
}

export async function upsertRoomMember(
  roomCode: string,
  member: {
    uid: string;
    displayName: string;
    photoURL: string | null;
    joinedAt: number;
    lastActive: number;
    currentTime?: number;
    isPlaying?: boolean;
    isDesynced?: boolean;
  }
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const memberRef = doc(db, ROOMS_COLLECTION, code, 'members', member.uid);
  const payload: Record<string, unknown> = {
    uid: member.uid,
    displayName: (member.displayName || 'Зритель').slice(0, 80),
    photoURL: member.photoURL ?? null,
    joinedAt: member.joinedAt,
    lastActive: member.lastActive,
  };
  if (typeof member.currentTime === 'number' && Number.isFinite(member.currentTime)) {
    payload.currentTime = Math.max(0, member.currentTime);
  }
  if (typeof member.isPlaying === 'boolean') {
    payload.isPlaying = member.isPlaying;
  }
  if (typeof member.isDesynced === 'boolean') {
    payload.isDesynced = member.isDesynced;
  }
  await setDoc(memberRef, payload, { merge: true });
}

export async function removeRoomMember(roomCode: string, uid: string): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  await deleteDoc(doc(db, ROOMS_COLLECTION, code, 'members', uid)).catch(() => {});
}

/**
 * Удаляет комнату, если в ней не осталось ни одного участника, а также очищает связанные приглашения.
 */
export async function deleteEmptyTogetherRoom(roomCode: string): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  try {
    const membersSnap = await getDocs(
      query(collection(db, ROOMS_COLLECTION, code, 'members'), limit(1))
    );
    if (!membersSnap.empty) return;

    await deleteDoc(doc(db, ROOMS_COLLECTION, code));

    const invitesSnap = await getDocs(
      query(collection(db, 'togetherInvites'), where('roomCode', '==', code))
    );
    await Promise.all(invitesSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  } catch {
    // ignore cleanup failures
  }
}

export async function postRoomChatMessage(
  roomCode: string,
  user: TogetherUserIdentity,
  text: string,
  replyTo?: ChatMessageReply | null
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const cleanText = (text || '').trim().slice(0, 1000);
  if (!cleanText) return;

  await addDoc(collection(db, ROOMS_COLLECTION, code, 'chat'), {
    senderId: user.uid,
    senderName: (user.displayName || 'Зритель').slice(0, 80),
    senderPhotoURL: user.photoURL ?? null,
    text: cleanText,
    timestamp: Date.now(),
    isSystem: false,
    replyTo: replyTo
      ? {
          id: replyTo.id,
          senderName: replyTo.senderName.slice(0, 80),
          text: replyTo.text.slice(0, 200),
        }
      : null,
  });
}

export async function postRoomSystemMessage(roomCode: string, text: string): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const cleanText = (text || '').trim().slice(0, 1000);
  if (!cleanText) return;

  try {
    await addDoc(collection(db, ROOMS_COLLECTION, code, 'chat'), {
      senderId: 'system',
      senderName: 'Система',
      senderPhotoURL: null,
      text: cleanText,
      timestamp: Date.now(),
      isSystem: true,
      replyTo: null,
    });
  } catch {
    // ignore system chat errors if room is closing
  }
}

export async function postRoomReaction(
  roomCode: string,
  user: TogetherUserIdentity,
  emoji: string
): Promise<void> {
  const code = normalizeRoomCode(roomCode);
  const cleanEmoji = (emoji || '').trim().slice(0, 16);
  if (!cleanEmoji) return;

  const x = Math.round(12 + Math.random() * 76);
  await addDoc(collection(db, ROOMS_COLLECTION, code, 'reactions'), {
    emoji: cleanEmoji,
    senderId: user.uid,
    senderName: (user.displayName || 'Зритель').slice(0, 80),
    x,
    timestamp: Date.now(),
  });
}
