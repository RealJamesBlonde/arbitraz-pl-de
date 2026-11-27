# Arbitraż PL → DE – specyfikacja

Zbuduj aplikację webową „Arbitraż PL → DE” po polsku. Pomaga ona znaleźć produkty, które mogę kupić taniej w Polsce (lub w UE) i sprzedać z zyskiem w Niemczech na eBay.de, Kaufland.de i Amazon.de. Nie używaj żadnych zewnętrznych API poza Gemini API. Do wyszukiwania ofert i cen użyj Gemini z narzędziem Google Search (grounding) oraz narzędziem URL Context do odczytu konkretnych stron. Możemy używać różnych dostępnych modeli Gemini: szybszego do prostych zadań (kurs, naprawa JSON, tłumaczenia), mocniejszego do wyszukiwania ofert i analizy ryzyk. Nazwy modeli trzymaj w jednym miejscu w konfiguracji, żeby łatwo je zmienić.

**Stos technologiczny:** Vite + React + TypeScript, oficjalny SDK `@google/genai`, testy w Vitest. Aplikacja działa w całości w przeglądarce (bez backendu). Kalkulator to osobny moduł czystych funkcji TypeScript (bez React, bez AI), w pełni pokryty testami.

**ZASADA NADRZĘDNA:** AI tylko PODPOWIADA ceny i dane. Ostatecznie zatwierdza je człowiek. Każdą cenę, koszt i flagę da się ręcznie wpisać, poprawić lub odrzucić. Aplikacja musi być w pełni użyteczna nawet wtedy, gdy wyszukiwanie nic nie znajdzie (tryb ręczny).

---

## 0. Ustawienia i profil sprzedawcy (pierwsze uruchomienie, potem w menu)

- **Klucz Gemini API:** wpisywany przez użytkownika, zapisany tylko w localStorage, nigdy w kodzie. Obok pola notka: „Zalecane: ogranicz klucz w Google Cloud do Gemini API i ustaw limit budżetu”.
- **Forma działalności:** nierejestrowana / JDG / spółka.
- **Status VAT:** „zwolniony z VAT” / „czynny VAT – stawka PL” / „OSS – VAT niemiecki 19%”. Dodatkowo przełącznik „stosuję procedurę marży dla towarów używanych” (dostępny tylko przy czynnym VAT lub OSS). Notka: „Zasady VAT przy sprzedaży do innych krajów UE skonsultuj z księgowym”.
- **Próg sprzedaży wysyłkowej w UE:** przy statusie „zwolniony” lub „czynny VAT – stawka PL” aplikacja sumuje z rejestru sprzedaży przychód B2C do innych krajów UE w bieżącym roku (bez transakcji w procedurze marży) i pokazuje pasek zużycia progu 10 000 € (edytowalny). Ostrzeżenie przy 80% i 100%: „Po przekroczeniu progu sprzedaż do DE wymaga naliczania niemieckiego VAT (np. przez OSS) – skonsultuj z księgowym”.
- **Podatek dochodowy:** forma opodatkowania (skala / liniowy / ryczałt) i edytowalna stawka %. Przy skali i liniowym podatek liczony od zysku, przy ryczałcie od przychodu. Domyślnie: nierejestrowana → skala 12%, ryczałt → 3% (handel). Notka: „Wyliczenie orientacyjne, bez ZUS, kwoty wolnej i ulg”.
- **Rejestracje i dokumenty:** mam numer VAT-UE: tak/nie. Mam rejestrację LUCID (VerpackG): tak/nie. Mam rejestrację ElektroG / upoważnionego przedstawiciela w DE: tak/nie. Mam rejestrację BattG: tak/nie. Mam Impressum i Widerrufsbelehrung po niemiecku: tak/nie. Mam konto sprzedawcy na: eBay.de / Kaufland.de / Amazon.de.
- **Koszty stałe miesięcznie** (np. licencja opakowań, przedstawiciel ElektroG, abonamenty platform) oraz przewidywana liczba sprzedanych sztuk w miesiącu. Kod rozkłada te koszty na sztukę.
- **Blokady wg profilu:** aplikacja blokuje lub wyszarza niedostępne kombinacje z krótkim wyjaśnieniem. Przykłady: Kaufland.de wymaga zarejestrowanej działalności, VAT-UE i LUCID. Amazon.de również weryfikuje numer LUCID przy sprzedaży do Niemiec. Elektronika bez ElektroG jest oznaczona na czerwono, produkty z bateriami bez BattG na czerwono. Wszystkie wymogi platform oznacz jako „stan wiedzy na [data] – sprawdź aktualne zasady platformy”.
- **Notka DAC7:** „Platformy raportują do administracji skarbowej (która przekazuje dane do Polski) sprzedawców z min. 30 transakcjami lub min. 2000 € przychodu rocznie na danej platformie”.

## 1. Formularz wejściowy

- **Produkt:** nazwa, kod EAN lub link do oferty.
- **Stan:** nowy / używany. Przy „używany” pokaż ostrzeżenie, że porównanie cen jest mniej wiarygodne.
- **Ilość do zakupu:** 1, 5, 10 lub własna (cena hurtowa może być niższa).
- **Rynki sprzedaży w DE** (checkboxy): eBay.de, Kaufland.de, Amazon.de. Rynki niedostępne wg profilu są wyszarzone.
- **Źródła zakupu** (checkboxy): Allegro, Ceneo, Amazon.pl, sklepy PL (x-kom, Media Expert, Morele itp.), OLX, Amazon.de/inne sklepy UE. Opcjonalnie: AliExpress / Temu.
- **Opcjonalny rabat przy zakupie:** kwota lub %, z oznaczeniem „jednorazowy” / „powtarzalny”.
- **Przycisk „Wpiszę ceny ręcznie”:** pomija kroki AI 2–3 i przechodzi od razu do formularza ofert z pustymi wierszami do uzupełnienia.

## 2. Krok AI: identyfikacja produktu

Gemini ustala dokładny model, EAN, producenta, niemiecką nazwę produktu, kategorię i warianty. Ostrzega o różnicach PL vs DE, które mogą uniemożliwić sprzedaż: polska klawiatura zamiast QWERTZ, brak niemieckiej instrukcji lub opakowania, wersja regionalna, inna wersja oprogramowania, inna wtyczka lub zasilacz. Ustala też:
- czy produkt zawiera elektronikę lub baterie (potrzebne do flag ElektroG/BattG),
- czy cena musi mieć Grundpreis (cena za kg/litr/metr wg PAngV),
- dane producenta i osoby odpowiedzialnej w UE (GPSR), jeśli są dostępne w źródłach.

Pokaż to użytkownikowi do potwierdzenia lub poprawy przed dalszym wyszukiwaniem. Wyszukiwanie ofert ruszy dopiero po potwierdzeniu.

## 3. Krok AI: wyszukiwanie ofert

**Ceny zakupu** w wybranych źródłach PL/UE: sprzedawca, cena, koszt dostawy, stan, link, typ sprzedawcy (firma / osoba prywatna / brak danych), czy jest faktura VAT (tak / nie / brak danych). Dla AliExpress/Temu: czy cena zawiera już VAT pobrany przez platformę (IOSS) – tak / nie / brak danych.

**Ceny sprzedaży w Niemczech:** najniższa cena konkurencji z wysyłką na każdym wybranym rynku, tylko dla tego samego stanu (nowy/używany), ceny z idealo.de i geizhals.de jako punkt odniesienia, link. Liczbę ofert podawaj tylko wtedy, gdy jest widoczna na stronie. W przeciwnym razie wpisz „brak danych”.

**Dla Amazon.de** dodatkowo, jeśli widoczne: cena Buy Box, czy oferta konkurencji ma Prime/FBA, deklarowany czas dostawy. Notka w wynikach: „Najniższa cena na Amazonie to nie zawsze cena Buy Box. Wysyłka z PL (2–4 dni) przegrywa zwykle z ofertami Prime”.

**Popyt** (tylko jeśli widoczny na stronie, inaczej „brak danych”): na eBay.de liczba sprzedanych sztuk („verkauft”), na Amazon.de ranking bestsellerów (BSR) i kategoria, liczba opinii. Pokaż wskaźnik popytu: wysoki / średni / niski / brak danych, z wyjaśnieniem, z czego wynika.

**ZASADA:** model nigdy nie wymyśla cen ani danych o popycie. Jeśli nie znalazł wartości w źródle, wpisuje „brak danych”. Każda cena musi mieć link do źródła.

Przy każdej cenie zapisz:
- poziom pewności: „odczytana ze strony” (URL Context) / „ze snippetu wyszukiwarki” / „niezweryfikowana” / „wpisana ręcznie”,
- datę i godzinę wyszukiwania.

**Weryfikacja w kodzie:**
- Adresy w `groundingMetadata.groundingChunks` to zwykle linki przekierowujące Google (`vertexaisearch.cloud.google.com/grounding-api-redirect/...`), a pole `title` zawiera najczęściej domenę strony. NIE porównuj więc pełnych adresów. Porównuj domenę z linku podanego przez model z `title` / domeną chunków.
- Dodatkowo użyj `groundingSupports`: sprawdź, czy fragment odpowiedzi zawierający daną cenę jest podparty co najmniej jednym chunkiem z tej samej domeny.
- Cena dostaje status „ze snippetu wyszukiwarki”, gdy zgadza się domena i jest podparcie w `groundingSupports`. W przeciwnym razie „niezweryfikowana”: pokaż ją na szaro, nie trafia do domyślnego sortowania.
- Status „odczytana ze strony” nadaje tylko udane wywołanie URL Context: w `urlContextMetadata` status pobrania danego adresu jest udany, a cena na stronie zgadza się z podaną (tolerancja edytowalna, domyślnie 2%).

**URL Context dla najlepszych kandydatów:** dla 3 najlepszych kandydatów (najtańszy zakup, najtańsza konkurencja na każdym rynku) wykonaj dodatkowe wywołanie z URL Context, które otwiera stronę i potwierdza cenę. Wiele sklepów (Allegro, Amazon, Ceneo) blokuje automatyczny odczyt lub ładuje cenę skryptem. Gdy URL Context zwróci błąd pobrania, stronę bez ceny lub CAPTCHA, zostaw poprzedni poziom pewności i pokaż komunikat „nie udało się otworzyć strony – sprawdź link ręcznie” z przyciskiem otwierającym link i polem do wpisania ceny.

**Format odpowiedzi:** poproś model, żeby zwrócił JSON w bloku ```json w zwykłym tekście, i parsuj go odpornie na błędy. Jeśli parsowanie się nie uda, wykonaj drugie wywołanie (bez wyszukiwania), które tylko zamienia odpowiedź na poprawny JSON. Jeśli wybrany model obsługuje wymuszony JSON razem z Google Search i zwraca przy tym metadane groundingu, można go użyć, ale fallback z blokiem ```json zostaje.

**Źródła:** pokaż listę źródeł z metadanych groundingu oraz wymagane przez Google sugestie wyszukiwania (Search Suggestions, `searchEntryPoint`), zgodnie z wymaganiami wyświetlania Google.

**Cache:** zapisuj wyniki per EAN + źródło w localStorage na 24 h (czas edytowalny; sprawdź, czy warunki korzystania z Grounding with Google Search dopuszczają przechowywanie wyników przez ten czas). Przy ponownym wyszukiwaniu zapytaj „użyć zapisanych wyników z [data] czy wyszukać od nowa?”.

**Licznik wywołań AI** w bieżącej sesji i w miesiącu, widoczny w nagłówku. Osobno licz wywołania z Google Search (są płatne dodatkowo). Opcjonalny miesięczny limit wywołań ustawiany przez użytkownika: po jego osiągnięciu aplikacja pyta przed każdym kolejnym wywołaniem.

## 4. Kalkulator (liczony w kodzie, NIE przez AI)

Wszystkie pola mają wartości domyślne i można je edytować. Ustawienia zapisz w localStorage.

### Pola

- **Kurs EUR/PLN** (`K`): pole do wpisania + przycisk „pobierz aktualny” przez Gemini z wyszukiwarką (pokaż źródło i datę kursu).
- **Spread** przy przewalutowaniu wypłat z platform w % (domyślnie 2%; 0%, jeśli mam konto w EUR – przełącznik).
- **Zakup:** cena za sztukę, ilość, dostawa do mnie (za całe zamówienie), rabat (kwota lub %), czy jest faktura VAT, stawka VAT na fakturze zakupu (domyślnie 23%).
- **Zakup spoza UE:** liczba pozycji taryfowych w przesyłce, przełącznik „VAT pobrany przez platformę (IOSS)”, przełącznik „cło wliczone w cenę”.
- **Wysyłka PL → DE do klienta** (domyślnie 25 zł, edytowalne).
- **Wysyłka płacona przez klienta** w EUR (domyślnie 0 = darmowa wysyłka).
- **Prowizje platform** jako edytowalne % + opłata stała w EUR, osobno dla eBay.de, Kaufland.de i Amazon.de. Wartości domyślne oznacz jako „przybliżone – sprawdź aktualny cennik”. Model wysyłki na Amazon: tylko wysyłka własna (FBM); FBA poza zakresem tej wersji.
- **Zwroty:** odsetek zwrotów w % (domyślnie 5%, dla elektroniki 10%), koszt jednego zwrotu (wysyłka DE → PL, domyślnie 30 zł), odsetek zwrotów, których nie da się sprzedać ponownie jako nowe (domyślnie 20%), utrata wartości takiej sztuki w % (domyślnie 30%).
- **Koszty stałe** z profilu sprzedawcy.
- **Minimalna marża** w % (do proponowanej ceny, domyślnie 15%).

### Wzory (wszystko na sztukę, kwoty w PLN, chyba że zaznaczono EUR)

1. Przychód brutto: `R_eur = cena sprzedaży brutto + wysyłka płacona przez klienta`.
2. Prowizja: `prow_eur = R_eur × prowizja% + opłata stała`. Prowizję liczymy od ceny brutto łącznie z wysyłką płaconą przez klienta.
3. Wypłata z platformy: `wyplata = (R_eur − prow_eur) × K × (1 − spread%)`.
4. Koszt zakupu brutto: `C = (cena × ilość + dostawa do mnie − rabat) ÷ ilość`.
5. VAT należny (`vat_out`):
   - zwolniony: `0`,
   - czynny VAT PL: `R_eur × K × 23 ÷ 123`,
   - OSS: `R_eur × K × 19 ÷ 119`,
   - procedura marży (towary używane kupione bez prawa do odliczenia VAT, np. od osób prywatnych): marża `M = R_eur × K − C`; `vat_out = max(0, M) × 23 ÷ 123`. Marża jest kwotą brutto, więc VAT się z niej wyciąga, a nie dolicza. Stawka zawsze polska (23%), także przy profilu OSS, bo towarów w procedurze marży nie rozlicza się przez OSS i nie wlicza do progu 10 000 €. Notka: „Warunki stosowania procedury marży skonsultuj z księgowym”.
6. VAT naliczony od zakupu (`vat_in`): tylko przy czynnym VAT PL lub OSS i tylko gdy oferta zakupu ma fakturę VAT: `C × s ÷ (100 + s)`, gdzie `s` to stawka VAT z faktury. Zakup od osoby prywatnej, z OLX lub bez faktury: `vat_in = 0`, VAT zawarty w cenie jest kosztem. Przy procedurze marży `vat_in = 0`.
7. Koszt zakupu netto: `C_net = C − vat_in`.
8. Zakup spoza UE:
   - cło: `3 € × K × liczba pozycji taryfowych ÷ ilość` (obowiązuje od 1.07.2026 do 1.07.2028; po tej dacie pokaż ostrzeżenie „sprawdź aktualne stawki celne”). Gdy włączony przełącznik „cło wliczone w cenę”: 0.
   - VAT pobrany przez platformę (IOSS) jest już w cenie zakupu i zawsze jest kosztem. Nie podlega odliczeniu, także dla czynnego podatnika VAT (brak faktury i dokumentu importowego na kupującego). Nie doliczaj VAT importowego drugi raz.
   - bez IOSS: VAT importowy `(C + cło) × 23%`. Dla czynnego podatnika VAT z dokumentem importowym na siebie: odliczany (koszt 0, notka). W pozostałych przypadkach: koszt.
9. Zwroty: `zwroty = zwrot% × (koszt zwrotu + niesprzedawalne% × utrata% × C_net)`.
10. Koszty stałe: `stale = koszty stałe miesięcznie ÷ przewidywane sztuki w miesiącu`.
11. Zysk przed podatkiem dochodowym: `Z = wyplata − vat_out − C_net − cło − VAT importowy (jeśli koszt) − wysyłka do klienta − zwroty − stale`.
12. Przychód netto: `P_net = R_eur × K − vat_out`.
13. Podatek dochodowy: skala / liniowy: `max(0, Z) × stawka`; ryczałt: `P_net × stawka`. Zysk po podatku: `Z − podatek`.
14. Marża %: `Z ÷ P_net × 100`. ROI %: `Z ÷ (C_net + cło + VAT importowy, jeśli koszt) × 100`.
15. Próg rentowności: najniższa cena sprzedaży brutto w EUR, przy której `Z ≥ 0`. Licz numerycznie (wyszukiwanie binarne), bo procedura marży i ryczałt nie dają prostego wzoru.

Uproszczenia tej wersji (pokaż jako notkę pod kalkulatorem): VAT od kosztów usług (wysyłka, prowizje) nie jest odliczany; kwoty usług wpisujemy tak, jak faktycznie je płacimy.

### Wynik

- Na sztukę: zysk przed podatkiem dochodowym w PLN i EUR, orientacyjny zysk po podatku, marża %, ROI %, próg rentowności. Nie używaj nazwy „zysk netto” bez dopisku, przed czy po podatku dochodowym.
- Dwa warianty wyniku: BEZ rabatu (czy produkt jest opłacalny na stałe) i Z rabatem.
- Rozwijany podgląd „skąd ta liczba”: każdy składnik kosztu w osobnym wierszu.

### Testy jednostkowe (Vitest, obowiązkowe)

Testy dla każdego statusu VAT, zakupu spoza UE z IOSS i bez, procedury marży, ryczałtu oraz zwrotów. Minimum te trzy przypadki (wynik z dokładnością do 0,01):

Wspólne dane: kurs 4,25; spread 2%; prowizja 11% + 0,35 €; sprzedaż 65,00 € brutto, wysyłka płacona przez klienta 0 €; wysyłka do klienta 25 zł; koszt zwrotu 30 zł; niesprzedawalne 20%; utrata wartości 30%.

| | A | B | C |
|---|---|---|---|
| Status VAT | zwolniony | OSS 19%, faktura 23% | procedura marży |
| Podatek dochodowy | skala 12% | liniowy 19% | ryczałt 3% |
| Zakup | 1 szt. × 200 zł | 5 szt. × 180 zł + 20 zł dostawy − 50 zł rabatu | 1 szt. × 150 zł |
| Zwroty | 5% | 5% | 10% |
| Koszty stałe | 0 | 400 zł / 40 szt. | 0 |
| Prowizja (EUR) | 7,50 | 7,50 | 7,50 |
| Wypłata (PLN) | 239,49 | 239,49 | 239,49 |
| Koszt zakupu brutto | 200,00 | 174,00 | 150,00 |
| VAT należny | 0,00 | 44,11 | 23,61 |
| VAT naliczony | 0,00 | 32,54 | 0,00 |
| Zwroty na szt. | 2,10 | 1,92 | 3,90 |
| Koszty stałe na szt. | 0,00 | 10,00 | 0,00 |
| **Zysk przed podatkiem (PLN)** | **12,39** | **16,99** | **36,98** |
| Zysk przed podatkiem (EUR) | 2,91 | 4,00 | 8,70 |
| Podatek dochodowy | 1,49 | 3,23 | 7,58 |
| Zysk po podatku | 10,90 | 13,76 | 29,40 |
| Marża % | 4,48 | 7,32 | 14,64 |
| ROI % | 6,19 | 12,01 | 24,65 |
| Próg rentowności (EUR) | 61,66 | 59,39 | 52,30 |

## 5. Wyniki

- **Tabela kombinacji** „kup tu → sprzedaj tam”, posortowana wg zysku. Kolory: zielony >25% marży, żółty 10–25%, czerwony <10% (progi edytowalne). Kombinacje oparte na cenach niezweryfikowanych są oznaczone ikoną i domyślnie na końcu listy. W tabeli kolumna „popyt” i kolumna „wiek ceny” (np. „2 h temu”, „z cache, 20 h temu”).
- **Proponowana cena sprzedaży:** lekko poniżej najtańszej konkurencji (domyślnie −1%, edytowalne), ale nie niżej niż cena zapewniająca minimalną marżę ustawioną przez użytkownika. Jeśli minimalna marża wymaga ceny wyższej niż najtańsza konkurencja, pokaż wprost: „Nie da się konkurować ceną – potrzebna cena X €, konkurencja Y €”.
- **Flagi ryzyka od AI:** ryzyko podróbek, marki blokujące odsprzedaż na Amazonie, wymóg faktury od hurtowni lub producenta przy odblokowaniu marki (paragon ze sklepu detalicznego zwykle nie wystarcza), produkty wymagające rejestracji w Niemczech. Dla elektroniki i baterii: ElektroG/WEEE (stiftung ear, przedstawiciel w DE), BattG. Opakowania: rejestracja w LUCID (VerpackG). Produkty niespełniające wymogów: CE, GPSR, dane producenta i osoby odpowiedzialnej w UE. Obowiązek Grundpreis (PAngV). Wymagane Impressum i Widerrufsbelehrung dla sprzedawcy firmowego, z ostrzeżeniem, że błędy w ofertach w Niemczech grożą płatnymi upomnieniami prawnymi (Abmahnung).
- Flagi zestawiaj z profilem sprzedawcy. Jeśli wymóg jest już spełniony (np. mam LUCID), pokazuj go na zielono jako „spełnione”, a nie jako ryzyko. Każda flaga od AI ma źródło (link) lub dopisek „ocena modelu, bez źródła”.
- **Stały baner:** „Ceny pochodzą z wyszukiwarki i mogą być nieaktualne – sprawdź linki przed zakupem”.

## 6. Generator oferty po niemiecku

Przycisk „Utwórz ofertę”:
- tytuł na eBay.de (max 80 znaków) i na Kaufland.de, z licznikiem znaków,
- 5 punktów z cechami,
- opis produktu,
- słowa kluczowe,
- blok danych GPSR: producent (nazwa, adres, kontakt) i osoba odpowiedzialna w UE – z danych potwierdzonych w kroku 2; brakujące pola oznacz na czerwono „uzupełnij przed publikacją”,
- Grundpreis, jeśli wymagany,
- krótkie szablony odpowiedzi dla klienta: pytanie o wysyłkę, zwrot (14 dni prawa odstąpienia), stan produktu.

Wszystko po niemiecku, poprawnym językiem, tylko na podstawie potwierdzonych danych z kroku 2, bez obietnic, których nie da się potwierdzić. Zakazane bez podstawy: „Garantie”, „Original”, „neu & OVP” przy niepotwierdzonym stanie, porównania z cenami producenta, określenia „bester”, „günstigster”. Jeśli produkt ma różnice PL vs DE (np. klawiatura, instrukcja), opis musi je jasno wymieniać. Generator NIE tworzy Impressum ani Widerrufsbelehrung – tylko przypomina, że muszą być w profilu na platformie. Każde pole z przyciskiem „kopiuj”.

## 7. Dodatki

- **Historia wyszukiwań i lista obserwowanych produktów** (localStorage), z datą ostatniego sprawdzenia i przyciskiem „odśwież ceny”.
- **Rejestr sprzedaży:** ręcznie dodaję sprzedaną sztukę (data, platforma, kraj kupującego, kwota w EUR i PLN, czy w procedurze marży). Na tej podstawie:
  - licznik przychodu w kwartale z limitem działalności nierejestrowanej (domyślnie 10 813,50 zł na 2026 r. = 225% płacy minimalnej, edytowalny, z notką „limit zmienia się co roku razem z płacą minimalną”) i paskiem zużycia. Ostrzeżenie przy 80% i 100%. Widoczny tylko przy formie „nierejestrowana”,
  - licznik progu 10 000 € sprzedaży wysyłkowej w UE (patrz punkt 0),
  - licznik transakcji i przychodu na każdej platformie w roku (DAC7: 30 transakcji / 2000 €).
- **Tryb „wiele produktów”:** wklejam listę nazw lub EAN (jeden na linię). Przed startem pokaż szacunkową liczbę wywołań AI (w tym z Google Search) i poproś o potwierdzenie. Przetwarzaj po kolei z paskiem postępu i możliwością przerwania; przy przekroczeniu limitu API zrób pauzę i ponów z rosnącym odstępem. Wynik to zbiorcza tabela, w której produkty wymagające ręcznego potwierdzenia (krok 2) są oznaczone.
- **Eksport tabeli do CSV** (separator średnik, kodowanie UTF-8 z BOM, żeby Excel poprawnie otwierał polskie znaki).
- **Eksport i import** ustawień oraz historii do pliku JSON (kopia zapasowa). Klucz API nie trafia do eksportu. Pokaż zajętość localStorage i ostrzeż przy zbliżaniu się do limitu przeglądarki.

## Wygląd

Czysty, nowoczesny interfejs, czytelny na telefonie. Proces w krokach: Produkt → Potwierdzenie → Oferty → Kalkulacja → Oferta DE. Można wrócić do poprzedniego kroku bez utraty danych. Przy każdym wywołaniu AI pokaż wskaźnik ładowania z opisem, co się dzieje (np. „Szukam cen na Allegro…”), i czytelne komunikaty błędów z przyciskiem „spróbuj ponownie”. Rozróżnij błędy: brak klucza, nieprawidłowy klucz, przekroczony limit API, brak wyników, strona zablokowała odczyt, błąd parsowania. Przy każdym błędzie AI zaproponuj też „wpisz ręcznie”.

## Kolejność budowy

Buduj tylko ten etap, o który proszę. Po każdym etapie aplikacja ma działać, a testy przechodzić.

- **Etap 1 (MVP, bez AI):** profil sprzedawcy, formularz, tryb ręcznego wpisywania cen, kalkulator z testami (w tym przypadki A, B, C) i tabela wyników.
- **Etap 2:** kroki AI 2–3 (identyfikacja, wyszukiwanie, weryfikacja przez groundingSupports i URL Context, cache, licznik wywołań).
- **Etap 3:** flagi ryzyka i generator oferty.
- **Etap 4:** tryb wielu produktów, rejestr sprzedaży z licznikami progów i eksporty.
