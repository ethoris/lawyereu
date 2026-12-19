# Radar Przepisów — plan pierwszej wersji

## Cel

Aplikacja na telefon, która:
- pokazuje projekty ustaw w Sejmie i ich postęp,
- informuje o nowych aktach w Dzienniku Ustaw i o tym, od kiedy obowiązują,
- daje dostęp do tekstów kodeksów z orzecznictwem i oficjalnymi objaśnieniami,
- wysyła powiadomienia tylko z tematów wybranych przez użytkownika.

Aplikacja informuje. Nie udziela porad prawnych.

**Bez AI (decyzja z 2026-12-18).** Aplikacja nie korzysta z modeli językowych: nie generuje streszczeń ani
interpretacji. Pokazuje tylko treści z oficjalnych źródeł (tekst aktu, urzędowy opis projektu z Sejmu, orzeczenia,
linki do materiałów urzędowych). Tematy przypisuje deterministycznie: słowa kluczowe ISAP + wzorce w tytule i opisie.

---

## Ekrany

1. **Start / Mój radar** – skrót: nowe akty z moich tematów, projekty, które zmieniły etap, akty wchodzące w życie w ciągu 30 dni.
2. **W drodze** – lista projektów ustaw z paskiem postępu: wpłynięcie → I czytanie → II czytanie → III czytanie → Senat → Prezydent → publikacja. Filtr tematów.
3. **Weszło** – nowe akty z Dziennika Ustaw: tytuł, tekst aktu (odczytany z PDF), data wejścia w życie z licznikiem („za 14 dni”), link do ISAP.
4. **Kodeksy** – lista kodeksów → spis treści (struktura aktu) → artykuł. Pod artykułem:
   - tekst przepisu (z ISAP),
   - „Oficjalne objaśnienia” – linki do gov.pl/PIP/RPO, jeśli są,
   - „Orzecznictwo” – wybrane orzeczenia z SAOS powołujące ten przepis,
   - informacja o zmianach: „Ten artykuł zmieniono aktem DU/2026/xxx, obowiązuje od …” – z listy ISAP
     „Nowelizacje po tekście jednolitym” i tekstu aktu zmieniającego (`code_amendments`, `npm run codes:amendments`).
4a. **Prawo** (zakładka zastąpiła „Kodeksy”, ADR `docs/decyzje/002-cale-prawo.md`) – całe obowiązujące prawo z Dziennika
   Ustaw (ustawy, rozporządzenia, umowy międzynarodowe, orzeczenia; bez aktów zmieniających i jednorazowych):
   wyszukiwarka, aktualny tekst (TJ albo akt, ze zmianami po TJ), orzecznictwo do każdego aktu z SAOS (SN, TK, sądy
   powszechne, KIO – bez NSA/WSA). Bez komentarzy prawniczych. Także obowiązujące rozporządzenia i dyrektywy UE
   z orzeczeniami TSUE (EUR-Lex, ADR `docs/decyzje/003-prawo-ue.md`).
5. **Szczegóły aktu / projektu** – tekst aktu albo urzędowy opis projektu (Sejm), od kiedy, powiązania (projekt ↔ opublikowany akt), źródła.
6. **Tematy i powiadomienia** – wybór tematów (praca, podatki, kierowcy, rodzina, mieszkanie, karne, cywilne…) i konkretnych aktów do obserwowania.
7. **O aplikacji / Zastrzeżenia** – źródła danych, zastrzeżenia, kontakt.

---

## Źródła danych

| Źródło | Do czego | Dostęp |
|---|---|---|
| API Sejmu – ELI (`api.sejm.gov.pl/eli`) | Dziennik Ustaw, teksty aktów, struktura, data wejścia w życie, słowa kluczowe, powiązania | darmowe, bez klucza |
| API Sejmu – Sejm (`api.sejm.gov.pl/sejm`) | projekty ustaw: procesy, etapy, druki | darmowe, bez klucza |
| SAOS (`saos.org.pl/api`) | orzeczenia SN, TK, sądów powszechnych, KIO | darmowe, bez klucza |
| gov.pl (PIP, ministerstwa), RPO | oficjalne objaśnienia | linki, bez kopiowania |

**Ustalenie z Etapu 0 (2026-12-17):** akty DU opublikowane od 2025 r. mają w API ELI tylko PDF (brak `text.html` i `/struct`). Konsekwencje:
- tekst nowych aktów („Weszło”) – wyciągany z PDF po stronie serwera (kolejka `process-queue`),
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

## Objaśnienia przepisów — dwie warstwy

1. **Oficjalne** (najwyższy priorytet): materiały urzędowe – link + tytuł + wydawca + dosłowny lead ze strony urzędu.
   Urzędy nie mają API, więc lista jest ręcznie zweryfikowana (`data/official/explanations.json`, `npm run official:sync`).
2. **Orzecznictwo** (SAOS): orzeczenia powołujące dany przepis. Orzeczeń nie chroni prawo autorskie, więc można pokazać fragment uzasadnienia.

Warstwy „wolnej interpretacji (AI)” nie ma – aplikacja nie korzysta z AI.

**Nie wolno:** kopiować komentarzy z LEX/Legalis, blogów kancelarii ani artykułów. Można do nich linkować.

---

## Zadanie dzienne (backend, `pg_cron`, np. 6:00)

1. `GET /eli/changes/acts?since={ostatnie_uruchomienie}` → nowe i zmienione akty.
2. Dla każdego: `GET /eli/acts/DU/{rok}/{poz}` → entryIntoForce, keywords, references, prints.
3. `GET /sejm/term{nr}/processes?modifiedSince={ostatnie_uruchomienie}` → zmienione projekty; dla każdego szczegóły z `stages`.
4. Powiązanie: projekt (`eLI`) ↔ akt (`prints`). Opublikowany projekt przechodzi z „W drodze” do „Weszło”.
5. Kategoryzacja tematów: słowa kluczowe ISAP, a gdy ich brak – wzorce w tytule (i opisie projektu); tabela `topics.title_patterns`.
6. Tekst nowych aktów: PDF → Storage → tekst (kolejka `process-queue`, po jednym akcie).
7. Jeśli akt zmienia obserwowany kodeks (references: „Akty zmienione”), oznacz zmienione artykuły.
8. Wyślij powiadomienia użytkownikom obserwującym dany temat lub akt.
9. Zapisz czas uruchomienia i log błędów.

Numer kadencji Sejmu trzymaj w konfiguracji (obecnie 10).

---

## Model danych (szkic)

- `acts` – eli, title, type, publisher, year, position, announcement_date, entry_into_force, in_force, keywords[], topics[], source_url, fetched_at
- `act_references` – from_eli, to_eli, ref_type, date
- `processes` – term, number, title, document_type, passed, current_stage, eli, description (urzędowy opis z Sejmu), topics[], modified_at
- `process_stages` – process_id, stage_name, stage_type, date
- `source_files` – eli, text_type (O/T/U/H), file_name, storage_path, sha256, source_url, fetched_at (PDF w Supabase Storage)
- `source_texts` – source_file_id, extractor, cleaner_version, raw_text, clean_text, page_offsets
- `code_versions` – code_eli, tj_eli, source_text_id, parser_version, valid_from, is_current
- `code_units` – code_version_id, parent_id, unit_type, label, path (np. `art=22^1/par=1`), text, is_repealed, content_hash
  (warstwy PDF → tekst → struktura, każda odtwarzalna z poprzedniej – zob. `docs/decyzje/001-teksty-aktow-z-pdf.md`)
- `explanations` – code_eli, path, content_hash (zamiast code_unit_id – interpretacja przeżywa nową wersję kodeksu, jeśli artykuł się nie zmienił), kind (`official` | `case_law`), content, source_url
- `code_amendments` – code_eli, tj_eli, act_eli, entry_into_force, articles [{article, op, resolved}], status (zmiany po tekście jednolitym)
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
- Spis treści, widok artykułu, orzecznictwo i oficjalne objaśnienia.

**Etap 4 – tematy i powiadomienia (Opus)**
- Wybór tematów, obserwowanie aktów, push.

**Etap 5 – przed publikacją**
- Ekran zastrzeżeń, polityka prywatności, testy na Androidzie i iOS.

---

## Koszty i limity

- API Sejmu i SAOS: bez opłat. Pobieraj rozsądnie (cache, małe porcje).
- Supabase: rozmiar bazy i Storage (PDF-y aktów i kodeksów), wywołania Edge Functions. Brak kosztów AI.
