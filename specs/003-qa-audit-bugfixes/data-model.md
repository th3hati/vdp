# Модель данных и переходы состояний (Phase 1)

**Фича**: `003-qa-audit-bugfixes` | **Дата**: 2026-11-29 | **Спецификация**: [spec.md](./spec.md)

Исправления не требуют миграции базы данных Firestore и полностью обратно совместимы с существующими пользовательскими данными. Ниже зафиксированы уточнённые инварианты, состояния и правила валидации клиентских и серверных сущностей.

---

## 1. Состояние маршрута и карточки контента (`Route & DetailState`)

| Поле | Тип | Инвариант / Правило валидации |
| :--- | :--- | :--- |
| `screenMode` | `'home' \| 'detail' \| 'player' \| 'settings' \| 'profile' \| 'together' \| 'admin' \| 'version' \| 'auth' \| 'not_found'` | Неизвестные пути (кроме редиректа `/u/:slug → /user/:slug`) переходят в `'not_found'`, а не в `'home'`. |
| `detailTarget` | `{ id: number; mediaType: 'movie' \| 'tv' } \| null` | `id` ДОЛЖЕН быть целым положительным числом (`/^\d+$/`, `Number.isSafeInteger(id) && id > 0`). Невалидный `id` никогда не преобразуется в `NaN` и не записывается в URL. |
| `detailStatus` | `'idle' \| 'loading' \| 'ready' \| 'not_found' \| 'error'` | При ответе `404` или невалидном `id` переходит в `'not_found'`; при таймауте (`8s`) — в `'error'` с кнопкой повтора/возврата. |
| `detailRequestId` | `number` (монотонный счётчик) + `AbortController` | Инкрементируется при КАЖДОМ открытии карточки, включая `popstate` («Назад»/«Вперёд»). Ответы с `reqId !== detailRequestIdRef.current` игнорируются; при смене карточки предыдущие `activeDetailMeta` и `activeDetailEpisodes` немедленно сбрасываются. |
| `documentTitle` | `string` | Вычисляется детерминированно из `(screenMode, activeTitle, activeProfileName)` при каждом изменении маршрута или загрузке метаданных. |

### Переходы состояний `DetailScreen`
```text
[idle] --(open(id, type) / popstate)--> [loading] (сброс старых meta, abort старого fetch)
  |--(невалидный id или TMDB 404)----> [not_found] (экран ошибки + "Назад в каталог")
  |--(таймаут / сетевой сбой)--------> [error] (экран ошибки + "Повторить" / "Назад")
  |--(успешный ответ с актуальным reqId)--> [ready] (обновление meta + document.title)
```

---

## 2. Сессия встроенного плеера (`PlaybackSession` + серверная `HlsSession`)

| Поле | Область | Инвариант |
| :--- | :--- | :--- |
| `streamGeneration` | Клиент (`VideoSurface` / `useStreamSession`) | Инкрементируется при каждом `startStream` / `retry`, гарантируя пересоздание `Hls` даже при неизменном `src`. |
| `isBuffering` | Клиент (`playerStore`) | Устанавливается в `true` только если операция реально запускает буферизацию; сбрасывается в `false` при `onPlaying` И при фактическом продвижении `currentTime` в `onTimeUpdate`. |
| `isMuted` | Клиент (`usePlaybackEngine`) | Обновляется в React-состоянии даже до монтирования `<video>`, а при монтировании синхронизируется с `video.muted`. |
| `season / episode` | Клиент (`App` + URL + `useProgressSaver`) | При `handleSwitchEpisode` / `handleSwitchSeason`: (1) вызывается `saveNow()` для текущей серии, (2) обновляется URL через `replaceState` (`?mode=player&id=...&type=tv&s=...&e=...`), (3) переключается поток. |
| `HlsSession` | Сервер (`server/hlsManager.js`) | Имеет `lastAccessAt`. Периодический sweep каждые `15s` уничтожает заброшенные сессии (`Date.now() - lastAccessAt > HLS_ABANDONED_MS`), гарантированно вызывая `destroyHlsSession` и `slot.release()` при таймауте первого сегмента и `proc.on('error')`. |
| `SubtitleExtraction` | Сервер (`server/torrentStreamer.js`) | Ограничена жёстким таймаутом (<= 60s), отменяет `ffmpeg` (`SIGKILL`) немедленно при `req.on('close')`. |

---

## 3. Пользовательская библиотека, оценки и профиль (`UserLibrary & ProfileState`)

| Сущность / Поле | Правило и инвариант |
| :--- | :--- |
| `WatchStatus` vs `IsFavorite` | Категория «Избранное» (явная кнопка «В избранное») проверяется отдельно от статусов просмотра (`Смотрю`, `Хочу посмотреть`, `Просмотрено`, `Брошено`). Добавление в «Хочу посмотреть» НЕ включает флаг «В избранном». |
| `LibraryCount` | Единый подсчёт уникальных тайтлов (по `mediaKey`) в сайдбаре, обзоре профиля и заголовке `/favorites` (при отображении количества внутри каждой секции отдельно). |
| `UserRating` | Значение `1..10 \| null`. На `DetailScreen` повторный клик по активной оценке или нажатие кнопки сброса (`×`) переводит значение в `null` и синхронизирует хранилище/Firestore. |
| `ProfileFriendsState` | `friendsLoaded: boolean` сбрасывается в `false` при смене `targetUserId`. Пока `friendsLoaded === false`, кнопка статуса дружбы на чужом профиле показывает состояние загрузки/нейтральное состояние (не «Добавить в друзья»). Число достижений вычисляется независимо от `friendsLoaded`. |
| `HistoryEntry` (`/history`) | Сохраняет `item`, `updatedAt`, `currentTime`, `duration`, `season`, `episode`, `isSeries` и отображает дату и прогресс единообразно с `/user/:id/history`. |

---

## 4. Серверный кэш и прокси (`BoundedCache & ImageProxy`)

| Сущность | Инвариант |
| :--- | :--- |
| `BoundedCache` (`server/torboxClient.js`) | Обязательно экспортирует геттер `get size(): number` (возвращает `map.size`), чтобы `getProbeCacheStats()` и `/api/admin/system` всегда отдавали числовое значение `probeCacheSize`. |
| `ImageProxyQueue` (`server/imageProxy.js`) | In-flight дедупликация по `${p}:${w}`, лимит одновременных апстрим-запросов (семафор `<= 24`), отмена проигравшего зеркала после ответа первого, отмена по `req.on('close')`, отдельный rate-limit бакет от API (`>= 1200 req/60s`). |
