import { describe, expect, it } from 'vitest';
import { cacheGet, cacheKey, cacheSet, cachedSince, clearCache, limitReached, loadMonthUsage, memoryKV, productKey, recordCall } from './store';

describe('cache wyników (EAN + źródło)', () => {
  const t0 = new Date('2026-11-28T10:00:00Z');
  const h = (n: number) => new Date(t0.getTime() + n * 3600_000);

  it('klucz z EAN, a bez EAN z nazwy; stan w kluczu', () => {
    expect(productKey({ ean: '5099 2061 03310', name: 'X', condition: 'nowy' })).toBe('ean:5099206103310|nowy');
    expect(productKey({ ean: '', name: '  Mysz  MX ', condition: 'uzywany' })).toBe('name:mysz mx|uzywany');
    expect(cacheKey('ean:1|nowy', 'allegro')).toContain('ean:1|nowy|allegro');
  });

  it('wpis ważny przez zadany czas, potem usuwany', () => {
    const kv = memoryKV();
    const k = cacheKey('ean:1|nowy', 'allegro');
    cacheSet(kv, k, { offers: [1] }, t0);
    expect(cacheGet(kv, k, 24, h(23))?.data).toEqual({ offers: [1] });
    expect(cacheGet(kv, k, 24, h(25))).toBeNull();
    expect(kv.getItem(k)).toBeNull();
  });

  it('czas ważności edytowalny; najstarsza data wpisów do pytania „użyć zapisanych wyników?”', () => {
    const kv = memoryKV();
    cacheSet(kv, cacheKey('p', 'a'), 1, t0);
    cacheSet(kv, cacheKey('p', 'b'), 2, h(2));
    expect(cachedSince(kv, [cacheKey('p', 'a'), cacheKey('p', 'b'), cacheKey('p', 'c')], 48, h(3))).toBe(t0.toISOString());
    expect(cachedSince(kv, [cacheKey('p', 'a')], 1, h(3))).toBeNull();
  });

  it('czyszczenie usuwa tylko wpisy cache', () => {
    const kv = memoryKV();
    cacheSet(kv, cacheKey('p', 'a'), 1, t0);
    kv.setItem('arbitraz-pl-de:profile', '{}');
    expect(clearCache(kv)).toBe(1);
    expect(kv.getItem('arbitraz-pl-de:profile')).toBe('{}');
  });

  it('uszkodzony wpis → brak cache, bez wyjątku', () => {
    const kv = memoryKV();
    kv.setItem(cacheKey('p', 'a'), '{zepsute');
    expect(cacheGet(kv, cacheKey('p', 'a'), 24, t0)).toBeNull();
  });
});

describe('licznik wywołań', () => {
  it('liczy wszystkie wywołania i osobno z Google Search; nowy miesiąc zeruje', () => {
    const kv = memoryKV();
    const nov = new Date(2026, 10, 28);
    recordCall(kv, true, nov);
    recordCall(kv, false, nov);
    expect(loadMonthUsage(kv, nov)).toEqual({ month: '2026-11', calls: 2, searchCalls: 1 });
    expect(loadMonthUsage(kv, new Date(2026, 11, 1))).toEqual({ month: '2026-12', calls: 0, searchCalls: 0 });
  });

  it('limit miesięczny', () => {
    expect(limitReached({ calls: 10, searchCalls: 5 }, 10)).toBe(true);
    expect(limitReached({ calls: 9, searchCalls: 5 }, 10)).toBe(false);
    expect(limitReached({ calls: 999, searchCalls: 5 }, null)).toBe(false);
  });
});
