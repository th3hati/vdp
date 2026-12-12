import { useCallback, useEffect, useRef, useState } from 'react';

export function useOsd() {
  const [osdMessage, setOsdMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const triggerOsd = useCallback((text: string) => {
    setOsdMessage(text);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
      timerRef.current = null;
    }, 850);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { osdMessage, triggerOsd };
}
