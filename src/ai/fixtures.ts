/**
 * Przykładowe odpowiedzi Gemini (kształt jak w @google/genai) do testów.
 * Linki chunków to przekierowania Google, a `title` zawiera domenę – tak jak w prawdziwych odpowiedziach.
 */
import type { GenResponse } from './client';

const redirect = (id: string) => `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${id}`;

const purchaseText = `Znalazłem trzy oferty:
Allegro – 189,99 PLN – https://allegro.pl/oferta/mysz-mx-master-3s-123
x-kom – 199,00 PLN – https://www.x-kom.pl/p/1077052-mysz
Media Expert – 209,99 PLN – https://www.mediaexpert.pl/mysz-mx-master-3s

\`\`\`json
{
  "offers": [
    { "seller": "TechShop", "price": 189.99, "currency": "PLN", "shipping": 0, "condition": "nowy",
      "url": "https://allegro.pl/oferta/mysz-mx-master-3s-123", "sellerType": "firma", "vatInvoice": "tak" },
    { "seller": "x-kom", "price": "199,00", "currency": "PLN", "shipping": "brak danych", "condition": "nowy",
      "url": "https://www.x-kom.pl/p/1077052-mysz", "sellerType": "firma", "vatInvoice": "tak" },
    { "seller": "Media Expert", "price": 209.99, "currency": "PLN", "shipping": 9.99, "condition": "nowy",
      "url": "https://www.mediaexpert.pl/mysz-mx-master-3s", "sellerType": "firma", "vatInvoice": "brak danych" },
    { "seller": "Morele", "price": "brak danych", "url": "https://www.morele.net/mysz" }
  ]
}
\`\`\``;

/** Allegro: domena + podparcie ceny → „ze snippetu”.
 *  x-kom: domena jest, ale segment z ceną podparty chunkiem z innej domeny → „niezweryfikowana”.
 *  Media Expert: domeny brak w chunkach → „niezweryfikowana”.
 *  Morele: brak ceny → pomijana. */
export const purchaseResponse: GenResponse = {
  text: purchaseText,
  groundingMetadata: {
    groundingChunks: [
      { web: { uri: redirect('AAA'), title: 'allegro.pl' } },
      { web: { uri: redirect('BBB'), title: 'x-kom.pl' } },
      { web: { uri: redirect('CCC'), title: 'ceneo.pl' } },
    ],
    groundingSupports: [
      { segment: { text: 'Allegro – 189,99 PLN – https://allegro.pl/oferta/mysz-mx-master-3s-123' }, groundingChunkIndices: [0] },
      { segment: { text: 'x-kom – 199,00 PLN – https://www.x-kom.pl/p/1077052-mysz' }, groundingChunkIndices: [2] },
      { segment: { text: 'Media Expert – 209,99 PLN – https://www.mediaexpert.pl/mysz-mx-master-3s' }, groundingChunkIndices: [2] },
    ],
    searchEntryPoint: { renderedContent: '<div class="container"><a class="chip" href="https://www.google.com/search?q=mx+master+3s+allegro">mx master 3s allegro</a></div>' },
    webSearchQueries: ['mx master 3s allegro'],
  },
};

const saleText = `eBay.de – najniższa cena 64,90 EUR z wysyłką – https://www.ebay.de/itm/987654321

\`\`\`json
{
  "lowest": { "seller": "techhaendler24", "price": 59.9, "shipping": 5.0, "total": 64.9, "url": "https://www.ebay.de/itm/987654321" },
  "offersCount": "brak danych",
  "idealo": { "price": 67.5, "url": "https://www.idealo.de/preisvergleich/OffersOfProduct/1.html" },
  "geizhals": { "price": null, "url": "" },
  "demand": { "soldCount": 37, "bsr": null, "bsrCategory": "brak danych", "reviews": null }
}
\`\`\``;

export const saleResponse: GenResponse = {
  text: saleText,
  groundingMetadata: {
    groundingChunks: [
      { web: { uri: redirect('DDD'), title: 'ebay.de' } },
      { web: { uri: redirect('EEE'), title: 'idealo.de' } },
    ],
    groundingSupports: [
      { segment: { text: 'eBay.de – najniższa cena 64,90 EUR z wysyłką – https://www.ebay.de/itm/987654321' }, groundingChunkIndices: [0, 1] },
    ],
    searchEntryPoint: { renderedContent: '<div>ebay suggestion</div>' },
  },
};

export const identifyResponse: GenResponse = {
  text: `To mysz Logitech MX Master 3S w wersji grafitowej. Wersja sprzedawana w Polsce ma instrukcję wielojęzyczną.

\`\`\`json
{
  "model": "MX Master 3S", "ean": "5099206103310", "manufacturer": "Logitech",
  "namePl": "Mysz bezprzewodowa Logitech MX Master 3S grafitowa", "nameDe": "Logitech MX Master 3S Kabellose Maus, Graphit",
  "category": "Myszy komputerowe", "variants": ["grafitowa", "jasnoszara"],
  "plDeDifferences": ["Brak niemieckiej instrukcji w wersji PL – sprawdź opakowanie"],
  "hasElectronics": true, "hasBatteries": true, "grundpreisRequired": false, "grundpreisUnit": "",
  "gpsr": { "manufacturerName": "Logitech Europe S.A.", "manufacturerAddress": "EPFL – Quartier de l'Innovation, Daniel Borel Innovation Center, 1015 Lausanne, Szwajcaria",
            "manufacturerContact": "brak danych", "euResponsibleName": "brak danych", "euResponsibleAddress": "brak danych", "euResponsibleContact": "brak danych" },
  "notes": "Akumulator Li-Po wbudowany."
}
\`\`\``,
  groundingMetadata: {
    groundingChunks: [{ web: { uri: redirect('FFF'), title: 'logitech.com' } }],
    groundingSupports: [],
    searchEntryPoint: { renderedContent: '<div>logitech</div>' },
  },
};

/** URL Context: strona pobrana, cena widoczna. */
export const urlOkResponse = (url: string, price: number): GenResponse => ({
  text: '```json\n' + JSON.stringify({ priceFound: true, price, currency: 'PLN', captchaOrBlocked: false, note: '' }) + '\n```',
  urlContextMetadata: [{ retrievedUrl: url, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' }],
});

/** URL Context: sklep zablokował odczyt. */
export const urlBlockedResponse = (url: string): GenResponse => ({
  text: '```json\n{"priceFound": false, "price": null, "currency": "PLN", "captchaOrBlocked": true, "note": "CAPTCHA"}\n```',
  urlContextMetadata: [{ retrievedUrl: url, urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_ERROR' }],
});
