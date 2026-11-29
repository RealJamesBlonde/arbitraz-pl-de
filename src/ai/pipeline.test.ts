import { describe, expect, it } from 'vitest';
import { emptyPurchase, emptySale } from '../domain/defaults';
import { AiError, classifyError, withHooks, type GenRequest, type GenResponse, type Generate } from './client';
import { identifyResponse, purchaseResponse, saleResponse, urlBlockedResponse, urlOkResponse } from './fixtures';
import {
  applyUrlCheck,
  confirmByUrl,
  demandFromSignals,
  fetchExchangeRate,
  generateJson,
  identifyProduct,
  pickCandidates,
  searchPurchases,
  searchSales,
} from './pipeline';

const NOW = new Date('2026-11-28T10:00:00Z');

/** Fałszywy klient: zwraca kolejne odpowiedzi i zapisuje żądania. */
function fake(...responses: (GenResponse | Error)[]): Generate & { calls: GenRequest[] } {
  const calls: GenRequest[] = [];
  const fn = (async (req: GenRequest) => {
    calls.push(req);
    const r = responses.shift();
    if (!r) throw new Error('brak przygotowanej odpowiedzi');
    if (r instanceof Error) throw r;
    return r;
  }) as Generate & { calls: GenRequest[] };
  fn.calls = calls;
  return fn;
}

describe('generateJson – naprawa odpowiedzi', () => {
  it('poprawny JSON → jedno wywołanie', async () => {
    const gen = fake({ text: '```json\n{"a":1}\n```' });
    const r = await generateJson(gen, { role: 'strong', prompt: 'x', tools: ['googleSearch'] });
    expect(r.value).toEqual({ a: 1 });
    expect(gen.calls).toHaveLength(1);
  });

  it('zepsuty JSON → drugie wywołanie szybkim modelem, bez wyszukiwania, w trybie JSON', async () => {
    const gen = fake({ text: 'Oferty: seller=A price=10' }, { text: '{"offers":[{"seller":"A","price":10}]}' });
    const r = await generateJson(gen, { role: 'strong', prompt: 'x', tools: ['googleSearch'] });
    expect(r.repaired).toBe(true);
    expect(r.value).toEqual({ offers: [{ seller: 'A', price: 10 }] });
    expect(gen.calls[1]).toMatchObject({ role: 'fast', jsonMode: true });
    expect(gen.calls[1].tools ?? []).toEqual([]);
    expect(gen.calls[1].prompt).toContain('seller=A price=10');
  });

  it('naprawa też nieudana → AiError parse; pusta odpowiedź → noResults', async () => {
    await expect(generateJson(fake({ text: 'abc' }, { text: 'nadal nie json' }), { role: 'strong', prompt: 'x' })).rejects.toMatchObject({ kind: 'parse' });
    await expect(generateJson(fake({ text: '' }), { role: 'strong', prompt: 'x' })).rejects.toMatchObject({ kind: 'noResults' });
  });
});

describe('identyfikacja produktu', () => {
  it('mapuje odpowiedź na ProductIdentity; „brak danych” → puste pola', async () => {
    const gen = fake(identifyResponse);
    const id = await identifyProduct(gen, { name: 'mx master', ean: '', link: '', condition: 'nowy' }, NOW);
    expect(gen.calls[0]).toMatchObject({ role: 'strong', tools: ['googleSearch'] });
    expect(id.ean).toBe('5099206103310');
    expect(id.nameDe).toContain('Kabellose Maus');
    expect(id.hasElectronics).toBe(true);
    expect(id.hasBatteries).toBe(true);
    expect(id.grundpreisRequired).toBe(false);
    expect(id.gpsr.manufacturerName).toBe('Logitech Europe S.A.');
    expect(id.gpsr.euResponsibleName).toBe('');
    expect(id.plDeDifferences).toHaveLength(1);
    expect(id.sources[0].domain).toBe('logitech.com');
    expect(id.searchEntryPoint).toContain('logitech');
    expect(id.confirmed).toBe(false);
  });
});

const identity = {
  model: 'MX Master 3S', ean: '5099206103310', manufacturer: 'Logitech', namePl: 'Mysz', nameDe: 'Maus', category: '',
  variants: [], plDeDifferences: [], hasElectronics: true, hasBatteries: true, grundpreisRequired: false, grundpreisUnit: '',
  gpsr: { manufacturerName: '', manufacturerAddress: '', manufacturerContact: '', euResponsibleName: '', euResponsibleAddress: '', euResponsibleContact: '' },
  notes: '', sources: [], identifiedAt: '', confirmed: true,
};

describe('wyszukiwanie cen zakupu', () => {
  it('weryfikuje każdą ofertę osobno i pomija oferty bez ceny', async () => {
    const gen = fake(purchaseResponse);
    const r = await searchPurchases(gen, identity, 'nowy', 'allegro', 1, 4.25, 'Allegro', NOW);
    expect(gen.calls[0].label).toBe('Szukam cen na Allegro…');
    expect(r.offers.map((o) => [o.seller, o.unitPrice, o.confidence])).toEqual([
      ['TechShop', 189.99, 'snippet'],
      ['x-kom', 199, 'niezweryfikowana'],
      ['Media Expert', 209.99, 'niezweryfikowana'],
    ]);
    expect(r.offers[1].deliveryToMe).toBe(0);
    expect(r.offers[1].verifyNote).toContain('koszt dostawy: brak danych');
    expect(r.offers[2].deliveryToMe).toBe(9.99);
    expect(r.offers[0]).toMatchObject({ sellerType: 'firma', vatInvoice: 'tak', fromAi: true, enteredAt: NOW.toISOString() });
    expect(r.searchEntryPoint).toContain('chip');
    expect(r.sources).toHaveLength(3);
  });

  it('cena w EUR (sklep UE) jest przeliczana na PLN po kursie', async () => {
    const resp: GenResponse = {
      text: '```json\n{"offers":[{"seller":"Shop DE","price":50,"currency":"EUR","shipping":5,"url":"https://shop.de/p"}]}\n```',
    };
    const r = await searchPurchases(fake(resp), identity, 'nowy', 'ue', 1, 4.3, 'UE', NOW);
    expect(r.offers[0].unitPrice).toBe(215);
    expect(r.offers[0].deliveryToMe).toBe(21.5);
    expect(r.offers[0].confidence).toBe('niezweryfikowana'); // brak metadanych groundingu
  });

  it('pusta lista ofert → brak ofert (tryb ręczny dalej możliwy)', async () => {
    const r = await searchPurchases(fake({ text: '```json\n{"offers": []}\n```' }), identity, 'nowy', 'olx', 1, 4.25, 'OLX', NOW);
    expect(r.offers).toEqual([]);
  });

  it('AliExpress: pole IOSS i osoba prywatna', async () => {
    const resp: GenResponse = {
      text: '```json\n{"offers":[{"seller":"X","price":"120 zł","url":"https://aliexpress.com/item/1","sellerType":"osoba prywatna","iossVatIncluded":"tak","condition":"używany"}]}\n```',
    };
    const r = await searchPurchases(fake(resp), identity, 'nowy', 'aliexpress', 1, 4.25, 'AliExpress', NOW);
    expect(r.offers[0]).toMatchObject({ ioss: 'tak', sellerType: 'prywatna', condition: 'uzywany', unitPrice: 120 });
  });
});

describe('wyszukiwanie cen sprzedaży', () => {
  it('najniższa cena z wysyłką, idealo, popyt i weryfikacja', async () => {
    const r = await searchSales(fake(saleResponse), identity, 'nowy', 'ebay', 'eBay.de', NOW);
    const o = r.offers[0];
    expect(o.competitorPriceEur).toBe(64.9);
    expect(o.idealoEur).toBe(67.5);
    expect(o.geizhalsEur).toBeNull();
    expect(o.offersCount).toBe('brak danych');
    expect(o.demand).toBe('sredni');
    expect(o.demandNote).toBe('37 verkauft');
    expect(o.confidence).toBe('snippet');
  });

  it('brak ceny → brak oferty; brak wysyłki → cena bez wysyłki z notką', async () => {
    const none = await searchSales(fake({ text: '```json\n{"lowest":{"price":null,"total":null,"url":""}}\n```' }), identity, 'nowy', 'kaufland', 'K', NOW);
    expect(none.offers).toEqual([]);
    const noShip = await searchSales(
      fake({ text: '```json\n{"lowest":{"price":70,"shipping":null,"total":null,"url":"https://www.kaufland.de/p/1"}}\n```' }),
      identity, 'nowy', 'kaufland', 'K', NOW,
    );
    expect(noShip.offers[0].competitorPriceEur).toBe(70);
    expect(noShip.offers[0].verifyNote).toContain('cena bez wysyłki');
  });

  it('Amazon.de: Buy Box, Prime, czas dostawy, BSR', async () => {
    const resp: GenResponse = {
      text: '```json\n{"lowest":{"price":62,"shipping":0,"total":62,"url":"https://www.amazon.de/dp/B0"},"demand":{"bsr":1200,"bsrCategory":"Computer & Zubehör","reviews":5400},"amazon":{"buyBoxPrice":64.99,"prime":"tak","deliveryTime":"morgen"}}\n```',
    };
    const o = (await searchSales(fake(resp), identity, 'nowy', 'amazon', 'Amazon.de', NOW)).offers[0];
    expect(o).toMatchObject({ buyBoxEur: 64.99, competitorPrime: 'tak', deliveryTime: 'morgen', demand: 'wysoki' });
    expect(o.demandNote).toBe(`BSR ${(1200).toLocaleString('pl-PL')} (Computer & Zubehör), 5400 opinii`);
  });
});

describe('wskaźnik popytu', () => {
  it('progi eBay i Amazon, brak danych', () => {
    expect(demandFromSignals('ebay', { soldCount: 120, bsr: null, bsrCategory: '', reviews: null }).level).toBe('wysoki');
    expect(demandFromSignals('ebay', { soldCount: 3, bsr: null, bsrCategory: '', reviews: null }).level).toBe('niski');
    expect(demandFromSignals('amazon', { soldCount: null, bsr: 80000, bsrCategory: '', reviews: 10 }).level).toBe('niski');
    expect(demandFromSignals('amazon', { soldCount: null, bsr: 20000, bsrCategory: '', reviews: null }).level).toBe('sredni');
    const none = demandFromSignals('kaufland', { soldCount: null, bsr: null, bsrCategory: '', reviews: null });
    expect(none.level).toBe('brak');
    expect(none.note).toMatch(/brak danych/);
  });
});

describe('URL Context dla najlepszych kandydatów', () => {
  const p1 = { ...emptyPurchase('allegro'), unitPrice: 189.99, link: 'https://allegro.pl/oferta/1', fromAi: true };
  const p2 = { ...emptyPurchase('ceneo'), unitPrice: 150, deliveryToMe: 60, link: 'https://ceneo.pl/1', fromAi: true };
  const pManual = { ...emptyPurchase('olx'), unitPrice: 50, link: 'https://olx.pl/1' }; // ręczna – pomijana
  const s1 = { ...emptySale('ebay'), competitorPriceEur: 64.9, link: 'https://www.ebay.de/itm/1', fromAi: true };
  const s2 = { ...emptySale('ebay'), competitorPriceEur: 70, link: 'https://www.ebay.de/itm/2', fromAi: true };
  const s3 = { ...emptySale('amazon'), competitorPriceEur: 62, link: 'https://www.amazon.de/dp/1', fromAi: true };

  it('najtańszy zakup (z dostawą) + najtańsza konkurencja na każdym rynku', () => {
    const c = pickCandidates([p1, p2, pManual], [s1, s2, s3]);
    expect(c.map((x) => x.url)).toEqual(['https://allegro.pl/oferta/1', 'https://www.ebay.de/itm/1', 'https://www.amazon.de/dp/1']);
  });

  it('udane potwierdzenie → „odczytana ze strony”', async () => {
    const [cand] = pickCandidates([p1], []);
    const gen = fake(urlOkResponse(cand.url, 189.99));
    const r = await confirmByUrl(gen, cand, 'Mysz', 2);
    expect(gen.calls[0].tools).toEqual(['urlContext']);
    expect(r.status).toBe('confirmed');
    expect(applyUrlCheck({ ...p1, confidence: 'snippet' as const }, r).confidence).toBe('strona');
  });

  it('blokada strony → poprzedni poziom pewności i komunikat', async () => {
    const [cand] = pickCandidates([p1], []);
    const r = await confirmByUrl(fake(urlBlockedResponse(cand.url)), cand, 'Mysz', 2);
    expect(r.status).toBe('failed');
    const after = applyUrlCheck({ ...p1, confidence: 'snippet' as const }, r);
    expect(after.confidence).toBe('snippet');
    expect(after.urlCheckNote).toBe('nie udało się otworzyć strony – sprawdź link ręcznie');
  });

  it('błąd sieci podczas sprawdzania → „nie udało się otworzyć”; przekroczony limit → przerywa', async () => {
    const [cand] = pickCandidates([p1], []);
    expect((await confirmByUrl(fake(new Error('fetch failed')), cand, 'Mysz', 2)).status).toBe('failed');
    await expect(confirmByUrl(fake(new AiError('quota', 'limit')), cand, 'Mysz', 2)).rejects.toMatchObject({ kind: 'quota' });
  });
});

describe('kurs EUR/PLN', () => {
  it('zwraca kurs, datę i źródło; nierealny kurs → błąd', async () => {
    const r = await fetchExchangeRate(fake({ text: '```json\n{"rate": 4.2512, "date": "2026-11-27", "source": "NBP", "url": "https://nbp.pl"}\n```' }));
    expect(r).toMatchObject({ rate: 4.2512, date: '2026-11-27', source: 'NBP' });
    await expect(fetchExchangeRate(fake({ text: '```json\n{"rate": 42.5}\n```' }))).rejects.toMatchObject({ kind: 'noResults' });
  });
});

describe('klient: błędy i liczniki', () => {
  it('klasyfikacja błędów API', () => {
    expect(classifyError({ status: 400, message: 'API key not valid. Please pass a valid API key.' }).kind).toBe('invalidKey');
    expect(classifyError({ status: 403, message: 'PERMISSION_DENIED' }).kind).toBe('invalidKey');
    expect(classifyError({ status: 429, message: 'Too many requests' }).kind).toBe('quota');
    expect(classifyError(new Error('got status: 429 RESOURCE_EXHAUSTED')).kind).toBe('quota');
    expect(classifyError({ status: 503, message: 'overloaded' }).kind).toBe('server');
    expect(classifyError(new TypeError('Failed to fetch')).kind).toBe('network');
  });

  it('404 – model niedostępny: czytelny komunikat z plikiem konfiguracji', () => {
    const msg = 'models/gemini-3.1-pro-preview is not found for API version v1, or is not supported for generateContent.';
    const e = classifyError({ status: 404, message: msg });
    expect(e.kind).toBe('modelNotFound');
    expect(e.message).toContain('Model niedostępny – zmień nazwę modelu w src/ai/config.ts');
    expect(e.message).toContain('gemini-3.1-pro-preview');
    expect(classifyError(new Error(`got status: 404 Not Found. ${msg}`)).kind).toBe('modelNotFound');
  });

  it('withHooks: licznik, opis czynności i limit z pytaniem', async () => {
    const counted: GenRequest[] = [];
    const labels: string[] = [];
    let allow = true;
    const gen = withHooks(fake({ text: 'a' }, new Error('fetch failed')), {
      beforeCall: () => allow,
      afterCall: (r) => counted.push(r),
      onLabel: (l) => labels.push(l),
    });
    await gen({ role: 'fast', prompt: 'x', tools: ['googleSearch'], label: 'Szukam…' });
    await expect(gen({ role: 'fast', prompt: 'x' })).rejects.toMatchObject({ kind: 'network' });
    allow = false;
    await expect(gen({ role: 'fast', prompt: 'x' })).rejects.toMatchObject({ kind: 'cancelled' });
    expect(counted).toHaveLength(2); // anulowane nie liczy się, nieudane po wysłaniu – tak
    expect(labels).toEqual(['Szukam…']);
  });

  it('brak klucza nie jest liczony jako wywołanie', async () => {
    const counted: GenRequest[] = [];
    const gen = withHooks(fake(new AiError('noKey', 'brak')), { afterCall: (r) => counted.push(r) });
    await expect(gen({ role: 'fast', prompt: 'x' })).rejects.toMatchObject({ kind: 'noKey' });
    expect(counted).toHaveLength(0);
  });
});
