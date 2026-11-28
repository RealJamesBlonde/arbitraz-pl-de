import { describe, expect, it } from 'vitest';
import { extractBalanced, jsonCandidates, parseModelJson, parsePriceText, toNumber, toStrArray, toTri } from './parse';

describe('parseModelJson – przykładowe odpowiedzi modelu', () => {
  it('blok ```json poprzedzony tekstem', () => {
    const text = `Znalazłem 2 oferty:
Allegro – 199,99 PLN – https://allegro.pl/oferta/1

\`\`\`json
{ "offers": [ { "seller": "Sklep A", "price": 199.99, "url": "https://allegro.pl/oferta/1" } ] }
\`\`\`
Mam nadzieję, że pomogłem.`;
    const r = parseModelJson<{ offers: { price: number }[] }>(text);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.offers[0].price).toBe(199.99);
  });

  it('blok ``` bez oznaczenia języka', () => {
    const r = parseModelJson('Wynik:\n```\n{"rate": 4.25}\n```');
    expect(r).toEqual({ ok: true, value: { rate: 4.25 } });
  });

  it('JSON bez bloku, otoczony tekstem', () => {
    const r = parseModelJson('Oto dane: {"a": {"b": [1, 2]}, "c": "x}y"} – koniec.');
    expect(r).toEqual({ ok: true, value: { a: { b: [1, 2] }, c: 'x}y' } });
  });

  it('przecinki na końcu, komentarze i „cudzysłowy” drukarskie są naprawiane', () => {
    const text = '```json\n{\n  “price”: 12.5, // cena\n  "list": [1, 2, 3,],\n  /* blok */ "url": "https://x.pl/a//b",\n}\n```';
    const r = parseModelJson<{ price: number; list: number[]; url: string }>(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.price).toBe(12.5);
      expect(r.value.list).toEqual([1, 2, 3]);
      expect(r.value.url).toBe('https://x.pl/a//b');
    }
  });

  it('ucięta odpowiedź z niezamkniętym blokiem – nadal próbuje', () => {
    const r = parseModelJson('```json\n{"offers": []}\n');
    expect(r).toEqual({ ok: true, value: { offers: [] } });
  });

  it('kilka bloków – bierze pierwszy poprawny', () => {
    const r = parseModelJson('```json\n{zepsuty\n```\n```json\n{"ok": 1}\n```');
    expect(r).toEqual({ ok: true, value: { ok: 1 } });
  });

  it('brak JSON i pusta odpowiedź → błąd bez wyjątku', () => {
    expect(parseModelJson('Niestety nic nie znalazłem.').ok).toBe(false);
    expect(parseModelJson('').ok).toBe(false);
    expect(parseModelJson(undefined).ok).toBe(false);
  });

  it('nienaprawialny JSON → błąd', () => {
    const r = parseModelJson('```json\n{"a": tak}\n```');
    expect(r.ok).toBe(false);
  });

  it('jsonCandidates i extractBalanced respektują łańcuchy znaków', () => {
    expect(extractBalanced('x [1, "]", 2] y', 2)).toBe('[1, "]", 2]');
    expect(jsonCandidates('nic')).toEqual([]);
  });
});

describe('normalizacja wartości', () => {
  it('ceny w formatach PL/DE/EN', () => {
    expect(parsePriceText('199,99 zł')).toBe(199.99);
    expect(parsePriceText('1.299,00 €')).toBe(1299);
    expect(parsePriceText('1 299,00 zł')).toBe(1299);
    expect(parsePriceText('1,299.50')).toBe(1299.5);
    expect(parsePriceText('EUR 64.90')).toBe(64.9);
    expect(parsePriceText('1.299')).toBe(1299);
    expect(parsePriceText('15,-')).toBe(15);
    expect(parsePriceText('bez ceny')).toBeNull();
  });

  it('toNumber: „brak danych” → null', () => {
    expect(toNumber('brak danych')).toBeNull();
    expect(toNumber(null)).toBeNull();
    expect(toNumber(12)).toBe(12);
    expect(toNumber('12,50')).toBe(12.5);
  });

  it('toTri i toStrArray', () => {
    expect(toTri(true)).toBe('tak');
    expect(toTri('Nein')).toBe('nie');
    expect(toTri('brak danych')).toBe('brak');
    expect(toStrArray('brak danych')).toEqual([]);
    expect(toStrArray(['a', '', 'b'])).toEqual(['a', 'b']);
  });
});
