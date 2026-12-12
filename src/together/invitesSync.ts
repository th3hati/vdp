import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeRoomCode } from './syncMath';
import type { RoomInvite, TogetherUserIdentity } from './types';

const INVITES_COLLECTION = 'togetherInvites';
const INVITE_TTL_MS = 30 * 60_000;

/**
 * Подписывается на входящие активные приглашения в комнаты для текущего пользователя.
 */
export function subscribeIncomingRoomInvites(
  currentUid: string,
  onInvites: (invites: RoomInvite[]) => void
): () => void {
  if (!currentUid) {
    onInvites([]);
    return () => {};
  }

  const q = query(collection(db, INVITES_COLLECTION), where('toUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const items: RoomInvite[] = [];
      snap.forEach((d) => {
        const data = d.data() as Omit<RoomInvite, 'id'>;
        if (typeof data.expiresAt === 'number' && data.expiresAt > now) {
          items.push({ id: d.id, ...data });
        }
      });
      items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      onInvites(items);
    },
    () => {
      onInvites([]);
    }
  );
}

/**
 * Отправляет мгновенное приглашение другу из списка друзей VDP.
 */
export async function sendRoomInvite(params: {
  roomCode: string;
  roomName: string;
  mediaTitle: string | null;
  fromUser: TogetherUserIdentity;
  toUid: string;
}): Promise<void> {
  const code = normalizeRoomCode(params.roomCode);
  if (!code || !params.toUid || params.toUid === params.fromUser.uid) {
    throw new Error('Некорректный получатель приглашения');
  }

  const now = Date.now();
  const inviteId = `${params.fromUser.uid}_${params.toUid}_${code}`;
  await setDoc(doc(db, INVITES_COLLECTION, inviteId), {
    roomCode: code,
    roomName: (params.roomName || `Комната ${code}`).slice(0, 80),
    mediaTitle: params.mediaTitle ? params.mediaTitle.slice(0, 160) : null,
    fromUid: params.fromUser.uid,
    fromName: (params.fromUser.displayName || 'Друг').slice(0, 80),
    fromPhotoURL: params.fromUser.photoURL ?? null,
    toUid: params.toUid,
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
  });
}

/**
 * Скрывает (удаляет) входящее приглашение.
 */
export async function dismissRoomInvite(inviteId: string): Promise<void> {
  if (!inviteId) return;
  await deleteDoc(doc(db, INVITES_COLLECTION, inviteId)).catch(() => {});
}
