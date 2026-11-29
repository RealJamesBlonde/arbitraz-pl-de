/**
 * Linki do WYSZUKIWANIA w sklepie – pokazywane zamiast adresu oferty, którego nie udało się potwierdzić
 * (model potrafi zmyślać adresy ofert, np. na Allegro). Wyszukiwarka sklepu zawsze działa.
 */
import { hostOf, sameDomain } from './verify';

interface Shop {
  domain: string;
  name: string;
  url: (q: string) => string;
}

const enc = (q: string) => encodeURIComponent(q.trim());
const plus = (q: string) => enc(q).replace(/%20/g, '+');

export const SHOPS: Shop[] = [
  { domain: 'allegro.pl', name: 'Allegro', url: (q) => `https://allegro.pl/listing?string=${enc(q)}` },
  { domain: 'ceneo.pl', name: 'Ceneo', url: (q) => `https://www.ceneo.pl/;szukaj-${plus(q)}` },
  { domain: 'amazon.pl', name: 'Amazon.pl', url: (q) => `https://www.amazon.pl/s?k=${plus(q)}` },
  { domain: 'x-kom.pl', name: 'x-kom', url: (q) => `https://www.x-kom.pl/szukaj?q=${enc(q)}` },
  { domain: 'mediaexpert.pl', name: 'Media Expert', url: (q) => `https://www.mediaexpert.pl/search?query%5Bquerystring%5D=${enc(q)}` },
  { domain: 'morele.net', name: 'Morele', url: (q) => `https://www.morele.net/wyszukiwarka/?q=${enc(q)}` },
  { domain: 'euro.com.pl', name: 'RTV Euro AGD', url: (q) => `https://www.euro.com.pl/search.bhtml?keyword=${enc(q)}` },
  { domain: 'komputronik.pl', name: 'Komputronik', url: (q) => `https://www.komputronik.pl/search/category/1?query=${enc(q)}` },
  { domain: 'olx.pl', name: 'OLX', url: (q) => `https://www.olx.pl/oferty/q-${enc(q.trim().replace(/\s+/g, '-'))}/` },
  { domain: 'ebay.de', name: 'eBay.de', url: (q) => `https://www.ebay.de/sch/i.html?_nkw=${plus(q)}` },
  { domain: 'kaufland.de', name: 'Kaufland.de', url: (q) => `https://www.kaufland.de/s/?search_value=${enc(q)}` },
  { domain: 'amazon.de', name: 'Amazon.de', url: (q) => `https://www.amazon.de/s?k=${plus(q)}` },
  { domain: 'idealo.de', name: 'idealo.de', url: (q) => `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${enc(q)}` },
  { domain: 'geizhals.de', name: 'geizhals.de', url: (q) => `https://geizhals.de/?fs=${plus(q)}` },
  { domain: 'aliexpress.com', name: 'AliExpress', url: (q) => `https://www.aliexpress.com/w/wholesale-${enc(q.trim().replace(/\s+/g, '-'))}.html` },
  { domain: 'temu.com', name: 'Temu', url: (q) => `https://www.temu.com/search_result.html?search_key=${enc(q)}` },
];

/** Sklep domyślny dla źródła zakupu / rynku sprzedaży, gdy adres oferty nie wskazuje znanego sklepu. */
const DEFAULT_SHOP: Record<string, string> = {
  allegro: 'allegro.pl',
  ceneo: 'ceneo.pl',
  amazonpl: 'amazon.pl',
  sklepypl: 'ceneo.pl', // porównywarka obejmuje sklepy PL
  olx: 'olx.pl',
  ue: 'amazon.de',
  aliexpress: 'aliexpress.com',
  ebay: 'ebay.de',
  kaufland: 'kaufland.de',
  amazon: 'amazon.de',
};

export interface ShopSearchLink {
  url: string;
  shopName: string;
}

/**
 * Link do wyszukiwania produktu (EAN, a gdy brak – nazwa) w sklepie z adresu oferty;
 * dla nieznanego sklepu – wyszukiwanie Google ograniczone do jego domeny;
 * bez adresu – sklep domyślny dla źródła/rynku.
 */
export function shopSearchLink(args: { link?: string; sourceOrMarket: string; query: string }): ShopSearchLink {
  const q = args.query.trim();
  const host = hostOf(args.link);
  const byHost = host ? SHOPS.find((s) => sameDomain(s.domain, host)) : undefined;
  if (byHost) return { url: byHost.url(q), shopName: byHost.name };
  if (host && !/(^|\.)google\./.test(host) && host !== 'vertexaisearch.cloud.google.com') {
    return { url: `https://www.google.com/search?q=${plus(`site:${host} ${q}`)}`, shopName: host };
  }
  const def = SHOPS.find((s) => s.domain === DEFAULT_SHOP[args.sourceOrMarket]) ?? SHOPS[0];
  return { url: def.url(q), shopName: def.name };
}

/** Fraza wyszukiwania: EAN (najdokładniejszy), a gdy brak – nazwa produktu. */
export function searchQuery(ean: string, name: string): string {
  const digits = ean.replace(/\D/g, '');
  return digits.length >= 8 ? digits : name.trim();
}
