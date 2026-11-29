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
  /** Źródło kursu pobranego przez AI (puste = wpisany ręcznie). */
  exchangeRateSource?: string;
  exchangeRateUrl?: string;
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
  /** Pokazuj w tabeli wyników także kombinacje z cenami niezweryfikowanymi (domyślnie nie). */
  includeUnverified?: boolean;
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
  /** Data i godzina wyszukiwania lub ręcznego wpisu. */
  enteredAt: string;
  rejected: boolean;
  // --- Etap 2 (AI) – pola opcjonalne, żeby dane z Etapu 1 dalej działały ---
  /** Wynik pochodzi z cache. */
  fromCache?: boolean;
  /** Uzasadnienie poziomu pewności (np. „domena nie występuje w źródłach”). */
  verifyNote?: string;
  /** Komunikat z URL Context, np. „nie udało się otworzyć strony – sprawdź link ręcznie”. */
  urlCheckNote?: string;
  /** Oferta zaproponowana przez AI. */
  fromAi?: boolean;
  /** Niepotwierdzony adres oferty podany przez model (zastąpiony linkiem do wyszukiwania). */
  aiLink?: string;
  /** Gdy ustawione: `link` to wyszukiwanie w tym sklepie, nie adres oferty – „sprawdź cenę ręcznie”. */
  searchLinkShop?: string;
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
  // --- Etap 2 (AI) ---
  seller?: string;
  geizhalsEur?: number | null;
  /** Amazon.de: cena Buy Box (EUR), jeśli widoczna. */
  buyBoxEur?: number | null;
  /** Amazon.de: czy oferta konkurencji ma Prime/FBA. */
  competitorPrime?: TriState;
  /** Amazon.de: deklarowany czas dostawy konkurencji. */
  deliveryTime?: string;
  fromCache?: boolean;
  verifyNote?: string;
  urlCheckNote?: string;
  fromAi?: boolean;
  aiLink?: string;
  searchLinkShop?: string;
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  strona: 'odczytana ze strony',
  snippet: 'ze snippetu wyszukiwarki',
  niezweryfikowana: 'niezweryfikowana',
  reczna: 'wpisana ręcznie',
};

export interface GpsrData {
  manufacturerName: string;
  manufacturerAddress: string;
  manufacturerContact: string;
  euResponsibleName: string;
  euResponsibleAddress: string;
  euResponsibleContact: string;
}

export interface SourceLink {
  uri: string;
  title: string;
  domain: string | null;
}

/** Wynik kroku 2 (identyfikacja produktu) – do potwierdzenia lub poprawy przez użytkownika. */
export interface ProductIdentity {
  model: string;
  ean: string;
  manufacturer: string;
  namePl: string;
  nameDe: string;
  category: string;
  variants: string[];
  /** Różnice PL vs DE, które mogą uniemożliwić sprzedaż (klawiatura, instrukcja, wtyczka…). */
  plDeDifferences: string[];
  hasElectronics: boolean | null;
  hasBatteries: boolean | null;
  grundpreisRequired: boolean | null;
  grundpreisUnit: string;
  gpsr: GpsrData;
  notes: string;
  sources: SourceLink[];
  /** HTML Search Suggestions (searchEntryPoint.renderedContent) – wymagane przez Google przy wynikach. */
  searchEntryPoint?: string;
  identifiedAt: string;
  confirmed: boolean;
}

/** Ustawienia AI (klucz tylko w localStorage tej przeglądarki). */
export interface AiSettings {
  apiKey: string;
  /** Miesięczny limit wywołań; null = bez limitu. Po osiągnięciu aplikacja pyta przed każdym wywołaniem. */
  monthlyLimit: number | null;
  cacheEnabled: boolean;
  cacheHours: number;
  priceTolerancePct: number;
  /** Potwierdzanie cen najlepszych kandydatów przez URL Context. */
  urlCheck: boolean;
}
