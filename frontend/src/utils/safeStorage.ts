import type { PersistStorage, StorageValue } from 'zustand/middleware';

/** JSON storage that treats unavailable or corrupted localStorage as an empty store. */
export function createSafeLocalStorage<T>(): PersistStorage<T> {
  return {
    getItem(name): StorageValue<T> | null {
      try {
        const raw = localStorage.getItem(name);
        if (raw === null) return null;
        return JSON.parse(raw) as StorageValue<T>;
      } catch {
        try {
          localStorage.removeItem(name);
        } catch {
          /* storage is unavailable */
        }
        return null;
      }
    },
    setItem(name, value): void {
      try {
        localStorage.setItem(name, JSON.stringify(value));
      } catch {
        /* private mode/quota: keep the in-memory state working */
      }
    },
    removeItem(name): void {
      try {
        localStorage.removeItem(name);
      } catch {
        /* storage is unavailable */
      }
    },
  };
}
