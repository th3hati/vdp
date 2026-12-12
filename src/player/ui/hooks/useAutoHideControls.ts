import { useCallback, useEffect, useRef, useState } from 'react';

export function useAutoHideControls(isPlaying: boolean, isMenuOpen: boolean) {
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);
  const lastMoveRef = useRef<number>(0);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    setControlsVisible((prev) => (prev ? prev : true));
    hideTimerRef.current = window.setTimeout(() => {
      if (isPlaying && !isMenuOpen) {
        setControlsVisible(false);
      }
    }, 2500);
  }, [clearHideTimer, isMenuOpen, isPlaying]);

  useEffect(() => {
    if (!isPlaying || isMenuOpen) {
      clearHideTimer();
      setControlsVisible(true);
    } else {
      scheduleHideControls();
    }
  }, [clearHideTimer, isMenuOpen, isPlaying, scheduleHideControls]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  const handleMouseMove = useCallback(() => {
    const now = performance.now();
    if (now - lastMoveRef.current < 180) return;
    lastMoveRef.current = now;
    scheduleHideControls();
  }, [scheduleHideControls]);

  return {
    controlsVisible,
    setControlsVisible,
    scheduleHideControls,
    handleMouseMove,
  };
}
