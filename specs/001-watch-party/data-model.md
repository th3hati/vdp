# Модель данных: Совместный просмотр (Смотреть вместе)

**Фича**: `001-watch-party` | **Дата**: 2026-11-28

Хранилище: **Cloud Firestore** (существующий проект `vdp-thehati`). Все документы доступны только авторизованным пользователям (`request.auth != null`).

---

## 1. Коллекция `togetherRooms/{roomCode}`

Документ комнаты. `roomCode` — строка в верхнем регистре, формат `^[A-Z0-9_-]{4,24}$` (например, `ROOM-4821`).
Публичный листинг коллекции (`list`) **запрещён** — доступ возможен только по точному `roomCode` (`get`).

| Поле | Тип | Обязательно | Правила валидации / описание |
| --- | --- | --- | --- |
| `id` | `string` | Да | Равен `roomCode` (`4..24` символа) |
| `name` | `string` | Да | Название комнаты (`1..80` символов) |
| `hostId` | `string` | Да | UID текущего ведущего (Firebase Auth `uid`) |
| `controlMode` | `'everyone' \| 'host_only'` | Да | Режим управления воспроизведением и очередью |
| `currentMedia` | `RoomMediaItem \| null` | Да | Текущий выбранный фильм/серия или `null` |
| `playback` | `TogetherPlaybackState` | Да | Эталонное состояние воспроизведения |
| `playlist` | `RoomMediaItem[]` | Да | Очередь просмотра (макс. `50` элементов) |
| `history` | `WatchedRoomMediaItem[]` | Да | История просмотренного в комнате (макс. `50` элементов) |
| `createdAt` | `number` | Да | Epoch ms создания комнаты |
| `updatedAt` | `number` | Да | Epoch ms последнего обновления |

### Вложенный объект `TogetherPlaybackState`

| Поле | Тип | Описание |
| --- | --- | --- |
| `isPlaying` | `boolean` | Идёт ли воспроизведение |
| `currentTime` | `number` | Позиция в секундах (`>= 0`) |
| `playbackRate` | `number` | Скорость воспроизведения (`0.25..2.0`) |
| `updatedAt` | `number` | Epoch ms фиксации состояния |
| `updatedBy` | `string` | UID инициатора изменения |
| `revision` | `number` | Монотонно растущий счётчик изменений для разрешения гонок |

### Вложенный объект `RoomMediaItem`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | `string` | Да | Уникальный ID элемента очереди (`1..64` символов) |
| `tmdbId` | `number` | Да | Идентификатор тайтла в TMDB |
| `imdbId` | `string \| null` | Нет | Идентификатор IMDb (для поиска торрентов) |
| `mediaType` | `'movie' \| 'tv'` | Да | Фильм или сериал |
| `title` | `string` | Да | Отображаемое название (`1..160` символов) |
| `poster` | `string \| null` | Нет | URL постера |
| `season` | `number \| null` | Нет | Номер сезона (для `tv`) |
| `episode` | `number \| null` | Нет | Номер серии (для `tv`) |
| `episodeTitle` | `string \| null` | Нет | Название серии |
| `streamInfoHash` | `string \| null` | Нет | Хеш выбранного торрент-релиза для совпадения таймингов |
| `streamTitle` | `string \| null` | Нет | Название выбранной раздачи |
| `directUrl` | `string \| null` | Нет | Прямой/HLS URL (если источник не торрент, например AniLibria) |
| `isAnime` | `boolean` | Нет | Флаг аниме для резолвера |
| `addedBy` | `string` | Да | UID добавившего участника |
| `addedByName` | `string` | Да | Имя добавившего участника |

`WatchedRoomMediaItem` расширяет `RoomMediaItem` полем `watchedAt: number` (epoch ms).

---

## 2. Подколлекция `togetherRooms/{roomCode}/members/{uid}`

Присутствие и телеметрия синхронизации каждого участника. Документ создаёт, обновляет и удаляет сам пользователь (`uid == request.auth.uid`).

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `uid` | `string` | Да | Равен `request.auth.uid` |
| `displayName` | `string` | Да | Имя из профиля VDP (`1..80` символов) |
| `photoURL` | `string \| null` | Нет | URL аватара из профиля VDP |
| `joinedAt` | `number` | Да | Время входа в комнату (используется для детерминированной передачи прав хоста) |
| `lastActive` | `number` | Да | Heartbeat (обновляется каждые 15 с; участники без heartbeat > 45 с считаются вышедшими) |
| `currentTime` | `number` | Нет | Локальная позиция воспроизведения участника (сек) |
| `isPlaying` | `boolean` | Нет | Локальный статус воспроизведения |
| `isDesynced` | `boolean` | Нет | Признак рассинхронизации (`|local - expected| > 2.5 с`) |

---

## 3. Подколлекция `togetherRooms/{roomCode}/chat/{messageId}`

Иммутабельные сообщения чата (`update: false`).

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `senderId` | `string` | Да | UID отправителя (или `'system'` для системных сообщений, созданных участником) |
| `senderName` | `string` | Да | Имя отправителя (`1..80` символов) |
| `senderPhotoURL` | `string \| null` | Нет | Аватар отправителя |
| `text` | `string` | Да | Текст сообщения (`1..1000` символов) |
| `timestamp` | `number` | Да | Epoch ms отправки |
| `isSystem` | `boolean` | Нет | Флаг системного уведомления |
| `replyTo` | `{ id: string; senderName: string; text: string } \| null` | Нет | Цитируемое сообщение |

---

## 4. Подколлекция `togetherRooms/{roomCode}/reactions/{reactionId}`

Эфемерные плавающие эмодзи-реакции.

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `emoji` | `string` | Да | Строка эмодзи (`1..16` символов) |
| `senderId` | `string` | Да | UID отправителя |
| `senderName` | `string` | Да | Имя отправителя (`1..80` символов) |
| `x` | `number` | Да | Координата по горизонтали (`10..90` %) |
| `timestamp` | `number` | Да | Epoch ms отправки (клиенты игнорируют реакции старше 5 с при входе) |

---

## 5. Коллекция `togetherInvites/{inviteId}`

Мгновенные приглашения друзьям из списка друзей VDP.

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `roomCode` | `string` | Да | Код комнаты (`4..24` символов) |
| `roomName` | `string` | Да | Название комнаты (`1..80` символов) |
| `mediaTitle` | `string \| null` | Нет | Название текущего фильма/серии |
| `fromUid` | `string` | Да | UID пригласившего (`== request.auth.uid`) |
| `fromName` | `string` | Да | Имя пригласившего |
| `fromPhotoURL` | `string \| null` | Нет | Аватар пригласившего |
| `toUid` | `string` | Да | UID друга-получателя (`!= fromUid`) |
| `createdAt` | `number` | Да | Epoch ms создания |
| `expiresAt` | `number` | Да | Epoch ms истечения (например, `createdAt + 30 мин`) |

---

## 6. Переходы состояний

1. **Создание комнаты**: `togetherRooms/{roomCode}` создаётся с `hostId = creator.uid`, `playback.revision = 1`, `currentMedia = null` (или выбранное медиа), одновременно пишется `members/{creator.uid}`.
2. **Вход участника**: чтение `togetherRooms/{roomCode}` по коду; если документ не существует — ошибка «Комната не найдена». При успехе создаётся `members/{uid}` и системное сообщение в `chat`.
3. **Передача прав ведущего (Host Failover)**: если текущий `hostId` отсутствует среди активных `members` (удалил документ при выходе или `now - lastActive > 45_000`), участник с минимальным `joinedAt` (а при равенстве — лексикографически минимальным `uid`) инициирует обновление `hostId` на свой `uid` и пишет системное сообщение.
4. **Переключение медиа / следующий элемент очереди**: текущий `currentMedia` переносится в начало `history` (с дедупликацией и лимитом 50), следующий элемент становится `currentMedia`, `playback` сбрасывается в `{ isPlaying: true, currentTime: 0, playbackRate: 1, revision: prev + 1 }`.
5. **Сохранение личного прогресса**: каждый клиент периодически (как в обычном `Player`) вызывает `saveWatchProgress(...)` для `currentMedia`, обновляя локальную и облачную историю («Продолжить просмотр») пользователя.
