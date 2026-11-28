import { describe, expect, it } from 'vitest';
import { purchaseResponse } from './fixtures';
import {
  chunkDomain,
  domainFromTitle,
  evaluateUrlCheck,
  FAILED_MSG,
  groundingSources,
  hostOf,
  normalizeUrl,
  pricesInText,
  sameDomain,
  segmentText,
  textMentionsPrice,
  urlRetrievalStatus,
  verifyBySearch,
  type GMetadata,
} from './verify';

const gm = purchaseResponse.groundingMetadata!;
const text = purchaseResponse.text;

describe('domeny', () => {
  it('hostOf normalizuje www/m. i obsługuje adresy bez protokołu', () => {
    expect(hostOf('https://www.Allegro.pl/oferta/1')).toBe('allegro.pl');
    expect(hostOf('m.ebay.de/itm/1')).toBe('ebay.de');
    expect(hostOf('nie adres')).toBeNull();
    expect(hostOf('')).toBeNull();
  });

  it('domena z tytułu chunka; przekierowanie Google nie jest domeną sklepu', () => {
    expect(domainFromTitle('allegro.pl')).toBe('allegro.pl');
    expect(domainFromTitle('www.x-kom.pl')).toBe('x-kom.pl');
    expect(domainFromTitle('Mysz Logitech – najlepsze ceny')).toBeNull();
    expect(chunkDomain({ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/X', title: 'Jakiś tytuł' } })).toBeNull();
    expect(chunkDomain({ web: { uri: 'https://www.morele.net/p/1', title: 'Jakiś tytuł' } })).toBe('morele.net');
    expect(chunkDomain({ web: { domain: 'www.ceneo.pl' } })).toBe('ceneo.pl');
  });

  it('sameDomain akceptuje subdomeny, ale nie podobne nazwy', () => {
    expect(sameDomain('allegro.pl', 'archiwum.allegro.pl')).toBe(true);
    expect(sameDomain('allegro.pl', 'allegrolokalnie.pl')).toBe(false);
    expect(sameDomain(null, 'a.pl')).toBe(false);
  });
});

describe('ceny w tekście', () => {
  it('rozpoznaje ceny w różnych zapisach', () => {
    expect(textMentionsPrice('Allegro – 189,99 PLN', 189.99)).toBe(true);
    expect(textMentionsPrice('"price": 189.99,', 189.99)).toBe(true);
    expect(textMentionsPrice('cena 1 299,00 zł', 1299)).toBe(true);
    expect(textMentionsPrice('5 szt. 199,99 zł', 199.99)).toBe(true);
    expect(textMentionsPrice('cena 189,90 zł', 189.99)).toBe(false);
    expect(pricesInText('brak')).toEqual([]);
  });

  it('segmentText: pole text albo wycinek po indeksach bajtowych (polskie znaki)', () => {
    const full = 'Zażółć: cena 12,50 zł.';
    const start = new TextEncoder().encode('Zażółć: ').length;
    const end = new TextEncoder().encode('Zażółć: cena 12,50 zł').length;
    expect(segmentText({ segment: { startIndex: start, endIndex: end } }, full)).toBe('cena 12,50 zł');
    expect(segmentText({ segment: { text: 'abc', startIndex: 0, endIndex: 1 } }, full)).toBe('abc');
    expect(segmentText({}, full)).toBe('');
  });
});

describe('verifyBySearch – groundingSupports', () => {
  it('domena zgodna i cena podparta chunkiem z tej domeny → „ze snippetu”', () => {
    const r = verifyBySearch({ url: 'https://allegro.pl/oferta/mysz-mx-master-3s-123', price: 189.99 }, text, gm);
    expect(r.confidence).toBe('snippet');
  });

  it('domena jest w chunkach, ale fragment z ceną podparty chunkiem innej domeny → „niezweryfikowana”', () => {
    const r = verifyBySearch({ url: 'https://www.x-kom.pl/p/1077052-mysz', price: 199 }, text, gm);
    expect(r.confidence).toBe('niezweryfikowana');
    expect(r.reason).toMatch(/nie jest podparta/);
  });

  it('domeny linku nie ma w źródłach → „niezweryfikowana”', () => {
    const r = verifyBySearch({ url: 'https://www.mediaexpert.pl/mysz-mx-master-3s', price: 209.99 }, text, gm);
    expect(r.confidence).toBe('niezweryfikowana');
    expect(r.reason).toMatch(/mediaexpert\.pl nie występuje/);
  });

  it('inna cena niż w podpartym fragmencie → „niezweryfikowana”', () => {
    const r = verifyBySearch({ url: 'https://allegro.pl/oferta/mysz-mx-master-3s-123', price: 179.99 }, text, gm);
    expect(r.confidence).toBe('niezweryfikowana');
  });

  it('link-przekierowanie Google, brak linku, brak ceny, brak metadanych → „niezweryfikowana”', () => {
    const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA';
    expect(verifyBySearch({ url: redirect, price: 189.99 }, text, gm).confidence).toBe('niezweryfikowana');
    expect(verifyBySearch({ url: '', price: 189.99 }, text, gm).confidence).toBe('niezweryfikowana');
    expect(verifyBySearch({ url: 'https://allegro.pl/x', price: null }, text, gm).confidence).toBe('niezweryfikowana');
    expect(verifyBySearch({ url: 'https://allegro.pl/x', price: 189.99 }, text, undefined).confidence).toBe('niezweryfikowana');
  });

  it('podparcie po indeksach bajtowych (bez pola text)', () => {
    const t = 'Oferta: Allegro 99,00 zł.';
    const enc = new TextEncoder();
    const meta: GMetadata = {
      groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/Z', title: 'allegro.pl' } }],
      groundingSupports: [{ segment: { startIndex: enc.encode('Oferta: ').length, endIndex: enc.encode(t).length }, groundingChunkIndices: [0] }],
    };
    expect(verifyBySearch({ url: 'https://allegro.pl/oferta/1', price: 99 }, t, meta).confidence).toBe('snippet');
  });

  it('lista źródeł bez duplikatów, z domenami', () => {
    const s = groundingSources(gm);
    expect(s.map((x) => x.domain)).toEqual(['allegro.pl', 'x-kom.pl', 'ceneo.pl']);
  });
});

describe('URL Context', () => {
  const url = 'https://allegro.pl/oferta/mysz-mx-master-3s-123';
  const ok = [{ retrievedUrl: 'https://www.allegro.pl/oferta/mysz-mx-master-3s-123/', urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' }];
  const page = (p: number | null, extra: Partial<{ priceFound: boolean; captchaOrBlocked: boolean }> = {}) => ({
    priceFound: p !== null,
    pagePrice: p,
    captchaOrBlocked: false,
    ...extra,
  });

  it('dopasowanie adresu mimo www i końcowego „/”', () => {
    expect(normalizeUrl('https://www.allegro.pl/a/b/#x')).toBe('allegro.pl/a/b');
    expect(urlRetrievalStatus(url, ok)).toBe('URL_RETRIEVAL_STATUS_SUCCESS');
    expect(urlRetrievalStatus('https://allegro.pl/inna', ok)).toBeNull();
  });

  it('udane pobranie + cena w tolerancji 2% → „odczytana ze strony”', () => {
    const r = evaluateUrlCheck(url, 189.99, ok, page(192.5), 2);
    expect(r.status).toBe('confirmed');
  });

  it('cena poza tolerancją → komunikat o różnicy, bez zmiany pewności', () => {
    const r = evaluateUrlCheck(url, 189.99, ok, page(199.99), 2);
    expect(r.status).toBe('mismatch');
    expect(r.message).toMatch(/różni się/);
  });

  it('tolerancja jest edytowalna', () => {
    expect(evaluateUrlCheck(url, 189.99, ok, page(199.99), 10).status).toBe('confirmed');
  });

  it('błąd pobrania, CAPTCHA, brak ceny na stronie, brak wpisu w metadanych → „nie udało się otworzyć strony”', () => {
    const err = [{ retrievedUrl: url, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_ERROR' }];
    expect(evaluateUrlCheck(url, 189.99, err, page(189.99), 2)).toEqual({ status: 'failed', message: FAILED_MSG });
    expect(evaluateUrlCheck(url, 189.99, ok, page(189.99, { captchaOrBlocked: true }), 2).status).toBe('failed');
    expect(evaluateUrlCheck(url, 189.99, ok, page(null), 2).status).toBe('failed');
    expect(evaluateUrlCheck(url, 189.99, [], page(189.99), 2).status).toBe('failed');
    expect(evaluateUrlCheck(url, 189.99, ok, null, 2).status).toBe('failed');
  });
});
