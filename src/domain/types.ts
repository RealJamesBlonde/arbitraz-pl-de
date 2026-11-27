import type { DiscountType, IncomeTaxForm, VatStatus } from '../calc/calculator';

export type BusinessForm = 'nierejestrowana' | 'jdg' | 'spolka';
export type Market = 'ebay' | 'kaufland' | 'amazon';
export type Condition = 'nowy' | 'uzywany';
export type TriState = 'tak' | 'nie' | 'brak';
export type SellerType = 'firma' | 'prywatna' | 'brak';
export type Demand = 'wysoki' | 'sredni' | 'niski' | 'brak';
export type Confidence = 'strona' | 'snippet' | 'niezweryfikowana' | 'reczna';

export const MARKETS: { id: Market; label: string }[] = [
  { id: 'ebay', label: 'eBay.de' },
  { id: 'kaufland', label: 'Kaufland.de' },
  { id: 'amazon', label: 'Amazon.de' },
];

export const SOURCES: { id: string; label: string; nonEu?: boolean; optional?: boolean }[] = [
  { id: 'allegro', label: 'Allegro' },
  { id: 'ceneo', label: 'Ceneo' },
  { id: 'amazonpl', label: 'Amazon.pl' },
  { id: 'sklepypl', label: 'Sklepy PL (x-kom, Media Expert, Morele…)' },
  { id: 'olx', label: 'OLX' },
  { id: 'ue', label: 'Amazon.de / inne sklepy UE' },
  { id: 'aliexpress', label: 'AliExpress / Temu', nonEu: true, optional: true },
];

export interface SellerProfile {
  businessForm: BusinessForm;
  vatStatus: VatStatus;
  marginScheme: boolean;
  euDistanceThresholdEur: number;
  incomeTaxForm: IncomeTaxForm;
  incomeTaxRatePct: number;
  hasVatEu: boolean;
  hasLucid: boolean;
  hasElektroG: boolean;
  hasBattG: boolean;
  hasImpressum: boolean;
  accounts: Record<Market, boolean>;
  fixedCostsMonthly: number;
  unitsPerMonth: number;
}

export interface MarketFees {
  pct: number;
  fixedEur: number;
}

export interface CalcSettings {
  exchangeRate: number;
  exchangeRateDate: string;
  spreadPct: number;
  eurAccount: boolean;
  shippingToCustomer: number;
  customerShippingEur: number;
  fees: Record<Market, MarketFees>;
  returnRatePct: number;
  returnCost: number;
  unsellablePct: number;
  valueLossPct: number;
  minMarginPct: number;
  undercutPct: number;
  greenFromPct: number;
  yellowFromPct: number;
}

export interface ProductForm {
  name: string;
  ean: string;
  link: string;
  condition: Condition;
  quantity: number;
  markets: Market[];
  sources: string[];
  hasElectronics: boolean;
  hasBatteries: boolean;
  discountType: DiscountType;
  discountValue: number;
  discountRecurring: boolean;
}

export interface PurchaseOffer {
  id: string;
  source: string;
  seller: string;
  unitPrice: number | null;
  deliveryToMe: number;
  condition: Condition;
  link: string;
  sellerType: SellerType;
  vatInvoice: TriState;
  purchaseVatRatePct: number;
  // Spoza UE
  tariffPositions: number;
  ioss: TriState;
  dutyIncluded: boolean;
  importDocOnMe: boolean;
  confidence: Confidence;
  enteredAt: string;
  rejected: boolean;
}

export interface SaleOffer {
  id: string;
  market: Market;
  /** Najniższa cena konkurencji z wysyłką, EUR. */
  competitorPriceEur: number | null;
  /** Opcjonalna własna cena sprzedaży (z wysyłką), EUR – nadpisuje proponowaną. */
  myPriceEur: number | null;
  offersCount: string;
  idealoEur: number | null;
  link: string;
  demand: Demand;
  demandNote: string;
  confidence: Confidence;
  enteredAt: string;
  rejected: boolean;
}
