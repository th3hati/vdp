import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../firebase';
import { sendRoomInvite } from './invitesSync';
import {
  addRoomPlaylistItem,
  advanceRoomPlaylist,
  claimRoomHost,
  clearTogetherRoomHistory,
  deleteEmptyTogetherRoom,
  postRoomChatMessage,
  postRoomReaction,
  postRoomSystemMessage,
  removeRoomMember,
  removeRoomPlaylistItem,
  reorderRoomPlaylist,
  setRoomCurrentMedia,
  updateRoomControlMode,
  updateRoomPlayback,
  upsertRoomMember,
} from './roomService';
import { MEMBER_STALE_MS, normalizeRoomCode, pickNextHostUid } from './syncMath';
import type {
  ChatMessage,
  ChatMessageReply,
  ControlMode,
  FloatingReaction,
  RoomMediaItem,
  RoomMember,
  TogetherRoom,
  TogetherUserIdentity,
} from './types';

export interface UseTogetherRoomParams {
  roomCode: string | null;
  user: TogetherUserIdentity;
}

export interface UseTogetherRoomApi {
  connected: boolean;
  loading: boolean;
  notFound: boolean;
  error: string | null;
  room: TogetherRoom | null;
  members: RoomMember[];
  chat: ChatMessage[];
  floatingReactions: FloatingReaction[];
  isHost: boolean;
  canControl: boolean;
  pingMs: number;
  sendPlaybackUpdate: (playback: {
    isPlaying: boolean;
    currentTime: number;
    playbackRate: number;
  }) => Promise<void>;
  setCurrentMedia: (media: RoomMediaItem) => Promise<void>;
  addToPlaylist: (media: RoomMediaItem) => Promise<void>;
  removeFromPlaylist: (mediaId: string) => Promise<void>;
  reorderPlaylist: (newOrderIds: string[]) => Promise<void>;
  playNextFromPlaylist: () => Promise<void>;
  clearRoomHistory: () => Promise<void>;
  setControlMode: (mode: ControlMode) => Promise<void>;
  sendChatMessage: (text: string, replyTo?: ChatMessageReply | null) => Promise<void>;
  sendReaction: (emoji: string) => Promise<void>;
  reportMemberProgress: (progress: {
    currentTime: number;
    isPlaying: boolean;
    isDesynced: boolean;
  }) => void;
  inviteFriend: (friendUid: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
}

export function useTogetherRoom({ roomCode, user }: UseTogetherRoomParams): UseTogetherRoomApi {
  const cleanCode = roomCode ? normalizeRoomCode(roomCode) : '';

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState<TogetherRoom | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [pingMs, setPingMs] = useState(24);

  const joinedAtRef = useRef<number>(Date.now());
  const mountTimeRef = useRef<number>(Date.now());
  const seenReactionsRef = useRef<Set<string>>(new Set());
  const hasAnnouncedJoinRef = useRef<boolean>(false);
  const leftManuallyRef = useRef<boolean>(false);
  const claimingHostRef = useRef<boolean>(false);
  const membersServerSyncedRef = useRef<boolean>(false);
  const lastProgressRef = useRef<{ currentTime: number; isPlaying: boolean; isDesynced: boolean }>({
    currentTime: 0,
    isPlaying: false,
    isDesynced: false,
  });

  // 1. Подписка на документ комнаты
  useEffect(() => {
    if (!cleanCode || !user.uid) {
      setLoading(false);
      setConnected(false);
      setNotFound(false);
      setError(null);
      setRoom(null);
      setMembers([]);
      setChat([]);
      setFloatingReactions([]);
      return;
    }
    setLoading(true);
    setNotFound(false);
    setError(null);
    leftManuallyRef.current = false;
    hasAnnouncedJoinRef.current = false;
    claimingHostRef.current = false;
    membersServerSyncedRef.current = false;
    joinedAtRef.current = Date.now();
    mountTimeRef.current = Date.now();
    seenReactionsRef.current.clear();

    const roomRef = doc(db, 'togetherRooms', cleanCode);
    const unsub = onSnapshot(
      roomRef,
      (snap) => {
        setLoading(false);
        if (!snap.exists()) {
          setRoom(null);
          setConnected(false);
          if (leftManuallyRef.current) {
            return;
          }
          setNotFound(true);
          return;
        }
        setNotFound(false);
        setConnected(true);
        setError(null);
        setRoom(snap.data() as TogetherRoom);
      },
      (err) => {
        setLoading(false);
        setConnected(false);
        setError(err?.message || 'Ошибка подключения к комнате');
      }
    );

    return () => unsub();
  }, [cleanCode, user.uid]);

  // 2. Подписка на участников + регистрация присутствия и heartbeat
  useEffect(() => {
    if (!cleanCode || !user.uid || notFound) return;

    const membersRef = collection(db, 'togetherRooms', cleanCode, 'members');
    const unsubMembers = onSnapshot(
      membersRef,
      (snap) => {
        if (!snap.metadata.fromCache) {
          membersServerSyncedRef.current = true;
        }
        const now = Date.now();
        const next: RoomMember[] = [];
        snap.forEach((d) => {
          const data = d.data() as RoomMember;
          if (now - (data.lastActive || 0) <= MEMBER_STALE_MS) {
            next.push(data);
          }
        });
        next.sort((a, b) => a.joinedAt - b.joinedAt);
        setMembers(next);
      },
      () => {}
    );

    let active = true;
    const registerPresence = async () => {
      const started = performance.now();
      try {
        await upsertRoomMember(cleanCode, {
          uid: user.uid,
          displayName: user.displayName,
          photoURL: user.photoURL,
          joinedAt: joinedAtRef.current,
          lastActive: Date.now(),
          ...lastProgressRef.current,
        });
        if (!active) return;
        const rtt = Math.max(8, Math.round(performance.now() - started));
        setPingMs(rtt);
        if (!hasAnnouncedJoinRef.current) {
          hasAnnouncedJoinRef.current = true;
          await postRoomSystemMessage(cleanCode, `${user.displayName} вошёл(а) в комнату`);
        }
      } catch {
        // ignore transient presence errors
      }
    };

    void registerPresence();
    const hbTimer = window.setInterval(() => {
      void registerPresence();
    }, 15_000);

    const handleBeforeUnload = () => {
      if (!leftManuallyRef.current) {
        void removeRoomMember(cleanCode, user.uid);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      active = false;
      window.clearInterval(hbTimer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (!leftManuallyRef.current) {
        void removeRoomMember(cleanCode, user.uid);
      }
    };
  }, [cleanCode, notFound, user.displayName, user.photoURL, user.uid]);

  // 3. Автопередача прав ведущего (Host Failover)
  useEffect(() => {
    if (!room || !cleanCode || !user.uid || claimingHostRef.current) return;
    if (!membersServerSyncedRef.current) return;
    const now = Date.now();
    const hostPresent = members.some(
      (m) => m.uid === room.hostId && now - m.lastActive <= MEMBER_STALE_MS
    );
    if (hostPresent || members.length === 0) return;

    const candidateUid = pickNextHostUid(members, now, MEMBER_STALE_MS);
    if (candidateUid === user.uid && room.hostId !== user.uid) {
      const timer = window.setTimeout(() => {
        if (claimingHostRef.current || leftManuallyRef.current) return;
        claimingHostRef.current = true;
        void claimRoomHost(cleanCode, user)
          .catch(() => {})
          .finally(() => {
            claimingHostRef.current = false;
          });
      }, 1500);
      return () => window.clearTimeout(timer);
    }
  }, [cleanCode, members, room, user]);

  // 4. Подписка на чат
  useEffect(() => {
    if (!cleanCode || !user.uid || notFound) return;
    const chatQ = query(
      collection(db, 'togetherRooms', cleanCode, 'chat'),
      orderBy('timestamp', 'asc'),
      limitToLast(100)
    );
    return onSnapshot(
      chatQ,
      (snap) => {
        const list: ChatMessage[] = [];
        snap.forEach((d) => {
          list.push({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) });
        });
        setChat(list);
      },
      () => {}
    );
  }, [cleanCode, notFound, user.uid]);

  // 5. Подписка на эфемерные реакции
  useEffect(() => {
    if (!cleanCode || !user.uid || notFound) return;
    const reactQ = query(
      collection(db, 'togetherRooms', cleanCode, 'reactions'),
      orderBy('timestamp', 'desc'),
      limit(20)
    );
    return onSnapshot(
      reactQ,
      (snap) => {
        const freshThreshold = Math.max(mountTimeRef.current - 2000, Date.now() - 5000);
        const added: FloatingReaction[] = [];
        snap.forEach((d) => {
          if (seenReactionsRef.current.has(d.id)) return;
          const data = d.data() as Omit<FloatingReaction, 'id'>;
          seenReactionsRef.current.add(d.id);
          if ((data.timestamp || 0) >= freshThreshold) {
            added.push({ id: d.id, ...data });
          }
        });
        if (added.length === 0) return;
        setFloatingReactions((prev) => [...prev, ...added].slice(-25));
        window.setTimeout(() => {
          const removeIds = new Set(added.map((a) => a.id));
          setFloatingReactions((prev) => prev.filter((item) => !removeIds.has(item.id)));
        }, 3200);
      },
      () => {}
    );
  }, [cleanCode, notFound, user.uid]);

  const isHost = Boolean(room && room.hostId === user.uid);
  const canControl = Boolean(room && (room.controlMode === 'everyone' || isHost));

  const sendPlaybackUpdate = useCallback(
    async (playback: { isPlaying: boolean; currentTime: number; playbackRate: number }) => {
      if (!cleanCode || !canControl) return;
      await updateRoomPlayback(cleanCode, user.uid, playback);
    },
    [canControl, cleanCode, user.uid]
  );

  const setCurrentMedia = useCallback(
    async (media: RoomMediaItem) => {
      if (!cleanCode || !canControl) return;
      await setRoomCurrentMedia(cleanCode, user, media);
    },
    [canControl, cleanCode, user]
  );

  const addToPlaylist = useCallback(
    async (media: RoomMediaItem) => {
      if (!cleanCode || !canControl) return;
      await addRoomPlaylistItem(cleanCode, user, media);
    },
    [canControl, cleanCode, user]
  );

  const removeFromPlaylist = useCallback(
    async (mediaId: string) => {
      if (!cleanCode || !canControl) return;
      await removeRoomPlaylistItem(cleanCode, mediaId);
    },
    [canControl, cleanCode]
  );

  const reorderPlaylist = useCallback(
    async (newOrderIds: string[]) => {
      if (!cleanCode || !canControl) return;
      await reorderRoomPlaylist(cleanCode, newOrderIds);
    },
    [canControl, cleanCode]
  );

  const playNextFromPlaylist = useCallback(async () => {
    if (!cleanCode || !canControl) return;
    await advanceRoomPlaylist(cleanCode, user);
  }, [canControl, cleanCode, user]);

  const clearRoomHistory = useCallback(async () => {
    if (!cleanCode || !canControl) return;
    await clearTogetherRoomHistory(cleanCode);
  }, [canControl, cleanCode]);

  const setControlMode = useCallback(
    async (mode: ControlMode) => {
      if (!cleanCode || !isHost) return;
      await updateRoomControlMode(cleanCode, user, mode);
    },
    [cleanCode, isHost, user]
  );

  const sendChatMessage = useCallback(
    async (text: string, replyTo?: ChatMessageReply | null) => {
      if (!cleanCode) return;
      await postRoomChatMessage(cleanCode, user, text, replyTo);
    },
    [cleanCode, user]
  );

  const sendReaction = useCallback(
    async (emoji: string) => {
      if (!cleanCode) return;
      await postRoomReaction(cleanCode, user, emoji);
    },
    [cleanCode, user]
  );

  const reportMemberProgress = useCallback(
    (progress: { currentTime: number; isPlaying: boolean; isDesynced: boolean }) => {
      if (!cleanCode || !user.uid) return;
      lastProgressRef.current = progress;
      void upsertRoomMember(cleanCode, {
        uid: user.uid,
        displayName: user.displayName,
        photoURL: user.photoURL,
        joinedAt: joinedAtRef.current,
        lastActive: Date.now(),
        ...progress,
      }).catch(() => {});
    },
    [cleanCode, user.displayName, user.photoURL, user.uid]
  );

  const inviteFriend = useCallback(
    async (friendUid: string) => {
      if (!room || !cleanCode) return;
      await sendRoomInvite({
        roomCode: cleanCode,
        roomName: room.name,
        mediaTitle: room.currentMedia?.title ?? null,
        fromUser: user,
        toUid: friendUid,
      });
    },
    [cleanCode, room, user]
  );

  const leaveRoom = useCallback(async () => {
    if (!cleanCode || !user.uid) return;
    leftManuallyRef.current = true;
    await postRoomSystemMessage(cleanCode, `${user.displayName} вышел(а) из комнаты`);
    await removeRoomMember(cleanCode, user.uid);
    await deleteEmptyTogetherRoom(cleanCode);
  }, [cleanCode, user.displayName, user.uid]);

  return {
    connected,
    loading,
    notFound,
    error,
    room,
    members,
    chat,
    floatingReactions,
    isHost,
    canControl,
    pingMs,
    sendPlaybackUpdate,
    setCurrentMedia,
    addToPlaylist,
    removeFromPlaylist,
    reorderPlaylist,
    playNextFromPlaylist,
    clearRoomHistory,
    setControlMode,
    sendChatMessage,
    sendReaction,
    reportMemberProgress,
    inviteFriend,
    leaveRoom,
  };
}
