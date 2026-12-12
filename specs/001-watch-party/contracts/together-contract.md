# Интерфейсные контракты: Совместный просмотр (Смотреть вместе)

**Фича**: `001-watch-party` | **Дата**: 2026-11-28

## 1. Контракт URL и навигации

- **Раздел навигации**: `SidebarSectionKey` расширяется значением `'together'` (отображаемое название: «Смотреть вместе» / «Watch Together»).
- **Пригласительная ссылка**: `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`
- **Поведение при открытии ссылки**:
  1. `App.tsx` читает параметр `room` из `window.location.search` при загрузке.
  2. Если `auth.currentUser` есть — сразу активируется экран `TogetherView` с входом в `roomCode`.
  3. Если `auth.currentUser === null` — `roomCode` сохраняется в `sessionStorage` (`vdp_pending_room_code`), открывается `AuthScreen`; после успешной авторизации пользователь автоматически перенаправляется в комнату, а параметр удаляется из `sessionStorage`.

---

## 2. Контракт хука `useTogetherRoom` (`src/together/useTogetherRoom.ts`)

```ts
export interface UseTogetherRoomParams {
  roomCode: string;
  user: {
    uid: string;
    displayName: string;
    photoURL: string | null;
  };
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
```

---

## 3. Контракт моста синхронизации с `Player` (`src/player/ui/Player.tsx`)

Чтобы не дублировать плеер и сохранить локальное управление озвучкой/субтитрами/качеством, `PlayerProps` расширяется опциональным полем `togetherSync`:

```ts
export interface TogetherPlayerBridge {
  canControl: boolean;
  remotePlayback: TogetherPlaybackState | null;
  floatingReactions: FloatingReaction[];
  onUserPlaybackAction: (action: {
    isPlaying: boolean;
    currentTime: number;
    playbackRate: number;
  }) => void;
  onPlaybackTick: (snapshot: {
    currentTime: number;
    isPlaying: boolean;
    isDesynced: boolean;
  }) => void;
  onMediaEnded: () => void;
  onSendReaction?: (emoji: string) => void;
}
```

### Гарантии поведения `Player` при переданном `togetherSync`:
1. При `canControl === false`:
   - Кнопки Play/Pause, ползунок `SeekBar`, перемотка по двойному клику/клавишам (`Space`, `ArrowLeft`, `ArrowRight`), смена скорости и переключение серии заблокированы (с подсказкой «Управляет только ведущий»).
   - Локальные контролы (громкость, mute, полноэкранный режим, PiP, **выбор аудиодорожки, субтитров, качества и режима потока**) остаются полностью доступными (`FR-007`).
2. При изменении `remotePlayback` (новая `revision` и `updatedBy !== currentUid`):
   - Включается локальное подавление исходящих команд на время применения (`suppressOutbound`).
   - Приводится в соответствие `isPlaying`, `playbackRate` и при `|localTime - expectedTime| > 1.5с` выполняется программный seek.
3. При естественном завершении видео (`handleEnded`): вызывается `togetherSync.onMediaEnded()` вместо локального автоперехода серии.

---

## 4. Контракт приглашений друзей (`src/together/invitesSync.ts`)

```ts
export function subscribeIncomingRoomInvites(
  currentUid: string,
  onInvites: (invites: RoomInvite[]) => void
): () => void;

export function sendRoomInvite(params: {
  roomCode: string;
  roomName: string;
  mediaTitle: string | null;
  fromUser: { uid: string; displayName: string; photoURL: string | null };
  toUid: string;
}): Promise<void>;

export function dismissRoomInvite(inviteId: string): Promise<void>;
```

Уведомление отображается в глобальном слое `App.tsx` для авторизованного пользователя (тост/баннер с именем друга, названием комнаты/фильма и кнопками «Войти в комнату» / «Скрыть»).
