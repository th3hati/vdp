# Исследование первопричин и архитектурных решений (Phase 0)

**Фича**: `003-qa-audit-bugfixes` | **Дата**: 2026-11-29 | **Спецификация**: [spec.md](./spec.md)

Настоящий документ фиксирует подтверждённые первопричины всех 46 проблем из 17-раундового QA-аудита и принятые технические решения для каждого домена с учётом Конституции VDP (Node.js 22 без runtime-зависимостей, 1 OCPU / 952 МБ RAM VPS, модульный плеер на строгом TypeScript).

---

## 1. Плеер: зависания, переключение серий, горячие клавиши и оверлеи (`BUG-38`, `BUG-05`, `BUG-39`, `BUG-23`, `BUG-15`)

### 1.1 Бесконечный цикл рендеров в `EpisodesDrawer` (`BUG-38`)
- **Первопричина**: `useI18n()` (`src/utils/i18n.ts:114-127`) возвращает новую стрелочную функцию `tr` при каждом рендере. `EpisodesDrawer.tsx:37, 97` включает `tr` в массив зависимостей `useEffect`. При `isOpen === true` срабатывает `setLoading(true)` → ререндер → новая ссылка `tr` → повторный запуск эффекта → мгновенное разрешение из `seasonEpisodesCache` в микрозадаче → `setEpisodes` / `setLoading(false)` → ререндер → бесконечный цикл микрозадач, вешающий вкладку.
- **Decision**: Мемоизировать `tr` через `useCallback` по `lang` внутри `useI18n()` (`src/utils/i18n.ts`) И дополнительно убрать `tr` из зависимостей эффекта загрузки данных в `EpisodesDrawer.tsx` (зависеть от `lang` или примитивных ключей).
- **Rationale**: Стабилизация `useI18n()` защищает не только `EpisodesDrawer`, но и все остальные компоненты приложения от аналогичных скрытых циклов.
- **Alternatives considered**: Удалить `tr` только из `EpisodesDrawer.tsx` — отвергнуто как неполное решение, оставляющее ловушку в `useI18n()`.

### 1.2 Зависание буферизации на 48% (`BUG-05`) и `Следующая серия` (`BUG-39`)
- **Первопричина**:
  1. В `VideoSurface.tsx:73-168` при фатальном таймауте/ошибке `hls.js` вызывается `hls.destroy()` и диспатчится синтетический `error`; `useStreamSession.ts:1092-1113` перезапускает поток с тем же `src`, из-за чего `useEffect(..., [src, videoRef])` не пересоздаёт `Hls` и плеер навсегда остаётся на `48%` (`connecting`).
  2. `.vdp-logo-loader-overlay` (`src/index.css:2456-2468`, `z-index: 60; pointer-events: auto`) перехватывает клики по `.vdp-bottom-bar` (`z-index: 10`), делая «Следующая серия» некликабельной во время буферизации.
  3. `handleSwitchEpisode` / `handleSwitchSeason` (`src/App.tsx:1578-1600`) не вызывают `saveNow()` перед сменой серии, молча выходят при `!activeImdbId` и не обновляют URL через `history.replaceState` (`?s=...&e=...`).
- **Decision**:
  1. Добавить `streamGeneration` / `retryNonce` в зависимости инициализации `Hls` в `VideoSurface.tsx`, чтобы повторная попытка с тем же `src` всегда пересоздавала инстанс `Hls`.
  2. Разрешить клики по нижней панели управления во время буферизации (поднять `z-index` контролов выше `LogoLoader` или ограничить `pointer-events` оверлея загрузчика центральной областью) и убрать ранний выход `if (!activeImdbId) return` при переключении серии (поддержать переключение по `tmdbId` или отложенное применение).
  3. В `handleSwitchEpisode` / `handleSwitchSeason` сохранять текущий прогресс перед сменой серии, обновлять URL через `navigateTo('player', ..., true)` (`replaceState`) и сбрасывать/перепривязывать `useProgressSaver` при смене `episodeKey`.
- **Rationale**: Полностью устраняет зависание на `48%` и синхронизирует URL, UI и прогресс просмотра.
- **Alternatives considered**: Перемонтировать весь `<Player>` через `key` при смене серии — отвергнуто, т.к. это рвёт полноэкранный режим и создаёт мерцание.

### 1.3 Индикатор «Буферизация...» поверх меню качества (`BUG-15`) и клавиша `M` (`BUG-23`)
- **Первопричина**:
  - `.vdp-bottom-bar` (`z-index: 10`) создаёт stacking context, запирая `.vdp-settings-popover` (`z-index: 30`) ниже соседнего `.vdp-buffering-pill` (`z-index: 35`). Кроме того, `Player.tsx:625, 629` ставит `isBuffering: true` до проверки early-return в `switchQuality` / `switchTranscodeQuality`, а `onTimeUpdate` никогда не сбрасывает `isBuffering`.
  - В `usePlaybackEngine.ts:326` при вызове `toggleMute()` до монтирования `<video>` возвращается `!isMuted`, но `setIsMuted(!isMuted)` не вызывается; в `useHotkeys.ts:21-25` нет защиты от `e.repeat`, модификаторов и `SELECT`/`isContentEditable`.
- **Decision**: Поднять `z-index` контейнера поповеров/нижней панели выше `.vdp-buffering-pill` (или снизить `z-index` пилюли ниже поповеров), сбрасывать `isBuffering: false` при продвижении `currentTime` в `onTimeUpdate` и не выставлять `isBuffering: true` при no-op переключении качества. В `toggleMute()` всегда обновлять React-состояние `isMuted`, а в `useHotkeys.ts` добавить проверки `e.repeat`, `ctrlKey || metaKey || altKey`, `SELECT` и `isContentEditable`.
- **Rationale**: Минимальные точечные правки в модульном плеере без изменения архитектуры.
- **Alternatives considered**: Портал для поповера качества — избыточно при простом исправлении stacking context.

---

## 2. Бэкенд: субтитры, очистка FFmpeg, прокси картинок и админ-метрики (`BUG-21`, `BUG-22`, `BUG-42`, `BUG-44`)

### 2.1 Зависание `/api/torrent/subtitles` (`BUG-21`)
- **Первопричина**: `extractFullWebVtt` (`server/torrentStreamer.js:340-393`) скачивает весь удалённый видеофайл с 10-минутным таймаутом до отправки первого байта, без `req.on('close')` для убийства `ffmpeg`.
- **Decision**: Добавить жёсткий разумный таймаут (например, 45–60с на извлечение или инкрементальный streaming WebVTT чанков с `res.flushHeaders()`), обязательно привязать `req.on('close')` к `proc.kill('SIGKILL')` при обрыве клиента, а на фронтенде (`VideoSurface.tsx`) добавить клиентский таймаут `AbortController` + отображение неблокирующего уведомления при ошибке загрузки субтитров.
- **Rationale**: Соответствует принципу II Конституции (защита 1-ядерного VPS от 10-минутных висящих процессов `ffmpeg`) и устраняет вечное `status: 0`.
- **Alternatives considered**: Перейти на стороннюю библиотеку парсинга MKV — запрещено принципом I Конституции (ноль npm-зависимостей в `server/`).

### 2.2 Очистка FFmpeg HLS-сессий (`BUG-22`) и статистика админ-панели (`BUG-44`)
- **Первопричина**:
  - `HLS_IDLE_TTL_MS = 10 * 60_000` (`server/hlsManager.js:15`), `HLS_ABANDONED_MS = 30_000` проверяется только при исчерпании слотов; при таймауте `waitForFirstSegment` (`507-515`) не вызывается `destroyHlsSession(sessionId)`; при ошибке `torboxRequestDownloadUrl` (`332-340`) не освобождается `slot.release()`; `proc.on('error')` не чистит `hlsSessions`.
  - `createBoundedCache` (`server/torboxClient.js:82-97`) не имеет геттера `size`, поэтому `probeCache.size` = `undefined` (`BUG-44`).
  - `AdminPanel.tsx:781-782` показывает `"TORBOX_API_KEY не настроен на сервере."` при любой ошибке сети/отсутствии ответа `/api/admin/torbox`, а `torboxClient.js:56-71` навсегда кэширует пустую строку `''`.
- **Decision**:
  1. В `server/hlsManager.js` добавить периодический sweep (например, каждые 15с) для очистки заброшенных сессий (`HLS_ABANDONED_MS` ~45–60с без запросов сегментов), гарантированно вызывать `destroyHlsSession` в `catch` таймаута и `proc.on('error')`, обернуть `slot.release()` в `try/finally` до передачи владения сессии, и добавить `POST/DELETE` beacon или `sendBeacon` при выходе из плеера (опционально) + снижение idle TTL для завершённых/неактивных сессий.
  2. Добавить `get size() { return map.size; }` в `createBoundedCache` (`server/torboxClient.js`), не кэшировать пустой ключ `''` навсегда, и в `AdminPanel.tsx` разделять состояние «ошибка загрузки / загрузка» и «ключ не настроен» (`torboxData && torboxData.configured === false`).
- **Rationale**: Сберегает CPU/RAM на `E2.1.Micro` без сторонних зависимостей и делает мониторинг честным.
- **Alternatives considered**: Убивать FFmpeg сразу на `req.on('close')` каждого запроса плейлиста — отвергнуто, т.к. HLS запрашивает плейлист и сегменты короткими отдельными HTTP-запросами.

### 2.3 Прокси картинок `/api/img` и пустые постеры внизу 5 каталогов (`BUG-42`, `BUG-02`)
- **Первопричина**:
  - На бэкенде (`server/imageProxy.js:128-263`, `server/server.js:18-21`): общий rate limiter (`360 req/60s`) делит квоту между `/api/img` и всеми API; `fetchFastestImage` не имеет лимита конкурентности, дедупликации in-flight запросов, отмены проигравшего зеркала и `req.on('close')` при отмене браузером.
  - На фронтенде (`src/components/HomeScreen.tsx:3519-3533`, `src/utils/helpers.ts:22-38`): `.vdp-card-poster` имеет `opacity: 0` до `.is-loaded`; если картинка уже `img.complete && img.naturalWidth > 0` при монтировании или если фолбэк тоже упал, `.is-loaded` никогда не ставится — карточка навсегда остаётся чёрным квадратом. Плюс `.vdp-scroll-top-btn` (`fixed; right: 28px; bottom: 28px`) перекрывает правую нижнюю карточку.
- **Decision**:
  1. В `server/imageProxy.js`: добавить дедупликацию in-flight запросов по ключу `(p, w)`, семафор конкурентности (например, 16–24 одновременных апстрим-запросов), отмену проигравшего зеркала после победы первого в `Promise.any`, и отдельный более щедрый rate-limit для `/api/img` (например, `1200 req/60s`) отдельно от тяжёлых API.
  2. В `HomeScreen.tsx` (`MovieCard`) и `helpers.ts`: проверять `img.complete && img.naturalWidth > 0` при монтировании (сразу ставить `.is-loaded`), добавить 1 автоматический ретрай с короткой паузой перед фолбэком, а при окончательной ошибке показывать явную визуальную заглушку с названием (не вечное `opacity: 0`).
  3. Увеличить нижний отступ `.vdp-home-container` (например, `padding-bottom: 96px`) и/или скорректировать позицию `.vdp-scroll-top-btn`, чтобы она не перекрывала названия карточек в нижней строке.
- **Rationale**: Решает и серверное «захлёбывание» при скролле, и клиентское зависание `opacity: 0`.
- **Alternatives considered**: Перевести все каталоги на виртуализацию списка (`react-window`) — отвергнуто как избыточный рефакторинг; правильная очередь на прокси + честный lifecycle `<img>` решают проблему напрямую.

---

## 3. Маршрутизация, Detail-страница, `document.title` и `type=tv` (`BUG-41`, `BUG-29`, `BUG-30`, `BUG-11`, `BUG-43`, `BUG-08`, `BUG-25`, `BUG-06`, `BUG-19`)

- **Первопричины**:
  - `BUG-41`: `handlePopState` (`src/App.tsx:822-835`) восстанавливает `activeCatalogItem`, но не инкрементирует `detailRequestIdRef`, не сбрасывает `activeDetailMeta` и не перезагружает метаданные.
  - `BUG-29`: `parseInt(idParam, 10)` не валидируется → `id=NaN`; в `resolveMediaMetadata` (`catalogApi.ts:765-785`) нет таймаутов и нет флага `notFound` при TMDB `404`.
  - `BUG-30`: `parseRouteFromLocation` (`App.tsx:185-323`) сваливает все неизвестные пути в `home` без 404-экрана или редиректа.
  - `BUG-11` / `BUG-43`: `navigateTo` (`App.tsx:686-691`) читает устаревший `isSeriesMedia` из React-замыкания после `setIsSeriesMedia(false)` в том же тике.
  - `BUG-08` / `BUG-25`: В `src/` вообще нет управления `document.title`.
  - `BUG-19`: `fetchSeasonEpisodes` (`catalogApi.ts:1118`) вызывает `fetchTmdbSeasonRaw(tmdbId, 2)` даже для аниме, у которого в TMDB только 1 сезон (разделённый через Kitsu).
- **Decision**:
  1. В `handlePopState`: всегда запускать полноценную загрузку метаданных (через общий helper с `detailRequestIdRef` и `AbortController`) и сбрасывать устаревший `activeDetailMeta` при смене `(id, type)`.
  2. В `App.tsx` и `catalogApi.ts`: строго валидировать `idParam` (`/^\d+$/` и `numId > 0`); добавить `AbortSignal.timeout(8000)` на внешние запросы `cub.red` / TMDB; при `404` или невалидном ID переводить `DetailScreen` в явное состояние `notFound` с кнопкой «Назад в каталог».
  3. Добавить `ScreenMode = ... | 'not_found'` и чистый компонент 404-экрана с кнопкой «На главную» (а `/u/:slug` можно либо редиректить на `/user/:slug`, либо отдавать 404 — выбираем явный редирект `/u/:slug → /user/:slug` и 404 для всех прочих неизвестных путей).
  4. В `navigateTo`: вычислять `isTv` строго из переданного `targetItem` / явного параметра `isSeries` (никогда не читать устаревшее замыкание `isSeriesMedia`), а в `ProfileScreen.tsx` передавать корректный `media_type` из `entry.isSeries`.
  5. Добавить централизованный `useEffect` в `App.tsx` (и точечное обновление в `ProfileScreen.tsx`), синхронизирующий `document.title` с текущим экраном, названием фильма/сериала или именем открытого профиля.
  6. В `fetchSeasonEpisodes`: если `seasons` из TMDB уже показывают, что запрошенного номера сезона нет (или Kitsu-сезон маппится на TMDB Season 1), сразу запрашивать сезон 1 без лишнего `404`-запроса.
  7. Для `BUG-06` (`ERR_QUIC_PROTOCOL_ERROR`): проверить заголовки в `firebase.json` / `server/Caddyfile` и документировать диагностику (HTTP/3 QUIC на стороне Firebase Hosting/Caddy).
- **Rationale**: Делает SPA-навигацию детерминированной и предсказуемой во всех сценариях.
- **Alternatives considered**: Внедрить `react-router-dom` — отвергнуто, чтобы не менять всю архитектуру маршрутизации и не добавлять лишние зависимости.

---

## 4. Поиск с фильтрами и модальные окна (`BUG-01`, `BUG-36`, `BUG-45`, `BUG-34`, `BUG-20`, `BUG-13`)

- **Первопричины**:
  - `HomeScreen.tsx` не сбрасывает `homeRef.current.scrollTop = 0` при открытии поиска; `.vdp-search-filters-col` имеет `max-height: calc(100dvh - 116px)` и стоит после результатов в DOM без `order: -1` в диапазоне `821–960px`; `setFilterDiscoverLoading(true)` срабатывает до ввода; нет валидации `yearFrom > yearTo`; две кнопки сброса одновременно.
  - `isRandomSettingsOpen` (`HomeScreen.tsx:2990`) не имеет `keydown` обработчика `Escape`.
  - `BugReportModal.tsx:405` не дизейблит кнопку «Отправить» при `!bugMessage.trim()`.
- **Decision**:
  1. При открытии поиска/фильтров сбрасывать `homeRef.current.scrollTop = 0` и использовать `focus({ preventScroll: true })`.
  2. На `<= 960px` ставить `.vdp-search-filters-col { order: -1; position: static; max-height: none; }` (с нижним отступом `padding-bottom: 84px` на мобильных `<= 820px` для `.vdp-td-mobile-tabbar`), а на широких экранах обеспечить корректный внутренний скролл с нижним `padding-bottom` без обрезания «Год выхода» и «Язык оригинала».
  3. Не показывать «Поиск...» до фактического запроса/активного фильтра; при `yearFrom > yearTo` показывать встроенную подсказку и не запускать заведомо пустой запрос; скрывать дублирующую кнопку сброса в пустом состоянии (или оставить одну).
  4. Добавить `Escape`-обработчик для `isRandomSettingsOpen` и `disabled={bugSending || !bugMessage.trim()}` в `BugReportModal.tsx`.
- **Rationale**: Прямые, изолированные UX-исправления без изменения API поиска.
- **Alternatives considered**: Сворачивать фильтры в отдельное модальное окно — отвергнуто, т.к. на десктопе боковая колонка удобнее.

---

## 5. Профиль, списки, оценки, история и «Смотреть вместе» (`BUG-17`, `BUG-10`, `BUG-07`, `BUG-26`, `BUG-31`, `BUG-18`, `BUG-27`, `BUG-28`, `BUG-12`, `BUG-09`, `BUG-46`)

- **Первопричины**:
  - `BUG-17`: `DetailScreen.tsx:489-543` не имеет кнопки сброса оценки (только узкая 9px зона повторного клика по той же половинке звезды).
  - `BUG-18` & `BUG-10`: `syncFavoritesFromCategories` смешивает все списки в `STORAGE_KEY_FAVORITES` (поэтому «Хочу посмотреть» включает «В избранном»), а сайдбар показывает дедуплицированное `207`, тогда как `/favorites` суммирует категории (`210`); в `ProfileScreen.tsx:1761-1774` счётчики достижений и друзей скрыты за `!friendsLoaded` (`—`), а `friendsLoaded` не сбрасывается при смене `targetUserId`.
  - `BUG-07` & `BUG-26`: `SettingsPanel.tsx:1347` рендерит строки друзей статичным `div`; `ProfileScreen.tsx:1484` не имеет кнопки «Назад» на экране «Профиль не найден»; `isFriend` вычисляется до `friendsLoaded === true`, вызывая вспышку «Добавить в друзья».
  - `BUG-31`: `TogetherChat.tsx:30-47` вызывает `endRef.current?.scrollIntoView(...)`, прокручивая всю страницу вниз к чату.
  - `BUG-27` & `BUG-28`: `/favorites` и `/history` не имеют `<h1>`, а `/history` отбрасывает `updatedAt` и прогресс из `WatchProgressEntry`.
  - `BUG-46`, `BUG-12`, `BUG-09`: `.vdp-profile-page` использует `overflow-x: hidden` вместо `overflow-x: clip`, из-за чего клик по обрезанной вкладке «Друзья» сдвигает `scrollLeft` всей страницы; `.vdp-profile-strip-value` не имеет `white-space: nowrap`; `.vdp-profile-fav10-overlay` и `.vdp-pb-best-title` не имеют `line-clamp`.
- **Decision**:
  1. В `DetailScreen.tsx`: добавить явную кнопку сброса оценки (`×`) рядом с выставленной оценкой и позволить клику по всей звезде активного рейтинга снимать оценку.
  2. Разделить проверку «В избранном» (принадлежность к категории «Избранное» / выделенному списку избранного) от статусов просмотра (`Смотрю`/`Хочу посмотреть`/`Просмотрено`/`Брошено`) и унифицировать подсчёт уникальных/категорийных элементов между сайдбаром, профилем и `/favorites`.
  3. В `ProfileScreen.tsx`: не скрывать локально уже вычисленное число достижений за `friendsLoaded`; показывать нейтральный скелетон/загрузку кнопки дружбы до `friendsLoaded === true` (сбрасывать `friendsLoaded` при смене `targetUserId`); добавить кнопку «Назад в каталог» на экран «Профиль не найден»; заменить `overflow-x: hidden` на `overflow-x: clip` на `.vdp-profile-page` и гарантировать прокрутку только внутри `.vdp-profile-tabbar`; добавить `white-space: nowrap` на `.vdp-profile-strip-value` и `-webkit-line-clamp: 2` на названия карточек профиля.
  4. В `SettingsPanel.tsx`: сделать строки поиска друзей кликабельными кнопками/ссылками на `/user/<slugOrUid>` (и поправить отображение handle для `demo-qwerty` → `qwerty`).
  5. В `TogetherChat.tsx`: заменить `endRef.current?.scrollIntoView(...)` на `listRef.current.scrollTop = listRef.current.scrollHeight` (скролл строго внутри контейнера чата).
  6. На `/favorites` и `/history` (`HomeScreen.tsx`): добавить семантический `<h1>`, на `/history` отображать дату просмотра, прогресс-бар и `S:E`/таймкод из `WatchProgressEntry`, а на `/favorites` добавить компактную панель вкладок/сортировки.
- **Rationale**: Устраняет все 11 проблем профиля и социальных экранов с минимальным риском регрессий.
- **Alternatives considered**: Хранить отдельную коллекцию Firestore для «Избранного» — отвергнуто, чтобы не ломать существующие данные пользователей в Firestore (достаточно разделить логику поверх существующих `favoriteCategories`).

---

## 6. Темы оформления (`Jut.su`, `V1`), стартовые глитчи, i18n и Админ-панель (`BUG-14`, `BUG-16`, `BUG-37`, `BUG-40`, `BUG-03`, `BUG-04`, `BUG-35`, `BUG-33`, `BUG-24`, `BUG-32`)

- **Decision**:
  1. **V1 (`BUG-14`, `BUG-16`)**: Сместить `.vdp-detail-header` ниже `TopHeader` (без перекрытия логотипа VDP), убрать размытие текста рейтинга, добавить скрытый/видимый `<h1>` на главной V1 и `white-space: nowrap` на `.vdp-sidebar-item`.
  2. **`Jut.su` (`BUG-37`, `BUG-40`)**: В `AccountMenuButton.tsx` вычислять позицию поповера адаптивно (`left` или `right` в зависимости от того, у какого края экрана находится кнопка, с `Math.max(12, ...)`), чтобы в `Jut.su` меню не уходило за левый край; на `<= 990px` в `jutsu-design.css` выводить `.vdp-home-main` выше сайдбара (`order: -1`) или делать сайдбар компактным; добавить `Смотреть вместе` в навигацию `Jut.su`, убрать `href="#"` у кнопки `СЛУЧАЙНО` (использовать `<button>`), перевести `Potato Mode` в `SettingsPanel.tsx:911` через `tr('Лёгкий режим', 'Lite Mode')` для всех тем.
  3. **Полировка (`BUG-03`, `BUG-04`, `BUG-35`)**: На `821–1260px` скорректировать `top` у `.vdp-detail-header` ниже `TopHeader`; не рендерить `<VersionUpdateBanner>` из устаревшего/пустого кэша до подтверждения актуальной версии и не сбрасывать вкладку `beta` до завершения `authReady`; в `SiteFooter.tsx` убрать лишний разделитель `·` при пустом блоке и поправить отступ иконки в `Open random`.
  4. **EN i18n (`BUG-33`)**: Использовать `resolveLocalizedItemTitle` и `localizeBuiltInCategoryName` в `TogetherLobby.tsx`, `TogetherRoomView.tsx`, `ProfileBlocksGrid.tsx` и `ProfileScreen.tsx` (включая `localizedTitlesVersion` в `useMemo`).
  5. **Админ-панель (`BUG-24`, `BUG-32`, `BUG-33` avatar)**: Добавить `role="tab"` и `aria-selected` в `AdminPanel.tsx:487-536`; добавить `.vdp-admin-textarea` в тёмные стили `src/index.css:8831`; разрешить безопасные градиентные пресет-SVG в `urlSafety.ts` (или перевести `demoProfile.ts` на формат, проходящий `SAFE_PRESET_SVG_RE`) + добавить `onError` фолбэк-инициалы на аватары в `AdminPanel.tsx`.
- **Rationale**: Полностью закрывает все оставшиеся визуальные, доступностные и i18n-дефекты.
- **Alternatives considered**: Удалить темы `Jut.su` или `V1` — отвергнуто, т.к. это существующие пользовательские функции сайта.
