import { describe, expect, it } from 'vitest';
import { searchQuery, shopSearchLink } from './shopSearch';

describe('linki do wyszukiwania w sklepach', () => {
  const EAN = '5099206103310';

  it('Allegro i Ceneo – formaty z EAN', () => {
    expect(shopSearchLink({ link: 'https://allegro.pl/oferta/zmyslona-123', sourceOrMarket: 'allegro', query: EAN })).toEqual({
      url: `https://allegro.pl/listing?string=${EAN}`,
      shopName: 'Allegro',
    });
    expect(shopSearchLink({ link: 'https://www.ceneo.pl/123', sourceOrMarket: 'ceneo', query: EAN }).url).toBe(`https://www.ceneo.pl/;szukaj-${EAN}`);
  });

  it('nazwa produktu jest kodowana (spacje, polskie znaki)', () => {
    expect(shopSearchLink({ sourceOrMarket: 'allegro', query: 'Mysz Logitech żółta' }).url).toBe(
      'https://allegro.pl/listing?string=Mysz%20Logitech%20%C5%BC%C3%B3%C5%82ta',
    );
    expect(shopSearchLink({ sourceOrMarket: 'ceneo', query: 'MX Master 3S' }).url).toBe('https://www.ceneo.pl/;szukaj-MX+Master+3S');
    expect(shopSearchLink({ sourceOrMarket: 'olx', query: 'mx master 3s' }).url).toBe('https://www.olx.pl/oferty/q-mx-master-3s/');
  });

  it('rynki DE: eBay.de, Kaufland.de, Amazon.de', () => {
    expect(shopSearchLink({ sourceOrMarket: 'ebay', query: EAN }).url).toBe(`https://www.ebay.de/sch/i.html?_nkw=${EAN}`);
    expect(shopSearchLink({ sourceOrMarket: 'kaufland', query: EAN }).url).toBe(`https://www.kaufland.de/s/?search_value=${EAN}`);
    expect(shopSearchLink({ sourceOrMarket: 'amazon', query: EAN }).url).toBe(`https://www.amazon.de/s?k=${EAN}`);
  });

  it('sklep rozpoznany po domenie linku ma pierwszeństwo przed źródłem', () => {
    const r = shopSearchLink({ link: 'https://www.x-kom.pl/p/1-mysz', sourceOrMarket: 'sklepypl', query: EAN });
    expect(r).toEqual({ url: `https://www.x-kom.pl/szukaj?q=${EAN}`, shopName: 'x-kom' });
    expect(shopSearchLink({ link: 'https://m.ebay.de/itm/1', sourceOrMarket: 'amazon', query: EAN }).shopName).toBe('eBay.de');
  });

  it('nieznany sklep → Google z site:, brak linku → sklep domyślny źródła', () => {
    expect(shopSearchLink({ link: 'https://www.sklep-xyz.pl/p/1', sourceOrMarket: 'sklepypl', query: EAN }).url).toBe(
      `https://www.google.com/search?q=site%3Asklep-xyz.pl+${EAN}`,
    );
    expect(shopSearchLink({ link: '', sourceOrMarket: 'sklepypl', query: EAN }).shopName).toBe('Ceneo');
    expect(shopSearchLink({ link: 'brak danych', sourceOrMarket: 'ue', query: EAN }).shopName).toBe('Amazon.de');
    const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA';
    expect(shopSearchLink({ link: redirect, sourceOrMarket: 'allegro', query: EAN }).shopName).toBe('Allegro');
  });

  it('fraza: EAN gdy jest, inaczej nazwa', () => {
    expect(searchQuery('5099 2061 03310', 'Mysz')).toBe(EAN);
    expect(searchQuery('', '  Mysz MX ')).toBe('Mysz MX');
    expect(searchQuery('123', 'Mysz')).toBe('Mysz');
  });
});
