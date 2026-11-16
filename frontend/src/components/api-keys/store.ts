// The API keys this browser holds. There are no accounts yet, so a key lives only in the
// browser that created it, in localStorage. Clearing the site's data loses the keys (they
// keep working, but nothing here can show or revoke them).
//
// Read with useSyncExternalStore: the server renders no keys, and the browser's keys
// appear once the page hydrates. Other tabs see changes through the storage event.
import { useSyncExternalStore } from "react";

export interface StoredKey {
  id: string;
  name: string | null;
  prefix: string;
  /** The key itself. The API shows it only when the key is created. */
  secret: string;
  created_at: string;
}

const STORAGE_KEY = "arcosmos.api-keys.v1";
const NONE: StoredKey[] = [];
const listeners = new Set<() => void>();

// The parsed list, cached by the stored text, so a snapshot is the same array until the
// keys change (useSyncExternalStore requires it).
let cached: { raw: string | null; keys: StoredKey[] } = { raw: null, keys: NONE };

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage blocked: a private window, or site data refused
  }
}

function parse(raw: string | null): StoredKey[] {
  if (!raw) return NONE;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isStoredKey) : NONE;
  } catch {
    return NONE;
  }
}

function isStoredKey(value: unknown): value is StoredKey {
  const key = value as StoredKey;
  return (
    typeof key?.id === "string" &&
    typeof key.secret === "string" &&
    typeof key.prefix === "string" &&
    typeof key.created_at === "string"
  );
}

function snapshot(): StoredKey[] {
  const raw = read();
  if (raw !== cached.raw) cached = { raw, keys: parse(raw) };
  return cached.keys;
}

function write(keys: StoredKey[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    return false;
  }
  listeners.forEach((notify) => notify());
  return true;
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

/** The keys this browser holds, newest first. Empty on the server. */
export function useStoredKeys(): StoredKey[] {
  return useSyncExternalStore(subscribe, snapshot, () => NONE);
}

/** Keeps a new key in this browser. False when the browser refuses to store it. */
export function addStoredKey(key: StoredKey): boolean {
  return write([key, ...snapshot().filter((k) => k.id !== key.id)]);
}

/** Forgets a key in this browser. It doesn't revoke the key. */
export function removeStoredKey(id: string): void {
  write(snapshot().filter((k) => k.id !== id));
}
