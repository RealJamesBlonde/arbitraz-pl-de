import { describe, expect, it } from 'vitest';
import { emptyPurchase } from '../domain/defaults';
import type { AiSettings, ProductIdentity } from '../domain/types';
import { AiError, type GenRequest, type GenResponse, type Generate } from './client';
import { purchaseResponse, saleResponse, urlBlockedResponse, urlOkResponse } from './fixtures';
import { buildTasks, cacheKeysFor, estimateCalls, replaceAiOffers, runOfferSearch, withSearchLinkIfUnconfirmed } from './searchFlow';
import { purchasePrompt, salePrompt } from './prompts';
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

describe('niepotwierdzone adresy ofert → link do wyszukiwania w sklepie', () => {
  const tasks = buildTasks(['allegro'], ['ebay']);
  const byLabel = { 'Szukam cen na Allegro…': purchaseResponse, 'Szukam cen konkurencji na eBay.de…': saleResponse };
  const EAN = '5099206103310';

  it('bez URL Context żaden adres nie jest potwierdzony: główny link = wyszukiwanie po EAN, adres AI obok; status ceny bez zmian', async () => {
    const out = await runOfferSearch({ gen: router(byLabel), kv: memoryKV(), identity, product, tasks, ai: { ...ai, urlCheck: false }, eurPln: 4.25, useCache: true, now: NOW });
    const byPrice = (p: number) => out.purchases.find((o) => o.unitPrice === p)!;
    // Allegro: cena „ze snippetu” zostaje, ale adres oferty nie jest potwierdzony → wyszukiwanie w Allegro
    expect(byPrice(189.99)).toMatchObject({
      confidence: 'snippet',
      link: `https://allegro.pl/listing?string=${EAN}`,
      searchLinkShop: 'Allegro',
      aiLink: 'https://allegro.pl/oferta/mysz-mx-master-3s-123',
    });
    // x-kom: domena jest, ale cena niepodparta → wyszukiwanie w x-kom
    expect(byPrice(199)).toMatchObject({
      confidence: 'niezweryfikowana',
      link: `https://www.x-kom.pl/szukaj?q=${EAN}`,
      searchLinkShop: 'x-kom',
      aiLink: 'https://www.x-kom.pl/p/1077052-mysz',
    });
    // Media Expert: domeny nie ma w źródłach → wyszukiwanie w Media Expert
    expect(byPrice(209.99)).toMatchObject({ confidence: 'niezweryfikowana', searchLinkShop: 'Media Expert' });
    // eBay.de: „ze snippetu” → status ceny bez zmian, link do wyszukiwania, adres AI obok
    expect(out.sales[0]).toMatchObject({
      confidence: 'snippet',
      link: `https://www.ebay.de/sch/i.html?_nkw=${EAN}`,
      searchLinkShop: 'eBay.de',
      aiLink: 'https://www.ebay.de/itm/987654321',
    });
  });

  it('URL Context: udane otwarcie → adres oferty; blokada strony → wyszukiwanie mimo ceny „ze snippetu”', async () => {
    const out = await runOfferSearch({
      gen: router(byLabel, {
        'https://allegro.pl/oferta/mysz-mx-master-3s-123': urlOkResponse('https://allegro.pl/oferta/mysz-mx-master-3s-123', 189.99),
        'https://www.ebay.de/itm/987654321': urlBlockedResponse('https://www.ebay.de/itm/987654321'),
      }),
      kv: memoryKV(), identity, product, tasks, ai, eurPln: 4.25, useCache: true, now: NOW,
    });
    const allegro = out.purchases.find((o) => o.unitPrice === 189.99)!;
    expect(allegro).toMatchObject({ confidence: 'strona', link: 'https://allegro.pl/oferta/mysz-mx-master-3s-123' });
    expect(allegro.searchLinkShop).toBeUndefined();
    expect(allegro.aiLink).toBeUndefined();
    expect(out.sales[0]).toMatchObject({ confidence: 'snippet', searchLinkShop: 'eBay.de', aiLink: 'https://www.ebay.de/itm/987654321' });
  });

  it('zmyślony adres Allegro bez podparcia → https://allegro.pl/listing?string=EAN', async () => {
    const fakeAllegro: GenResponse = {
      text: '```json\n{"offers":[{"seller":"Sklep","price":150,"url":"https://allegro.pl/oferta/zmyslona-oferta-999"}]}\n```',
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/X', title: 'allegro.pl' } }], groundingSupports: [] },
    };
    const out = await runOfferSearch({
      gen: router({ 'Szukam cen na Allegro…': fakeAllegro }),
      kv: memoryKV(), identity, product, tasks: buildTasks(['allegro'], []), ai: { ...ai, urlCheck: false }, eurPln: 4.25, useCache: true, now: NOW,
    });
    expect(out.purchases[0]).toMatchObject({
      link: `https://allegro.pl/listing?string=${EAN}`,
      searchLinkShop: 'Allegro',
      confidence: 'niezweryfikowana',
      aiLink: 'https://allegro.pl/oferta/zmyslona-oferta-999',
    });
  });

  it('URL Context potwierdził cenę → adres oferty zostaje mimo braku podparcia w groundingu', async () => {
    const url = 'https://www.x-kom.pl/p/1077052-mysz';
    const resp: GenResponse = { text: '```json\n{"offers":[{"seller":"x-kom","price":199,"url":"' + url + '"}]}\n```' };
    const out = await runOfferSearch({
      gen: router({ 'Szukam cen na Allegro…': resp }, { [url]: urlOkResponse(url, 199) }),
      kv: memoryKV(), identity, product, tasks: buildTasks(['allegro'], []), ai, eurPln: 4.25, useCache: true, now: NOW,
    });
    expect(out.purchases[0]).toMatchObject({ confidence: 'strona', link: url });
    expect(out.purchases[0].searchLinkShop).toBeUndefined();
  });

  it('brak adresu („brak danych”) → wyszukiwanie w sklepie domyślnym źródła; bez EAN – po nazwie', async () => {
    const resp: GenResponse = { text: '```json\n{"lowest":{"price":70,"shipping":0,"total":70,"url":"brak danych"}}\n```' };
    const out = await runOfferSearch({
      gen: router({ 'Szukam cen konkurencji na Kaufland.de…': resp }),
      kv: memoryKV(), identity: { ...identity, ean: '' }, product: { ...product, ean: '' }, tasks: buildTasks([], ['kaufland']), ai, eurPln: 4.25, useCache: true, now: NOW,
    });
    expect(out.sales[0]).toMatchObject({ confidence: 'niezweryfikowana', link: 'https://www.kaufland.de/s/?search_value=Maus', searchLinkShop: 'Kaufland.de' });
  });

  it('wyniki z cache zachowują linki wyszukiwania', async () => {
    const kv = memoryKV();
    const noUrl = { ...ai, urlCheck: false };
    await runOfferSearch({ gen: router(byLabel), kv, identity, product, tasks, ai: noUrl, eurPln: 4.25, useCache: true, now: NOW });
    const out = await runOfferSearch({ gen: router({}), kv, identity, product, tasks, ai: noUrl, eurPln: 4.25, useCache: true, now: NOW });
    expect(out.purchases.find((o) => o.unitPrice === 199)).toMatchObject({ fromCache: true, searchLinkShop: 'x-kom' });
  });

  it('withSearchLinkIfUnconfirmed: nie rusza ofert z URL Context ani wpisanych ręcznie; „ze snippetu” dostaje link wyszukiwania', () => {
    const manual = { ...emptyPurchase('allegro'), unitPrice: 10, link: 'https://allegro.pl/oferta/moja' };
    expect(withSearchLinkIfUnconfirmed(manual, 'allegro', EAN)).toBe(manual);
    const page = { ...manual, confidence: 'strona' as const };
    expect(withSearchLinkIfUnconfirmed(page, 'allegro', EAN)).toBe(page);
    const snippet = withSearchLinkIfUnconfirmed({ ...manual, confidence: 'snippet' as const }, 'allegro', EAN);
    expect(snippet).toMatchObject({ confidence: 'snippet', searchLinkShop: 'Allegro', aiLink: 'https://allegro.pl/oferta/moja' });
    // ponowne wywołanie nie nadpisuje zapamiętanego adresu AI linkiem wyszukiwania
    expect(withSearchLinkIfUnconfirmed(snippet, 'allegro', EAN)).toBe(snippet);
  });
});

describe('prompt wyszukiwania', () => {
  it('zakazuje składania adresów – tylko adresy dosłownie z wyników wyszukiwania', () => {
    for (const p of [purchasePrompt(identity, 'nowy', 'allegro', 1), salePrompt(identity, 'nowy', 'ebay')]) {
      expect(p).toContain('Give only URLs that appear literally in your search results');
      expect(p).toContain('Never build, complete or guess a URL yourself');
    }
  });
});
