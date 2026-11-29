/**
 * Cienka warstwa nad @google/genai.
 * Reszta kodu zna tylko typ `Generate`, dzięki czemu logikę da się testować na przykładowych odpowiedziach.
 */
import { MODELS, type ModelRole } from './config';
import type { GMetadata, GUrlMetadata } from './verify';

export type AiTool = 'googleSearch' | 'urlContext';

export interface GenRequest {
  role: ModelRole;
  prompt: string;
  tools?: AiTool[];
  /** Wymuś odpowiedź JSON (tylko bez narzędzi – np. naprawa JSON). */
  jsonMode?: boolean;
  /** Opis dla wskaźnika ładowania, np. „Szukam cen na Allegro…”. */
  label?: string;
}

export interface GenResponse {
  text: string;
  groundingMetadata?: GMetadata;
  urlContextMetadata?: GUrlMetadata[];
}

export type Generate = (req: GenRequest) => Promise<GenResponse>;

export type AiErrorKind = 'noKey' | 'invalidKey' | 'modelNotFound' | 'quota' | 'network' | 'noResults' | 'blocked' | 'parse' | 'cancelled' | 'server' | 'other';

export class AiError extends Error {
  constructor(
    public kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export const ERROR_TEXT: Record<AiErrorKind, string> = {
  noKey: 'Brak klucza Gemini API – wpisz go w profilu sprzedawcy.',
  invalidKey: 'Nieprawidłowy klucz Gemini API (albo brak uprawnień do modelu). Sprawdź klucz w profilu sprzedawcy.',
  modelNotFound: 'Model niedostępny – zmień nazwę modelu w src/ai/config.ts.',
  quota: 'Przekroczony limit API (za dużo zapytań na minutę albo wyczerpany budżet). Spróbuj ponownie za chwilę.',
  network: 'Brak połączenia z Gemini API. Sprawdź internet i spróbuj ponownie.',
  noResults: 'Wyszukiwanie nie znalazło wyników.',
  blocked: 'Strona zablokowała odczyt – sprawdź link ręcznie.',
  parse: 'Nie udało się odczytać odpowiedzi modelu (błąd parsowania JSON).',
  cancelled: 'Wywołanie anulowane (osiągnięty miesięczny limit wywołań).',
  server: 'Serwer Gemini jest chwilowo niedostępny. Spróbuj ponownie za chwilę.',
  other: 'Nieoczekiwany błąd wywołania AI.',
};

/** Zamienia dowolny błąd (SDK, sieć) na AiError z rodzajem do wyświetlenia. */
export function classifyError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  const err = e as { status?: number; message?: string; name?: string };
  const msg = String(err?.message ?? e);
  const status = typeof err?.status === 'number' ? err.status : Number(msg.match(/\b(4\d\d|5\d\d)\b/)?.[1] ?? NaN);
  if (/api[ _-]?key/i.test(msg) && /(not valid|invalid|expired)/i.test(msg)) return new AiError('invalidKey', ERROR_TEXT.invalidKey);
  if (status === 401 || status === 403 || /PERMISSION_DENIED/.test(msg)) return new AiError('invalidKey', ERROR_TEXT.invalidKey);
  if (status === 404 || /\bNOT_FOUND\b|is not found for API version/i.test(msg)) {
    return new AiError('modelNotFound', `${ERROR_TEXT.modelNotFound} (${msg})`);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) return new AiError('quota', ERROR_TEXT.quota);
  if (status >= 500) return new AiError('server', ERROR_TEXT.server);
  if (/failed to fetch|fetch failed|network|ERR_/i.test(msg) || err?.name === 'TypeError') return new AiError('network', ERROR_TEXT.network);
  return new AiError('other', `${ERROR_TEXT.other} ${msg}`.trim());
}

/** Prawdziwy klient Gemini. SDK ładowane dynamicznie – nie obciąża aplikacji w trybie ręcznym. */
export function createGeminiGenerate(apiKey: string): Generate {
  let clientPromise: Promise<import('@google/genai').GoogleGenAI> | null = null;
  const client = () =>
    (clientPromise ??= import('@google/genai').then(({ GoogleGenAI }) => new GoogleGenAI({
      apiKey,
      // Google Search (grounding) i URL Context są dostępne w API v1beta.
      httpOptions: { apiVersion: 'v1beta' },
    })));

  return async (req) => {
    if (!apiKey.trim()) throw new AiError('noKey', ERROR_TEXT.noKey);
    try {
      const ai = await client();
      const tools = (req.tools ?? []).map((t) => (t === 'googleSearch' ? { googleSearch: {} } : { urlContext: {} }));
      const res = await ai.models.generateContent({
        model: MODELS[req.role],
        contents: req.prompt,
        config: {
          ...(tools.length ? { tools } : {}),
          ...(req.jsonMode && !tools.length ? { responseMimeType: 'application/json' } : {}),
        },
      });
      const cand = res.candidates?.[0];
      return {
        text: res.text ?? '',
        groundingMetadata: cand?.groundingMetadata as GMetadata | undefined,
        urlContextMetadata: cand?.urlContextMetadata?.urlMetadata as GUrlMetadata[] | undefined,
      };
    } catch (e) {
      throw classifyError(e);
    }
  };
}

export interface CallHooks {
  /** Wywoływane przed każdym wywołaniem; false = anuluj (np. po przekroczeniu limitu użytkownik odmówił). */
  beforeCall?: (req: GenRequest) => Promise<boolean> | boolean;
  /** Wywoływane po wysłaniu wywołania (także nieudanego) – do licznika. */
  afterCall?: (req: GenRequest) => void;
  /** Opis bieżącej czynności dla wskaźnika ładowania. */
  onLabel?: (label: string) => void;
}

/** Dokłada licznik, limit i opis czynności do dowolnego Generate. */
export function withHooks(base: Generate, hooks: CallHooks): Generate {
  return async (req) => {
    if (req.label) hooks.onLabel?.(req.label);
    if (hooks.beforeCall && !(await hooks.beforeCall(req))) throw new AiError('cancelled', ERROR_TEXT.cancelled);
    try {
      const res = await base(req);
      hooks.afterCall?.(req);
      return res;
    } catch (e) {
      const ae = classifyError(e);
      if (ae.kind !== 'noKey') hooks.afterCall?.(req); // wywołanie poszło do API – liczy się
      throw ae;
    }
  };
}
