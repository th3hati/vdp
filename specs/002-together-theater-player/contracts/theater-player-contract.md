# Интерфейсные контракты: Встроенный плеер и полноэкранный режим комнаты

**Фича**: `002-together-theater-player` | **Дата**: 2026-11-29

## 1. Расширение `PlayerProps` (`src/player/ui/Player.tsx`)

```ts
export interface PlayerProps {
  session: StreamSessionApi;
  media: PlayerMediaInfo;
  episodes: PlayerEpisodeContext;
  onExit: () => void;
  onSaveProgress: (currentTime: number, duration: number) => void;
  togetherSync?: TogetherPlayerBridge;
  currentUserId?: string;
  /** Встроенный режим (внутри контейнера страницы, без position: fixed на весь экран) */
  embedded?: boolean;
  /** Внешний DOM-элемент, который переводится в Fullscreen API (сцена комнаты целиком) */
  fullscreenTargetRef?: React.RefObject<HTMLDivElement | null>;
  /** Уведомление об изменении полноэкранного режима */
  onFullscreenChange?: (isFullscreen: boolean) => void;
  /** Уведомление об изменении видимости контролов (для синхронизации кнопки возврата чата) */
  onControlsVisibilityChange?: (visible: boolean) => void;
}
```

### Гарантии поведения:
1. При `embedded === true`:
   - Корневой элемент получает класс `vdp-player-embedded`.
   - Если `!isFullscreen`, кнопка «← Назад» в `TopBar` скрыта (`hideBackButton={true}`).
   - Если `isFullscreen`, кнопка «← Назад» в `TopBar` видна и вызывает выход из полноэкранного режима (`toggleFullscreen()`), а **не** `onExit()`.
2. При переданном `fullscreenTargetRef`:
   - `useFullscreen` вызывает `requestFullscreen()` именно на `fullscreenTargetRef.current`, а при `fullscreenchange` проверяет `document.fullscreenElement === fullscreenTargetRef.current || Boolean(document.fullscreenElement)` и уведомляет `onFullscreenChange`.

## 2. Расширение `TopBarProps` (`src/player/ui/TopBar.tsx`)

```ts
interface TopBarProps {
  title: string;
  onExit: () => void;
  hideBackButton?: boolean;
  isSeries?: boolean;
  episodesOpen?: boolean;
  onToggleEpisodes?: () => void;
}
```

## 3. Состояния полноэкранного режима в `TogetherRoomView` (`src/together/TogetherRoomView.tsx`)

- `isTheaterFullscreen: boolean` — синхронизирован с `Player.onFullscreenChange`.
- `isChatCollapsed: boolean` — управляет скрытием правой панели в полном экране (на десктопе `false` при входе, на мобильных `<= 768px` `true` при входе).
- `unreadChatCount: number` — число новых несистемных сообщений, пришедших пока `isTheaterFullscreen && isChatCollapsed`; сбрасывается в `0` при открытии чата или выходе из полного экрана.
- `playerControlsVisible: boolean` — синхронизирован с `Player.onControlsVisibilityChange`, управляет автоскрытием кнопки возврата чата у правого края при `unreadChatCount === 0`.
