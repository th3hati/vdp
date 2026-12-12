import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../../../utils/i18n';

export function useFullscreen(
  containerRef: RefObject<HTMLDivElement | null>,
  onOsd: (msg: string) => void,
  onFullscreenChange?: (isFullscreen: boolean) => void
) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const onChangeCallbackRef = useRef(onFullscreenChange);
  onChangeCallbackRef.current = onFullscreenChange;

  useEffect(() => {
    const onChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      onChangeCallbackRef.current?.(active);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!document.fullscreenElement) {
      container.requestFullscreen().catch(() => {});
      onOsd(tr('Полный экран', 'Fullscreen'));
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, [containerRef, onOsd]);

  return { isFullscreen, toggleFullscreen };
}
