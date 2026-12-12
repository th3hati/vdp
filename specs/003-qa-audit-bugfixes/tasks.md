---

description: "Упорядоченный по зависимостям список задач для исправления всех 46 багов QA-аудита VDP"
---

# Tasks: Исправление ошибок по итогам комплексного QA-аудита VDP

**Input**: Проектные документы из `specs/003-qa-audit-bugfixes/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/ui-and-api-contracts.md](./contracts/ui-and-api-contracts.md), [quickstart.md](./quickstart.md)

**Organization**: Задачи сгруппированы по 6 пользовательским историям (**US1–US6**, приоритеты P1 → P3), чтобы каждый инкремент можно было реализовать и протестировать независимо.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Можно выполнять параллельно (разные файлы, нет незавершённых зависимостей)
- **[Story]**: Пользовательская история (`[US1]`–`[US6]`) — только для фаз US
- В каждой задаче указан точный путь к файлу в `src/` или `server/`

---

## Phase 1: Setup (Базовая проверка окружения)

**Purpose**: Зафиксировать зелёное исходное состояние проекта перед внесением правок.

- [X] T001 Запустить базовую проверку типов и тестов (`npm run lint`, `npm test`, `npm run test:server`) из корня `f:\projects\vdp` для фиксации baseline перед правками

---

## Phase 2: Foundational (Блокирующие общие правки)

**Purpose**: Базовые исправления общих утилит, от которых зависят сразу несколько пользовательских историй (стабильная локализация `tr` и геттер `size` в серверном кэше).

- [X] T002 [P] Мемоизировать функцию `tr` через `useCallback` по `lang` внутри `useI18n()` в `src/utils/i18n.ts` для устранения нестабильных ссылок в зависимостях эффектов (BUG-38)
- [X] T003 [P] Добавить геттер `get size()` в `createBoundedCache` (реализуя `BoundedCache.size` из `data-model.md`) и убрать вечное кэширование пустого `cachedEnvTorboxKey = ''` в `server/torboxClient.js` (BUG-44, BUG-22)

**Checkpoint**: Общая инфраструктура готова — можно переходить к пользовательским историям.

---

## Phase 3: User Story 1 - Стабильный встроенный плеер, переключение серий и субтитры (Priority: P1) 🎯 MVP

**Goal**: Устранить зависания вкладки плеера (`Эпизоды`, `48%`), починить `Следующая серия` (URL + прогресс), субтитры с таймаутом/отменой, горячую клавишу `M`, z-index `Буферизация...` и своевременную очистку FFmpeg HLS-сессий на VPS.

**Independent Test**: Запустить сериал/аниме (*Магическая битва* S2:E1 и *Лучше звоните Солу* S6:E1), открыть «Эпизоды» во время и после буферизации, переключить «Следующая серия», включить «Субтитры RUS», нажать `M`, открыть «Качество», выйти и проверить `/admin` → «Инфраструктура» (см. `quickstart.md`, проверка US1).

### Implementation for User Story 1

- [X] T004 [P] [US1] Убрать `tr` из массива зависимостей `useEffect` (оставить примитивы/`lang`) в `src/player/ui/overlays/EpisodesDrawer.tsx` для полного исключения бесконечного цикла рендеров (BUG-38)
- [X] T005 [P] [US1] Добавить инкрементируемый `streamGeneration` / retry nonce (реализуя `PlaybackSession.streamGeneration` из `data-model.md`) и защиту от no-op переключения качества в `src/player/session/useStreamSession.ts` (BUG-05, BUG-15)
- [X] T006 [US1] Пересоздавать инстанс `Hls` при изменении `streamGeneration` (ссылка: `PlaybackSession.streamGeneration` в `data-model.md`) и добавить таймаут/уведомление об ошибке загрузки субтитров в `src/player/ui/VideoSurface.tsx` (BUG-05, BUG-21)
- [X] T007 [P] [US1] Обновлять состояние `isMuted` в `toggleMute()` даже до монтирования `<video>` (реализуя `PlaybackSession.isMuted` из `data-model.md`) и сбрасывать `isBuffering` в `false` при продвижении `currentTime` в `onTimeUpdate` (реализуя `PlaybackSession.isBuffering` из `data-model.md`) в `src/player/ui/hooks/usePlaybackEngine.ts` (BUG-23, BUG-15)
- [X] T008 [P] [US1] Добавить проверки `e.repeat`, модификаторов (`ctrlKey || metaKey || altKey`), `SELECT` и `isContentEditable` в `src/player/ui/hooks/useHotkeys.ts` (BUG-23)
- [X] T009 [P] [US1] Сохранять прогресс при смене `episodeKey` и разрешать принудительное сохранение `saveNow()` в `src/player/ui/hooks/useProgressSaver.ts` (BUG-39)
- [X] T010 [US1] Вызывать `saveNow()` перед сменой серии и не выставлять `isBuffering: true` при no-op переключении качества в `src/player/ui/Player.tsx` (BUG-39, BUG-15)
- [X] T011 [US1] В `handleSwitchEpisode` / `handleSwitchSeason` синхронно обновлять URL (`?s=...&e=...` через `replaceState`, реализуя `PlaybackSession.season` и `PlaybackSession.episode` из `data-model.md`) и убрать блокирующий выход при `!activeImdbId` в `src/App.tsx` (BUG-39)
- [X] T012 [P] [US1] Исправить z-index и `pointer-events` для `.vdp-logo-loader-overlay`, `.vdp-bottom-bar`, `.vdp-settings-popover` и `.vdp-buffering-pill` в `src/index.css`, чтобы нижние контролы работали во время буферизации, а плашка не перекрывала меню качества (BUG-39, BUG-15)
- [X] T013 [P] [US1] Ограничить таймаут извлечения WebVTT (`<= 60_000 ms`), добавить `req.on('close')` → `proc.kill('SIGKILL')` и отдавать HTTP `504`/`502` при ошибке (реализуя `PlaybackSession.SubtitleExtraction` из `data-model.md` и контракт `GET /api/torrent/subtitles`) в `server/torrentStreamer.js` (BUG-21)
- [X] T014 [P] [US1] Добавить фоновый sweep каждые `15s` для очистки заброшенных HLS-сессий, гарантированный `destroyHlsSession` при таймауте первого сегмента / `proc.on('error')` и `try/finally` для `slot.release()` (реализуя `PlaybackSession.HlsSession` из `data-model.md`) в `server/hlsManager.js` (BUG-22, BUG-05)

**Checkpoint**: User Story 1 полностью функциональна и независимо проверяема (MVP готов).

---

## Phase 4: User Story 2 - Предсказуемая навигация, карточки контента и обработка ошибок (Priority: P1)

**Goal**: Устранить race condition при быстром `Back`, добавить валидацию ID (`id=NaN`) и экран 404/ошибки, исправить `type=tv` на фильмах и синхронизировать `document.title` на всех SPA-маршрутах.

**Independent Test**: Быстро кликнуть 3 похожих фильма и нажать `Back` дважды; открыть `id=999999999`, `id=invalid_abc`, `/nonexistent-page-404`, `/u/qwerty`; открыть фильм из Hero и истории профиля; проверить `document.title` при переходах (см. `quickstart.md`, проверка US2).

### Implementation for User Story 2

- [X] T015 [P] [US2] Добавить `AbortSignal.timeout(8000)` на внешние запросы и явный флаг `notFound` при TMDB `404` в `resolveMediaMetadata` в `src/utils/catalogApi.ts` (BUG-29)
- [X] T016 [US2] Исправить `handlePopState` (инкремент `detailRequestIdRef` + `AbortController` + сброс устаревших `activeDetailMeta` и перезагрузка метаданных, реализуя `Route & DetailState.detailRequestId` из `data-model.md`), валидацию `idParam` (`/^\d+$/` и `> 0`, реализуя `Route & DetailState.detailTarget` и `Route & DetailState.detailStatus` из `data-model.md`), добавить режим `'not_found'` и редирект `/u/:slug → /user/:slug` (реализуя `Route & DetailState.screenMode` из `data-model.md`), убрать чтение устаревшего `isSeriesMedia` в `navigateTo` и добавить централизованное обновление `document.title` (реализуя `Route & DetailState.documentTitle` из `data-model.md`) в `src/App.tsx` (BUG-41, BUG-29, BUG-30, BUG-11, BUG-08, BUG-25)
- [X] T017 [P] [US2] Добавить отображение состояний `notFound` («Контент не найден») и `error` с кнопкой возврата в каталог в `src/components/DetailScreen.tsx` (BUG-29)
- [X] T018 [P] [US2] Передавать корректный `media_type` (`movie`/`tv`) из `entry.isSeries` при открытии тайтла из истории профиля и обновлять `document.title` (ссылка: `Route & DetailState.documentTitle` в `data-model.md`) при загрузке чужого/своего профиля в `src/components/ProfileScreen.tsx` (BUG-43, BUG-25)
- [X] T019 [P] [US2] Проверить `firebase.json` и `server/Caddyfile` на корректность заголовков/rewrites для прямых переходов SPA и зафиксировать заметку диагностики по `ERR_QUIC_PROTOCOL_ERROR` (BUG-06)

**Checkpoint**: User Story 2 полностью функциональна; навигация, 404 и заголовки вкладок детерминированы.

---

## Phase 5: User Story 3 - Полная загрузка каталогов, удобный поиск с фильтрами и модальные окна (Priority: P2)

**Goal**: Устранить пустые чёрные постеры внизу всех 5 каталогов и перекрытие кнопки `↑ Наверх`, исправить скролл, клиппинг и валидацию фильтров поиска, добавить закрытие по `Escape` для `Случайно` и убрать лишний 404 сезона 2 у аниме.

**Independent Test**: Прокрутить до низа все 5 каталогов; открыть поиск из прокрученной вниз главной; проверить фильтры на `862px` и `1440px` + `2025–2020`; закрыть «Случайно» по `Escape`; переключить 2-й сезон «Магической битвы» (см. `quickstart.md`, проверка US3).

### Implementation for User Story 3

- [X] T020 [P] [US3] Выделить отдельный rate-limiter (`>= 1200 req/60s`) для `/api/img` отдельно от тяжёлых API-эндпоинтов в `server/server.js` (BUG-42)
- [X] T021 [P] [US3] Добавить in-flight дедупликацию по `(p, w)`, семафор конкурентности (`<= 24`), отмену проигравшего зеркала и `req.on('close')` (реализуя `ImageProxyQueue` из `data-model.md` и контракт `GET /api/img`) в `server/imageProxy.js` (BUG-42, BUG-02)
- [X] T022 [P] [US3] Добавить проверку `img.complete && img.naturalWidth > 0`, автоматический ретрай перед фолбэком и видимую заглушку при окончательной ошибке загрузки в `src/utils/helpers.ts` (BUG-42, BUG-02)
- [X] T023 [P] [US3] Предотвращать лишний запрос `GET /tv/:id/season/:n` (404), когда Kitsu-сезон аниме маппится на 1-й сезон TMDB, в `fetchSeasonEpisodes` в `src/utils/catalogApi.ts` (BUG-19)
- [X] T024 [US3] Обновить `MovieCard` (проверка `complete`/фолбэк), сбрасывать `homeRef.current.scrollTop = 0` и использовать `focus({ preventScroll: true })` при открытии поиска, убрать ложное `"Поиск..."` до ввода, добавить валидацию `yearFrom > yearTo` без дублирования кнопок сброса и добавить `keydown` (`Escape`) для модала `isRandomSettingsOpen` в `src/components/HomeScreen.tsx` (BUG-42, BUG-01, BUG-36, BUG-45, BUG-34)
- [X] T025 [P] [US3] Исправить нижний отступ `.vdp-home-container` / позицию `.vdp-scroll-top-btn` (убрать перекрытие карточек), убрать обрезание `.vdp-search-filters-col` и добавить `order: -1` на `<= 960px` в `src/index.css` и `src/test-design.css` (BUG-42, BUG-01, BUG-36)

**Checkpoint**: User Story 3 готова — все 5 каталогов, поиск с фильтрами и все 8 модальных окон работают чисто.

---

## Phase 6: User Story 4 - Согласованный профиль, списки, оценки, история и «Смотреть вместе» (Priority: P2)

**Goal**: Добавить сброс оценки на Detail, разделить «Избранное» от статусов просмотра и выровнять счётчики, убрать `—` и вспышку «Добавить в друзья», сделать кликабельными друзей в настройках, добавить даты/прогресс в `/history` и исправить авто-скролл в «Смотреть вместе».

**Independent Test**: Поставить и снять оценку на Detail; добавить фильм в «Хочу посмотреть» и проверить «В избранное»; сверить счётчики списков, достижений и друзей; кликнуть друга в настройках; проверить `/history` и создание комнаты в `/together` (см. `quickstart.md`, проверка US4).

### Implementation for User Story 4

- [X] T026 [P] [US4] Разделить проверку `isFavorite` (категория «Избранное») от статусов просмотра (`Смотрю`/`Хочу посмотреть`/`Просмотрено`/`Брошено`) и унифицировать подсчёт уникальных элементов библиотеки (реализуя `UserLibrary & ProfileState.WatchStatus`, `IsFavorite` и `LibraryCount` из `data-model.md`) в `src/utils/storage.ts` (BUG-18, BUG-10)
- [X] T027 [P] [US4] Добавить явную кнопку сброса оценки (`×`) и удобный повторный клик для снятия рейтинга (реализуя `UserLibrary & ProfileState.UserRating` из `data-model.md`) в `src/components/DetailScreen.tsx` (BUG-17)
- [X] T028 [US4] Не скрывать счётчик достижений за `friendsLoaded`, сбрасывать `friendsLoaded` при смене `targetUserId`, показывать состояние загрузки вместо ложного «Добавить в друзья» (реализуя `UserLibrary & ProfileState.ProfileFriendsState` из `data-model.md`) и добавить кнопку «Назад в каталог» на экран «Профиль не найден» в `src/components/ProfileScreen.tsx` (BUG-10, BUG-26, BUG-07)
- [X] T029 [P] [US4] Сделать строки поиска друзей в настройках кликабельными ссылками на `/user/<slugOrUid>` и исправить отображаемый handle `demo-qwerty` → `qwerty` в `src/components/SettingsPanel.tsx` (BUG-07)
- [X] T030 [US4] Добавить `<h1>` на `/favorites` и `/history`, отображать даты и прогресс просмотра в `/history` (реализуя `UserLibrary & ProfileState.HistoryEntry` из `data-model.md`) и добавить компактные вкладки/сортировку на `/favorites` в `src/components/HomeScreen.tsx` (BUG-27, BUG-28, BUG-18)
- [X] T031 [P] [US4] Заменить `endRef.current?.scrollIntoView(...)` на `listRef.current.scrollTop = listRef.current.scrollHeight` в `src/together/TogetherChat.tsx`, чтобы вход в комнату не прокручивал страницу вниз к чату (BUG-31)
- [X] T032 [P] [US4] Добавить обрезку длинных названий (`-webkit-line-clamp: 2; overflow: hidden`) для `.vdp-profile-fav10-overlay` / `.vdp-pb-best-title` и `white-space: nowrap` для `.vdp-profile-strip-value` в `src/index.css` и `src/test-design.css` (BUG-12, BUG-09)

**Checkpoint**: User Story 4 готова — социальные и библиотечные сценарии полностью согласованы.

---

## Phase 7: User Story 5 - Адаптивность, альтернативные темы (`Jut.su`, `V1`) и визуальная полировка (Priority: P3)

**Goal**: Устранить горизонтальный сдвиг мобильного профиля (`390px`), коллизии в темах `Jut.su` и Beta `V1`, перекрытие кнопки «Назад» на `862px`, пустую отправку в `BugReportModal`, стартовый глитч баннера версии и мелочи футера.

**Independent Test**: Проверить `/user/qwerty` (`Друзья`) на `390x844`; проверить `Jut.su` (Home + Detail Account menu) и Beta `V1` (Home + Detail); проверить `862px` Detail, пустую форму «Обратная связь» и футер (см. `quickstart.md`, проверка US5).

### Implementation for User Story 5

- [X] T033 [P] [US5] Заменить `overflow-x: hidden` на `overflow-x: clip` для `.vdp-profile-page` и обеспечить скролл вкладок строго внутри `.vdp-profile-tabbar` (плюс отступ снизу для фильтров поиска на `390px` над `.vdp-td-mobile-tabbar`) в `src/index.css` и `src/test-design.css` (BUG-46, BUG-13, BUG-20)
- [X] T034 [P] [US5] Вычислять позицию `.vdp-account-popover` адаптивно (`left` или `right` с ограничением внутри `[12px, innerWidth - 12px]`) в `src/components/AccountMenuButton.tsx`, чтобы меню не обрезалось слева в `Jut.su` (BUG-40)
- [X] T035 [P] [US5] Исправить порядок колонок `Jut.su` на `<= 990px` в `src/jutsu-design.css`, добавить `Смотреть вместе` и `<h1>` в `Jut.su`-разметку в `src/components/HomeScreen.tsx`, заменить `href="#"` у `СЛУЧАЙНО` на `<button>` в `src/components/JutsuChrome.tsx` и заменить `'Potato Mode'` на `tr('Лёгкий режим', 'Lite Mode')` в `src/components/SettingsPanel.tsx` (BUG-37)
- [X] T036 [P] [US5] Исправить позиционирование `.vdp-detail-header` и чёткость `.vdp-rating-badge` в V1 и на `821–1260px`, добавить `white-space: nowrap` для V1 `.vdp-sidebar-item` в `src/index.css` и `src/test-design.css`, и добавить семантический `<h1>` на V1 Home в `src/components/HomeScreen.tsx` (BUG-14, BUG-16, BUG-03)
- [X] T037 [P] [US5] Добавить `disabled={bugSending || !bugMessage.trim()}` на кнопку отправки в `src/components/BugReportModal.tsx`, убрать лишний разделитель `·` в `src/components/SiteFooter.tsx` и поправить отступ иконки в `Open random` в `src/components/HomeScreen.tsx` (BUG-13, BUG-35, BUG-34)
- [X] T038 [P] [US5] Не отображать устаревший кэшированный баннер `VersionUpdateBanner` до подтверждения актуальной версии в `src/App.tsx` и не сбрасывать вкладку `beta` до готовности Firebase auth (`authReady`) в `src/components/SettingsPanel.tsx` (BUG-04)

**Checkpoint**: User Story 5 готова — мобильный профиль, темы `Jut.su` / `V1` и все визуальные мелочи отполированы.

---

## Phase 8: User Story 6 - Консистентная локализация данных и полировка панели администратора (Priority: P3)

**Goal**: Обеспечить консистентную локализацию названий в EN-режиме (Watch Together, списки профиля, «Friends are watching») и закрыть дефекты доступности, стилей и фолбэков аватаров в Админ-панели.

**Independent Test**: Переключить сайт на `English` и проверить названия в Watch Together и профиле; открыть `/admin` и проверить роли вкладок, тёмную `<textarea>` в «Версии», число в `MediaProbe`, статус TorBox и аватар `smallter` (см. `quickstart.md`, проверка US6).

### Implementation for User Story 6

- [X] T039 [P] [US6] Применить `resolveLocalizedItemTitle` / `localizeBuiltInCategoryName` в `src/together/TogetherLobby.tsx`, `src/together/TogetherRoomView.tsx`, `src/components/ProfileBlocksGrid.tsx` и добавить `localizedTitlesVersion` в `useMemo` в `src/components/ProfileScreen.tsx` (BUG-33)
- [X] T040 [P] [US6] Добавить `role="tab"` и `aria-selected` вкладкам, разделить состояние ошибки сети и `configured === false` для TorBox, и добавить `onError` фолбэк-инициалы на аватары пользователей в `src/components/AdminPanel.tsx` (BUG-24, BUG-22, BUG-33)
- [X] T041 [P] [US6] Добавить `.vdp-admin-textarea` в тёмные стили форм в `src/index.css` (BUG-32)
- [X] T042 [P] [US6] Согласовать SVG-аватары `demoProfile.ts` с правилом `SAFE_PRESET_SVG_RE` (разрешить безопасные градиенты или перевести пресет `smallter` на поддерживаемый формат) в `src/utils/urlSafety.ts` и `src/utils/demoProfile.ts` (BUG-33)

**Checkpoint**: Все 6 пользовательских историй (все 46 багов QA-аудита) реализованы.

---

## Phase 9: Polish & Cross-Cutting Verification (Финальная проверка)

**Purpose**: Добавить автотесты на ключевые исправления, выполнить обязательный набор проверок по Конституции VDP и проверить сквозные сценарии из `quickstart.md`.

- [X] T043 [P] Добавить серверные тесты для `BoundedCache.size`, очистки заброшенных HLS-сессий и очереди `imageProxy` в `server/test-sync.mjs`
- [X] T044 [P] Добавить фронтенд-тесты Vitest для валидации detail ID (`id=NaN`), стабильности `useI18n().tr`, `isFavorite` vs статусов просмотра и `AccountMenuButton` позиционирования в `src/` (рядом с существующими `*.test.ts`)
- [X] T045 Выполнить полный обязательный прогон по Конституции VDP (`npm run lint`, `npm test`, `npm run test:server`) и убедиться в 0 ошибок
- [X] T046 Прогнать сквозные проверки из `specs/003-qa-audit-bugfixes/quickstart.md` в браузере (локально на `npm run dev` или после деплоя) и убедиться в устранении всех Critical/High проблем

---

## Dependencies & Execution Order

### Phase Dependencies
- **Phase 1 (Setup)** → **Phase 2 (Foundational: T002–T003)** — блокирует старт пользовательских историй.
- **Phase 3 (US1, P1)** и **Phase 4 (US2, P1)** — могут выполняться параллельно после Phase 2 (пересечение только по `src/App.tsx`: T011 и T016 выполнять последовательно).
- **Phase 5 (US3, P2)**, **Phase 6 (US4, P2)**, **Phase 7 (US5, P3)**, **Phase 8 (US6, P3)** — независимы друг от друга (кроме правок общих файлов `HomeScreen.tsx`, `ProfileScreen.tsx`, `SettingsPanel.tsx`, `index.css`, где задачи идут последовательно).
- **Phase 9 (Polish)** — выполняется после завершения целевых пользовательских историй.

### Parallel Opportunities
- **US1**: `T004`, `T005`, `T007`, `T008`, `T009`, `T012`, `T013`, `T014` затрагивают разные файлы и могут выполняться параллельно.
- **US2**: `T015`, `T017`, `T018`, `T019` могут выполняться параллельно.
- **US3**: `T020`, `T021`, `T022`, `T023`, `T025` могут выполняться параллельно.
- **US4**: `T026`, `T027`, `T029`, `T031`, `T032` могут выполняться параллельно.
- **US5 & US6**: почти все задачи (`T033`–`T042`) изолированы по файлам и хорошо параллелятся.

### Parallel Example: User Story 1 (MVP)
```text
# Параллельная волна 1 (разные файлы фронтенда и бэкенда):
T004 [US1] src/player/ui/overlays/EpisodesDrawer.tsx
T005 [US1] src/player/session/useStreamSession.ts
T007 [US1] src/player/ui/hooks/usePlaybackEngine.ts
T008 [US1] src/player/ui/hooks/useHotkeys.ts
T009 [US1] src/player/ui/hooks/useProgressSaver.ts
T012 [US1] src/index.css
T013 [US1] server/torrentStreamer.js
T014 [US1] server/hlsManager.js

# Последовательная интеграция волны 2:
T006 [US1] src/player/ui/VideoSurface.tsx (после T005)
T010 [US1] src/player/ui/Player.tsx (после T005, T009)
T011 [US1] src/App.tsx (после T010)
```

---

## Implementation Strategy

### MVP First (US1 + US2 — приоритет P1)
1. Выполнить **Phase 1 + Phase 2** (`T001`–`T003`).
2. Выполнить **Phase 3 (US1)** (`T004`–`T014`) и **Phase 4 (US2)** (`T015`–`T019`) — это закрывает **все 2 Critical и 4 High проблемы** (зависания плеера, race condition на Back, бесконечный спиннер 404/`NaN`, утечку FFmpeg, субтитры).
3. Прогнать `npm run lint`, `npm test`, `npm run test:server` и валидировать US1+US2.

### Incremental Delivery
- Инкремент 2: **US3 + US4** (`T020`–`T032`) — полные каталоги без пустых постеров, фильтры поиска, модалка `Случайно`, профиль, списки, оценки и Watch Together.
- Инкремент 3: **US5 + US6 + Phase 9** (`T033`–`T046`) — мобильный профиль, темы `Jut.su`/`V1`, EN i18n, Админ-панель и финальные тесты.
