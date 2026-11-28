/**
 * Kalkulator arbitrażu PL → DE.
 * Czyste funkcje TypeScript – bez React, bez AI. Wzory zgodne z SPEC.md, sekcja 4.
 * Wszystkie kwoty na sztukę, w PLN, chyba że nazwa pola kończy się na `Eur`.
 */

export type VatStatus = 'exempt' | 'pl' | 'oss';
export type IncomeTaxForm = 'skala' | 'liniowy' | 'ryczalt';
export type DiscountType = 'amount' | 'percent';

export interface NonEuPurchase {
  /** Liczba pozycji taryfowych w przesyłce. */
  tariffPositions: number;
  /** VAT pobrany przez platformę (IOSS) – już w cenie zakupu. */
  iossVatIncluded: boolean;
  /** Cło wliczone w cenę zakupu. */
  dutyIncluded: boolean;
  /** Dokument importowy wystawiony na mnie (pozwala czynnemu podatnikowi odliczyć VAT importowy). */
  importDocOnMe: boolean;
}

export interface CalcInput {
  // Sprzedaż
  salePriceEur: number;
  customerShippingEur: number;
  commissionPct: number;
  commissionFixedEur: number;
  // Waluta
  exchangeRate: number;
  spreadPct: number;
  // Zakup
  unitPrice: number;
  quantity: number;
  deliveryToMe: number;
  discountType: DiscountType;
  /** Kwota rabatu w PLN (za całe zamówienie) albo procent od ceny × ilość. */
  discountValue: number;
  hasVatInvoice: boolean;
  purchaseVatRatePct: number;
  nonEu?: NonEuPurchase | null;
  // VAT
  vatStatus: VatStatus;
  /** Profil: „stosuję procedurę marży dla towarów używanych”. */
  marginScheme: boolean;
  /**
   * Oferta zakupu kwalifikuje się do procedury marży: towar używany kupiony bez faktury VAT
   * (od osoby prywatnej, z OLX albo z faktura = nie). Dla pozostałych ofert VAT liczony normalnie.
   */
  marginEligiblePurchase: boolean;
  // Wysyłka i zwroty
  shippingToCustomer: number;
  returnRatePct: number;
  returnCost: number;
  unsellablePct: number;
  valueLossPct: number;
  // Koszty stałe
  fixedCostsMonthly: number;
  unitsPerMonth: number;
  // Podatek dochodowy
  incomeTaxForm: IncomeTaxForm;
  incomeTaxRatePct: number;
}

export interface BreakdownLine {
  label: string;
  value: number;
  /** 'plus' – przychód, 'minus' – koszt, 'info' – wartość pomocnicza. */
  kind: 'plus' | 'minus' | 'info';
}

export interface CalcResult {
  /** Czy dla tej oferty zastosowano procedurę marży. */
  marginSchemeApplied: boolean;
  revenueEur: number;
  commissionEur: number;
  payout: number;
  purchaseGross: number;
  vatOut: number;
  vatIn: number;
  purchaseNet: number;
  duty: number;
  importVat: number;
  importVatIsCost: boolean;
  returns: number;
  fixedPerUnit: number;
  shippingToCustomer: number;
  profitBeforeTax: number;
  profitBeforeTaxEur: number;
  netRevenue: number;
  incomeTax: number;
  profitAfterTax: number;
  marginPct: number;
  roiPct: number;
  breakdown: BreakdownLine[];
  notes: string[];
}

export const PL_VAT_RATE = 23;
export const OSS_VAT_RATE = 19;
export const DUTY_PER_POSITION_EUR = 3;
export const DUTY_VALID_FROM = new Date('2026-07-01T00:00:00');
export const DUTY_VALID_TO = new Date('2028-07-01T00:00:00');

/**
 * Czy procedura marży ma zastosowanie: włączona w profilu, tylko przy czynnym VAT lub OSS
 * i tylko dla oferty zakupu, która się kwalifikuje (towar używany bez faktury VAT).
 */
export function usesMarginScheme(vatStatus: VatStatus, marginScheme: boolean, marginEligiblePurchase: boolean): boolean {
  return marginScheme && marginEligiblePurchase && vatStatus !== 'exempt';
}

/** Rabat w PLN za całe zamówienie. */
export function discountAmount(
  unitPrice: number,
  quantity: number,
  type: DiscountType,
  value: number,
): number {
  if (!value || value <= 0) return 0;
  return type === 'percent' ? (unitPrice * quantity * value) / 100 : value;
}

/** Zaokrąglenie do groszy odporne na błędy reprezentacji (np. 239,4875 → 239,49). */
export function round2(x: number): number {
  return Math.round(Number((x * 100).toFixed(6))) / 100;
}

/** Liczba w zapisie polskim (przecinek dziesiętny) do etykiet. */
function plNum(x: number, maxDigits = 2): string {
  return x.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: maxDigits });
}

export function calculate(input: CalcInput): CalcResult {
  const notes: string[] = [];
  const K = input.exchangeRate;
  const qty = Math.max(1, input.quantity);
  const margin = usesMarginScheme(input.vatStatus, input.marginScheme, input.marginEligiblePurchase);
  const vatPayer = input.vatStatus === 'pl' || input.vatStatus === 'oss';

  // 1–3. Przychód, prowizja, wypłata
  const revenueEur = input.salePriceEur + input.customerShippingEur;
  const commissionEur = (revenueEur * input.commissionPct) / 100 + input.commissionFixedEur;
  const payout = (revenueEur - commissionEur) * K * (1 - input.spreadPct / 100);
  const revenuePln = revenueEur * K;

  // 4. Koszt zakupu brutto
  const discount = discountAmount(input.unitPrice, qty, input.discountType, input.discountValue);
  const purchaseGross = (input.unitPrice * qty + input.deliveryToMe - discount) / qty;

  // 5. VAT należny
  let vatOut = 0;
  if (margin) {
    const M = revenuePln - purchaseGross;
    vatOut = (Math.max(0, M) * PL_VAT_RATE) / (100 + PL_VAT_RATE);
    notes.push('Warunki stosowania procedury marży skonsultuj z księgowym.');
  } else if (input.vatStatus === 'pl') {
    vatOut = (revenuePln * PL_VAT_RATE) / (100 + PL_VAT_RATE);
  } else if (input.vatStatus === 'oss') {
    vatOut = (revenuePln * OSS_VAT_RATE) / (100 + OSS_VAT_RATE);
  }

  // 6. VAT naliczony – tylko czynny VAT / OSS, z fakturą, poza procedurą marży, zakup w UE
  let vatIn = 0;
  if (vatPayer && !margin && input.hasVatInvoice && !input.nonEu) {
    const s = input.purchaseVatRatePct;
    vatIn = (purchaseGross * s) / (100 + s);
  }

  // 7. Koszt zakupu netto
  const purchaseNet = purchaseGross - vatIn;

  // 8. Zakup spoza UE
  let duty = 0;
  let importVat = 0;
  let importVatIsCost = false;
  if (input.nonEu) {
    const ne = input.nonEu;
    if (!ne.dutyIncluded) {
      duty = (DUTY_PER_POSITION_EUR * K * Math.max(0, ne.tariffPositions)) / qty;
    }
    if (ne.iossVatIncluded) {
      notes.push('VAT pobrany przez platformę (IOSS) jest w cenie zakupu i stanowi koszt – nie podlega odliczeniu.');
    } else {
      importVat = ((purchaseGross + duty) * PL_VAT_RATE) / 100;
      if (vatPayer && ne.importDocOnMe) {
        importVatIsCost = false;
        notes.push('VAT importowy odliczany (czynny podatnik VAT z dokumentem importowym na siebie) – koszt 0.');
      } else {
        importVatIsCost = true;
      }
    }
  }
  const importVatCost = importVatIsCost ? importVat : 0;

  // 9. Zwroty
  const returns =
    (input.returnRatePct / 100) *
    (input.returnCost + (input.unsellablePct / 100) * (input.valueLossPct / 100) * purchaseNet);

  // 10. Koszty stałe
  const fixedPerUnit = input.unitsPerMonth > 0 ? input.fixedCostsMonthly / input.unitsPerMonth : 0;

  // 11. Zysk przed podatkiem dochodowym
  const profitBeforeTax =
    payout - vatOut - purchaseNet - duty - importVatCost - input.shippingToCustomer - returns - fixedPerUnit;

  // 12. Przychód netto
  const netRevenue = revenuePln - vatOut;

  // 13. Podatek dochodowy
  const rate = input.incomeTaxRatePct / 100;
  const incomeTax =
    input.incomeTaxForm === 'ryczalt' ? Math.max(0, netRevenue) * rate : Math.max(0, profitBeforeTax) * rate;
  const profitAfterTax = profitBeforeTax - incomeTax;

  // 14. Marża i ROI
  const marginPct = netRevenue !== 0 ? (profitBeforeTax / netRevenue) * 100 : 0;
  const invested = purchaseNet + duty + importVatCost;
  const roiPct = invested !== 0 ? (profitBeforeTax / invested) * 100 : 0;

  const breakdown: BreakdownLine[] = [
    { label: `Przychód brutto (${plNum(revenueEur)} € × ${plNum(K, 4)})`, value: revenuePln, kind: 'info' },
    { label: `Prowizja platformy (${plNum(commissionEur)} €)`, value: commissionEur * K, kind: 'info' },
    { label: `Wypłata z platformy (po prowizji i spreadzie ${input.spreadPct}%)`, value: payout, kind: 'plus' },
    { label: margin ? 'VAT należny (procedura marży, 23/123 od marży)' : 'VAT należny', value: vatOut, kind: 'minus' },
    { label: 'Koszt zakupu brutto (z dostawą, po rabacie)', value: purchaseGross, kind: 'info' },
    { label: 'VAT naliczony (odliczony od zakupu)', value: vatIn, kind: 'info' },
    { label: 'Koszt zakupu netto', value: purchaseNet, kind: 'minus' },
  ];
  if (input.nonEu) {
    breakdown.push({ label: 'Cło', value: duty, kind: 'minus' });
    breakdown.push({
      label: importVatIsCost ? 'VAT importowy (koszt)' : 'VAT importowy (odliczany / brak)',
      value: importVatCost,
      kind: 'minus',
    });
  }
  breakdown.push(
    { label: 'Wysyłka do klienta', value: input.shippingToCustomer, kind: 'minus' },
    { label: 'Zwroty (na sztukę)', value: returns, kind: 'minus' },
    { label: 'Koszty stałe (na sztukę)', value: fixedPerUnit, kind: 'minus' },
    { label: 'Zysk przed podatkiem dochodowym', value: profitBeforeTax, kind: 'info' },
    {
      label: `Podatek dochodowy (${input.incomeTaxForm === 'ryczalt' ? 'od przychodu' : 'od zysku'}, ${input.incomeTaxRatePct}%)`,
      value: incomeTax,
      kind: 'minus',
    },
    { label: 'Zysk po podatku dochodowym (orientacyjnie)', value: profitAfterTax, kind: 'info' },
  );

  return {
    marginSchemeApplied: margin,
    revenueEur,
    commissionEur,
    payout,
    purchaseGross,
    vatOut,
    vatIn,
    purchaseNet,
    duty,
    importVat,
    importVatIsCost,
    returns,
    fixedPerUnit,
    shippingToCustomer: input.shippingToCustomer,
    profitBeforeTax,
    profitBeforeTaxEur: profitBeforeTax / K,
    netRevenue,
    incomeTax,
    profitAfterTax,
    marginPct,
    roiPct,
    breakdown,
    notes,
  };
}

/**
 * Najniższa cena sprzedaży brutto (EUR, bez wysyłki płaconej przez klienta) spełniająca warunek.
 * Wyszukiwanie binarne – zakłada, że warunek jest monotoniczny względem ceny.
 * Zwraca null, gdy warunek nie jest spełniony nawet przy `hi`.
 */
export function findMinPrice(
  input: CalcInput,
  predicate: (r: CalcResult) => boolean,
  hi = 100_000,
): number | null {
  const at = (p: number) => predicate(calculate({ ...input, salePriceEur: p }));
  if (at(0)) return 0;
  if (!at(hi)) return null;
  let lo = 0;
  for (let i = 0; i < 100 && hi - lo > 1e-9; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Próg rentowności: najniższa cena sprzedaży brutto w EUR, przy której zysk przed podatkiem ≥ 0. */
export function breakEvenPrice(input: CalcInput): number | null {
  return findMinPrice(input, (r) => r.profitBeforeTax >= 0);
}

/** Cena sprzedaży brutto (EUR) zapewniająca co najmniej zadaną marżę %. */
export function minMarginPrice(input: CalcInput, minMarginPct: number): number | null {
  return findMinPrice(input, (r) => r.netRevenue > 0 && r.marginPct >= minMarginPct);
}

export interface PriceSuggestion {
  /** Cena „lekko poniżej konkurencji” (całkowita, z wysyłką). */
  undercutTotalEur: number;
  /** Cena całkowita (z wysyłką) wymagana przez minimalną marżę, null gdy nieosiągalna. */
  minMarginTotalEur: number | null;
  /** Proponowana cena całkowita (z wysyłką). */
  proposedTotalEur: number | null;
  /** true, gdy minimalna marża wymaga ceny wyższej niż najtańsza konkurencja. */
  cannotCompete: boolean;
}

/**
 * Proponowana cena sprzedaży: lekko poniżej najtańszej konkurencji (cena z wysyłką),
 * ale nie niżej niż cena zapewniająca minimalną marżę.
 */
export function suggestPrice(
  input: CalcInput,
  competitorTotalEur: number,
  undercutPct: number,
  minMarginPct: number,
): PriceSuggestion {
  const undercutTotalEur = competitorTotalEur * (1 - undercutPct / 100);
  const mm = minMarginPrice(input, minMarginPct);
  const minMarginTotalEur = mm === null ? null : mm + input.customerShippingEur;
  if (minMarginTotalEur === null) {
    return { undercutTotalEur, minMarginTotalEur, proposedTotalEur: null, cannotCompete: true };
  }
  const proposedTotalEur = Math.max(undercutTotalEur, minMarginTotalEur);
  return {
    undercutTotalEur,
    minMarginTotalEur,
    proposedTotalEur,
    cannotCompete: minMarginTotalEur > competitorTotalEur,
  };
}

/** Ostrzeżenie o stawce celnej, gdy data jest poza okresem obowiązywania 3 € / pozycję. */
export function dutyWarning(now: Date = new Date()): string | null {
  if (now < DUTY_VALID_FROM || now >= DUTY_VALID_TO) {
    return 'Stawka 3 € za pozycję taryfową obowiązuje od 1.07.2026 do 1.07.2028 – sprawdź aktualne stawki celne.';
  }
  return null;
}
