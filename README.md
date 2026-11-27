# Arbitraż PL → DE

Aplikacja webowa po polsku, która pomaga znaleźć produkty do kupienia taniej w Polsce (lub w UE) i sprzedaży z zyskiem w Niemczech na eBay.de, Kaufland.de i Amazon.de.

- Ceny i dane produktów podpowiada Gemini z wyszukiwarką Google. Ostatecznie zatwierdza je człowiek.
- Kalkulator zysku (VAT, cło, prowizje, zwroty, podatek) jest liczony w kodzie, nie przez AI, i ma testy.
- Działa w przeglądarce, bez backendu. Klucz Gemini API wpisuje użytkownik; zostaje tylko w jego przeglądarce.

Pełna specyfikacja: [SPEC.md](SPEC.md).

## Etapy

1. **MVP (bez AI):** profil sprzedawcy, formularz, ręczne wpisywanie cen, kalkulator z testami, tabela wyników.
2. **AI:** identyfikacja produktu, wyszukiwanie i weryfikacja cen, cache, licznik wywołań.
3. **Flagi ryzyka** i generator oferty po niemiecku.
4. **Dodatki:** tryb wielu produktów, rejestr sprzedaży z licznikami progów, eksporty.

> Ceny pochodzą z wyszukiwarki i mogą być nieaktualne. Zasady VAT i rejestracji skonsultuj z księgowym.

## Uruchomienie (Etap 1)

```bash
npm install
npm run dev      # serwer deweloperski
npm test         # testy kalkulatora (Vitest)
npm run build    # wersja produkcyjna w dist/
```

- Kalkulator: `src/calc/calculator.ts` (czyste funkcje, bez React i AI), testy w `src/calc/calculator.test.ts` – w tym przypadki A, B, C ze specyfikacji.
- Reguły profilu i tabela kombinacji: `src/domain/rules.ts`.
- Publikacja: `.github/workflows/deploy.yml` – po każdym pushu na `main` testy, build i wdrożenie na GitHub Pages
  (w ustawieniach repo: **Settings → Pages → Source: GitHub Actions**).
