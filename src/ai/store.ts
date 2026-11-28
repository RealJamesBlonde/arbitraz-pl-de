/** Cache wyników wyszukiwania i licznik wywołań AI. Przechowywanie wstrzykiwane – testowalne bez przeglądarki. */

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  readonly length: number;
  key(i: number): string | null;
}

/** localStorage, a gdy niedostępny (tryb prywatny, testy) – pamięć. */
export function defaultKV(): KV {
  try {
    const ls = globalThis.localStorage;
    if (ls) {
      const probe = '__arbitraz_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    /* brak dostępu */
  }
  return memoryKV();
}

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
  };
}

// ---------- Cache ----------

const CACHE_PREFIX = 'arbitraz-pl-de:cache:';

export interface CacheEntry<T> {
  savedAt: string;
  data: T;
}

/** Klucz produktu: EAN (same cyfry), a gdy brak – znormalizowana nazwa; plus stan (nowy/używany). */
export function productKey(p: { ean: string; name: string; condition: string }): string {
  const ean = p.ean.replace(/\D/g, '');
  const base = ean.length >= 8 ? `ean:${ean}` : `name:${p.name.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  return `${base}|${p.condition}`;
}

export function cacheKey(product: string, source: string): string {
  return `${CACHE_PREFIX}${product}|${source}`;
}

export function cacheGet<T>(kv: KV, key: string, ttlHours: number, now = new Date()): CacheEntry<T> | null {
  try {
    const raw = kv.getItem(key);
    if (!raw) return null;
    const e = JSON.parse(raw) as CacheEntry<T>;
    const age = now.getTime() - new Date(e.savedAt).getTime();
    if (!(age >= 0 && age <= ttlHours * 3600_000)) {
      kv.removeItem(key);
      return null;
    }
    return e;
  } catch {
    return null;
  }
}

export function cacheSet<T>(kv: KV, key: string, data: T, now = new Date()): void {
  try {
    kv.setItem(key, JSON.stringify({ savedAt: now.toISOString(), data } satisfies CacheEntry<T>));
  } catch {
    /* pełna pamięć – trudno, działamy bez cache */
  }
}

/** Najstarsza data zapisu spośród ważnych wpisów dla podanych kluczy (do pytania „użyć zapisanych wyników z …?”). */
export function cachedSince(kv: KV, keys: string[], ttlHours: number, now = new Date()): string | null {
  const dates = keys.map((k) => cacheGet(kv, k, ttlHours, now)?.savedAt).filter((d): d is string => !!d);
  return dates.length ? dates.sort()[0] : null;
}

export function clearCache(kv: KV): number {
  const keys: string[] = [];
  for (let i = 0; i < kv.length; i++) {
    const k = kv.key(i);
    if (k?.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => kv.removeItem(k));
  return keys.length;
}

// ---------- Licznik wywołań ----------

const USAGE_KEY = 'arbitraz-pl-de:usage';

export interface UsageCounts {
  calls: number;
  searchCalls: number;
}

export interface MonthUsage extends UsageCounts {
  month: string; // RRRR-MM
}

export function monthOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function loadMonthUsage(kv: KV, now = new Date()): MonthUsage {
  const month = monthOf(now);
  try {
    const u = JSON.parse(kv.getItem(USAGE_KEY) ?? 'null') as MonthUsage | null;
    if (u && u.month === month) return u;
  } catch {
    /* uszkodzony wpis */
  }
  return { month, calls: 0, searchCalls: 0 };
}

/** Rejestruje wywołanie; zwraca nowy stan miesiąca (nowy miesiąc = zerowanie). */
export function recordCall(kv: KV, withSearch: boolean, now = new Date()): MonthUsage {
  const u = loadMonthUsage(kv, now);
  const next = { ...u, calls: u.calls + 1, searchCalls: u.searchCalls + (withSearch ? 1 : 0) };
  try {
    kv.setItem(USAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignoruj */
  }
  return next;
}

/** Czy przed kolejnym wywołaniem trzeba zapytać użytkownika (limit osiągnięty). */
export function limitReached(u: UsageCounts, monthlyLimit: number | null): boolean {
  return !!monthlyLimit && monthlyLimit > 0 && u.calls >= monthlyLimit;
}
