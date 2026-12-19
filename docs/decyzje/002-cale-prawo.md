# ADR 002 – „Prawo”: całe obowiązujące prawo z Dziennika Ustaw + orzecznictwo (2026-12-19)

## Decyzja

Aplikacja obejmuje całe obowiązujące prawo powszechne z Dziennika Ustaw oraz orzeczenia sądów do każdego aktu.
Komentarzy prawniczych nie pokazujemy wcale (decyzja właściciela). Bez AI – wszystko deterministycznie.

Fakty z API (zwiad 2026-12-19, `data/sources.md`, sekcja „Całe prawo”):
- ELI: `GET /eli/acts/search?publisher=DU&type=…&inForce=1&limit=500&offset=…` (inForce=1 to jedyna działająca
  wartość). Obowiązujących aktów DU: 39 798 (Ustawa 6134, Rozporządzenie 21 354, Oświadczenie rządowe 5762,
  Obwieszczenie 3184, Orzeczenie 1403, Umowa międzynarodowa 951, Konwencja 420, Dekret 89, Traktat 55).
  Pozycje wyszukiwania mają już keywords, references, texts, status, textHTML – szczegóły aktu nie są potrzebne.
- `inForce=1` zwraca też akty „objęte tekstem jednolitym” (zmieniające, już wbudowane w TJ) i jednorazowe – filtrujemy po `status`.
- Tekst jednolity (TJ): obwieszczenie ma referencję „Tekst jednolity dla aktu” → akt bazowy; najnowszy TJ = max(rok, poz.).
  Obwieszczenie ma też „Nowelizacje po tekście jednolitym” [{id, date}] – zmiany jeszcze nie w TJ.
- HTML (`text.html`) mają tylko akty/obwieszczenia ≤ 2024; od 2025 r. tylko PDF.
- SAOS: `lawJournalEntryCode=ROK/POZ` aktu BAZOWEGO (sądy cytują akt bazowy; numer TJ daje 0 wyników).
  Sądy: COMMON, SUPREME, CONSTITUTIONAL_TRIBUNAL, NATIONAL_APPEAL_CHAMBER (NSA/WSA nie ma w SAOS).
  pageSize ≤ 100, pageNumber > ~100 → błąd. Wynik wyszukiwania zawiera pełny textContent (HTML).
  Bez `judgmentDateTo` zdarzają się daty z przyszłości (3013-…) – zawsze ustawiać `judgmentDateTo=dziś`.

## Zakres katalogu

Typy: Ustawa (w tym Konstytucja DU/1997/483), Rozporządzenie, Umowa międzynarodowa, Konwencja, Traktat, Dekret, Orzeczenie.
Pomijamy: Oświadczenie rządowe, Obwieszczenie (obwieszczenia służą tylko jako źródło TJ).
Status: pomijamy „akt objęty tekstem jednolitym”, „akt jednorazowy”, „uchylony”, „wygaśnięcie aktu”.

`kind` (z przedmiotu tytułu, deterministycznie):
- `amending` – przedmiot zaczyna się od „o zmianie” albo „zmieniając(a|e|y)” (np. „zmieniająca niektóre ustawy”,
  „zmieniające rozporządzenie”);
- `ratification` – „o ratyfikacji”;
- `base` – reszta. Domyślnie aplikacja pokazuje tylko `base`.

`subject` – przedmiot aktu: tytuł bez „Ustawa z dnia 20 czerwca 1997 r. - ”, np. „Prawo o ruchu drogowym”,
„o podatku dochodowym od osób fizycznych”; dla rozporządzeń „w sprawie …” (organ zostaje w `title`).

## Baza (migracja `20261219100000_law_catalog.sql`)

`law_acts` (publiczny odczyt, RLS):
eli pk, publisher, year, position, title, subject, type, status, in_force, kind, announcement_date,
promulgation_date, entry_into_force, display_address, keywords text[], topics text[] (z `topics.isap_keywords`),
has_html, tj_eli (najnowszy TJ albo null), tj_display, tj_announcement_date, tj_has_html,
amendments_after_tj jsonb [{eli, date}] (z obwieszczenia TJ; gdy brak TJ – []), amending_count int
(liczba „Akty zmieniające” aktu), tk_rulings jsonb [{eli}] (referencje „Orzeczenie TK”), executive_count int
(„Akty wykonawcze”), code_slug (gdy akt jest kodeksem z `codes`), saos_code ('1997/602'), source_url,
isap_url, change_date, fetched_at. Indeksy pod wyszukiwanie po tytule (pg_trgm na lower(title)).

`law_texts` (publiczny odczyt): eli pk → law_acts, status ('done'|'deferred'|'failed'), source_eli (TJ albo sam akt),
source_kind ('tj'|'act'), format ('html'|'pdf'), file_name, source_url (adres pliku/HTML w API ELI), size_bytes,
cleaner_version, clean_text, footnotes jsonb, error, requested_at, fetched_at.
Tekst przechowujemy jako `clean_text` (bez PDF w Storage, bez raw_text – oszczędność miejsca).

`law_case_law_cache` (bez dostępu publicznego, tylko funkcja): key text pk, payload jsonb, fetched_at.

RPC (security definer tylko tam, gdzie potrzeba; grant anon, authenticated):
- `search_law(p_query text default null, p_types text[] default null, p_kinds text[] default '{base}',
  p_topic text default null, p_limit int default 30, p_offset int default 0) → jsonb` – tablica
  `{eli, title, subject, type, status, kind, display_address, promulgation_date, entry_into_force, tj_eli,
  code_slug, has_text}`. Zapytanie: każde słowo (bez wielkości liter) musi wystąpić w tytule; kolejność:
  przedmiot zaczyna się od zapytania → ustawy przed rozporządzeniami → nowsze. Bez zapytania: Konstytucja,
  kodeksy, potem ustawy wg daty ogłoszenia malejąco.
- `law_act(p_eli text) → jsonb` – wszystkie pola `law_acts` + `text: {status, source_eli, source_kind, format,
  source_url, fetched_at} | null`.
- `law_text(p_eli text) → jsonb` – `{eli, source_eli, source_kind, format, source_url, fetched_at, clean_text,
  footnotes}` albo null (brak tekstu w bazie).

## Edge Functions

- `law-text` – `POST {eli}`. Tekst w bazie → `{status:'ready', text}`. Brak: źródło HTML albo PDF ≤ 600 KB →
  pobiera, czyści, zapisuje, `{status:'ready', text}`; większy PDF → zapis `status='deferred'`,
  `{status:'deferred', pdf_url}`; błąd → `{status:'unavailable', reason, pdf_url}`.
- `law-case-law` – `GET ?eli=DU/1997/602&court=SUPREME&q=art.%2010&page=0` → `{eli, total, page, page_size,
  fetched_at, source_url, items: [{id, url, court_type, court_name, case_numbers[], judgment_date,
  judgment_type, keywords[], fragment}]}`. SAOS: lawJournalEntryCode aktu bazowego, sortingField=JUDGMENT_DATE
  DESC, judgmentDateTo=dziś, pageSize=10, `all=q` gdy podane, `courtType` gdy podane. Cache 24 h.
  `fragment` – zwykły tekst ≤ 400 znaków wokół pierwszej wzmianki o akcie („poz. 602”, przedmiot aktu) albo
  o `q`; brak wzmianki → początek uzasadnienia; nic → null. Orzeczenia sądów nie są chronione prawem autorskim.

Obie funkcje: `verify_jwt=false` jak pozostałe, klucz sekretny tylko w env funkcji.

## Skrypty (GitHub Actions)

- `npm run law:catalog` – pełna lista (≈ 80 zapytań po 500), upsert `law_acts`, usuwanie aktów, które wypadły
  z obowiązujących. Codziennie.
- `npm run law:texts -- [--types=Ustawa] [--kinds=base] [--deferred] [--limit=N]` – teksty offline (bez limitu
  CPU), także duże PDF-y; ponownie, gdy zmienił się `tj_eli`. Codziennie: `--deferred` + ustawy bazowe.

## Aplikacja

Zakładka „Kodeksy” → „Prawo”: wyszukiwarka całego prawa, filtry typu (Ustawy, Rozporządzenia, Umowy
międzynarodowe, Orzeczenia), sekcja Kodeksy (jak dotąd) i Konstytucja. Ekran aktu `/prawo/[...eli]`:
metadane, aktualny tekst (źródło: TJ albo akt, data pobrania; ramka „Zmiany po tekście jednolitym”),
orzecznictwo z SAOS (filtr sądu, szukanie frazy, „Pokaż więcej”, link do pełnego orzeczenia),
orzeczenia TK z Dz.U., liczba aktów wykonawczych, linki ISAP / API ELI. Kodeks → link do `/kodeks/[slug]`.
