import { useEffect, useState } from 'react';

const PREFIX = 'arbitraz-pl-de:';

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    // Uzupełnij brakujące pola nowymi wartościami domyślnymi (zmiany schematu między wersjami).
    if (fallback && typeof fallback === 'object' && !Array.isArray(fallback) && parsed && typeof parsed === 'object') {
      return { ...fallback, ...parsed };
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // brak dostępu do localStorage (tryb prywatny / pełna pamięć) – aplikacja działa dalej bez zapisu
  }
}

/** Stan zapisywany w localStorage. */
export function usePersistentState<T>(key: string, fallback: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => loadJson(key, fallback));
  useEffect(() => saveJson(key, value), [key, value]);
  return [value, setValue];
}
