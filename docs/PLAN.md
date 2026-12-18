# Radar Przepisów — plan pierwszej wersji

## Cel

Aplikacja na telefon, która:
- pokazuje projekty ustaw w Sejmie i ich postęp,
- informuje o nowych aktach w Dzienniku Ustaw i o tym, od kiedy obowiązują,
- daje dostęp do kodeksów z czytelnymi objaśnieniami,
- wysyła powiadomienia tylko z tematów wybranych przez użytkownika.

Aplikacja informuje. Nie udziela porad prawnych.

---

## Ekrany

1. **Start / Mój radar** – skrót: nowe akty z moich tematów, projekty, które zmieniły etap, akty wchodzące w życie w ciągu 30 dni.
2. **W drodze** – lista projektów ustaw z paskiem postępu: wpłynięcie → I czytanie → II czytanie → III czytanie → Senat → Prezydent → publikacja. Filtr tematów.
3. **Weszło** – nowe akty z Dziennika Ustaw: tytuł, streszczenie AI, data wejścia w życie z licznikiem („za 14 dni”), link do ISAP.
4. **Kodeksy** – lista kodeksów → spis treści (struktura aktu) → artykuł. Pod artykułem:
   - tekst przepisu (z ISAP),
   - „Wolna interpretacja (AI)” z etykietą,
   - „Oficjalne objaśnienia” – linki do gov.pl/PIP/RPO, jeśli są,
   - „Orzecznictwo” – wybrane orzeczenia z SAOS powołujące ten przepis,
   - informacja o zmianach: „Ten artykuł zmieniono aktem DU/2026/xxx, obowiązuje od …”.
5. **Szczegóły aktu / projektu** – streszczenie, co się zmienia, kogo dotyczy, od kiedy, powiązania (projekt ↔ opublikowany akt), źródła.
6. **Tematy i powiadomienia** – wybór tematów (praca, podatki, kierowcy, rodzina, mieszkanie, karne, cywilne…) i konkretnych aktów do obserwowania.
7. **O aplikacji / Zastrzeżenia** – źródła danych, zasady interpretacji AI, kontakt.

---

## Źródła danych

| Źródło | Do czego | Dostęp |
|---|---|---|
| API Sejmu – ELI (`api.sejm.gov.pl/eli`) | Dziennik Ustaw, teksty aktów, struktura, data wejścia w życie, słowa kluczowe, powiązania | darmowe, bez klucza |
| API Sejmu – Sejm (`api.sejm.gov.pl/sejm`) | projekty ustaw: procesy, etapy, druki | darmowe, bez klucza |
| SAOS (`saos.org.pl/api`) | orzeczenia SN, TK, sądów powszechnych, KIO | darmowe, bez klucza |
| gov.pl (PIP, ministerstwa), RPO | oficjalne objaśnienia | linki, bez kopiowania |
| Claude API | kategoryzacja, streszczenia, wolna interpretacja | płatne, po stronie serwera |

**Ustalenie z Etapu 0 (2026-12-17):** akty DU opublikowane od 2025 r. mają w API ELI tylko PDF (brak `text.html` i `/struct`). Konsekwencje:
- streszczenia nowych aktów – tekst wyciągany z PDF po stronie serwera (lub PDF przekazywany do Claude jako dokument),
- Kodeksy – aktualny tekst jednolity trzeba sparsować z PDF do struktury artykułów. **Decyzja z Etapu 3:** plik `O` (tekst z Dziennika Ustaw) przed `T`/`U` – zachowuje indeksy górne (22¹), a kopie ISAP je spłaszczają. Szczegóły: `data/sources.md`, `scripts/README.md`.

Braki: projekty rządowe przed skierowaniem do Sejmu (legislacja.gov.pl – brak API) i orzeczenia sądów administracyjnych (orzeczenia.nsa.gov.pl – brak API w SAOS). Poza zakresem v1.

### Kodeksy na start (adresy ELI do weryfikacji przez zwiadowcę)

Kodeksy z przed 2012 r. mają adres w formacie `WDU{rok}{nr}{poz}`. ISAP wskazuje najnowszy tekst jednolity w powiązaniach („Teksty jednolite”).

- Kodeks pracy – Dz.U. 1974 nr 24 poz. 141 → `WDU19740240141`
- Kodeks cywilny – Dz.U. 1964 nr 16 poz. 93 → `WDU19640160093`
- Kodeks karny – Dz.U. 1997 nr 88 poz. 553 → `WDU19970880553`
- Kodeks wykroczeń – Dz.U. 1971 nr 12 poz. 114 → `WDU19710120114`
- Kodeks rodzinny i opiekuńczy – Dz.U. 1964 nr 9 poz. 59 → `WDU19640090059`
- Kodeks postępowania cywilnego – Dz.U. 1964 nr 43 poz. 296 → `WDU19640430296`
- Kodeks postępowania karnego – Dz.U. 1997 nr 89 poz. 555 → `WDU19970890555`
- Kodeks postępowania administracyjnego – Dz.U. 1960 nr 30 poz. 168 → `WDU19600300168`

---

## Objaśnienia przepisów — trzy warstwy

1. **Oficjalne** (najwyższy priorytet): materiały urzędowe – link + tytuł + jedno zdanie opisu.
2. **Orzecznictwo** (SAOS): orzeczenia powołujące dany przepis. Orzeczeń nie chroni prawo autorskie, więc można pokazać fragment uzasadnienia.
3. **Wolna interpretacja (AI)** – generowana przez Claude na podstawie tekstu przepisu (i ewentualnie orzeczeń), zawsze z etykietą:

   > Wolna interpretacja (AI) — nie jest poradą prawną. Sprawdź tekst przepisu lub skonsultuj się z prawnikiem.

   Interpretacja jest generowana raz na wersję przepisu, zapisywana w bazie i odświeżana, gdy przepis się zmieni.

**Nie wolno:** kopiować komentarzy z LEX/Legalis, blogów kancelarii ani artykułów. Można do nich linkować.

---

## Zadanie dzienne (backend, `pg_cron`, np. 6:00)

1. `GET /eli/changes/acts?since={ostatnie_uruchomienie}` → nowe i zmienione akty.
2. Dla każdego: `GET /eli/acts/DU/{rok}/{poz}` → entryIntoForce, keywords, references, prints.
3. `GET /sejm/term{nr}/processes?modifiedSince={ostatnie_uruchomienie}` → zmienione projekty; dla każdego szczegóły z `stages`.
4. Powiązanie: projekt (`eLI`) ↔ akt (`prints`). Opublikowany projekt przechodzi z „W drodze” do „Weszło”.
5. Kategoryzacja tematów: najpierw słowa kluczowe ISAP, potem Claude Haiku dla niepewnych.
6. Streszczenie AI dla nowych pozycji.
7. Jeśli akt zmienia obserwowany kodeks (references: „Akty zmienione”), oznacz zmienione artykuły i odśwież ich interpretacje.
8. Wyślij powiadomienia użytkownikom obserwującym dany temat lub akt.
9. Zapisz czas uruchomienia i log błędów.

Numer kadencji Sejmu trzymaj w konfiguracji (obecnie 10).

---

## Model danych (szkic)

- `acts` – eli, title, type, publisher, year, position, announcement_date, entry_into_force, in_force, keywords[], summary_ai, topics[], source_url, fetched_at
- `act_references` – from_eli, to_eli, ref_type, date
- `processes` – term, number, title, document_type, passed, current_stage, eli, summary_ai, topics[], modified_at
- `process_stages` – process_id, stage_name, stage_type, date
- `source_files` – eli, text_type (O/T/U/H), file_name, storage_path, sha256, source_url, fetched_at (PDF w Supabase Storage)
- `source_texts` – source_file_id, extractor, cleaner_version, raw_text, clean_text, page_offsets
- `code_versions` – code_eli, tj_eli, source_text_id, parser_version, valid_from, is_current
- `code_units` – code_version_id, parent_id, unit_type, label, path (np. `art=22^1/par=1`), text, is_repealed, content_hash
  (warstwy PDF → tekst → struktura, każda odtwarzalna z poprzedniej – zob. `docs/decyzje/001-teksty-aktow-z-pdf.md`)
- `explanations` – code_eli, path, content_hash (zamiast code_unit_id – interpretacja przeżywa nową wersję kodeksu, jeśli artykuł się nie zmienił), kind (`official` | `case_law` | `ai`), content, source_url, generated_at, model
- `topics`, `user_topics`, `user_watched_acts`, `push_tokens`

---

## Etapy budowy

**Etap 0 – rozpoznanie (zwiadowca, Haiku)**
- Pobrać próbki: changes/acts, szczegóły 3 aktów, search, struct i text.html Kodeksu pracy, processes z modifiedSince, szczegóły 2 procesów, SAOS search dla jednego artykułu KP.
- Potwierdzić adresy ELI kodeksów i sposób znalezienia aktualnego tekstu jednolitego.
- Wynik: `data/samples/` + `data/sources.md` + raport.

**Etap 1 – backend (Opus)**
- Schemat bazy w Supabase, klienci API z testami na próbkach, zadanie dzienne, logi.

**Etap 2 – aplikacja: W drodze / Weszło (Opus)**
- Expo + listy + szczegóły + pasek etapów + licznik do wejścia w życie.

**Etap 3 – Kodeksy + objaśnienia (Opus)**
- Spis treści, widok artykułu, trzy warstwy objaśnień, etykiety AI.

**Etap 4 – tematy i powiadomienia (Opus)**
- Wybór tematów, obserwowanie aktów, push.

**Etap 5 – przed publikacją**
- Ekran zastrzeżeń, polityka prywatności, limity kosztów Claude API, testy na Androidzie i iOS.

---

## Koszty i limity

- API Sejmu i SAOS: bez opłat. Pobieraj rozsądnie (cache, małe porcje).
- Claude API: Haiku do masowej kategoryzacji i streszczeń, Sonnet tylko do interpretacji kodeksów, każda interpretacja generowana raz i zapisywana.
