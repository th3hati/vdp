import { useCallback, useEffect, useRef } from 'react';
import type { PlayerStore } from '../../core/playerStore';

export function useProgressSaver(
  store: PlayerStore,
  episodeKey: string,
  onSaveProgress: (currentTime: number, duration: number) => void
) {
  const onSaveRef = useRef(onSaveProgress);
  onSaveRef.current = onSaveProgress;

  const lastSavedTimeRef = useRef(0);

  const saveNow = useCallback(() => {
    const { time, duration } = store.getSnapshot();
    lastSavedTimeRef.current = time;
    onSaveRef.current(time, duration);
  }, [store]);

  useEffect(() => {
    lastSavedTimeRef.current = store.getSnapshot().time;
  }, [episodeKey, store]);

  useEffect(() => {
    const unsub = store.subscribe(() => {
      const { time, duration, isPlaying } = store.getSnapshot();
      if (!isPlaying) return;
      if (Math.abs(time - lastSavedTimeRef.current) >= 4) {
        lastSavedTimeRef.current = time;
        onSaveRef.current(time, duration);
      }
    });
    return unsub;
  }, [store]);

  useEffect(() => {
    const handleUnload = () => {
      const { time, duration } = store.getSnapshot();
      onSaveRef.current(time, duration);
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      handleUnload();
    };
  }, [store]);

  return { saveNow };
}
