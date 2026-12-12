---

description: "Список задач для реализации фичи «Совместный просмотр (Смотреть вместе)»"
---

# Задачи: Совместный просмотр (Смотреть вместе)

**Входные данные**: Проектные документы из `specs/001-watch-party/`
**Предпосылки**: `plan.md` (обязательно), `spec.md` (обязательно), `research.md`, `data-model.md`, `contracts/together-contract.md`, `quickstart.md`

**Тесты**: Включены юнит-тесты Vitest для чистой логики синхронизации (`syncMath.test.ts`) согласно Принципу IV Конституции VDP и `plan.md`.

**Организация**: Задачи сгруппированы по пользовательским историям для независимой реализации, тестирования и инкрементальной поставки.

## Формат: `[ID] [P?] [Story] Описание`

- **[P]**: Можно выполнять параллельно (разные файлы, нет зависимостей от незавершённых задач)
- **[Story]**: Принадлежность к пользовательской истории (`[US1]`, `[US2]`, `[US3]`)
- Каждая задача содержит точные пути к файлам

---

## Фаза 1: Подготовка (Setup)

**Цель**: Создание структуры модуля `src/together/`, канонических типов и базовой математики синхронизации с тестами.

- [X] T001 Создать TypeScript-типы сущностей `TogetherRoom` (`id`, `name`, `hostId`, `controlMode`, `currentMedia`, `playback`, `playlist`, `history`, `createdAt`, `updatedAt`), `TogetherPlaybackState` (`isPlaying`, `currentTime`, `playbackRate`, `updatedAt`, `updatedBy`, `revision`), `RoomMediaItem` (`id`, `tmdbId`, `imdbId`, `mediaType`, `title`, `poster`, `season`, `episode`, `episodeTitle`, `streamInfoHash`, `streamTitle`, `directUrl`, `isAnime`, `addedBy`, `addedByName`), `WatchedRoomMediaItem` (`watchedAt`), `RoomMember` (`uid`, `displayName`, `photoURL`, `joinedAt`, `lastActive`, `currentTime`, `isPlaying`, `isDesynced`), `ChatMessage` (`senderId`, `senderName`, `senderPhotoURL`, `text`, `timestamp`, `isSystem`, `replyTo`), `FloatingReaction` (`emoji`, `senderId`, `senderName`, `x`, `timestamp`) и `RoomInvite` (`roomCode`, `roomName`, `mediaTitle`, `fromUid`, `fromName`, `fromPhotoURL`, `toUid`, `createdAt`, `expiresAt`) в соответствии с ограничениями `specs/001-watch-party/data-model.md` и `specs/001-watch-party/contracts/together-contract.md` в `src/together/types.ts`
- [X] T002 [P] Реализовать чистые функции расчёта эталонного времени `computeExpectedTime`, проверки порога дрейфа и cooldown для серверного seek, нормализации/валидации кода комнаты (`TogetherRoom.id` из `specs/001-watch-party/data-model.md`), проверки управляемого источника (отсечение iframe/Kodik) и детерминированного выбора нового ведущего по `RoomMember.joinedAt` и `RoomMember.uid` в `src/together/syncMath.ts`
- [X] T003 [P] Написать юнит-тесты Vitest для всех функций `syncMath.ts` (компенсация задержки, порог дрейфа `1.5 с`, cooldown `4 с`, подавление устаревших `revision`, валидация кода комнаты, передача прав хоста, фильтрация Kodik) в `src/together/syncMath.test.ts`

---

## Фаза 2: Базовая инфраструктура (Foundational — блокирует пользовательские истории)

**Цель**: Правила безопасности Firestore, сервисный слой комнат, стили и мост синхронизации в `Player`.

**⚠️ КРИТИЧНО**: Работа над пользовательскими историями не должна начинаться до завершения этой фазы.

- [X] T004 Обновить правила безопасности для коллекций `togetherRooms/{roomCode}` (запрет `list`, доступ только авторизованным, валидация `TogetherRoom.id`, `TogetherRoom.name`, `TogetherRoom.hostId`, `TogetherRoom.controlMode`, `TogetherRoom.playlist`, `TogetherRoom.history`, `TogetherPlaybackState.currentTime`, `TogetherPlaybackState.playbackRate`, проверка прав `host_only`), подколлекций `members/{uid}` (`RoomMember.uid`, `RoomMember.displayName`), `chat/{messageId}` (`ChatMessage.senderId`, `ChatMessage.senderName`, `ChatMessage.text`, запрет `update`), `reactions/{reactionId}` (`FloatingReaction.emoji`, `FloatingReaction.senderName`, `FloatingReaction.x`) и `togetherInvites/{inviteId}` (`RoomInvite.roomCode`, `RoomInvite.roomName`, `RoomInvite.fromUid`, `RoomInvite.toUid`) согласно `specs/001-watch-party/data-model.md` в `firestore.rules` (авторинг правил делегировать субагенту `firestore-rules-author`)
- [X] T005 [P] Реализовать Firestore-сервис управления комнатами `roomService.ts` (генерация/проверка кода, создание комнаты с валидацией полей `TogetherRoom` и `TogetherPlaybackState` из `specs/001-watch-party/data-model.md`, обновление `playback` с инкрементом `revision`, смена `currentMedia`, операции с `playlist` и `history` с лимитом 50, переключение `controlMode`, передача `hostId`) в `src/together/roomService.ts`
- [X] T006 [P] Создать стили раздела «Смотреть вместе» (лобби, сетка комнаты десктоп/мобильные, вкладки чата/очереди/участников, баннер приглашений, плавающие реакции) в визуальной системе VDP в `src/together/together.css`
- [X] T007 Расширить плеер VDP опциональным мостом `togetherSync?: TogetherPlayerBridge` согласно `specs/001-watch-party/contracts/together-contract.md`: программная синхронизация без исходящего эха (`suppressOutbound`), блокировка контролов времени/паузы/переключения серий и горячих клавиш при `!canControl` с сохранением локального доступа к громкости, озвучке, субтитрам и качеству, перехват `onMediaEnded` и слот оверлея реакций в `src/player/ui/Player.tsx`, `src/player/ui/ControlsBar.tsx`, `src/player/ui/hooks/usePlaybackEngine.ts` и `src/player/ui/hooks/useHotkeys.ts`

**Контрольная точка**: Инфраструктура, правила безопасности и мост синхронизации плеера готовы — можно приступать к пользовательским историям.

---

## Фаза 3: Пользовательская история 1 — Создание комнаты и синхронный просмотр фильма или серии (Приоритет: P1) 🎯 MVP

**Цель**: Авторизованный пользователь создаёт приватную комнату в разделе «Смотреть вместе», делится ссылкой (`?room=<CODE>`) или кодом, второй пользователь входит (при необходимости проходя `AuthScreen`) и оба синхронно смотрят видео с сохранением прогресса в личную историю.

**Независимый тест**: На двух авторизованных сессиях создать комнату в разделе «Смотреть вместе», открыть ссылку `?room=<CODE>` во втором окне (проверить редирект через `AuthScreen` для гостя), запустить управляемый поток и убедиться, что play, pause, seek и скорость синхронизируются с расхождением ≤ 1.5 с, а прогресс сохраняется в «Продолжить просмотр».

- [X] T008 [US1] Реализовать хук реального времени `useTogetherRoom` согласно `specs/001-watch-party/contracts/together-contract.md` (подписки `onSnapshot` на `togetherRooms/{roomCode}` и `members`, heartbeat `RoomMember.lastActive` каждые 15 с, очистка при выходе, оценка задержки `pingMs`, отправка `playback` и `reportMemberProgress`, автоматическая передача прав `TogetherRoom.hostId` при выходе ведущего) в `src/together/useTogetherRoom.ts`
- [X] T009 [P] [US1] Реализовать экран приватного лобби `TogetherLobby` (форма создания комнаты с `TogetherRoom.name`, `TogetherRoom.id`, `TogetherRoom.controlMode` из `specs/001-watch-party/data-model.md`, форма быстрого входа по коду комнаты без публичного списка комнат) в `src/together/TogetherLobby.tsx`
- [X] T010 [US1] Реализовать базовый экран комнаты `TogetherRoomView` с интеграцией `useStreamSession` и `Player` (передача `togetherSync`, загрузка релиза по `RoomMediaItem.streamInfoHash` / `RoomMediaItem.directUrl` с `startSec`, верхняя панель со статусом подключения, пингом и копированием ссылки `?room=<CODE>` / кода, запись личного прогресса через `saveWatchProgress`) в `src/together/TogetherRoomView.tsx`
- [X] T011 [US1] Реализовать корневой компонент раздела `TogetherView` (управление активным `roomCode`, переключение `TogetherLobby` ↔ `TogetherRoomView`, отображение ошибки «Комната не найдена» и выход из комнаты) в `src/together/TogetherView.tsx`
- [X] T012 [US1] Добавить пункт навигации «Смотреть вместе» (`'together'`) в `SidebarSectionKey` и боковое меню (без добавления кнопок в `DetailScreen`) в `src/utils/torrentResolver.ts` и `src/components/HomeScreen.tsx`
- [X] T013 [US1] Подключить `TogetherView`, чтение URL-параметра `?room=<CODE>` и отложенный вход через `sessionStorage` (`vdp_pending_room_code`) после авторизации в `AuthScreen` в `src/App.tsx`

**Контрольная точка (MVP)**: Пользовательская история 1 полностью работает и может быть проверена независимо.

---

## Фаза 4: Пользовательская история 2 — Выбор контента, управление правами, участниками и очередью (Приоритет: P2)

**Цель**: Выбор фильмов и сериалов через поиск каталога VDP, «Избранное» и «Историю» (с блокировкой Kodik), общая очередь и история комнаты, список участников со статусом рассинхронизации, переключатель режима «Все» / «Только хост» и независимый локальный выбор озвучки/субтитров.

**Независимый тест**: Переключить режим управления на «Только хост» и проверить блокировку контролов у второго зрителя; добавить фильмы/серии из поиска VDP и из «Избранного» в очередь, проверить предупреждение при попытке выбрать Kodik, проверить синхронный переход к следующему элементу очереди и локальное переключение аудиодорожки у второго зрителя.

- [X] T014 [P] [US2] Реализовать панель участников `TogetherMembers` (список `RoomMember` с аватарами и именами профилей VDP, значок ведущего, статус воспроизведения и индикатор рассинхронизации `RoomMember.isDesynced`, переключатель `TogetherRoom.controlMode` «Все» / «Только хост» для ведущего и кнопка копирования ссылки) в `src/together/TogetherMembers.tsx`
- [X] T015 [P] [US2] Реализовать панель выбора медиа, очереди и истории `TogetherPlaylist` (поиск по каталогу VDP с выбором сезона/серии и торрент-релиза `RoomMediaItem.streamInfoHash`, вкладки быстрого выбора из личного «Избранного» и «Истории» VDP, блокировка и предупреждение для iframe-источников Kodik, управление `TogetherRoom.playlist` — добавить, удалить, переупорядочивание, «Следующее» — и повторный запуск из `TogetherRoom.history`) в `src/together/TogetherPlaylist.tsx`
- [X] T016 [US2] Интегрировать `TogetherMembers` и `TogetherPlaylist` в `src/together/TogetherRoomView.tsx` (десктоп-колонка и мобильные вкладки «Очередь» / «Участники», обработка `onMediaEnded` для синхронного перехода к следующему элементу очереди и сохранения завершённого элемента в историю комнаты и личную историю VDP)
- [X] T017 [US2] Проверить и гарантировать локальное переключение аудиодорожки, субтитров и качества/режима потока в режиме `!canControl` без отправки лишних `playback_update` в `src/together/TogetherRoomView.tsx` и `src/player/ui/Player.tsx`

**Контрольная точка**: Пользовательские истории 1 и 2 работают совместно и проверяются независимо.

---

## Фаза 5: Пользовательская история 3 — Приглашения друзей, живой чат и реакции поверх видео (Приоритет: P3)

**Цель**: Мгновенные приглашения друзьям из списка друзей VDP, текстовый чат комнаты в реальном времени с цитированием и системными уведомлениями, а также плавающие эмодзи-реакции поверх видео.

**Независимый тест**: Отправить приглашение другу из списка друзей VDP и войти по появившемуся тосту; обменяться сообщениями и ответами в чате, отправить эмодзи-реакцию и убедиться в её отображении поверх видео у всех участников.

- [X] T018 [P] [US3] Реализовать сервис приглашений друзей `invitesSync.ts` согласно `specs/001-watch-party/contracts/together-contract.md` и ограничениям `RoomInvite` (`roomCode`, `roomName`, `mediaTitle`, `fromUid`, `fromName`, `fromPhotoURL`, `toUid`, `createdAt`, `expiresAt`) из `specs/001-watch-party/data-model.md` в `src/together/invitesSync.ts`
- [X] T019 [P] [US3] Реализовать глобальный компонент уведомления о приглашении `RoomInviteToast` (аватар и имя друга, название комнаты и фильма, кнопки «Войти в комнату» и «Скрыть») в `src/together/RoomInviteToast.tsx`
- [X] T020 [P] [US3] Реализовать компонент чата комнаты `TogetherChat` (лента `ChatMessage` с аватарами профилей VDP, системные уведомления `ChatMessage.isSystem`, ответы/цитирование `ChatMessage.replyTo`, кнопка прокрутки к новым сообщениям и панель быстрых эмодзи-реакций) в `src/together/TogetherChat.tsx`
- [X] T021 [P] [US3] Реализовать анимированный оверлей плавающих реакций поверх видео `FloatingReactionsOverlay` (отображение `FloatingReaction.emoji` и `FloatingReaction.senderName` по координате `FloatingReaction.x` без перехвата кликов `pointer-events: none`) в `src/together/FloatingReactionsOverlay.tsx`
- [X] T022 [US3] Расширить `src/together/useTogetherRoom.ts` подписками `onSnapshot` на `chat` и `reactions` (фильтрация реакций старше 5 с, отправка системных уведомлений о входе/выходе/смене видео/режима, вызов `inviteFriend`) и подключить `TogetherChat`, `FloatingReactionsOverlay` и список друзей VDP для приглашения в `src/together/TogetherRoomView.tsx` и `src/together/TogetherMembers.tsx`
- [X] T023 [US3] Подключить подписку `subscribeIncomingRoomInvites` и отображение `RoomInviteToast` в `src/App.tsx`, а также блок активных входящих приглашений в `src/together/TogetherLobby.tsx`

**Контрольная точка**: Все три пользовательские истории полностью реализованы и интегрированы.

---

## Фаза 6: Полировка и сквозная проверка (Polish)

**Цель**: Локализация, проверка соответствия Конституции, прогон всех автоматических тестов и E2E-проверка.

- [X] T024 [P] Проверить полноту локализации строк интерфейса (RU/EN через `useI18n`) и адаптивность мобильной раскладки во всех компонентах `src/together/`
- [X] T025 Выполнить обязательные проверки перед деплоем согласно Конституции VDP (`npm run lint`, `npm test`, `npm run test:server`) и исправить все обнаруженные ошибки
- [ ] T026 Провести сквозную проверку всех сценариев по руководству `specs/001-watch-party/quickstart.md` (2 сессии, редирект авторизации, синхронизация, локальная озвучка, блокировка Kodik, «Только хост», приглашение друга, чат, реакции и сохранение в «Продолжить просмотр»)

---

## Зависимости и порядок выполнения

### Зависимости фаз
- **Фаза 1 (Setup)**: Без зависимостей — старт немедленно.
- **Фаза 2 (Foundational)**: Зависит от `T001`–`T002` — **блокирует** все пользовательские истории (`US1`, `US2`, `US3`).
- **Фаза 3 (US1 — MVP)**: Зависит от завершения Фазы 2.
- **Фаза 4 (US2)**: Зависит от Фазы 2; UI-компоненты `T014` и `T015` можно писать параллельно с `US1`, интеграция `T016`–`T017` зависит от `T010`.
- **Фаза 5 (US3)**: Зависит от Фазы 2; модули `T018`–`T021` можно разрабатывать параллельно, интеграция `T022`–`T023` зависит от `T008`, `T010`, `T013`.
- **Фаза 6 (Polish)**: Зависит от завершения всех выбранных пользовательских историй.

### Примеры параллельного запуска

```text
# Фаза 1 (после T001):
T002 (src/together/syncMath.ts) || T003 (src/together/syncMath.test.ts)

# Фаза 2 (параллельно после T001–T002):
T004 (firestore.rules через firestore-rules-author) || T005 (src/together/roomService.ts) || T006 (src/together/together.css) || T007 (мост в src/player/)

# Фаза 4 (UI-компоненты US2):
T014 (src/together/TogetherMembers.tsx) || T015 (src/together/TogetherPlaylist.tsx)

# Фаза 5 (компоненты и сервис US3):
T018 (src/together/invitesSync.ts) || T019 (src/together/RoomInviteToast.tsx) || T020 (src/together/TogetherChat.tsx) || T021 (src/together/FloatingReactionsOverlay.tsx)
```

## Стратегия реализации

1. **MVP-инкремент (Фазы 1 → 2 → 3)**: Завершить `T001`–`T013`, чтобы получить рабочий приватный синхронный просмотр с авторизацией, ссылкой/кодом и сохранением прогресса.
2. **Расширение управления и контента (Фаза 4)**: Добавить `T014`–`T017` (выбор из каталога/избранного/истории, очередь, «Только хост», список участников со статусом синхронизации).
3. **Социальные функции (Фаза 5)**: Добавить `T018`–`T023` (приглашения друзьям, чат с ответами, плавающие реакции).
4. **Финальная проверка (Фаза 6)**: Выполнить `T024`–`T026` (`lint`, `test`, `test:server` и сценарии `quickstart.md`).
