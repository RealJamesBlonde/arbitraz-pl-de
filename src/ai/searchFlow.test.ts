import { describe, expect, it } from 'vitest';
import { emptyPurchase } from '../domain/defaults';
import type { AiSettings, ProductIdentity } from '../domain/types';
import { AiError, type GenRequest, type GenResponse, type Generate } from './client';
import { purchaseResponse, saleResponse, urlBlockedResponse, urlOkResponse } from './fixtures';
import { buildTasks, cacheKeysFor, estimateCalls, replaceAiOffers, runOfferSearch } from './searchFlow';
import { cachedSince, memoryKV } from './store';

const NOW = new Date('2026-11-28T10:00:00Z');
const identity: ProductIdentity = {
  model: 'MX Master 3S', ean: '5099206103310', manufacturer: 'Logitech', namePl: 'Mysz', nameDe: 'Maus', category: '',
  variants: [], plDeDifferences: [], hasElectronics: true, hasBatteries: true, grundpreisRequired: false, grundpreisUnit: '',
  gpsr: { manufacturerName: '', manufacturerAddress: '', manufacturerContact: '', euResponsibleName: '', euResponsibleAddress: '', euResponsibleContact: '' },
  notes: '', sources: [], identifiedAt: '', confirmed: true,
};
const product = { ean: '5099206103310', name: 'Mysz', condition: 'nowy' as const, quantity: 1 };
const ai: AiSettings = { apiKey: 'k', monthlyLimit: null, cacheEnabled: true, cacheHours: 24, priceTolerancePct: 2, urlCheck: true };

/** Odpowiada wg rodzaju żądania: URL Context → wg mapy adresów, wyszukiwanie → wg etykiety. */
function router(byLabel: Record<string, GenResponse | Error>, urls: Record<string, GenResponse> = {}): Generate & { calls: GenRequest[] } {
  const calls: GenRequest[] = [];
  const fn = (async (req: GenRequest) => {
    calls.push(req);
    if (req.tools?.includes('urlContext')) {
      const url = Object.keys(urls).find((u) => req.prompt.includes(u));
      if (!url) throw new Error('fetch failed');
      return urls[url];
    }
    const r = byLabel[req.label ?? ''];
    if (!r) throw new Error('nieoczekiwane wywołanie ' + req.label);
    if (r instanceof Error) throw r;
    return r;
  }) as Generate & { calls: GenRequest[] };
  fn.calls = calls;
  return fn;
}

describe('przebieg wyszukiwania ofert', () => {
  const tasks = buildTasks(['allegro'], ['ebay']);

  it('zadania i szacunek wywołań', () => {
    expect(tasks.map((t) => t.id)).toEqual(['buy:allegro', 'sell:ebay']);
    expect(estimateCalls(tasks, true)).toEqual({ total: 4, search: 2 });
    expect(estimateCalls(tasks, false)).toEqual({ total: 2, search: 2 });
  });

  it('wyszukuje, potwierdza najlepszych kandydatów przez URL Context i zapisuje cache', async () => {
    const kv = memoryKV();
    const gen = router(
      { 'Szukam cen na Allegro…': purchaseResponse, 'Szukam cen konkurencji na eBay.de…': saleResponse },
      {
        'https://allegro.pl/oferta/mysz-mx-master-3s-123': urlOkResponse('https://allegro.pl/oferta/mysz-mx-master-3s-123', 189.99),
        'https://www.ebay.de/itm/987654321': urlBlockedResponse('https://www.ebay.de/itm/987654321'),
      },
    );
    const out = await runOfferSearch({ gen, kv, identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW });
    expect(out.fatal).toBeUndefined();
    const cheapest = out.purchases.find((o) => o.unitPrice === 189.99)!;
    expect(cheapest.confidence).toBe('strona');
    expect(out.sales[0].confidence).toBe('snippet'); // blokada → poprzedni poziom
    expect(out.sales[0].urlCheckNote).toBe('nie udało się otworzyć strony – sprawdź link ręcznie');
    expect(gen.calls.filter((c) => c.tools?.includes('urlContext'))).toHaveLength(2);
    expect(out.meta.map((m) => [m.taskId, m.offersFound, m.fromCache])).toEqual([
      ['buy:allegro', 3, false],
      ['sell:ebay', 1, false],
    ]);
    expect(out.meta[0].searchEntryPoint).toContain('chip');
    expect(cachedSince(kv, cacheKeysFor(product, tasks), 24, NOW)).toBe(NOW.toISOString());
  });

  it('drugie wyszukiwanie z cache: bez wywołań AI, oferty oznaczone „z cache”, pewność zachowana', async () => {
    const kv = memoryKV();
    const first = router(
      { 'Szukam cen na Allegro…': purchaseResponse, 'Szukam cen konkurencji na eBay.de…': saleResponse },
      { 'https://allegro.pl/oferta/mysz-mx-master-3s-123': urlOkResponse('https://allegro.pl/oferta/mysz-mx-master-3s-123', 189.99) },
    );
    await runOfferSearch({ gen: first, kv, identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW });
    const second = router({});
    const later = new Date(NOW.getTime() + 3600_000);
    const out = await runOfferSearch({ gen: second, kv, identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: later });
    expect(second.calls).toHaveLength(0);
    expect(out.purchases.every((o) => o.fromCache)).toBe(true);
    expect(out.purchases.find((o) => o.unitPrice === 189.99)!.confidence).toBe('strona');
    expect(out.meta.every((m) => m.fromCache)).toBe(true);
  });

  it('„wyszukaj od nowa” i wyłączony cache pomijają zapisane wyniki', async () => {
    const kv = memoryKV();
    const byLabel = { 'Szukam cen na Allegro…': purchaseResponse, 'Szukam cen konkurencji na eBay.de…': saleResponse };
    const noUrl = { ...ai, urlCheck: false };
    await runOfferSearch({ gen: router(byLabel), kv, identity, product, tasks, ai: noUrl, eurPln: 4.25, useCache: true, now: NOW });
    const again = router(byLabel);
    await runOfferSearch({ gen: again, kv, identity, product, tasks, ai: noUrl, eurPln: 4.25, useCache: false, now: NOW });
    expect(again.calls).toHaveLength(2);
    const kv2 = memoryKV();
    await runOfferSearch({ gen: router(byLabel), kv: kv2, identity, product, tasks, ai: { ...noUrl, cacheEnabled: false }, eurPln: 4.25, useCache: true, now: NOW });
    expect(kv2.length).toBe(0);
  });

  it('błąd jednego źródła nie przerywa reszty; brak wyników oznaczony', async () => {
    const gen = router({ 'Szukam cen na Allegro…': new Error('fetch failed'), 'Szukam cen konkurencji na eBay.de…': { text: '```json\n{"lowest":{"price":null}}\n```' } });
    const out = await runOfferSearch({ gen, kv: memoryKV(), identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW });
    expect(out.fatal).toBeUndefined();
    expect(out.meta.map((m) => m.error?.kind)).toEqual(['network', 'noResults']);
  });

  it('niedostępny model (404) przerywa wyszukiwanie z komunikatem o config.ts', async () => {
    const gen = router({ 'Szukam cen na Allegro…': Object.assign(new Error('models/x is not found for API version v1beta'), { status: 404 }) });
    const out = await runOfferSearch({ gen, kv: memoryKV(), identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW });
    expect(out.fatal?.kind).toBe('modelNotFound');
    expect(out.fatal?.message).toContain('src/ai/config.ts');
    expect(gen.calls).toHaveLength(1);
  });

  it('nieprawidłowy klucz / limit przerywa całe wyszukiwanie', async () => {
    const gen = router({ 'Szukam cen na Allegro…': new AiError('invalidKey', 'zły klucz') });
    const out = await runOfferSearch({ gen, kv: memoryKV(), identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW });
    expect(out.fatal?.kind).toBe('invalidKey');
    expect(gen.calls).toHaveLength(1);
    expect(out.meta.map((m) => m.error?.kind)).toEqual(['invalidKey', 'invalidKey']);
  });

  it('łączenie z ofertami: ręczne z ceną zostają, puste wiersze i stare wyniki AI dla przeszukanych źródeł znikają', () => {
    const manual = { ...emptyPurchase('olx'), unitPrice: 100 };
    const empty = emptyPurchase('allegro');
    const oldAi = { ...emptyPurchase('allegro'), unitPrice: 1, fromAi: true };
    const otherAi = { ...emptyPurchase('ceneo'), unitPrice: 3, fromAi: true };
    const newAi = { ...emptyPurchase('allegro'), unitPrice: 2, fromAi: true };
    const merged = replaceAiOffers([manual, empty, oldAi, otherAi], [newAi], (o) => o.source, new Set(['allegro']), (o) => (o.unitPrice ?? 0) > 0);
    expect(merged).toEqual([newAi, manual, otherAi]);
  });
});
