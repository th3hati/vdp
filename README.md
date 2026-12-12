# VDP — Video & Torrent Stream Player

Специализированный веб-плеер для поиска и потокового воспроизведения медиа-контента:
- Поиск и получение метаданных фильмов и сериалов через CUB API / TMDB.
- Воспроизведение торрент-потоков на лету через TorBox API и FFmpeg (`direct` / `remux` / `transcode`).
- Выбор аудиодорожек, языков дубляжа, качества видеопотока, навигация по сезонам и эпизодам сериалов.

---

## Стек и структура

- **Frontend** (`src/`): React 19, TypeScript, Custom CSS, Vite, `@tabler/icons-react`, Firebase Auth + Firestore.
- **Backend API** (`server/`): Node.js 22 (только встроенные `node:*` модули), FFmpeg, Docker + Caddy (`server/server.js`, `server/torrentStreamer.js`, `server/imageProxy.js`).

## Команды

```powershell
npm install          # Установка зависимостей фронтенда
npm run dev          # Локальный dev-сервер (порт 3005, со встроенным API)
npm run dev:server   # Отдельный локальный запуск API-сервера (порт 3001)
npm run lint         # Проверка типов TypeScript
npm test             # Тесты фронтенда (Vitest)
npm run test:server  # Тесты бэкенда (требуется ffmpeg/ffprobe)
npm run build        # Сборка фронтенда в dist/
```
