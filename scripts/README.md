# Skrypty offline

Zadania za ciężkie na Edge Function (limit 2 s CPU) albo uruchamiane ręcznie, z limitem.
Uruchamiane w Node 24 bez kompilacji: `node --experimental-transform-types` (flaga jest w `package.json`;
„transform”, a nie samo usuwanie typów, bo część modułów `_shared` ma właściwości w parametrach konstruktora).

Sekrety tylko w zmiennych środowiskowych (nigdy w argumentach ani w plikach w repo):

| Zmienna | Skrypty | Uwagi |
|---|---|---|
| `SUPABASE_URL` | wszystkie (poza `--dry-run` w `codes:sync`) | lokalnie `http://127.0.0.1:54321` |
| `SUPABASE_SECRET_KEY` | wszystkie (poza `--dry-run` w `codes:sync`) | klucz `sb_secret_…` – omija RLS |

Przed pierwszym uruchomieniem: migracja `supabase/migrations/20261218130000_codes_explanations.sql`
(tabela `codes`, RPC `save_code_version`, kolumna `explanations.details`).

## `npm run codes:sync -- [kp kc …] [--dry-run]`

Kodeksy z `supabase/functions/_shared/codes/catalog.ts` (domyślnie wszystkie 8): akt bazowy →
najnowszy tekst jednolity (`references["Inf. o tekście jednolitym"]`) → PDF (kolejność plików **O → T → U**:
tekst z Dziennika Ustaw, z indeksami górnymi; T/U to kopie ISAP – przechodzą `removeIsapStamps`) →
Storage `act-files` + `source_files` → `source_texts` → `code_versions` + `code_units` (RPC `save_code_version`,
jedna transakcja, przełącza `is_current`).

- Ten sam plik (sha256) + ta sama wersja czyszczenia + ta sama `PARSER_VERSION` → `unchanged`, nic nie zapisuje.
- Nowa `PARSER_VERSION` → nowa wersja z tekstu zapisanego w bazie (bez ponownej ekstrakcji PDF).
- `--dry-run` – pobiera i parsuje, wypisuje statystyki, ostrzeżenia i rozmiar danych dla RPC; nie łączy się z bazą.
- Czas: ok. 1–5 s na kodeks; największy ładunek RPC (KPC) ≈ 3,7 MB, zapis ≈ 2 s.
- Uruchamiać po każdym nowym tekście jednolitym kodeksu (lub okresowo – bez zmian nic się nie dzieje).

## `npm run codes:amendments -- [kp kc …] [--force]`

Zmiany kodeksów, których nie ma jeszcze w tekście jednolitym → `code_amendments` (aplikacja: „Ten artykuł
zmieniono aktem …, obowiązuje od …”). Dla bieżącego tekstu jednolitego kodeksu: lista ISAP „Nowelizacje po
tekście jednolitym” (`references` w API ELI) → tekst każdego aktu zmieniającego (PDF → Storage → `source_texts`,
jak w kolejce) → artykuł aktu zaczynający się od „W ustawie z dnia … – Kodeks … (Dz. U. …)” → zmieniane, dodawane
i uchylane artykuły (`_shared/codes/amendments.ts`, cytowane nowe brzmienie jest pomijane).

- Zgubione w PDF indeksy górne („art. 631” zamiast „63¹”) rozstrzyga porównanie z artykułami bieżącej wersji
  kodeksu, a przy kilku kandydatach – podobieństwo nowego brzmienia do obecnej treści.
- Dodany cały dział/rozdział → nowe artykuły z nagłówków w cytacie.
- Już przetworzone akty (ten sam tekst jednolity i `AMENDMENT_PARSER_VERSION`) są pomijane; `--force` – wszystkie.
- Uruchamiać po `codes:sync`. W GitHub Actions: codziennie i po kodeksach.

## `npm run official:sync -- [--check-links] [--dry-run]`

Oficjalne objaśnienia pod artykułami kodeksów (`explanations`, `kind = 'official'`) z pliku
`data/official/explanations.json` – ręcznie zweryfikowane linki do materiałów urzędowych (gov.pl, PIP, RPO, ZUS…;
walidacja odrzuca inne domeny). Pola: kodeks, artykuł, tytuł, wydawca, adres, dosłowny lead ze strony urzędu,
data sprawdzenia. Plik jest źródłem prawdy – wiersze `official` są zastępowane w całości. Wpis do artykułu,
którego nie ma w bieżącej wersji kodeksu, jest pomijany. `--check-links` pomija adresy, które nie odpowiadają 200.
W GitHub Actions: co tydzień po kodeksach (z `--check-links`).

## `npm run queue:deferred -- [--limit=20] [--dry-run]`

Kończy akty, które kolejka `process-queue` odłożyła (`acts.text_status = 'deferred'`, PDF za duży na Edge
Function): ta sama funkcja `processAct` (PDF → Storage → tekst w `source_texts`), ale bez limitu rozmiaru PDF.
`--limit` (domyślnie 20) ogranicza liczbę aktów na uruchomienie. `--dry-run` tylko wypisuje akty.

## `npm run saos:sync -- kp [--articles=22,22^1] [--max-articles=10] [--per-article=5] [--dry-run]`

Orzecznictwo z SAOS do artykułów bieżącej wersji kodeksu → `explanations` (`kind = 'case_law'`):
tytuł (rodzaj, sąd, data, sygnatura), link do SAOS, krótki fragment z odwołaniem do artykułu.
Wyszukiwanie po akcie (`lawJournalEntryCode`) i frazie „art. N”, potem weryfikacja w szczegółach orzeczenia
(`referencedRegulations` musi wymieniać ten artykuł). Każde orzeczenie = 1 zapytanie (przerwa 0,5 s);
na artykuł najwyżej `4 × per-article` pobranych szczegółów. Już zapisane URL-e są pomijane.
Numer artykułu w `--articles` jak w ścieżce: `22`, `22^1`, `18^3a`.
Bezpłatne, ale nie uruchamiać dla całych kodeksów naraz – SAOS to publiczny serwis.

## Testy

Logika skryptów jest w `supabase/functions/_shared/` (z testami w Vitest na atrapach): `npm test`, `npm run typecheck`.
