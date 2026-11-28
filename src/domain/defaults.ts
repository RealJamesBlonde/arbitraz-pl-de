import { DEFAULT_CACHE_HOURS, DEFAULT_PRICE_TOLERANCE_PCT } from '../ai/config';
import type { AiSettings, CalcSettings, ProductForm, PurchaseOffer, SaleOffer, SellerProfile, Market } from './types';

/** Data, na którą opisano wymogi platform i domyślne prowizje. */
export const KNOWLEDGE_DATE = '27.11.2026';

export const defaultProfile: SellerProfile = {
  businessForm: 'nierejestrowana',
  vatStatus: 'exempt',
  marginScheme: false,
  euDistanceThresholdEur: 10_000,
  incomeTaxForm: 'skala',
  incomeTaxRatePct: 12,
  hasVatEu: false,
  hasLucid: false,
  hasElektroG: false,
  hasBattG: false,
  hasImpressum: false,
  accounts: { ebay: false, kaufland: false, amazon: false },
  fixedCostsMonthly: 0,
  unitsPerMonth: 20,
};

/** Domyślne prowizje – przybliżone, do sprawdzenia w cennikach platform. */
export const defaultFees: Record<Market, { pct: number; fixedEur: number }> = {
  ebay: { pct: 11, fixedEur: 0.35 },
  kaufland: { pct: 10.5, fixedEur: 0 },
  amazon: { pct: 15, fixedEur: 0 },
};

export const defaultSettings: CalcSettings = {
  exchangeRate: 4.25,
  exchangeRateDate: '',
  spreadPct: 2,
  eurAccount: false,
  shippingToCustomer: 25,
  customerShippingEur: 0,
  fees: structuredClone(defaultFees),
  returnRatePct: 5,
  returnCost: 30,
  unsellablePct: 20,
  valueLossPct: 30,
  minMarginPct: 15,
  undercutPct: 1,
  greenFromPct: 25,
  yellowFromPct: 10,
};

export const defaultProduct: ProductForm = {
  name: '',
  ean: '',
  link: '',
  condition: 'nowy',
  quantity: 1,
  markets: ['ebay'],
  sources: ['allegro', 'ceneo', 'sklepypl'],
  hasElectronics: false,
  hasBatteries: false,
  discountType: 'amount',
  discountValue: 0,
  discountRecurring: false,
};

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function emptyPurchase(source: string): PurchaseOffer {
  return {
    id: newId(),
    source,
    seller: '',
    unitPrice: null,
    deliveryToMe: 0,
    condition: 'nowy',
    link: '',
    sellerType: 'brak',
    vatInvoice: 'brak',
    purchaseVatRatePct: 23,
    tariffPositions: 1,
    ioss: 'brak',
    dutyIncluded: false,
    importDocOnMe: false,
    confidence: 'reczna',
    enteredAt: new Date().toISOString(),
    rejected: false,
  };
}

export function emptySale(market: Market): SaleOffer {
  return {
    id: newId(),
    market,
    competitorPriceEur: null,
    myPriceEur: null,
    offersCount: 'brak danych',
    idealoEur: null,
    link: '',
    demand: 'brak',
    demandNote: '',
    confidence: 'reczna',
    enteredAt: new Date().toISOString(),
    rejected: false,
  };
}


/**
 * Cache domyślnie WYŁĄCZONY: archiwalna wersja warunków Gemini API (XI 2025) zabraniała cache'owania Grounded Results,
 * a aktualnej treści nie udało się potwierdzić – użytkownik włącza świadomie po sprawdzeniu warunków.
 */
export const defaultAi: AiSettings = {
  apiKey: '',
  monthlyLimit: null,
  cacheEnabled: false,
  cacheHours: DEFAULT_CACHE_HOURS,
  priceTolerancePct: DEFAULT_PRICE_TOLERANCE_PCT,
  urlCheck: true,
};
