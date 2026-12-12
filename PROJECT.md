# VDP (`vdp.thehati.com`) — Паспорт проекта и инфраструктуры

Актуальная сводка архитектуры, инфраструктуры, доменов, конфигурации и команд обслуживания.

---

## 1. Домены и хостинг

| Компонент | URL / Хост | Платформа | Проект / Директория |
| :--- | :--- | :--- | :--- |
| **Frontend (VDP)** | `https://vdp.thehati.com` (`https://vdp-thehati.web.app`) | Firebase Hosting | `vdp-thehati` (корень проекта `f:\projects\vdp`) |
| **Backend API (`vdp-api`)** | `https://api-vdp.thehati.com` | Oracle Cloud VPS + Docker + Caddy | `/opt/vdp-api` (исходники в `server/`) |
| **DNS-провайдер** | `thehati.com` | Namecheap Advanced DNS | `A`-запись `api-vdp` → `79.76.39.40` |

---

## 2. Oracle Cloud VPS (Backend + FFmpeg)

- **Регион:** `eu-stockholm-1` (Sweden Central / Stockholm, `AD-1`)
- **Инстанс:** `instance-20261115-0142`
- **Конфигурация (Shape):** `VM.Standard.E2.1.Micro` (Always Free, `x86_64`, 1 OCPU, ~952 MB RAM + **2 GB swap** в `/swapfile`)
- **ОС:** Canonical Ubuntu 24.04 Minimal
- **Публичный IPv4:** `79.76.39.40`
- **Сеть и порты:**
  - В Oracle VCN (`Default Security List` подсети `subnet-20260430-2304`) открыты входящие TCP **`80`** и **`443`** (`0.0.0.0/0`).
  - В Ubuntu `iptables` порты `80` и `443` открыты и сохранены через `netfilter-persistent`.
- **SSH-доступ:**
  - Пользователь: `ubuntu`
  - Локальный ключ: `f:\projects\vdp\ssh-key-2026-11-15.key` *(исключён из Git через `.gitignore`: `*.key`, `ssh-key-*`)*
  - Подключение:
    ```powershell
    ssh -i f:\projects\vdp\ssh-key-2026-11-15.key ubuntu@79.76.39.40
    ```

> **Примечание по мощности `E2.1.Micro`:**  
> 1 OCPU без проблем тянет `direct`-проксирование и `remux` (копирование H.264 видеопотока + смена/перекодирование аудиодорожек), проверку кэша TorBox и `/api/img`. Тяжёлый перекод видео (`HEVC / 10-bit → libx264`) в реальном времени на 1 ядре может тормозить, поэтому для просмотра предпочтительны H.264-релизы (при переходе в будущем на `VM.Standard.A1.Flex` достаточно поднять тот же `docker-compose.yml`).

---

## 3. Архитектура бэкенда (`server/` → `/opt/vdp-api`)

Бэкенд работает на чистом **Node.js 22** (только встроенные `node:*` модули, без npm-зависимостей в runtime) и `ffmpeg` внутри Docker:

- **Сервер:** [server/server.js](file:///f:/projects/vdp/server/server.js) (порт `3001`)
  - `GET /healthz` → `200 OK`, `{"ok":true}`
  - `GET /api/img` → [server/imageProxy.js](file:///f:/projects/vdp/server/imageProxy.js) (кэширующий прокси постеров/артов TMDB, volume `/app/.cache/images`)
  - `GET /api/introdb` → [server/introDbProxy.js](file:///f:/projects/vdp/server/introDbProxy.js) (прокси к IntroDB API без CORS-ограничений с in-memory кэшированием)
  - `/api/torrent/*` → [server/torrentStreamer.js](file:///f:/projects/vdp/server/torrentStreamer.js):
    - Интеграция с **TorBox API v1** (`loadTorboxApiKey`, `torboxCheckCached`, `torboxGetMyList`, `torboxAddMagnet`, `torboxRequestDownloadUrl`, `resolveTorBoxTorrent`)
    - `/api/torrent/checkcached` — массовая проверка кэша TorBox
    - `/api/torrent/probe` — метаданные файла, аудиодорожек, субтитров, видеокодека и `pixFmt`/`videoProfile`
    - `/api/torrent/stream` — режимы отдачи:
      - `direct`: HTTP Range-прокси (`proxyRangeHttp`), либо `302` редирект при `DIRECT_REDIRECT=1` (по умолчанию `0`, т.к. `<video>` в VDP использует `crossOrigin="anonymous"` для субтитров)
      - `remux`: `ffmpeg -c:v copy` (поддержка seek, выбор/даунмикс аудиодорожек, внешнее аудио, `-reconnect 1` при `startSec > 0`)
      - `transcode`: принудительный/автоматический перекод в совместимый H.264 `yuv420p` (`libx264`, `-preset ultrafast`, closed GOP `-g 48 -keyint_min 48 -sc_threshold 0`, ограничение потоков `FFMPEG_THREADS`)
- **Контейнеры (`/opt/vdp-api/docker-compose.yml`):**
  - `vdp-api` — собирается из [server/Dockerfile](file:///f:/projects/vdp/server/Dockerfile) (`node:22-alpine` + `ffmpeg`), healthcheck на `http://127.0.0.1:3001/healthz`
  - `vdp-caddy` — `caddy:2-alpine` с конфигом [server/Caddyfile](file:///f:/projects/vdp/server/Caddyfile): авто-HTTPS (Let's Encrypt) для `api-vdp.thehati.com` и `flush_interval -1` для потоковой отдачи видео без буферизации
- **Переменные окружения на VPS (`/opt/vdp-api/.env`, права `600`, шаблон в [server/.env.example](file:///f:/projects/vdp/server/.env.example)):**
  - `VDP_API_DOMAIN=api-vdp.thehati.com`
  - `TORBOX_API_KEY=<секретный ключ TorBox, не хранить в Git>`
  - `FFMPEG_THREADS=1`
  - `DIRECT_REDIRECT=0`

---

## 4. Архитектура фронтенда (`src/`)

- **Стек:** React 19, TypeScript, Vite 6, Vitest, Firebase SDK (`vdp-thehati`)
- **Конфигурация окружений:**
  - [.env.production](file:///f:/projects/vdp/.env.production): `VITE_API_BASE_URL=https://api-vdp.thehati.com`
  - `.env.local`: локальная разработка (`npm run dev` на порту `3005` использует встроенный Vite-плагин `vdp-api` напрямую к `./server/torrentStreamer.js` и `./server/imageProxy.js`)
- **Ключевые модули:**
  - `src/player/{core,session,ui}` — модульный плеер, `sessionReducer`, `useStreamSession`, `usePlaybackEngine`, `VideoSurface`
  - `src/utils/torrentResolver.ts` — поиск раздач, обогащение кэшем через `/api/torrent/checkcached`, строгая сортировка `cached-first`, переключение режимов `direct` / `remux` / `transcode`
  - Обработка ошибок декодирования (`usePlaybackEngine.ts` / `streamMode.ts`): авто-откат `remux → transcode` срабатывает только при реальной ошибке декодера (`mediaErrorCode === 3`), тогда как сетевые/HTTP сбои (`code === 4`) переводятся в ошибку сессии (`MARK_FAILED`)

---

## 5. Повседневные команды

### Локальная проверка и тесты
```powershell
cd f:\projects\vdp

# Бэкенд (server/): синтаксис + 14 sync/codec/TorBox тестов
npm run test:server

# Фронтенд: TypeScript + Vitest (22 теста)
npm run lint
npm test
```

### Деплой фронтенда (`vdp.thehati.com`)
```powershell
cd f:\projects\vdp
npm run build:hosting
firebase deploy --only hosting
```

### Обновление бэкенда на Oracle VPS (`api-vdp.thehati.com`)
```powershell
$key = "f:\projects\vdp\ssh-key-2026-11-15.key"

# 1. Залить обновлённые файлы
scp -i $key `
  f:\projects\vdp\server\package.json `
  f:\projects\vdp\server\server.js `
  f:\projects\vdp\server\torrentStreamer.js `
  f:\projects\vdp\server\torboxClient.js `
  f:\projects\vdp\server\mediaProbe.js `
  f:\projects\vdp\server\httpSecurity.js `
  f:\projects\vdp\server\hlsManager.js `
  f:\projects\vdp\server\imageProxy.js `
  f:\projects\vdp\server\introDbProxy.js `
  f:\projects\vdp\server\jacredProxy.js `
  f:\projects\vdp\server\kodikProxy.js `
  f:\projects\vdp\server\subtitleProxy.js `
  f:\projects\vdp\server\bugReport.js `
  f:\projects\vdp\server\Dockerfile `
  f:\projects\vdp\server\.dockerignore `
  f:\projects\vdp\server\docker-compose.yml `
  f:\projects\vdp\server\Caddyfile `
  ubuntu@79.76.39.40:/opt/vdp-api/

# 2. Пересобрать и перезапустить контейнеры
ssh -i $key ubuntu@79.76.39.40 "cd /opt/vdp-api && docker compose up -d --build && docker compose ps"
```

### Диагностика VPS
```powershell
$key = "f:\projects\vdp\ssh-key-2026-11-15.key"
ssh -i $key ubuntu@79.76.39.40 "cd /opt/vdp-api && docker compose ps && docker logs vdp-api --tail 50"
curl.exe -i https://api-vdp.thehati.com/healthz
```
