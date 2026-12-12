import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  CREATOR_UID,
  PublicUserProfile,
  resolveProfileMediaUrl,
  resolveUserProfileBySlugOrUid,
} from './profileSync';
import {
  DEMO_QWERTY_UID,
  buildDemoQwertyFriends,
} from './demoProfile';
import type { CubCatalogItem } from './torrentResolver';

export interface FriendRecord {
  uid: string;
  addedAt: number;
  profile: PublicUserProfile | null;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  toUid: string;
  createdAt: number;
  profile: PublicUserProfile | null;
}

export type FriendRelationStatus =
  | 'self'
  | 'friends'
  | 'outgoing'
  | 'incoming'
  | 'none';

export async function fetchUserFriends(userId: string): Promise<FriendRecord[]> {
  if (userId === DEMO_QWERTY_UID) {
    return auth.currentUser?.uid === CREATOR_UID || auth.currentUser?.uid === DEMO_QWERTY_UID
      ? buildDemoQwertyFriends()
      : [];
  }
  const snap = await getDocs(collection(db, 'publicProfiles', userId, 'friends'));
  const records: FriendRecord[] = [];
  await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data() as { uid?: string; addedAt?: number };
      const friendUid = data.uid || d.id;
      let profile: PublicUserProfile | null = null;
      try {
        profile = await resolveUserProfileBySlugOrUid(friendUid);
        if (profile?.photoURL?.startsWith('vdp-media://')) {
          const resolved = await resolveProfileMediaUrl(profile.uid, profile.photoURL);
          profile = { ...profile, photoURL: resolved };
        }
      } catch {}
      records.push({
        uid: friendUid,
        addedAt: typeof data.addedAt === 'number' ? data.addedAt : 0,
        profile,
      });
    })
  );
  return records.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export async function fetchFriendRequests(currentUid: string): Promise<{
  incoming: FriendRequestRecord[];
  outgoing: FriendRequestRecord[];
}> {
  const [inSnap, outSnap] = await Promise.all([
    getDocs(query(collection(db, 'friendRequests'), where('toUid', '==', currentUid))),
    getDocs(query(collection(db, 'friendRequests'), where('fromUid', '==', currentUid))),
  ]);

  const incoming: FriendRequestRecord[] = [];
  const outgoing: FriendRequestRecord[] = [];

  await Promise.all([
    ...inSnap.docs.map(async (d) => {
      const data = d.data() as { fromUid: string; toUid: string; createdAt?: number };
      let profile: PublicUserProfile | null = null;
      try {
        profile = await resolveUserProfileBySlugOrUid(data.fromUid);
        if (profile?.photoURL?.startsWith('vdp-media://')) {
          const resolved = await resolveProfileMediaUrl(profile.uid, profile.photoURL);
          profile = { ...profile, photoURL: resolved };
        }
      } catch {}
      incoming.push({
        id: d.id,
        fromUid: data.fromUid,
        toUid: data.toUid,
        createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
        profile,
      });
    }),
    ...outSnap.docs.map(async (d) => {
      const data = d.data() as { fromUid: string; toUid: string; createdAt?: number };
      let profile: PublicUserProfile | null = null;
      try {
        profile = await resolveUserProfileBySlugOrUid(data.toUid);
        if (profile?.photoURL?.startsWith('vdp-media://')) {
          const resolved = await resolveProfileMediaUrl(profile.uid, profile.photoURL);
          profile = { ...profile, photoURL: resolved };
        }
      } catch {}
      outgoing.push({
        id: d.id,
        fromUid: data.fromUid,
        toUid: data.toUid,
        createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
        profile,
      });
    }),
  ]);

  incoming.sort((a, b) => b.createdAt - a.createdAt);
  outgoing.sort((a, b) => b.createdAt - a.createdAt);
  return { incoming, outgoing };
}

export async function sendFriendRequest(fromUid: string, targetSlugOrUid: string): Promise<void> {
  const target = await resolveUserProfileBySlugOrUid(targetSlugOrUid);
  if (!target) {
    throw new Error('Пользователь не найден.');
  }
  if (target.uid === fromUid) {
    throw new Error('Нельзя добавить самого себя в друзья.');
  }
  const reqId = `${fromUid}_${target.uid}`;
  await setDoc(doc(db, 'friendRequests', reqId), {
    fromUid,
    toUid: target.uid,
    createdAt: Date.now(),
  });
}

export async function acceptFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const now = Date.now();
  const batch = writeBatch(db);
  batch.set(doc(db, 'publicProfiles', toUid, 'friends', fromUid), {
    uid: fromUid,
    addedAt: now,
  });
  batch.set(doc(db, 'publicProfiles', fromUid, 'friends', toUid), {
    uid: toUid,
    addedAt: now,
  });
  batch.delete(doc(db, 'friendRequests', `${fromUid}_${toUid}`));
  await batch.commit();
}

export async function deleteFriendRequest(fromUid: string, toUid: string): Promise<void> {
  await deleteDoc(doc(db, 'friendRequests', `${fromUid}_${toUid}`));
}

export async function removeFriend(uidA: string, uidB: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'publicProfiles', uidA, 'friends', uidB));
  batch.delete(doc(db, 'publicProfiles', uidB, 'friends', uidA));
  await batch.commit();
}

export interface FriendsFeedWatcher {
  uid: string;
  name: string;
  photoURL?: string;
}

export interface FriendsFeedEntry {
  mediaKey: string;
  item: CubCatalogItem;
  isSeries: boolean;
  season: number;
  episode: number;
  updatedAt: number;
  watchers: FriendsFeedWatcher[];
}

export function buildFriendsWeeklyFeed(
  friendsList: FriendRecord[],
  now: number = Date.now()
): FriendsFeedEntry[] {
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const byMedia = new Map<string, FriendsFeedEntry>();

  for (const friend of friendsList) {
    const p = friend.profile;
    if (!p || p.privacy?.showHistory === false) continue;
    const friendName = p.displayName || p.username || 'Пользователь';
    for (const entry of p.recentHistory || []) {
      if (!entry?.item || !entry.mediaKey || (entry.updatedAt || 0) < weekAgo) continue;
      const existing = byMedia.get(entry.mediaKey);
      if (!existing) {
        byMedia.set(entry.mediaKey, {
          mediaKey: entry.mediaKey,
          item: entry.item,
          isSeries: entry.isSeries,
          season: entry.season || 0,
          episode: entry.episode || 0,
          updatedAt: entry.updatedAt || 0,
          watchers: [{ uid: friend.uid, name: friendName, photoURL: p.photoURL }],
        });
      } else {
        if ((entry.updatedAt || 0) > existing.updatedAt) {
          existing.updatedAt = entry.updatedAt || 0;
          existing.season = entry.season || existing.season;
          existing.episode = entry.episode || existing.episode;
        }
        if (!existing.watchers.some((w) => w.uid === friend.uid)) {
          existing.watchers.push({ uid: friend.uid, name: friendName, photoURL: p.photoURL });
        }
      }
    }
  }

  return Array.from(byMedia.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}
