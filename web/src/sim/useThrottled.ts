import { useCallback, useRef, useSyncExternalStore } from "react";
import { useCivStore } from "../store";

type CivState = ReturnType<typeof useCivStore.getState>;

export const UI_SAMPLE_MS = 100;

export function throttledSubscribe<T>(
  select: (state: CivState) => T,
  ms: number,
  onSample: (value: T) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = Number.NEGATIVE_INFINITY;
  const flush = () => {
    timer = null;
    last = performance.now();
    onSample(select(useCivStore.getState()));
  };
  const unsubscribe = useCivStore.subscribe((state, previous) => {
    if (select(state) === select(previous)) return;
    const now = performance.now();
    if (now - last >= ms) {
      flush();
      return;
    }
    timer ??= setTimeout(flush, ms - (now - last));
  });
  return () => {
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
  };
}

export function useThrottledCiv<T>(select: (state: CivState) => T, ms: number = UI_SAMPLE_MS): T {
  const selectRef = useRef(select);
  selectRef.current = select;
  const sample = useRef<{ value: T } | null>(null);
  if (sample.current === null) sample.current = { value: select(useCivStore.getState()) };
  const subscribe = useCallback(
    (notify: () => void) =>
      throttledSubscribe(
        (state) => selectRef.current(state),
        ms,
        (value) => {
          sample.current = { value };
          notify();
        },
      ),
    [ms],
  );
  const getSnapshot = useCallback(() => (sample.current as { value: T }).value, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
