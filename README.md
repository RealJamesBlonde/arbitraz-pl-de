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
