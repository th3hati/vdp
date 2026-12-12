# Исследование и технические решения: Встроенный плеер и полноэкранный режим с чатом

**Фича**: `002-together-theater-player` | **Дата**: 2026-11-29

## 1. Причина открытия плеера на весь экран в текущей реализации и способ изоляции

- **Диагностика**: В `src/index.css` (строки 550–558) для `.vdp-player` заданы `position: fixed; inset: 0; width: 100vw; height: 100vh;`, поэтому при рендере `<Player />` внутри `.vdp-together-player-wrap` он вырывался из потока документа и перекрывал весь экран.
- **Решение**: Добавить опциональный проп `embedded?: boolean` в `PlayerProps` (`src/player/ui/Player.tsx`), который добавляет класс `.vdp-player-embedded`. В `together.css` (и/или `index.css`) для `.vdp-player.vdp-player-embedded` задаётся `position: relative; inset: auto; width: 100%; height: 100%; max-width: 100%; max-height: 100%;` — без изменения поведения обычного одиночного просмотра вне комнаты.
- **Альтернативы**: Создание отдельного компонента плеера для комнаты — отклонено (нарушает DRY и лишает комнату логики `usePlaybackEngine`, субтитров, аудиодорожек и авто-отката).

## 2. Полноэкранный режим сцены комнаты (3/4 + 1/4) через Fullscreen API

- **Решение**:
  - Расширить `useFullscreen` (`src/player/ui/hooks/useFullscreen.ts`) и `PlayerProps` опциональным `fullscreenTargetRef?: RefObject<HTMLDivElement | null>` и `onFullscreenChange?: (isFullscreen: boolean) => void`.
  - В `TogetherRoomView.tsx` повесить `roomTheaterRef` на `.vdp-together-room-grid` и передать его в `Player` как `fullscreenTargetRef`.
  - При активации полного экрана (кнопка «На весь экран», клавиша `F`, двойной клик по видео) браузер переводит в Fullscreen именно `.vdp-together-room-grid` (содержащий плеер и правую панель).
  - Сетка в `.is-theater-fullscreen`: `grid-template-columns: minmax(0, 3fr) minmax(260px, 1fr)` (ровно 75% / 25%), без отступов и скруглений; `.vdp-together-stage-bar` скрывается, а вкладка «Участники» в правой панели становится видимой и на десктопе.
- **Обоснование**: Позволяет не пересоздавать `<video>` при входе/выходе из полного экрана (нулевой разрыв воспроизведения и синхронизации, `FR-010`, `SC-002`).

## 3. Кнопка «Назад» в `TopBar` и управление скрытием чата

- **Решение**:
  - Расширить `TopBarProps` опциональным `hideBackButton?: boolean`.
  - В `Player.tsx` при `embedded === true`:
    - если `!isFullscreen` — `hideBackButton={true}` (кнопка «← Назад» скрыта, выход из комнаты только через шапку комнаты);
    - если `isFullscreen` — `hideBackButton={false}`, а клик по «← Назад» вызывает `toggleFullscreen()` (выход из полного экрана без выхода из комнаты, `FR-003`).
  - Кнопка скрытия чата (`vdp-together-fs-chat-toggle`) закреплена по вертикальному центру левой границы `.vdp-together-sidebar` в полноэкранном режиме.
  - При скрытом чате (`chatCollapsed === true`):
    - Сетка переключается в `grid-template-columns: 1fr` (плеер занимает 100%).
    - У правого края экрана рендерится кнопка возврата (`vdp-together-fs-chat-reopen`), видимость которой синхронизирована с `controlsVisible` плеера (через `onControlsVisibilityChange`) и принудительно видна, если `unreadWhileCollapsed > 0`.
    - Счётчик `unreadWhileCollapsed` инкрементируется при появлении новых пользовательских сообщений в `chat`, пока `isTheaterFullscreen && chatCollapsed`, и сбрасывается при раскрытии чата или выходе из полного экрана.
  - Плавающие реакции (`FloatingReactionsOverlay`) уже рендерятся внутри `Player.tsx` поверх `VideoSurface`, поэтому они автоматически видны и в 3/4, и в 100% полноэкранном режиме (`FR-008`).

## 4. Компактное меню настроек и мобильная адаптация

- **Решение**:
  - В `.vdp-player-embedded` задать ограничение высоты выпадающего меню настроек (`max-height: calc(100% - 76px); overflow-y: auto;`), чтобы выбор озвучки, субтитров и качества не обрезался в маленьком плеере.
  - На узких экранах (`window.innerWidth <= 768`) при входе в полный экран `chatCollapsed` автоматически ставится в `true` (плеер 100%), а при нажатии на кнопку у правого края `.vdp-together-sidebar` открывается поверх видео (`position: fixed; right: 0; top: 0; bottom: 0; width: min(340px, 88vw); z-index: 40;`) (`FR-009`).
