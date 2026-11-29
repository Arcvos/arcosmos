// The Gaia field's latest status (loader.ts, FieldStatus), kept outside React state. The map
// reports it up to twice a second while the field loads, and holding it in the app's state
// re-rendered the whole page each time, about 45 ms in development, dropping frames while
// the camera moved. Only what reads it through useSyncExternalStore re-renders.
import type { FieldStatus } from "./loader";

export interface FieldStatusStore {
  get: () => FieldStatus | null;
  set: (status: FieldStatus) => void;
  subscribe: (listener: () => void) => () => void;
}

export function fieldStatusStore(): FieldStatusStore {
  let status: FieldStatus | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => status,
    set(next) {
      status = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
