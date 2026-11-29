import { describe, expect, it } from 'vitest';
import { defaultProduct, defaultProfile, defaultSettings, emptyPurchase, emptySale } from './defaults';
import { ageLabel, buildCombinations, confirmPrice, countUnverified, isMarginEligible, marginColor, marketAvailability, productFlags } from './rules';
import { round2 } from '../calc/calculator';

describe('dostępność rynków wg profilu', () => {
  it('Kaufland.de wymaga działalności, VAT-UE i LUCID', () => {
    const a = marketAvailability('kaufland', defaultProfile);
    expect(a.available).toBe(false);
    expect(a.reasons).toHaveLength(3);
    const ok = marketAvailability('kaufland', { ...defaultProfile, businessForm: 'jdg', hasVatEu: true, hasLucid: true });
    expect(ok.available).toBe(true);
  });

  it('Amazon.de wymaga LUCID, eBay.de dostępny zawsze', () => {
    expect(marketAvailability('amazon', defaultProfile).available).toBe(false);
    expect(marketAvailability('amazon', { ...defaultProfile, hasLucid: true }).available).toBe(true);
    expect(marketAvailability('ebay', defaultProfile).available).toBe(true);
  });
});

describe('flagi produktu', () => {
  it('elektronika bez ElektroG i baterie bez BattG na czerwono, spełnione na zielono', () => {
    const p = { ...defaultProduct, hasElectronics: true, hasBatteries: true };
    const red = productFlags(p, defaultProfile).filter((f) => f.level === 'red');
    expect(red).toHaveLength(2);
    const green = productFlags(p, { ...defaultProfile, hasElektroG: true, hasBattG: true }).filter((f) => f.level === 'red');
    expect(green).toHaveLength(0);
  });
});

describe('tabela kombinacji', () => {
  const product = { ...defaultProduct, markets: ['ebay' as const] };
  const cheap = { ...emptyPurchase('allegro'), unitPrice: 100 };
  const pricey = { ...emptyPurchase('ceneo'), unitPrice: 150 };
  const unverified = { ...emptyPurchase('olx'), unitPrice: 50, confidence: 'niezweryfikowana' as const };
  const sale = { ...emptySale('ebay'), competitorPriceEur: 65 };

  it('sortuje wg zysku; niezweryfikowane (gdy pokazywane) na końcu', () => {
    const c = buildCombinations([pricey, unverified, cheap], [sale], product, defaultProfile, { ...defaultSettings, includeUnverified: true });
    expect(c.map((x) => x.purchase.source)).toEqual(['allegro', 'ceneo', 'olx']);
  });

  it('pomija odrzucone oferty i niedostępne rynki', () => {
    const amazon = { ...emptySale('amazon'), competitorPriceEur: 70 };
    const c = buildCombinations(
      [{ ...cheap, rejected: true }, pricey],
      [sale, amazon],
      { ...product, markets: ['ebay', 'amazon'] },
      defaultProfile,
      defaultSettings,
    );
    expect(c).toHaveLength(1);
    expect(c[0].sale.market).toBe('ebay');
  });

  it('cena użyta: −1% od konkurencji albo własna cena', () => {
    const [c1] = buildCombinations([cheap], [sale], product, defaultProfile, defaultSettings);
    expect(c1.priceUsedEur).toBeCloseTo(64.35, 10);
    const [c2] = buildCombinations([cheap], [{ ...sale, myPriceEur: 70 }], product, defaultProfile, defaultSettings);
    expect(c2.priceUsedEur).toBe(70);
    expect(c2.priceSource).toBe('moja');
  });

  it('dwa warianty: z rabatem i bez', () => {
    const [c] = buildCombinations([cheap], [sale], { ...product, discountValue: 10 }, defaultProfile, defaultSettings);
    expect(c.withDiscount).not.toBeNull();
    expect(c.withDiscount!.profitBeforeTax - c.withoutDiscount.profitBeforeTax).toBeCloseTo(10 * (1 + 0.05 * 0.2 * 0.3), 6); // rabat obniża też koszt zwrotów
  });
});

describe('pomocnicze', () => {
  it('kolory marży', () => {
    expect(marginColor(30, defaultSettings)).toBe('green');
    expect(marginColor(15, defaultSettings)).toBe('yellow');
    expect(marginColor(5, defaultSettings)).toBe('red');
  });
  it('wiek ceny', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    expect(ageLabel('2026-11-27T10:00:00Z', now)).toBe('2 h temu');
    expect(ageLabel('2026-11-27T11:55:00Z', now)).toBe('5 min temu');
  });
});

describe('procedura marży tylko dla kwalifikującej się oferty zakupu', () => {
  // Profil: czynny VAT PL + włączona procedura marży, ryczałt 3% (jak przypadek C).
  const profile = { ...defaultProfile, businessForm: 'jdg' as const, vatStatus: 'pl' as const, marginScheme: true, incomeTaxForm: 'ryczalt' as const, incomeTaxRatePct: 3 };
  const settings = { ...defaultSettings, returnRatePct: 10 };
  const product = { ...defaultProduct, markets: ['ebay' as const] };
  const sale = { ...emptySale('ebay'), competitorPriceEur: 65, myPriceEur: 65 };
  const revenuePln = 65 * 4.25;

  it('nowy towar z fakturą przy włączonej procedurze marży → zwykły VAT 23/123 i odliczenie VAT z faktury', () => {
    const offer = { ...emptyPurchase('sklepypl'), unitPrice: 150, condition: 'nowy' as const, sellerType: 'firma' as const, vatInvoice: 'tak' as const };
    const [c] = buildCombinations([offer], [sale], product, profile, settings);
    const r = c.withoutDiscount;
    expect(r.marginSchemeApplied).toBe(false);
    expect(r.vatOut).toBeCloseTo((revenuePln * 23) / 123, 10);
    expect(round2(r.vatOut)).toBe(51.66);
    expect(r.vatIn).toBeCloseTo((150 * 23) / 123, 10);
  });

  it('nowy towar z fakturą przy profilu OSS i włączonej procedurze marży → VAT niemiecki 19/119', () => {
    const offer = { ...emptyPurchase('sklepypl'), unitPrice: 150, condition: 'nowy' as const, sellerType: 'firma' as const, vatInvoice: 'tak' as const };
    const [c] = buildCombinations([offer], [sale], product, { ...profile, vatStatus: 'oss' }, settings);
    expect(c.withoutDiscount.marginSchemeApplied).toBe(false);
    expect(c.withoutDiscount.vatOut).toBeCloseTo((revenuePln * 19) / 119, 10);
  });

  it('towar używany od osoby prywatnej → procedura marży (wynik jak przypadek C: 36,98 zł)', () => {
    const offer = { ...emptyPurchase('allegro'), unitPrice: 150, condition: 'uzywany' as const, sellerType: 'prywatna' as const, vatInvoice: 'brak' as const };
    const [c] = buildCombinations([offer], [sale], product, profile, settings);
    const r = c.withoutDiscount;
    expect(r.marginSchemeApplied).toBe(true);
    expect(round2(r.vatOut)).toBe(23.61);
    expect(r.vatIn).toBe(0);
    expect(round2(r.profitBeforeTax)).toBe(36.98);
    expect(round2(r.incomeTax)).toBe(7.58);
  });

  it('w jednej tabeli: oferta używana prywatna w procedurze marży, oferta nowa z fakturą ze zwykłym VAT', () => {
    const used = { ...emptyPurchase('olx'), unitPrice: 150, condition: 'uzywany' as const };
    const fresh = { ...emptyPurchase('sklepypl'), unitPrice: 150, condition: 'nowy' as const, sellerType: 'firma' as const, vatInvoice: 'tak' as const };
    const combos = buildCombinations([used, fresh], [sale], product, profile, settings);
    const bySource = Object.fromEntries(combos.map((c) => [c.purchase.source, c.withoutDiscount.marginSchemeApplied]));
    expect(bySource).toEqual({ olx: true, sklepypl: false });
  });

  it('kwalifikacja oferty: używany + (osoba prywatna | OLX | faktura = nie)', () => {
    const base = { condition: 'uzywany' as const, sellerType: 'firma' as const, source: 'allegro', vatInvoice: 'tak' as const };
    expect(isMarginEligible({ ...base, sellerType: 'prywatna' })).toBe(true);
    expect(isMarginEligible({ ...base, source: 'olx' })).toBe(true);
    expect(isMarginEligible({ ...base, vatInvoice: 'nie' })).toBe(true);
    expect(isMarginEligible(base)).toBe(false); // używany z fakturą
    expect(isMarginEligible({ ...base, vatInvoice: 'brak' })).toBe(false); // brak danych o fakturze
    expect(isMarginEligible({ ...base, condition: 'nowy', sellerType: 'prywatna' })).toBe(false); // nowy
  });
});

describe('cena wymagana przez minimalną marżę wyższa niż konkurencja', () => {
  const product = { ...defaultProduct, markets: ['ebay' as const] };
  const offer = { ...emptyPurchase('allegro'), unitPrice: 200 };

  it('oznacza kombinację, gdy cena liczona z konkurencji', () => {
    const [c] = buildCombinations([offer], [{ ...emptySale('ebay'), competitorPriceEur: 65 }], product, defaultProfile, defaultSettings);
    expect(c.suggestion!.cannotCompete).toBe(true);
    expect(c.suggestion!.minMarginTotalEur!).toBeGreaterThan(65);
  });

  it('oznacza kombinację także, gdy wpisana jest moja cena', () => {
    const [c] = buildCombinations([offer], [{ ...emptySale('ebay'), competitorPriceEur: 65, myPriceEur: 80 }], product, defaultProfile, defaultSettings);
    expect(c.priceSource).toBe('moja');
    expect(c.suggestion!.cannotCompete).toBe(true);
  });
});

describe('ceny niezweryfikowane poza tabelą wyników', () => {
  const product = { ...defaultProduct, markets: ['ebay' as const] };
  const verified = { ...emptyPurchase('allegro'), unitPrice: 100, confidence: 'snippet' as const };
  const unverified = { ...emptyPurchase('ceneo'), unitPrice: 50, confidence: 'niezweryfikowana' as const };
  const sale = { ...emptySale('ebay'), competitorPriceEur: 65, confidence: 'strona' as const };
  const unverifiedSale = { ...emptySale('ebay'), competitorPriceEur: 80, confidence: 'niezweryfikowana' as const };

  it('domyślnie pomija oferty zakupu i sprzedaży z ceną niezweryfikowaną', () => {
    const c = buildCombinations([verified, unverified], [sale, unverifiedSale], product, defaultProfile, defaultSettings);
    expect(c).toHaveLength(1);
    expect(c[0].purchase.source).toBe('allegro');
    expect(c[0].sale.competitorPriceEur).toBe(65);
  });

  it('po „potwierdzam cenę” oferta trafia do tabeli jako wpisana ręcznie', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    const confirmed = confirmPrice(unverified, now);
    expect(confirmed).toMatchObject({ confidence: 'reczna', enteredAt: now.toISOString(), verifyNote: 'cena potwierdzona ręcznie' });
    const c = buildCombinations([verified, confirmed], [sale], product, defaultProfile, defaultSettings);
    expect(c.map((x) => x.purchase.source).sort()).toEqual(['allegro', 'ceneo']);
    expect(c.every((x) => !x.unverified)).toBe(true);
  });

  it('opcja „pokaż też niezweryfikowane”: są w tabeli, oznaczone i na końcu', () => {
    const c = buildCombinations([unverified, verified], [sale], product, defaultProfile, { ...defaultSettings, includeUnverified: true });
    expect(c.map((x) => [x.purchase.source, x.unverified])).toEqual([
      ['allegro', false],
      ['ceneo', true],
    ]);
  });

  it('licznik ofert czekających na potwierdzenie (bez odrzuconych i bez ceny)', () => {
    const noPrice = { ...emptyPurchase('olx'), confidence: 'niezweryfikowana' as const };
    const rejected = { ...unverified, rejected: true };
    expect(countUnverified([verified, unverified, noPrice, rejected], [sale, unverifiedSale])).toBe(2);
  });
});
