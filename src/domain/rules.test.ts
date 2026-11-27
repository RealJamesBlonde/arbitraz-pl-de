import { describe, expect, it } from 'vitest';
import { defaultProduct, defaultProfile, defaultSettings, emptyPurchase, emptySale } from './defaults';
import { ageLabel, buildCombinations, marginColor, marketAvailability, productFlags } from './rules';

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

  it('sortuje wg zysku, niezweryfikowane na końcu', () => {
    const c = buildCombinations([pricey, unverified, cheap], [sale], product, defaultProfile, defaultSettings);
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
