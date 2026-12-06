import { useCallback, useEffect, useRef } from 'react';

export function useDebouncedCallback<T extends (...args: never[]) => void>(
  callback: T,
  delayMs: number
) {
  const callbackRef = useRef(callback);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestArgsRef = useRef<Parameters<T> | null>(null);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (latestArgsRef.current) {
      const args = latestArgsRef.current;
      latestArgsRef.current = null;
      callbackRef.current(...args);
    }
  }, []);

  const cancel = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    latestArgsRef.current = null;
  }, []);

  const debounced = useCallback(
    (...args: Parameters<T>) => {
      latestArgsRef.current = args;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const pending = latestArgsRef.current;
        latestArgsRef.current = null;
        if (pending) {
          callbackRef.current(...pending);
        }
      }, delayMs);
    },
    [delayMs]
  );

  useEffect(() => {
    return () => {
      flush();
    };
  }, [flush]);

  return { debounced, flush, cancel };
}
