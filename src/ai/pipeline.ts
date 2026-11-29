/**
 * Kroki AI 2–3: identyfikacja produktu, wyszukiwanie ofert, weryfikacja cen, URL Context.
 * Wszystko oparte o wstrzykiwany `Generate` – testowane na przykładowych odpowiedziach (pipeline.test.ts).
 */
import { emptyPurchase, emptySale } from '../domain/defaults';
import type { Condition, Demand, Market, ProductIdentity, PurchaseOffer, SaleOffer, SourceLink } from '../domain/types';
import { AiError, ERROR_TEXT, type Generate, type GenRequest, type GenResponse } from './client';
import { MAX_OFFERS_PER_SOURCE } from './config';
import { parseModelJson, toBoolOrNull, toNumber, toStr, toStrArray, toTri } from './parse';
import { exchangeRatePrompt, identifyPrompt, purchasePrompt, repairPrompt, salePrompt, urlCheckPrompt } from './prompts';
import { evaluateUrlCheck, groundingSources, hostOf, verifyBySearch, type GMetadata, type UrlCheckResult } from './verify';

/** Wywołanie + parsowanie JSON; przy błędzie parsowania drugie wywołanie (bez wyszukiwania), które tylko naprawia JSON. */
export async function generateJson<T = Record<string, unknown>>(
  gen: Generate,
  req: GenRequest,
): Promise<{ value: T; response: GenResponse; repaired: boolean }> {
  const response = await gen(req);
  const first = parseModelJson<T>(response.text);
  if (first.ok) return { value: first.value, response, repaired: false };
  if (!response.text.trim()) throw new AiError('noResults', ERROR_TEXT.noResults);
  const fix = await gen({ role: 'fast', prompt: repairPrompt(response.text), jsonMode: true, label: 'Naprawiam format odpowiedzi…' });
  const second = parseModelJson<T>(fix.text);
  if (second.ok) return { value: second.value, response, repaired: true };
  throw new AiError('parse', `${ERROR_TEXT.parse} ${second.error}`);
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const noData = (s: string) => (s && !/^brak( danych)?$/i.test(s) ? s : '');

// ---------- Krok 2: identyfikacja ----------

export async function identifyProduct(
  gen: Generate,
  input: { name: string; ean: string; link: string; condition: Condition },
  now = new Date(),
): Promise<ProductIdentity> {
  const { value, response } = await generateJson(gen, {
    role: 'strong',
    prompt: identifyPrompt(input),
    tools: ['googleSearch'],
    label: 'Identyfikuję produkt (model, EAN, wersja PL/DE)…',
  });
  return toIdentity(value, response, input, now);
}

export function toIdentity(raw: unknown, response: GenResponse, input: { name: string; ean: string }, now: Date): ProductIdentity {
  const v = obj(raw);
  const g = obj(v.gpsr);
  return {
    model: noData(toStr(v.model)),
    ean: noData(toStr(v.ean)).replace(/\s/g, '') || input.ean,
    manufacturer: noData(toStr(v.manufacturer)),
    namePl: noData(toStr(v.namePl)) || input.name,
    nameDe: noData(toStr(v.nameDe)),
    category: noData(toStr(v.category)),
    variants: toStrArray(v.variants),
    plDeDifferences: toStrArray(v.plDeDifferences),
    hasElectronics: toBoolOrNull(v.hasElectronics),
    hasBatteries: toBoolOrNull(v.hasBatteries),
    grundpreisRequired: toBoolOrNull(v.grundpreisRequired),
    grundpreisUnit: noData(toStr(v.grundpreisUnit)),
    gpsr: {
      manufacturerName: noData(toStr(g.manufacturerName)),
      manufacturerAddress: noData(toStr(g.manufacturerAddress)),
      manufacturerContact: noData(toStr(g.manufacturerContact)),
      euResponsibleName: noData(toStr(g.euResponsibleName)),
      euResponsibleAddress: noData(toStr(g.euResponsibleAddress)),
      euResponsibleContact: noData(toStr(g.euResponsibleContact)),
    },
    notes: noData(toStr(v.notes)),
    sources: groundingSources(response.groundingMetadata),
    searchEntryPoint: response.groundingMetadata?.searchEntryPoint?.renderedContent,
    identifiedAt: now.toISOString(),
    confirmed: false,
  };
}

// ---------- Krok 3: wyszukiwanie ofert ----------

/** Wynik wyszukiwania dla jednego źródła lub rynku (to trafia do cache). */
export interface SearchResult<T> {
  offers: T[];
  sources: SourceLink[];
  searchEntryPoint?: string;
  searchedAt: string;
}

/** Wybiera z kilku kandydatów (np. cena i cena z wysyłką) najlepszy wynik weryfikacji. */
function verifyAny(url: string, prices: (number | null)[], text: string, gm: GMetadata | undefined) {
  let last = verifyBySearch({ url, price: null }, text, gm);
  for (const p of prices) {
    if (p === null) continue;
    last = verifyBySearch({ url, price: p }, text, gm);
    if (last.confidence === 'snippet') return last;
  }
  return last;
}

export async function searchPurchases(
  gen: Generate,
  id: ProductIdentity,
  condition: Condition,
  sourceId: string,
  quantity: number,
  eurPln: number,
  label: string,
  now = new Date(),
): Promise<SearchResult<PurchaseOffer>> {
  const { value, response } = await generateJson(gen, {
    role: 'strong',
    prompt: purchasePrompt(id, condition, sourceId, quantity),
    tools: ['googleSearch'],
    label: `Szukam cen na ${label}…`,
  });
  return toPurchaseResult(value, response, sourceId, condition, eurPln, now);
}

export function toPurchaseResult(
  raw: unknown,
  response: GenResponse,
  sourceId: string,
  condition: Condition,
  eurPln: number,
  now: Date,
): SearchResult<PurchaseOffer> {
  const list = Array.isArray(obj(raw).offers) ? (obj(raw).offers as unknown[]) : Array.isArray(raw) ? (raw as unknown[]) : [];
  const gm = response.groundingMetadata;
  const offers: PurchaseOffer[] = [];
  for (const item of list.slice(0, MAX_OFFERS_PER_SOURCE)) {
    const o = obj(item);
    const price = toNumber(o.price);
    if (price === null || price <= 0) continue; // „brak danych” – nie tworzymy oferty bez ceny
    const url = toStr(o.url);
    const currency = toStr(o.currency).toUpperCase() === 'EUR' ? 'EUR' : 'PLN';
    const shipping = toNumber(o.shipping);
    const v = verifyAny(url, [price], response.text, gm);
    const conv = currency === 'EUR' ? eurPln : 1;
    const sellerType = toStr(o.sellerType).toLowerCase();
    const cond = toStr(o.condition).toLowerCase();
    offers.push({
      ...emptyPurchase(sourceId),
      seller: toStr(o.seller),
      unitPrice: round2(price * conv),
      deliveryToMe: shipping === null ? 0 : round2(shipping * conv),
      condition: cond.startsWith('u') ? 'uzywany' : cond.startsWith('n') ? 'nowy' : condition,
      link: url,
      sellerType: sellerType.startsWith('f') ? 'firma' : sellerType.includes('prywat') ? 'prywatna' : 'brak',
      vatInvoice: toTri(o.vatInvoice),
      ioss: toTri(o.iossVatIncluded),
      confidence: v.confidence,
      verifyNote:
        v.reason +
        (currency === 'EUR' ? ` · przeliczono z ${price} € po kursie ${eurPln}` : '') +
        (shipping === null ? ' · koszt dostawy: brak danych' : ''),
      enteredAt: now.toISOString(),
      fromAi: true,
    });
  }
  return {
    offers,
    sources: groundingSources(gm),
    searchEntryPoint: gm?.searchEntryPoint?.renderedContent,
    searchedAt: now.toISOString(),
  };
}

export async function searchSales(
  gen: Generate,
  id: ProductIdentity,
  condition: Condition,
  market: Market,
  label: string,
  now = new Date(),
): Promise<SearchResult<SaleOffer>> {
  const { value, response } = await generateJson(gen, {
    role: 'strong',
    prompt: salePrompt(id, condition, market),
    tools: ['googleSearch'],
    label: `Szukam cen konkurencji na ${label}…`,
  });
  return toSaleResult(value, response, market, now);
}

export function toSaleResult(raw: unknown, response: GenResponse, market: Market, now: Date): SearchResult<SaleOffer> {
  const v = obj(raw);
  const low = obj(v.lowest);
  const gm = response.groundingMetadata;
  const price = toNumber(low.price);
  const shipping = toNumber(low.shipping);
  let total = toNumber(low.total);
  if (total === null && price !== null) total = shipping === null ? null : round2(price + shipping);
  const url = toStr(low.url);
  const demand = obj(v.demand);
  const amz = obj(v.amazon);
  const d = demandFromSignals(market, {
    soldCount: toNumber(demand.soldCount),
    bsr: toNumber(demand.bsr),
    bsrCategory: noData(toStr(demand.bsrCategory)),
    reviews: toNumber(demand.reviews),
  });
  const offers: SaleOffer[] = [];
  const shippingUnknown = total === null && price !== null;
  if (total !== null || price !== null) {
    const ver = verifyAny(url, [total, price], response.text, gm);
    offers.push({
      ...emptySale(market),
      seller: toStr(low.seller),
      // Bez znanej wysyłki podajemy samą cenę i oznaczamy to w notce.
      competitorPriceEur: total ?? price,
      idealoEur: toNumber(obj(v.idealo).price),
      geizhalsEur: toNumber(obj(v.geizhals).price),
      offersCount: noData(toStr(v.offersCount)) || 'brak danych',
      link: url,
      demand: d.level,
      demandNote: d.note,
      buyBoxEur: market === 'amazon' ? toNumber(amz.buyBoxPrice) : null,
      competitorPrime: market === 'amazon' ? toTri(amz.prime) : undefined,
      deliveryTime: market === 'amazon' ? noData(toStr(amz.deliveryTime)) : undefined,
      confidence: ver.confidence,
      verifyNote: ver.reason + (shippingUnknown ? ' · koszt wysyłki: brak danych – cena bez wysyłki' : ''),
      enteredAt: now.toISOString(),
      fromAi: true,
    });
  }
  return { offers, sources: groundingSources(gm), searchEntryPoint: gm?.searchEntryPoint?.renderedContent, searchedAt: now.toISOString() };
}

/**
 * Wskaźnik popytu z sygnałów widocznych na stronie. Progi orientacyjne:
 * eBay.de „verkauft”: ≥50 wysoki, ≥10 średni, mniej niski. Amazon.de BSR: ≤5 000 wysoki, ≤50 000 średni, więcej niski.
 */
export function demandFromSignals(
  market: Market,
  s: { soldCount: number | null; bsr: number | null; bsrCategory: string; reviews: number | null },
): { level: Demand; note: string } {
  const parts: string[] = [];
  let level: Demand = 'brak';
  if (s.soldCount !== null) {
    parts.push(`${s.soldCount} verkauft`);
    level = s.soldCount >= 50 ? 'wysoki' : s.soldCount >= 10 ? 'sredni' : 'niski';
  }
  if (s.bsr !== null) {
    parts.push(`BSR ${s.bsr.toLocaleString('pl-PL')}${s.bsrCategory ? ` (${s.bsrCategory})` : ''}`);
    const bsrLevel: Demand = s.bsr <= 5000 ? 'wysoki' : s.bsr <= 50000 ? 'sredni' : 'niski';
    level = level === 'brak' ? bsrLevel : maxDemand(level, bsrLevel);
  }
  if (s.reviews !== null) parts.push(`${s.reviews} opinii`);
  if (level === 'brak') return { level, note: market === 'kaufland' ? 'Kaufland.de nie pokazuje sprzedaży – brak danych' : 'brak danych o sprzedaży na stronie' };
  return { level, note: parts.join(', ') };
}

function maxDemand(a: Demand, b: Demand): Demand {
  const order: Demand[] = ['brak', 'niski', 'sredni', 'wysoki'];
  return order.indexOf(a) >= order.indexOf(b) ? a : b;
}

// ---------- URL Context ----------

export interface Candidate {
  kind: 'purchase' | 'sale';
  id: string;
  url: string;
  price: number;
  currency: 'PLN' | 'EUR';
}

/**
 * Najlepsi kandydaci do potwierdzenia przez URL Context:
 * najtańszy zakup oraz najtańsza konkurencja na każdym rynku (tylko z linkiem i ceną, nieodrzucone).
 */
export function pickCandidates(purchases: PurchaseOffer[], sales: SaleOffer[]): Candidate[] {
  const out: Candidate[] = [];
  const buy = purchases
    .filter((p) => !p.rejected && p.fromAi && p.unitPrice && hostOf(p.link))
    .sort((a, b) => a.unitPrice! + a.deliveryToMe - (b.unitPrice! + b.deliveryToMe))[0];
  if (buy) out.push({ kind: 'purchase', id: buy.id, url: buy.link, price: buy.unitPrice!, currency: 'PLN' });
  const byMarket = new Map<Market, SaleOffer>();
  for (const s of sales) {
    if (s.rejected || !s.fromAi || !s.competitorPriceEur || !hostOf(s.link)) continue;
    const cur = byMarket.get(s.market);
    if (!cur || s.competitorPriceEur < cur.competitorPriceEur!) byMarket.set(s.market, s);
  }
  for (const s of byMarket.values()) out.push({ kind: 'sale', id: s.id, url: s.link, price: s.competitorPriceEur!, currency: 'EUR' });
  return out;
}

export async function confirmByUrl(gen: Generate, c: Candidate, productName: string, tolerancePct: number): Promise<UrlCheckResult> {
  let response: GenResponse;
  try {
    response = await gen({
      role: 'strong',
      prompt: urlCheckPrompt(c.url, productName, c.currency),
      tools: ['urlContext'],
      label: `Otwieram stronę ${hostOf(c.url)}, żeby potwierdzić cenę…`,
    });
  } catch (e) {
    if (e instanceof AiError && ['quota', 'cancelled', 'invalidKey', 'noKey', 'modelNotFound'].includes(e.kind)) throw e;
    return evaluateUrlCheck(c.url, c.price, [], null, tolerancePct);
  }
  const parsed = parseModelJson<Obj>(response.text);
  const page = parsed.ok
    ? {
        priceFound: toBoolOrNull(parsed.value.priceFound) === true,
        pagePrice: toNumber(parsed.value.price),
        captchaOrBlocked: toBoolOrNull(parsed.value.captchaOrBlocked) === true,
      }
    : null;
  // Sale: porównujemy cenę ze strony z ceną konkurencji (która mogła zawierać wysyłkę) – tolerancja to łagodzi;
  // w razie różnicy użytkownik widzi komunikat i sprawdza link ręcznie.
  return evaluateUrlCheck(c.url, c.price, response.urlContextMetadata, page, tolerancePct);
}

/** Nakłada wynik URL Context na ofertę: „odczytana ze strony” albo pozostawia poprzedni poziom i dodaje komunikat. */
export function applyUrlCheck<T extends PurchaseOffer | SaleOffer>(offer: T, r: UrlCheckResult): T {
  if (r.status === 'confirmed') return { ...offer, confidence: 'strona', urlCheckNote: r.message };
  return { ...offer, urlCheckNote: r.message };
}

// ---------- Kurs EUR/PLN ----------

export interface RateResult {
  rate: number;
  date: string;
  source: string;
  url: string;
  sources: SourceLink[];
  searchEntryPoint?: string;
}

export async function fetchExchangeRate(gen: Generate): Promise<RateResult> {
  const { value, response } = await generateJson<Obj>(gen, {
    role: 'fast',
    prompt: exchangeRatePrompt(),
    tools: ['googleSearch'],
    label: 'Pobieram aktualny kurs EUR/PLN…',
  });
  const rate = toNumber(value.rate);
  if (rate === null || rate < 2 || rate > 10) throw new AiError('noResults', 'Nie znaleziono wiarygodnego kursu EUR/PLN – wpisz go ręcznie.');
  return {
    rate,
    date: toStr(value.date),
    source: toStr(value.source),
    url: toStr(value.url),
    sources: groundingSources(response.groundingMetadata),
    searchEntryPoint: response.groundingMetadata?.searchEntryPoint?.renderedContent,
  };
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
