# Decyzja 001: teksty aktów z PDF – przechowywanie i odtwarzanie

Status: **przyjęta** (2026-12-17; kierunek zaakceptowany, uzupełnienie o limicie CPU niżej)

## Problem

Od 2025 r. API ELI nie udostępnia `text.html` ani `/struct` dla nowych aktów DU – jest tylko PDF
(zweryfikowane: 0 z 1900 aktów z 2025 r. i 0 z 1713 z 2026 r.). Dotyczy to:
- wszystkich aktualnych tekstów jednolitych kodeksów (2025–2026),
- nowych aktów w „Weszło” (streszczenia AI).

Pytanie: co zapisujemy – sam PDF, wyciągnięty tekst, sparsowaną strukturę – i jak zapewnić,
że da się wszystko odtworzyć (np. po poprawce parsera) bez ponownego ręcznego pobierania.

## Test wykonalności (Kodeks pracy, DU/2026/1245, 97 stron, 1,2 MB)

Biblioteka `unpdf` 3.1.0 (serverless build PDF.js, działa w Deno/Edge Functions):
- czas wyciągnięcia tekstu: ~1,5 s, 382 tys. znaków; PDF ma warstwę tekstową (nie skan),
- struktura czytelna: `DZIAŁ …`, `Rozdział …`, `Art. N.`, `§ N.`, punkty,
- 459 artykułów, w tym 177 z indeksem górnym – PDF.js zwraca je jako `22[1]` (łatwe do wykrycia),
- `(uchylony)` – 105 wystąpień, do zachowania jako jednostki ze statusem „uchylony”,
- szum do usunięcia: nagłówki stron `Dziennik Ustaw – N – Poz. 1245` (96), przeniesienia wyrazów `-\n` (636),
  część wstępna obwieszczenia przed załącznikiem; do sprawdzenia: przypisy na dole stron.

Wniosek: parsowanie PDF do artykułów jest wykonalne deterministycznie (bez AI).

## Rozważane warianty

| Wariant | Zalety | Wady |
|---|---|---|
| A. Tylko PDF, parsowanie na żądanie | prosto, mało danych w bazie | wolno (1,5 s+ na kodeks), brak wyszukiwania, brak stabilnych ID artykułów |
| B. Tylko sparsowana struktura w bazie | szybkie odczyty, wyszukiwanie | błąd parsera = trzeba ponownie pobierać; brak dowodu, z czego powstał tekst |
| **C. Warstwy: PDF → tekst → struktura (zalecany)** | każda warstwa odtwarzalna z poprzedniej, poprawka parsera = przeliczenie bez sieci, pełna audytowalność źródła | więcej danych i tabel |

## Proponowane rozwiązanie (wariant C)

Zasada: **plik źródłowy jest niezmienny i jest źródłem prawdy; wszystko inne to dane pochodne
z zapisaną wersją narzędzia, które je wytworzyło.**

### Warstwa 1 – pliki źródłowe (Supabase Storage + tabela `source_files`)

- Bucket `act-files`, ścieżka: `{publisher}/{rok}/{poz}/{typ}/{plik}`, np. `DU/2026/1245/T/D20261245L.pdf`.
- `source_files`: `id, eli, text_type (O|T|U|H|I), file_name, storage_path, sha256, size_bytes,
  source_url, fetched_at`.
- Unikalność po `sha256` – ten sam plik nie jest zapisywany dwa razy; zmiana pliku pod tym samym URL = nowy rekord.
- Kodeksy: zawsze zapisujemy PDF (T, a jeśli jest – U). Zwykłe akty z „Weszło”: na start też zapisujemy
  (średnio kilkaset KB), z flagą konfiguracyjną, by przejść na „tylko tekst”, gdy przekroczymy limit storage –
  PDF da się zawsze pobrać ponownie z ELI (stały URL).

### Warstwa 2 – wyciągnięty tekst (`source_texts`)

- `id, source_file_id, extractor (np. "unpdf@3.1.0"), cleaner_version, raw_text, clean_text,
  page_offsets jsonb, extracted_at`.
- `clean_text` = po usunięciu nagłówków stron, scaleniu przeniesień, normalizacji `[1]` → indeks górny.
- Tekst służy też do streszczeń AI („Weszło”) – Claude dostaje tekst, nie PDF (taniej, mniej tokenów).

### Warstwa 3 – struktura kodeksu (`code_versions` + `code_units`)

- `code_versions`: `id, code_eli (akt bazowy), tj_eli, source_text_id, parser_version, valid_from, is_current, parsed_at`.
- `code_units`: `id, code_version_id, parent_id, unit_type (dzial|rozdzial|oddzial|art|par|pkt|lit),
  label (np. "Art. 22¹"), path (np. "art=22^1/par=1"), ordinal, text, is_repealed, content_hash, page_from, page_to`.
- `path` jest stabilnym kluczem artykułu między wersjami – pozwala porównać wersje (`content_hash`)
  i oznaczyć „ten artykuł zmieniono”.
- Objaśnienia AI wiążemy z `(code_eli, path, content_hash)` – nowa wersja kodeksu z niezmienionym
  artykułem **nie** generuje nowej interpretacji (oszczędność kosztów Claude API).

### Odtwarzanie

| Sytuacja | Co robimy | Sieć potrzebna? |
|---|---|---|
| Poprawka czyszczenia tekstu | przelicz warstwę 2 z plików w Storage | nie |
| Poprawka parsera | przelicz warstwę 3 z `clean_text` (nowa `parser_version`) | nie |
| Nowy tekst jednolity / plik U | pobierz plik → warstwy 2 i 3 → porównaj `content_hash` | tak |
| Utrata bazy | odtwórz wszystko ze Storage + metadanych ELI | tylko metadane |

Pipeline jako jedna funkcja `rebuild(code_eli, from_layer)`, uruchamiana ręcznie lub z zadania dziennego.

### Walidacja parsera

- Testy na `data/samples/eli/kp_tj_2026_1245.pdf`: liczba artykułów (459), art. 22 § 1, § 1¹, § 1², uchylone.
- **Wyrocznia:** tekst jednolity KP z 2023 r. (DU/2023/1465) ma oficjalne HTML i `/struct`.
  Parsujemy jego PDF naszym parserem i porównujemy wynik ze strukturą z API – to obiektywny test poprawności.
- Raport po każdym parsowaniu: liczba jednostek, różnica względem poprzedniej wersji, ostrzeżenia
  (np. artykuł bez treści, nieciągła numeracja).

### Wyszukiwanie

Postgres nie ma wbudowanego słownika polskiego do pełnotekstowego wyszukiwania – na start `pg_trgm`
(trigramy) na `code_units.text` + `unaccent`; ewentualnie później słownik polski lub embeddingi.

## Otwarte kwestie

1. ~~Czy plik `U` jest wiarygodniejszy niż T~~ – rozstrzygnięte w Etapie 3: kodeksy parsujemy z pliku `O` (urzędowy tekst
   z Dziennika, z indeksami górnymi); `U`/`T` spłaszczają indeksy i mają pieczątki ISAP. Zgodność parsera z `/struct`
   dla TJ KP 2023: 100% artykułów i paragrafów, 98,8% punktów.
2. ~~Przypisy na dole stron~~ – rozstrzygnięte: wycinamy je z `clean_text` i zapisujemy w `source_texts.footnotes`
   (odwołania w tekście jako `¹⁴⁾`).
3. Limit Storage w wybranym planie Supabase – sprawdzić przed decyzją, czy zapisujemy PDF-y wszystkich nowych aktów.
4. Czy aplikacja mobilna ma mieć kodeksy offline (pobranie `code_units` na telefon).

## Uzupełnienie: limit CPU Edge Functions (2026-12-17)

Edge Function ma **2 s czasu CPU na wywołanie**. Pomiar: wyciągnięcie tekstu z PDF Kodeksu pracy (97 stron, 1,2 MB)
to ok. 1,6 s CPU, czyszczenie ok. 0,2 s; mała ustawa – ok. 0,3 s razem z rozgrzewką. Dlatego:

- **Nowe akty** przetwarza funkcja `process-queue` (pg_cron co 2 min), **jeden akt na wywołanie**: PDF → Storage +
  `source_files` → `source_texts` → streszczenie AI. Stan w `acts.text_status`.
- PDF większy niż 600 KB dostaje status `deferred` (plik jest już zapisany w Storage) – dokańcza go skrypt offline.
- **Kodeksy** (teksty jednolite, setki stron) parsujemy **poza Edge Functions**: skryptem Node (lokalnie lub w GitHub
  Actions) z tym samym kodem z `_shared/text`, a wynik (warstwy 2–3) zapisujemy do bazy kluczem secret.
