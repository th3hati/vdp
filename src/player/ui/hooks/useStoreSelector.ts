import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { PlayerStore } from '../../core/playerStore';
import type { PlayerSnapshot } from '../../core/types';

export function useStoreSelector<T>(
  store: PlayerStore,
  selector: (snap: PlayerSnapshot) => T
): T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;

  const getSnapshot = useCallback(
    () => selectorRef.current(store.getSnapshot()),
    [store]
  );

  return useSyncExternalStore(store.subscribe, getSnapshot);
}
