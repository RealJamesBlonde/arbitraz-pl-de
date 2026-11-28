/**
 * Odporne parsowanie JSON z odpowiedzi modelu.
 * Model ma zwracać blok ```json w zwykłym tekście, ale bywa różnie:
 * brak bloku, tekst przed/po, przecinki na końcu list, komentarze, „inteligentne” cudzysłowy.
 */

export type ParseResult<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** Zwraca wszystkie kandydackie fragmenty JSON z tekstu, w kolejności od najbardziej prawdopodobnego. */
export function jsonCandidates(text: string): string[] {
  const out: string[] = [];
  // 1. Bloki ```json … ``` (także ``` bez języka)
  const fence = /```(?:json|JSON)?\s*\n?([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(text)) !== null) out.push(m[1].trim());
  // 2. Niezamknięty blok ```json na końcu (odpowiedź ucięta)
  const open = text.match(/```(?:json|JSON)?\s*\n([\s\S]*)$/);
  if (open && !open[1].includes('```')) out.push(open[1].trim());
  // 3. Pierwszy zbalansowany obiekt / tablica w surowym tekście
  for (const start of ['{', '[']) {
    const idx = text.indexOf(start);
    if (idx >= 0) {
      const balanced = extractBalanced(text, idx);
      if (balanced) out.push(balanced);
    }
  }
  return [...new Set(out)];
}

/** Wycina zbalansowany fragment od `{` lub `[` z uwzględnieniem łańcuchów znaków. */
export function extractBalanced(text: string, start: number): string | null {
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** Drobne naprawy typowych błędów modeli. */
export function repairJsonText(s: string): string {
  let t = s.replace(/^﻿/, '');
  t = t.replace(/[“”„]/g, '"'); // „ ” “ → "
  t = stripComments(t);
  t = t.replace(/,\s*([}\]])/g, '$1'); // przecinek przed } lub ]
  return t.trim();
}

function stripComments(s: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i++;
    } else out += ch;
  }
  return out;
}

/** Parsuje JSON z odpowiedzi modelu. Nie rzuca wyjątków. */
export function parseModelJson<T = unknown>(text: string | undefined | null): ParseResult<T> {
  if (!text || !text.trim()) return { ok: false, error: 'Pusta odpowiedź modelu' };
  const candidates = jsonCandidates(text);
  if (candidates.length === 0) return { ok: false, error: 'Brak JSON w odpowiedzi' };
  let lastErr = '';
  for (const c of candidates) {
    for (const variant of [c, repairJsonText(c)]) {
      try {
        return { ok: true, value: JSON.parse(variant) as T };
      } catch (e) {
        lastErr = (e as Error).message;
      }
    }
  }
  return { ok: false, error: `Nieprawidłowy JSON: ${lastErr}` };
}

// ---------- Normalizacja wartości z JSON ----------

const NO_DATA = /^(brak danych|brak|n\/a|na|null|none|unknown|nieznany|-|—|)$/i;

/** Liczba z wartości modelu: 199.99, "199,99 zł", "1.299,00 €", "1 299,00". null = brak danych. */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (NO_DATA.test(s)) return null;
  return parsePriceText(s);
}

/** Parsuje cenę zapisaną w tekście (formaty PL/DE/EN). */
export function parsePriceText(s: string): number | null {
  const m = s.replace(/ /g, ' ').match(/\d[\d\s.,']*/);
  if (!m) return null;
  let num = m[0].trim().replace(/[\s']/g, '');
  num = num.replace(/[.,]$/, '');
  const lastComma = num.lastIndexOf(',');
  const lastDot = num.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // separator dziesiętny = ostatni z nich
    if (lastComma > lastDot) num = num.replace(/\./g, '').replace(',', '.');
    else num = num.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const decimals = num.length - lastComma - 1;
    const commas = (num.match(/,/g) ?? []).length;
    num = commas === 1 && decimals !== 3 ? num.replace(',', '.') : num.replace(/,/g, '');
  } else if (lastDot >= 0) {
    const decimals = num.length - lastDot - 1;
    const dots = (num.match(/\./g) ?? []).length;
    if (dots > 1 || decimals === 3) num = num.replace(/\./g, '');
  }
  const n = Number(num);
  return Number.isFinite(n) ? n : null;
}

export function toStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

/** "tak"/"nie"/"brak danych" z wartości modelu (bool, "yes", "tak", null…). */
export function toTri(v: unknown): 'tak' | 'nie' | 'brak' {
  if (v === true) return 'tak';
  if (v === false) return 'nie';
  const s = toStr(v).toLowerCase();
  if (['tak', 'yes', 'true', 'ja'].includes(s)) return 'tak';
  if (['nie', 'no', 'false', 'nein'].includes(s)) return 'nie';
  return 'brak';
}

export function toBoolOrNull(v: unknown): boolean | null {
  const t = toTri(v);
  return t === 'tak' ? true : t === 'nie' ? false : null;
}

export function toStrArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(toStr).filter(Boolean);
  const s = toStr(v);
  return s && !NO_DATA.test(s) ? [s] : [];
}
