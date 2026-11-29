/** Treści promptów. Model ma zwracać JSON w bloku ```json – parsowanie jest odporne na błędy (parse.ts). */
import { MAX_OFFERS_PER_SOURCE } from './config';
import type { Condition, ProductIdentity } from '../domain/types';

const NO_INVENT = `STRICT RULES:
- Never invent or estimate prices, shipping costs, sales counts, rankings or any other data.
- If a value is not visible in a source you found, write "brak danych" (or null for numbers).
- Every price MUST come with the direct URL of the page where you saw it (the shop/marketplace URL, never a google.com or vertexaisearch redirect link).
- Give only URLs that appear literally in your search results. Never build, complete or guess a URL yourself (e.g. from a product name, offer ID or the shop's URL pattern). If you do not have the exact URL from the results, write "brak danych" as the URL.`;

const JSON_FORMAT = `Return the JSON in a single fenced block that starts with \`\`\`json and ends with \`\`\`. Do not copy the // explanations into your JSON.`;

export function identifyPrompt(input: { name: string; ean: string; link: string; condition: Condition }): string {
  return `You help a Polish seller who buys products in Poland/EU and resells them in Germany (eBay.de, Kaufland.de, Amazon.de).
Use Google Search to identify exactly this product:
- Name: ${input.name || 'brak'}
- EAN: ${input.ean || 'brak'}
- Link: ${input.link || 'brak'}
- Condition: ${input.condition === 'nowy' ? 'new' : 'used'}

Determine: exact model, EAN, manufacturer, Polish name, German product name (as used on German marketplaces), category, variants (colours, sizes, regional versions).
Warn about PL vs DE differences that could make the product unsellable or less attractive in Germany: Polish keyboard layout instead of QWERTZ, no German manual or packaging, regional version, different software/firmware version, different plug or power supply. Only list differences that apply to this product.
Also determine:
- does it contain electronics (ElektroG/WEEE) and does it contain batteries (BattG)?
- must the price show a Grundpreis (unit price per kg/l/m according to PAngV)? If yes, the unit.
- GPSR data: manufacturer name, postal address, contact (e-mail/website), and the responsible person in the EU – ONLY if present in sources, otherwise "brak danych".

${NO_INVENT}

First write 2–4 short sentences in Polish summarizing what you found. Then the JSON:
{
  "model": string, "ean": string, "manufacturer": string, "namePl": string, "nameDe": string, "category": string,
  "variants": string[], "plDeDifferences": string[],
  "hasElectronics": true|false|null, "hasBatteries": true|false|null,
  "grundpreisRequired": true|false|null, "grundpreisUnit": string,
  "gpsr": { "manufacturerName": string, "manufacturerAddress": string, "manufacturerContact": string,
            "euResponsibleName": string, "euResponsibleAddress": string, "euResponsibleContact": string },
  "notes": string
}
Write texts for the user (plDeDifferences, notes) in Polish.
${JSON_FORMAT}`;
}

function productLine(id: ProductIdentity, condition: Condition): string {
  return `Product: ${id.manufacturer} ${id.model} (PL: "${id.namePl}", DE: "${id.nameDe}"), EAN: ${id.ean || 'brak'}. Condition: ${
    condition === 'nowy' ? 'NEW only' : 'USED only'
  }.`;
}

export const SOURCE_HINTS: Record<string, string> = {
  allegro: 'Allegro.pl',
  ceneo: 'Ceneo.pl (price comparison – give the shop offers listed there)',
  amazonpl: 'Amazon.pl',
  sklepypl: 'Polish online shops such as x-kom.pl, mediaexpert.pl, morele.net, euro.com.pl, komputronik.pl',
  olx: 'OLX.pl (mostly private sellers)',
  ue: 'Amazon.de and other EU online shops shipping to Poland',
  aliexpress: 'AliExpress and Temu (non-EU sellers)',
};

export function purchasePrompt(id: ProductIdentity, condition: Condition, sourceId: string, quantity: number): string {
  const nonEu = sourceId === 'aliexpress';
  return `Find current PURCHASE offers for the product below on: ${SOURCE_HINTS[sourceId] ?? sourceId}.
${productLine(id, condition)}
Quantity to buy: ${quantity} (mention lower unit prices for this quantity only if shown on the page).
Return up to ${MAX_OFFERS_PER_SOURCE} cheapest offers of exactly this product and condition. Give prices exactly as shown on the page, with their currency (do not convert currencies).

${NO_INVENT}

First list every offer in ONE sentence each, in this exact form: "<shop or seller> – <price> <currency> – <url>". Then the JSON:
{
  "offers": [{
    "seller": string,
    "price": number,            // unit price as shown, gross
    "currency": "PLN"|"EUR",
    "shipping": number|null,    // delivery cost to Poland, null = brak danych
    "condition": "nowy"|"używany",
    "url": string,
    "sellerType": "firma"|"osoba prywatna"|"brak danych",
    "vatInvoice": "tak"|"nie"|"brak danych"${nonEu ? `,
    "iossVatIncluded": "tak"|"nie"|"brak danych"   // price already includes VAT collected by the platform (IOSS)` : ''}
  }]
}
If nothing is found, return {"offers": []}.
${JSON_FORMAT}`;
}

export const MARKET_HINTS: Record<string, string> = {
  ebay: 'eBay.de',
  kaufland: 'Kaufland.de',
  amazon: 'Amazon.de',
};

export function salePrompt(id: ProductIdentity, condition: Condition, market: string): string {
  const amazon = market === 'amazon';
  const ebay = market === 'ebay';
  return `Find the current LOWEST competitor price in Germany for the product below on ${MARKET_HINTS[market] ?? market}, including shipping to a German customer, for the same condition only.
${productLine(id, condition)}
Also give reference prices from idealo.de and geizhals.de (lowest price incl. shipping), with links.
Number of offers: only if visible on the page, otherwise "brak danych".
Demand – only if visible on the page, otherwise "brak danych":${ebay ? ' eBay.de number of sold items ("verkauft").' : ''}${
    amazon ? ' Amazon.de Best Sellers Rank (BSR) with category, and number of reviews.' : ''
  }${amazon ? '\nAmazon.de additionally, if visible: Buy Box price, whether the competitor offer has Prime/FBA, declared delivery time.' : ''}

${NO_INVENT}

First write ONE sentence: "<marketplace> – najniższa cena <total price> EUR z wysyłką – <url>". Then the JSON:
{
  "lowest": { "seller": string, "price": number|null, "shipping": number|null, "total": number|null, "url": string },
  "offersCount": string,
  "idealo": { "price": number|null, "url": string },
  "geizhals": { "price": number|null, "url": string },
  "demand": { "soldCount": number|null, "bsr": number|null, "bsrCategory": string, "reviews": number|null }${
    amazon ? `,
  "amazon": { "buyBoxPrice": number|null, "prime": "tak"|"nie"|"brak danych", "deliveryTime": string }` : ''
  }
}
Prices in EUR. If nothing is found, set "lowest" fields to null.
${JSON_FORMAT}`;
}

export function urlCheckPrompt(url: string, productName: string, currency: string): string {
  return `Open this URL with the URL context tool: ${url}
Read the CURRENT price of the product "${productName}" on that page, as shown to a customer (in ${currency}).
Do not use any other source. If the page did not load, shows a CAPTCHA/robot check, or the price is not visible (e.g. loaded by script), say so.
Return only:
\`\`\`json
{ "priceFound": true|false, "price": number|null, "currency": string, "captchaOrBlocked": true|false, "note": string }
\`\`\``;
}

export function repairPrompt(badText: string): string {
  return `Convert the following text into valid JSON. Keep all values exactly as they are, do not add, guess or remove data. Output only JSON.

${badText}`;
}

export function exchangeRatePrompt(): string {
  return `Use Google Search to find the current EUR/PLN exchange rate (1 EUR in PLN), preferably the NBP average rate (tabela A) or ECB reference rate.
${NO_INVENT}
First one sentence with rate, date and source. Then:
\`\`\`json
{ "rate": number, "date": "YYYY-MM-DD", "source": string, "url": string }
\`\`\``;
}
