import type { CalcInput } from '../calc/calculator';
import { calculate, breakEvenPrice, suggestPrice, type CalcResult, type PriceSuggestion } from '../calc/calculator';
import { SOURCES, type CalcSettings, type Market, type ProductForm, type PurchaseOffer, type SaleOffer, type SellerProfile } from './types';

export interface Availability {
  available: boolean;
  /** Brakujące wymogi blokujące sprzedaż. */
  reasons: string[];
  /** Ostrzeżenia, które nie blokują. */
  warnings: string[];
}

/** Dostępność rynku wg profilu sprzedawcy (stan wiedzy – patrz KNOWLEDGE_DATE). */
export function marketAvailability(market: Market, p: SellerProfile): Availability {
  const reasons: string[] = [];
  const warnings: string[] = [];
  if (market === 'kaufland') {
    if (p.businessForm === 'nierejestrowana') reasons.push('Kaufland.de wymaga zarejestrowanej działalności');
    if (!p.hasVatEu) reasons.push('Kaufland.de wymaga numeru VAT-UE');
    if (!p.hasLucid) reasons.push('Kaufland.de wymaga rejestracji LUCID');
  }
  if (market === 'amazon') {
    if (!p.hasLucid) reasons.push('Amazon.de weryfikuje numer LUCID przy sprzedaży do Niemiec');
  }
  if (!p.accounts[market]) warnings.push('Brak konta sprzedawcy na tej platformie');
  return { available: reasons.length === 0, reasons, warnings };
}

export interface ProductFlag {
  level: 'red' | 'yellow' | 'green';
  text: string;
}

/** Flagi wynikające z cech produktu wpisanych ręcznie i profilu. */
export function productFlags(product: ProductForm, p: SellerProfile): ProductFlag[] {
  const flags: ProductFlag[] = [];
  if (product.hasElectronics) {
    flags.push(
      p.hasElektroG
        ? { level: 'green', text: 'ElektroG/WEEE – spełnione (rejestracja w profilu)' }
        : { level: 'red', text: 'Elektronika bez rejestracji ElektroG (stiftung ear / przedstawiciel w DE)' },
    );
  }
  if (product.hasBatteries) {
    flags.push(
      p.hasBattG
        ? { level: 'green', text: 'BattG – spełnione (rejestracja w profilu)' }
        : { level: 'red', text: 'Produkt z bateriami bez rejestracji BattG' },
    );
  }
  flags.push(
    p.hasLucid
      ? { level: 'green', text: 'LUCID (VerpackG) – spełnione' }
      : { level: 'yellow', text: 'Opakowania: wymagana rejestracja w LUCID (VerpackG)' },
  );
  if (p.businessForm !== 'nierejestrowana' || p.vatStatus !== 'exempt') {
    flags.push(
      p.hasImpressum
        ? { level: 'green', text: 'Impressum i Widerrufsbelehrung – spełnione' }
        : {
            level: 'yellow',
            text: 'Sprzedawca firmowy: wymagane Impressum i Widerrufsbelehrung po niemiecku (błędy grożą Abmahnung)',
          },
    );
  }
  if (product.condition === 'uzywany') {
    flags.push({ level: 'yellow', text: 'Towar używany – porównanie cen jest mniej wiarygodne' });
  }
  return flags;
}

/**
 * Oferta kwalifikuje się do procedury marży: stan „używany” i brak faktury VAT
 * (sprzedawca – osoba prywatna, źródło OLX albo faktura VAT = „nie”).
 * „Brak danych” o fakturze u sprzedawcy, który nie jest osobą prywatną, NIE kwalifikuje się.
 */
export function isMarginEligible(o: Pick<PurchaseOffer, 'condition' | 'sellerType' | 'source' | 'vatInvoice'>): boolean {
  const noInvoice = o.sellerType === 'prywatna' || o.source === 'olx' || o.vatInvoice === 'nie';
  return o.condition === 'uzywany' && noInvoice;
}

export function isNonEuSource(source: string): boolean {
  return SOURCES.find((s) => s.id === source)?.nonEu === true;
}

/** Dane wejściowe kalkulatora dla pary oferta zakupu × rynek. */
export function buildCalcInput(args: {
  purchase: PurchaseOffer;
  market: Market;
  totalPriceEur: number;
  product: ProductForm;
  profile: SellerProfile;
  settings: CalcSettings;
  withDiscount: boolean;
}): CalcInput {
  const { purchase, market, totalPriceEur, product, profile, settings, withDiscount } = args;
  const fees = settings.fees[market];
  const nonEu = isNonEuSource(purchase.source);
  return {
    salePriceEur: totalPriceEur - settings.customerShippingEur,
    customerShippingEur: settings.customerShippingEur,
    commissionPct: fees.pct,
    commissionFixedEur: fees.fixedEur,
    exchangeRate: settings.exchangeRate,
    spreadPct: settings.eurAccount ? 0 : settings.spreadPct,
    unitPrice: purchase.unitPrice ?? 0,
    quantity: Math.max(1, product.quantity),
    deliveryToMe: purchase.deliveryToMe,
    discountType: product.discountType,
    discountValue: withDiscount ? product.discountValue : 0,
    hasVatInvoice: purchase.vatInvoice === 'tak' && purchase.sellerType !== 'prywatna' && purchase.source !== 'olx',
    purchaseVatRatePct: purchase.purchaseVatRatePct,
    nonEu: nonEu
      ? {
          tariffPositions: purchase.tariffPositions,
          iossVatIncluded: purchase.ioss === 'tak',
          dutyIncluded: purchase.dutyIncluded,
          importDocOnMe: purchase.importDocOnMe,
        }
      : null,
    vatStatus: profile.vatStatus,
    marginScheme: profile.marginScheme,
    marginEligiblePurchase: isMarginEligible(purchase),
    shippingToCustomer: settings.shippingToCustomer,
    returnRatePct: settings.returnRatePct,
    returnCost: settings.returnCost,
    unsellablePct: settings.unsellablePct,
    valueLossPct: settings.valueLossPct,
    fixedCostsMonthly: profile.fixedCostsMonthly,
    unitsPerMonth: profile.unitsPerMonth,
    incomeTaxForm: profile.incomeTaxForm,
    incomeTaxRatePct: profile.incomeTaxRatePct,
  };
}

export interface Combination {
  key: string;
  purchase: PurchaseOffer;
  sale: SaleOffer;
  /** Cena całkowita (z wysyłką) użyta w kalkulacji, EUR. */
  priceUsedEur: number;
  priceSource: 'moja' | 'konkurencja';
  suggestion: PriceSuggestion | null;
  withoutDiscount: CalcResult;
  withDiscount: CalcResult | null;
  breakEvenEur: number | null;
  unverified: boolean;
  /** Najstarsza data wpisu ceny w tej kombinacji. */
  oldestEntry: string;
}

/**
 * Tabela kombinacji „kup tu → sprzedaj tam”.
 * Cena sprzedaży: własna (jeśli wpisana) albo cena lekko poniżej najtańszej konkurencji.
 * Sortowanie: zweryfikowane przed niezweryfikowanymi, potem wg zysku przed podatkiem (wariant bez rabatu).
 */
export function buildCombinations(
  purchases: PurchaseOffer[],
  sales: SaleOffer[],
  product: ProductForm,
  profile: SellerProfile,
  settings: CalcSettings,
): Combination[] {
  const combos: Combination[] = [];
  const hasDiscount = product.discountValue > 0;
  for (const purchase of purchases) {
    if (purchase.rejected || purchase.unitPrice === null || !(purchase.unitPrice > 0)) continue;
    if (!includeOffer(purchase, settings)) continue;
    for (const sale of sales) {
      if (sale.rejected) continue;
      if (!includeOffer(sale, settings)) continue;
      if (!product.markets.includes(sale.market)) continue;
      if (!marketAvailability(sale.market, profile).available) continue;
      const comp = sale.competitorPriceEur;
      const mine = sale.myPriceEur;
      if (!(mine && mine > 0) && !(comp && comp > 0)) continue;

      const base = { purchase, market: sale.market, product, profile, settings };
      const probe = buildCalcInput({ ...base, totalPriceEur: 0, withDiscount: false });
      const suggestion = comp && comp > 0 ? suggestPrice(probe, comp, settings.undercutPct, settings.minMarginPct) : null;

      const priceUsedEur = mine && mine > 0 ? mine : suggestion!.undercutTotalEur;
      const inputNo = buildCalcInput({ ...base, totalPriceEur: priceUsedEur, withDiscount: false });
      const withoutDiscount = calculate(inputNo);
      const withDiscount = hasDiscount
        ? calculate(buildCalcInput({ ...base, totalPriceEur: priceUsedEur, withDiscount: true }))
        : null;
      const be = breakEvenPrice(inputNo);
      const unverified = purchase.confidence === 'niezweryfikowana' || sale.confidence === 'niezweryfikowana';
      combos.push({
        key: `${purchase.id}-${sale.id}`,
        purchase,
        sale,
        priceUsedEur,
        priceSource: mine && mine > 0 ? 'moja' : 'konkurencja',
        suggestion,
        withoutDiscount,
        withDiscount,
        breakEvenEur: be === null ? null : be + settings.customerShippingEur,
        unverified,
        oldestEntry: purchase.enteredAt < sale.enteredAt ? purchase.enteredAt : sale.enteredAt,
      });
    }
  }
  combos.sort((a, b) => {
    if (a.unverified !== b.unverified) return a.unverified ? 1 : -1;
    return b.withoutDiscount.profitBeforeTax - a.withoutDiscount.profitBeforeTax;
  });
  return combos;
}

/**
 * Ceny „niezweryfikowane” domyślnie NIE trafiają do tabeli wyników – dopiero gdy użytkownik
 * wpisze lub potwierdzi cenę (status zmienia się na „wpisana ręcznie”) albo włączy ich pokazywanie.
 */
export function includeOffer(o: { confidence: string }, settings: CalcSettings): boolean {
  return o.confidence !== 'niezweryfikowana' || settings.includeUnverified === true;
}

/** Liczba nieodrzuconych ofert z ceną, które czekają na potwierdzenie ceny. */
export function countUnverified(purchases: PurchaseOffer[], sales: SaleOffer[]): number {
  return (
    purchases.filter((o) => !o.rejected && o.confidence === 'niezweryfikowana' && (o.unitPrice ?? 0) > 0).length +
    sales.filter((o) => !o.rejected && o.confidence === 'niezweryfikowana' && (o.competitorPriceEur ?? 0) > 0).length
  );
}

/** „Potwierdzam cenę”: człowiek zatwierdza cenę podpowiedzianą przez AI. */
export function confirmPrice<T extends PurchaseOffer | SaleOffer>(o: T, now: Date = new Date()): T {
  return {
    ...o,
    confidence: 'reczna',
    enteredAt: now.toISOString(),
    verifyNote: 'cena potwierdzona ręcznie',
    fromCache: false,
  };
}

export function marginColor(marginPct: number, s: CalcSettings): 'green' | 'yellow' | 'red' {
  if (marginPct > s.greenFromPct) return 'green';
  if (marginPct >= s.yellowFromPct) return 'yellow';
  return 'red';
}

/** „2 h temu”, „5 min temu” itp. */
export function ageLabel(iso: string, now: Date = new Date()): string {
  const diffMin = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (diffMin < 1) return 'przed chwilą';
  if (diffMin < 60) return `${diffMin} min temu`;
  const h = Math.round(diffMin / 60);
  if (h < 48) return `${h} h temu`;
  return `${Math.round(h / 24)} dni temu`;
}

/** Domyślna stawka podatku dochodowego dla formy opodatkowania. */
export function defaultIncomeTaxRate(form: SellerProfile['incomeTaxForm']): number {
  return form === 'ryczalt' ? 3 : form === 'liniowy' ? 19 : 12;
}
