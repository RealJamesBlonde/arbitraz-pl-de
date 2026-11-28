/**
 * Weryfikacja cen podanych przez model na podstawie metadanych groundingu i URL Context.
 * Zasady (SPEC.md, sekcja 3):
 * - Adresy chunków to zwykle przekierowania Google (vertexaisearch.cloud.google.com/grounding-api-redirect/…),
 *   a `title` zawiera najczęściej domenę strony → porównujemy DOMENY, nie pełne adresy.
 * - „ze snippetu wyszukiwarki”: domena linku zgadza się z domeną chunka ORAZ fragment odpowiedzi z ceną
 *   jest podparty (groundingSupports) chunkiem z tej domeny. W przeciwnym razie „niezweryfikowana”.
 * - „odczytana ze strony”: tylko udane pobranie adresu przez URL Context i cena zgodna w granicach tolerancji.
 */
import type { Confidence } from '../domain/types';
import { parsePriceText } from './parse';

// Minimalne typy (zgodne z @google/genai), żeby moduł był testowalny bez SDK.
export interface GChunk {
  web?: { uri?: string; title?: string; domain?: string };
}
export interface GSupport {
  segment?: { startIndex?: number; endIndex?: number; partIndex?: number; text?: string };
  groundingChunkIndices?: number[];
  confidenceScores?: number[];
}
export interface GMetadata {
  groundingChunks?: GChunk[];
  groundingSupports?: GSupport[];
  searchEntryPoint?: { renderedContent?: string };
  webSearchQueries?: string[];
}
export interface GUrlMetadata {
  retrievedUrl?: string;
  urlRetrievalStatus?: string;
}

const REDIRECT_HOSTS = ['vertexaisearch.cloud.google.com'];

/** Domena z adresu, bez „www.” i „m.”, małymi literami. null przy nieprawidłowym adresie. */
export function hostOf(url: string | undefined | null): string | null {
  if (!url) return null;
  let u = url.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'https://' + u;
  try {
    return normalizeHost(new URL(u).hostname);
  } catch {
    return null;
  }
}

export function normalizeHost(h: string): string {
  return h.toLowerCase().replace(/\.$/, '').replace(/^(www\d?|m|mobile)\./, '');
}

export function isRedirectUrl(url: string | undefined): boolean {
  const h = hostOf(url);
  return h !== null && REDIRECT_HOSTS.includes(h);
}

const DOMAIN_RE = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#].*)?$/i;

/** Domena z pola `title` chunka (zwykle „allegro.pl”, czasem „www.allegro.pl” lub pełny tytuł strony). */
export function domainFromTitle(title: string | undefined): string | null {
  if (!title) return null;
  const m = title.trim().match(DOMAIN_RE);
  return m ? normalizeHost(m[1]) : null;
}

/** Domena chunka: pole domain → title → uri (jeśli nie jest przekierowaniem Google). */
export function chunkDomain(c: GChunk): string | null {
  const w = c.web;
  if (!w) return null;
  if (w.domain) return normalizeHost(w.domain);
  const fromTitle = domainFromTitle(w.title);
  if (fromTitle) return fromTitle;
  if (w.uri && !isRedirectUrl(w.uri)) return hostOf(w.uri);
  return null;
}

/** Ta sama domena lub subdomena (np. allegro.pl ↔ archiwum.allegro.pl). */
export function sameDomain(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

/** Tekst segmentu: pole `text`, a gdy go brak – wycinek po indeksach BAJTOWYCH (UTF-8). */
export function segmentText(s: GSupport, fullText: string): string {
  const seg = s.segment;
  if (!seg) return '';
  if (seg.text) return seg.text;
  if (seg.endIndex === undefined) return '';
  const bytes = new TextEncoder().encode(fullText);
  return new TextDecoder().decode(bytes.slice(seg.startIndex ?? 0, seg.endIndex));
}

/** Wszystkie liczby wyglądające na ceny w tekście. */
export function pricesInText(text: string): number[] {
  const out: number[] = [];
  const re = /\d[\d  .,']*\d|\d/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const token = m[0];
    const whole = parsePriceText(token);
    if (whole !== null) out.push(whole);
    // „5 szt. 199,99” mogło się skleić – sprawdź też części rozdzielone spacjami
    for (const part of token.split(/[  ]+/)) {
      const p = parsePriceText(part);
      if (p !== null) out.push(p);
    }
  }
  return out;
}

export function textMentionsPrice(text: string, price: number): boolean {
  return pricesInText(text).some((p) => Math.abs(p - price) < 0.005);
}

export interface VerifyResult {
  confidence: Extract<Confidence, 'snippet' | 'niezweryfikowana'>;
  reason: string;
}

/** Weryfikacja ceny przez domenę i groundingSupports. */
export function verifyBySearch(
  offer: { url: string; price: number | null },
  responseText: string,
  gm: GMetadata | undefined,
): VerifyResult {
  const fail = (reason: string): VerifyResult => ({ confidence: 'niezweryfikowana', reason });
  if (offer.price === null) return fail('brak ceny');
  const linkDomain = hostOf(offer.url);
  if (!linkDomain) return fail('brak linku do źródła');
  if (REDIRECT_HOSTS.includes(linkDomain)) return fail('link jest przekierowaniem Google, nie adresem sklepu');
  const chunks = gm?.groundingChunks ?? [];
  const domainIdx = new Set<number>();
  chunks.forEach((c, i) => {
    if (sameDomain(chunkDomain(c), linkDomain)) domainIdx.add(i);
  });
  if (domainIdx.size === 0) return fail(`domena ${linkDomain} nie występuje w źródłach wyszukiwania`);
  const supported = (gm?.groundingSupports ?? []).some(
    (s) => (s.groundingChunkIndices ?? []).some((i) => domainIdx.has(i)) && textMentionsPrice(segmentText(s, responseText), offer.price!),
  );
  if (!supported) return fail('cena nie jest podparta fragmentem źródła z tej domeny');
  return { confidence: 'snippet', reason: `podparta źródłem z ${linkDomain}` };
}

/** Lista źródeł do wyświetlenia (unikalne po adresie). */
export function groundingSources(gm: GMetadata | undefined): { uri: string; title: string; domain: string | null }[] {
  const seen = new Set<string>();
  const out: { uri: string; title: string; domain: string | null }[] = [];
  for (const c of gm?.groundingChunks ?? []) {
    const uri = c.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    out.push({ uri, title: c.web?.title || uri, domain: chunkDomain(c) });
  }
  return out;
}

// ---------- URL Context ----------

export const URL_OK = 'URL_RETRIEVAL_STATUS_SUCCESS';

/** Adres do porównań: bez protokołu, www, #fragmentu i końcowego „/”. */
export function normalizeUrl(url: string): string {
  const host = hostOf(url);
  if (!host) return url.trim();
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim());
    return host + u.pathname.replace(/\/+$/, '') + u.search;
  } catch {
    return url.trim();
  }
}

/** Status pobrania danego adresu z urlContextMetadata (dopasowanie po znormalizowanym adresie). */
export function urlRetrievalStatus(url: string, meta: GUrlMetadata[] | undefined): string | null {
  const target = normalizeUrl(url);
  const hit = (meta ?? []).find((m) => m.retrievedUrl && normalizeUrl(m.retrievedUrl) === target);
  return hit?.urlRetrievalStatus ?? null;
}

export interface PageCheck {
  /** Odpowiedź modelu po otwarciu strony. */
  priceFound: boolean;
  pagePrice: number | null;
  captchaOrBlocked: boolean;
}

export type UrlCheckResult =
  | { status: 'confirmed'; confidence: 'strona'; pagePrice: number; message: string }
  | { status: 'failed'; message: string }
  | { status: 'mismatch'; pagePrice: number; message: string };

export const FAILED_MSG = 'nie udało się otworzyć strony – sprawdź link ręcznie';

/**
 * Ocena wywołania URL Context. Status „odczytana ze strony” tylko gdy:
 * pobranie adresu udane (urlContextMetadata) i cena na stronie zgodna z podaną w granicach tolerancji.
 */
export function evaluateUrlCheck(
  url: string,
  reportedPrice: number,
  meta: GUrlMetadata[] | undefined,
  page: PageCheck | null,
  tolerancePct: number,
): UrlCheckResult {
  const status = urlRetrievalStatus(url, meta);
  if (status !== URL_OK) return { status: 'failed', message: FAILED_MSG };
  if (!page || page.captchaOrBlocked || !page.priceFound || page.pagePrice === null) {
    return { status: 'failed', message: FAILED_MSG };
  }
  const diffPct = (Math.abs(page.pagePrice - reportedPrice) / reportedPrice) * 100;
  if (diffPct <= tolerancePct + 1e-9) {
    return { status: 'confirmed', confidence: 'strona', pagePrice: page.pagePrice, message: 'cena potwierdzona na stronie' };
  }
  return {
    status: 'mismatch',
    pagePrice: page.pagePrice,
    message: `cena na stronie (${page.pagePrice.toFixed(2).replace('.', ',')}) różni się od podanej o ${diffPct.toFixed(1).replace('.', ',')}% – sprawdź link ręcznie`,
  };
}
