# План реализации: Исправление ошибок по итогам комплексного QA-аудита VDP

**Branch**: `003-qa-audit-bugfixes` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Спецификация фичи из [specs/003-qa-audit-bugfixes/spec.md](./spec.md) (46 проблем по итогам 17-раундового QA-аудита `https://vdp.thehati.com`).

## Summary

Устранить все 46 выявленных дефектов (2 Critical, 4 High, 5 Medium–High, 10 Medium, 7 Low–Medium, 18 Low), сгруппированных в 6 независимых инкрементов (US1–US6):
1. **Плеер и стриминг (P1)**: стабилизировать `useI18n()` и `EpisodesDrawer` (убрать бесконечный цикл), починить пересоздание `Hls` при повторе, обновить URL/прогресс в `Следующая серия`, ограничить таймаут и добавить отмену `ffmpeg` в `/api/torrent/subtitles`, добавить периодический sweep заброшенных HLS-сессий в `server/hlsManager.js`, починить `M` mute и z-index `Буферизация...`.
2. **Маршрутизация и Detail-страница (P1)**: исправить race condition в `handlePopState`, валидировать ID и добавить `notFound`/таймаут для `404`/`id=NaN`, добавить экран 404 и редирект `/u/:slug`, убрать устаревшее замыкание `isSeriesMedia` в `navigateTo`, внедрить синхронизацию `document.title`.
3. **Каталоги, прокси постеров, поиск и модалки (P2)**: добавить дедупликацию/семафор/отдельный rate-limit в `server/imageProxy.js` и честный lifecycle/фолбэк `<img>` в `MovieCard`, убрать перекрытие `↑ Наверх`, исправить скролл/клиппинг/валидацию диапазона лет в поиске по фильтрам и добавить `Escape` в `Случайно`.
4. **Профиль, списки, оценки, история и Watch Together (P2)**: добавить сброс оценки на Detail, разделить «Избранное» от статусов просмотра и выровнять счётчики, убрать `—` до загрузки вкладок и вспышку `Добавить в друзья`, сделать кликабельными строки друзей в настройках, добавить даты/прогресс в `/history` и заменить `scrollIntoView` в `TogetherChat.tsx` на скролл контейнера.
5. **Адаптивность, темы `Jut.su`/`V1` и полировка (P3)**: заменить `overflow-x: hidden` на `overflow-x: clip` в профиле, адаптивно позиционировать `AccountMenuButton`, починить коллизии `V1`/`Jut.su`/`862px`, валидацию `BugReportModal`, стартовый баннер и футер.
6. **EN i18n и Админ-панель (P3)**: локализовать сохранённые названия в Watch Together и профиле, добавить `size` в `createBoundedCache`, `role="tab"`, тёмную `.vdp-admin-textarea` и фолбэк аватаров.

## Technical Context

**Language/Version**: TypeScript ~5.8 (фронтенд `src/`), JavaScript ES Modules на Node.js 22 (бэкенд `server/`)

**Primary Dependencies**: React 19, Vite 6, `hls.js` 1.7, `@tabler/icons-react`, Firebase SDK 13 (фронтенд); ноль сторонних npm-зависимостей в runtime бэкенда (`node:*` + `ffmpeg`/`ffprobe` в Docker)

**Storage**: Firebase Firestore + `localStorage` (пользовательские списки, оценки, история, настройки); файловый кэш `/app/.cache/images` и `/tmp/vdp-hls` на VPS

**Testing**: `npm run lint` (`tsc --noEmit`), `npm test` (Vitest), `npm run test:server` (`node server/test-sync.mjs`) + браузерная регрессионная проверка

**Target Platform**: Web SPA (десктоп `1440px`/`862px`, планшет `768px`, мобильный `390px`) на Firebase Hosting + Linux Docker/Caddy на Oracle Cloud VPS (`VM.Standard.E2.1.Micro`, 1 OCPU, 952 МБ RAM)

**Project Type**: Web application (frontend SPA `src/` + backend streaming/proxy service `server/`)

**Performance Goals**: Открытие `Эпизоды` / `Следующая серия` < 2s без фризов; загрузка >= 98% постеров до низа каталогов без зависших `status: 0`; очистка заброшенных HLS-сессий на VPS в пределах <= 60s; таймаут субтитров <= 60s

**Constraints**: Строго без новых runtime-зависимостей в `server/`; `FFMPEG_THREADS=1`; сохранение обратной совместимости данных Firestore/`localStorage`; паритет `npm run dev` (Vite-плагин `vdp-api`) с production

**Scale/Scope**: 46 точечных исправлений в ~25 существующих файлах (`src/` и `server/`), без архитектурного переписывания

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Принцип Конституции VDP | Статус (До Phase 0) | Статус (После Phase 1) | Комментарий |
| :--- | :---: | :---: | :--- |
| **I. Бэкенд на Node.js без сторонних зависимостей** | PASS | PASS | Все правки в `server/` (`hlsManager.js`, `torrentStreamer.js`, `imageProxy.js`, `torboxClient.js`, `server.js`) используют только встроенные модули `node:*` и `ffmpeg`. Новых npm-зависимостей нет. |
| **II. Приоритет ресурсосберегающего стриминга** | PASS | PASS | Ускоряем освобождение `ffmpeg` при заброшенных HLS-сессиях и при обрыве `/api/torrent/subtitles`, не нарушая приоритет `direct`/`remux` и логику отката `mediaErrorCode === 3`. |
| **III. Модульный плеер и строгая типизация** | PASS | PASS | Правки плеера локализованы в `src/player/{core,session,ui}`, `EpisodesDrawer`, `VideoSurface`, `usePlaybackEngine`, `useHotkeys`, `useProgressSaver` со строгим TypeScript (`tsc --noEmit`). |
| **IV. Дисциплина проверок и тестирования** | PASS | PASS | Запланированы юнит-тесты Vitest и `server/test-sync.mjs` на критические исправления + обязательный прогон `npm run lint`, `npm test`, `npm run test:server`. |
| **V. Безопасность и гигиена секретов** | PASS | PASS | Секреты не затрагиваются и не попадают в клиентский бандл; правки `torboxClient.js` и `AdminPanel.tsx` не раскрывают ключ API клиенту. |
| **Язык документации (русский)** | PASS | PASS | `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md` оформлены на русском языке. |

## Project Structure

### Documentation (this feature)

```text
specs/003-qa-audit-bugfixes/
├── plan.md                             # Этот файл (/speckit-plan)
├── research.md                         # Phase 0: первопричины и решения по всем 46 багам
├── data-model.md                       # Phase 1: инварианты состояний и моделей
├── quickstart.md                       # Phase 1: руководство по проверке и тестам
├── contracts/
│   └── ui-and-api-contracts.md         # Phase 1: контракты серверных API и SPA/UI
├── checklists/
│   └── requirements.md                 # Чек-лист качества спецификации
└── tasks.md                            # Phase 2: список задач (/speckit-tasks — создаётся отдельно)
```

### Source Code (repository root)

```text
server/
├── server.js                           # Раздельный rate-limit для /api/img vs API (BUG-42)
├── imageProxy.js                       # Дедупликация, семафор, abort зеркал и req close (BUG-42, BUG-02)
├── hlsManager.js                       # Периодический sweep, destroyHlsSession на таймауте/ошибке, slot release (BUG-22, BUG-05)
├── torrentStreamer.js                  # Таймаут и req.on('close') -> SIGKILL для /api/torrent/subtitles (BUG-21)
├── torboxClient.js                     # Геттер size в createBoundedCache, отказ от кэша '' (BUG-44, BUG-22)
└── test-sync.mjs                       # Серверные тесты на BoundedCache.size, HLS cleanup, imageProxy

src/
├── App.tsx                             # handlePopState reload (BUG-41), id validation/404 (BUG-29, BUG-30), navigateTo isTv (BUG-11, BUG-43), document.title (BUG-08, BUG-25), switchEpisode URL/save (BUG-39), VersionBanner init (BUG-04)
├── index.css                           # Stacking context BufferingPill (BUG-15), V1 Detail header & rating (BUG-14, BUG-16), overflow-x: clip (BUG-46), strip nowrap (BUG-09), card clamp (BUG-12), scroll-top clearance (BUG-42), filter layout (BUG-01), .vdp-admin-textarea (BUG-32)
├── test-design.css                     # 821-960px filter order/clipping (BUG-01, BUG-36), 862px detail back button (BUG-03), mobile filter bottom padding (BUG-20), mobile profile tabbar (BUG-46)
├── jutsu-design.css                    # Мобильный порядок Home, навигация, отступы (BUG-37)
├── player/
│   ├── session/useStreamSession.ts     # streamGeneration retry nonce (BUG-05), quality no-op guard (BUG-15)
│   └── ui/
│       ├── Player.tsx                  # Сохранение прогресса при смене серии (BUG-39), isBuffering guard (BUG-15)
│       ├── VideoSurface.tsx            # Пересоздание Hls по streamGeneration (BUG-05), таймаут/уведомление субтитров (BUG-21)
│       ├── overlays/EpisodesDrawer.tsx # Убрать tr из deps (BUG-38)
│       └── hooks/
│           ├── usePlaybackEngine.ts    # toggleMute до mount (BUG-23), сброс isBuffering в onTimeUpdate (BUG-15)
│           ├── useHotkeys.ts           # e.repeat / modifiers / SELECT guard (BUG-23)
│           └── useProgressSaver.ts     # Сброс/сохранение при смене episodeKey (BUG-39)
├── components/
│   ├── HomeScreen.tsx                  # MovieCard img complete/retry/fallback (BUG-42), scrollTop=0 при поиске (BUG-36), yearFrom>yearTo & 1 reset (BUG-45), Escape для Случайно (BUG-34), h1 & прогресс на /history и /favorites (BUG-27, BUG-28), Jut.su nav (BUG-37)
│   ├── DetailScreen.tsx                # Экран notFound/error (BUG-29), сброс звёздной оценки (BUG-17), разделение В избранном (BUG-18)
│   ├── ProfileScreen.tsx               # friendsLoaded reset & кнопка дружбы (BUG-26), счётчик достижений (BUG-10), Back на "Профиль не найден" (BUG-07), media_type в истории (BUG-43), localized titles (BUG-33)
│   ├── ProfileBlocksGrid.tsx           # Локализация названий (BUG-33), единый подсчёт списков (BUG-10)
│   ├── SettingsPanel.tsx               # Кликабельные строки друзей (BUG-07), Potato Mode -> tr (BUG-37), authReady для Beta (BUG-04)
│   ├── AccountMenuButton.tsx           # Адаптивное left/right позиционирование поповера (BUG-40)
│   ├── BugReportModal.tsx              # disabled при пустом описании (BUG-13)
│   ├── SiteFooter.tsx                  # Убрать лишний разделитель `· —` (BUG-35)
│   ├── JutsuChrome.tsx                 # `<button>` вместо `href="#"` для СЛУЧАЙНО (BUG-37)
│   └── AdminPanel.tsx                  # role="tab"/aria-selected (BUG-24), статус TorBox (BUG-22), фолбэк аватара (BUG-33)
├── together/
│   ├── TogetherChat.tsx                # listRef.scrollTop вместо scrollIntoView (BUG-31)
│   ├── TogetherLobby.tsx               # Локализация Quick Start (BUG-33)
│   └── TogetherRoomView.tsx            # Локализация названий в комнате (BUG-33)
└── utils/
    ├── i18n.ts                         # Стабильный useCallback для tr (BUG-38)
    ├── catalogApi.ts                   # Таймауты, обработка 404/notFound (BUG-29), устранение лишнего 404 сезона 2 (BUG-19)
    ├── storage.ts                      # Разделение isFavorite от watch-статусов и единый подсчёт (BUG-18, BUG-10)
    ├── helpers.ts                      # Ретрай и фолбэк загрузки постеров (BUG-42)
    └── urlSafety.ts / demoProfile.ts   # Корректный SVG-аватар для smallter (BUG-33)
```

**Structure Decision**: Используется существующая структура репозитория VDP (`src/` + `server/`) без создания новых пакетов или подпроектов. Все исправления ложатся в существующие модули и покрываются существующими раннерами Vitest и `server/test-sync.mjs`.

## Complexity Tracking

Нарушений Конституции VDP нет — таблица исключений не требуется.
