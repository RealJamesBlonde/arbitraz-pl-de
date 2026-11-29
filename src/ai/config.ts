/**
 * Konfiguracja AI – JEDYNE miejsce z nazwami modeli Gemini.
 * Zmień tutaj, gdy Google wyda nowsze modele lub wycofa obecne.
 */
export const MODELS = {
  /** Szybszy i tańszy: kurs EUR/PLN, naprawa JSON, proste zadania. */
  fast: 'gemini-3.6-flash',
  /** Mocniejszy: identyfikacja produktu, wyszukiwanie ofert, potwierdzanie cen przez URL Context.
   *  Na razie ten sam stabilny model co `fast` – zmień tutaj, gdy będzie dostępny stabilny mocniejszy model. */
  strong: 'gemini-3.6-flash',
} as const;

export type ModelRole = keyof typeof MODELS;

/** Domyślna tolerancja zgodności ceny odczytanej ze strony z ceną podaną przez model (%). */
export const DEFAULT_PRICE_TOLERANCE_PCT = 2;

/** Domyślny czas ważności cache wyników wyszukiwania (godziny). */
export const DEFAULT_CACHE_HOURS = 24;

/** Maksymalna liczba ofert zwracanych na jedno źródło / rynek. */
export const MAX_OFFERS_PER_SOURCE = 5;
