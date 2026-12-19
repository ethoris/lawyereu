# Źródła danych – Radar Przepisów

Wszystkie próbki pobrane 2026-12-17 (curl, `Accept: application/json`).

## API Sejmu – procesy

- Specyfikacja: https://api.sejm.gov.pl/sejm/openapi (plik: `data/samples/sejm/openapi.json`)
- Lista procesów (kadencja 10): `GET https://api.sejm.gov.pl/sejm/term10/processes`
  - `modifiedSince` wymaga formatu date-time: `2026-12-01T00:00:00` (sam `2026-12-01` daje 404)
  - `limit` (max 5000, domyślnie 50), `offset`, `passed`, `documentType`
  - Próbka: `data/samples/sejm/processes_modified.json` (20 rekordów)
- Szczegóły procesu: `GET https://api.sejm.gov.pl/sejm/term10/processes/{num}` (num = numer druku)
  - Próbki: `data/samples/sejm/process_258.json` (passed=true, ELI), `process_2007.json` (passed=true, ELI),
    `process_611.json` (passed=true, bez ELI), `process_2557.json` (w toku)
- Kadencje: `GET https://api.sejm.gov.pl/sejm/term` → `data/samples/sejm/terms.json` (kadencja 10 ma `current: true`)
- Druki: `GET https://api.sejm.gov.pl/sejm/term10/prints` → `data/samples/sejm/prints_sample.json` (5 rekordów
  obciętych ręcznie; `limit` NIE działa na tym endpoincie – zwraca ~3769 rekordów), pojedynczy druk: `print_2557.json`
- Akt w ELI: `GET https://api.sejm.gov.pl/eli/acts/DU/2026/1686` → `data/samples/sejm/eli_DU_2026_1686.json`

Pola procesu (lista): `ELI`, `number`, `title`, `titleFinal`, `passed`, `UE`, `documentType`, `documentTypeEnum`,
`processStartDate`, `closureDate`, `changeDate`, `urgencyStatus`, `links` (isap/eli/eli-api), `term`.
Pola szczegółów dodatkowo: `stages` (drzewo: `stageName`, `stageType`, `date`, `children`, specyficzne pola jak
`sittingNum`, `decision`, `committeeCode`, `position`, `printNumber`, `voting`, `omittedInconsistent`).
Przy druku: `processPrint` (lista numerów druku) łączy druk z procesem; proces ma `number` = numer druku.

stageType występujące w próbkach: Start, ReadingReferral, Referral, Reading, CommitteeWork, CommitteeReport,
SejmReading, Voting, SenatePosition, SenatePositionConsideration, ToPresident, PresidentSignature, Veto, Opinion, End.

Mapowanie na pasek (wstępne, na podstawie próbek):
- wpłynięcie → `Start`
- I czytanie → `Reading` (stageName „I czytanie w komisjach”) lub pierwszy `SejmReading` („I czytanie na posiedzeniu Sejmu”)
- II czytanie → `SejmReading`, stageName zawiera „II czytanie”
- III czytanie → `SejmReading`, stageName zawiera „III czytanie” (dla `Voting` – głosowanie w tym samym dniu)
- Senat → `SenatePosition` (+ `SenatePositionConsideration` = rozpatrzenie poprawek Senatu w Sejmie)
- Prezydent → `ToPresident` (przekazano), potem `PresidentSignature` lub `Veto` (weto)
- publikacja → `passed=true` + pole `ELI` na liście (np. „DU/2026/1686”) → `GET /eli/acts/{ELI}` daje `announcementDate`, `entryIntoForce`
- Uwaga: `End` („Uchwalono”) nie ma daty; `closureDate` to data zakończenia w Sejmie (nie publikacja).

Rozbieżności: `processes` nie zwraca `ELI` dla procesów bez publikacji ani dla uchwał (bez DU).
Pliki JSON są poprawnym UTF-8 (polskie znaki widoczne poprawnie po odczycie w Pythonie z `encoding='utf-8'`).

## SAOS – orzeczenia

- Dokumentacja (strona demo): https://www.saos.org.pl/help/index.php/dokumentacja-api
- Wyszukiwanie: `GET https://www.saos.org.pl/api/search/judgments` (bez klucza)
  - `pageSize` (testowano 5, 100), `pageNumber`, `sortingField=JUDGMENT_DATE`, `sortingDirection=DESC`
  - `all="..."` – pełnotekstowo w treści orzeczenia
  - `referencedRegulation=...` – tekst nazwy aktu (np. „Kodeks pracy”) – 54 383 wyników dla „Kodeks pracy”
  - `lawJournalEntryCode=ROK/POZ` – np. `1974/141` = Kodeks pracy (Dz.U. 1974 nr 24 poz. 141), 40 099 wyników.
    Format `1974/24/141` daje błąd 400.
  - `courtType=COMMON` (filtr sądów powszechnych)
- Szczegóły: `GET https://www.saos.org.pl/api/judgments/{id}` – odpowiedź opakowana w `{"data": {...}, "links": [...]}`
- Próbki: `data/samples/saos/search_kp_art22.json` (referencedRegulation „Kodeks pracy art. 22”),
  `search_kp_art22_lawcode.json` (lawJournalEntryCode=1974/141 + all="art. 22", 9346 wyników),
  `judgment_557152.json` (SO Warszawa-Praga, VII Pa 49/26, 2026-11-26)
- Pola szczegółów: `id`, `courtType`, `courtCases[].caseNumber`, `judgmentDate`, `judgmentType`, `division.court.name`,
  `judges`, `keywords`, `summary`, `textContent` (pełny tekst), `legalBases`, `referencedRegulations`
  (każdy wpis: `journalTitle`, `journalYear`, `journalNo`, `journalEntry`, `text` z listą art.), `referencedCourtCases`.
- Filtrowanie po artykule: brak parametru „artykuł”. Najlepiej: `lawJournalEntryCode=1974/141` (akt),
  potem `all="art. 22"` (fraza) i weryfikacja po `referencedRegulations[].text` w szczegółach (zawiera „art. 22”).
  Fraza bywa szumem (np. „art. 22” w innych aktach) – filtr po `referencedRegulations` jest wiarygodniejszy.
- Paginacja: `pageSize` do 100 działa. `pageNumber=101` przy `pageSize=100` zwraca błąd (prawdopodobnie limit
  głębokiej paginacji ok. 10 000 wyników; niezweryfikowane w dokumentacji). Dla dużych zbiorów użyć `dump`.
- Aktualność: najnowsze orzeczenie w próbce z 2026-11-26 (stan na 2026-12-17).
- Anomalia: orzeczenie id 227221 ma `judgmentDate` 2101-04-14 (błąd w danych źródłowych) – filtrować daty > dzisiaj.

## API ELI – Dziennik Ustaw

- Specyfikacja: https://api.sejm.gov.pl/eli/openapi (plik: `data/samples/eli/openapi.json`, OpenAPI 3.0.3)
- Zmiany: `GET /eli/changes/acts?since=2026-12-01T00:00:00` – `since` MUSI być date-time (sama data → 400).
  Odpowiedź `{count, items, offset, totalCount, searchQuery}`, `limit` (max 500), `offset`. Próbka: `changes_acts.json`.
  Zawiera też Monitor Polski (`publisher=MP`) – filtrować po `publisher=DU`.
- Szczegóły: `GET /eli/acts/DU/{rok}/{poz}` – m.in. `ELI`, `entryIntoForce`, `inForce` (IN_FORCE/NOT_IN_FORCE),
  `keywords`, `references`, `prints`, `texts`, `textHTML`, `textPDF`, `repealDate`. Obwieszczenia nie mają `entryIntoForce`.
  Próbki: `act_DU_2024_1562.json` (ustawa), `act_DU_2024_474.json` (rozporządzenie), `act_DU_2022_1225.json` (obwieszczenie).
- `references` – klucze: Akty zmienione, Akty zmieniające, Akty wykonawcze, Akty uznane za uchylone, Podstawa prawna,
  Uchylenia wynikające z, Odesłania, Orzeczenie TK, Przepisy wprowadzające, Tekst jednolity dla aktu,
  Inf. o tekście jednolitym (lista NIEposortowana – sortować po (rok, poz)).
- Wyszukiwanie: `GET /eli/acts/search` – działają `publisher`, `year`, `type`, `keyword`, `title`, `pubDateFrom`,
  `pubDateTo`, `inForce`, `limit`, `offset`, `sortBy`. Nieznany `type` → 200 z count 0 (nie błąd).
- Treść: `text.html` wymaga `Accept: text/html` (z application/json → 406). Pliki z `/text/{typ}/{plik}` pobieraj z `Accept: */*` – `application/pdf` potrafi dać 406 przy pierwszym zapytaniu o plik (sprawdzone 2026-12-18), `*/*` zawsze 200.
  Konkretny plik: `GET /eli/acts/DU/{rok}/{poz}/text/{typ}/{plik}` (typ z `texts[].type`: O, I, T, U, H).
- Fragment HTML: `/text.html/{ścieżka}` np. `bran=drugi/chpt=I/art=22` (pełna ścieżka od góry hierarchii).
  Brak fragmentu → 200 z 0 B (sprawdzać rozmiar, nie status).

### ⚠️ Kluczowe ustalenie: od 2025 r. brak HTML

Zweryfikowane 2026-12-17 na żywym API (`/eli/acts/search?publisher=DU&year=…`):
- 2024: wszystkie akty w próbce mają `textHTML=true`;
- 2025 (1900 aktów) i 2026 (1713 aktów): **żaden** nie ma HTML ani `/struct` (struct → 404, text.html → 200/0 B).

Wniosek: dla nowych aktów jedynym źródłem treści jest PDF. Tekst aktów „Weszło” i teksty kodeksów
(najnowsze teksty jednolite są z 2025–2026) trzeba budować z PDF.
Typ `U` (plik `…Lj.pdf`) to najpewniej tekst ujednolicony ISAP (uwzględnia zmiany po obwieszczeniu) – do potwierdzenia w Etapie 3.

## Kodeksy

Akt bazowy → najnowszy tekst jednolity (z `references["Inf. o tekście jednolitym"]`, max po (rok, poz)).
Zweryfikowane: każdy TJ wskazuje akt bazowy w `references["Tekst jednolity dla aktu"]`.

| Kodeks | Akt bazowy (ELI) | Najnowszy TJ | Ogłoszony | Plik U (ujednolicony) |
|---|---|---|---|---|
| pracy | DU/1974/141 | DU/2026/1245 | 2026-09-01 | brak |
| cywilny | DU/1964/93 | DU/2026/795 | 2026-05-27 | brak |
| karny | DU/1997/553 | DU/2026/1342 | 2026-10-02 | jest |
| wykroczeń | DU/1971/114 | DU/2026/1372 | 2026-10-02 | brak |
| rodzinny i opiekuńczy | DU/1964/59 | DU/2026/236 | 2026-02-20 | brak |
| postępowania cywilnego | DU/1964/296 | DU/2026/468 | 2026-03-27 | jest |
| postępowania karnego | DU/1997/555 | DU/2026/490 | 2026-03-27 | jest |
| postępowania administracyjnego | DU/1960/168 | DU/2025/1691 | 2025-11-07 | brak |

Uwaga: `text.html` aktu bazowego (np. `kp_text.html` dla DU/1974/141) to tekst PIERWOTNY z 1974 r. – nie używać jako aktualnego.
Próbki: `kp_tj_DU_2026_1245.json`, `kp_tj_2026_1245.pdf` (aktualny KP), `kp_struct.json` (struct aktu pierwotnego),
`kp_fragment_art22.html`, `tj_DU_*.json` (metadane TJ).

## Całe prawo (zwiad 2026-12-19)

Pobrano 2026-12-19 (curl/urllib, `Accept: application/json`; pliki w `data/samples/eli/all/` i `data/samples/saos/all/`). Zapytania: ok. 125 ELI + ok. 25 SAOS.

### ELI – liczby i parametry

- `inForce`: działa TYLKO `inForce=1` (= tylko obowiązujące). Wartości `IN_FORCE`, `true`, `0`, `false`, `UNKNOWN`, `abc` są ignorowane (zwracają cały zbiór: 98314 dla publisher=DU).
- DU, `inForce=1`: **39 798** aktów (suma po typach = 39 798). Główne typy: Rozporządzenie 21354, Ustawa 6134, Oświadczenie rządowe 5762, Obwieszczenie 3184, Orzeczenie 1403, Umowa międzynarodowa 951, Konwencja 420, Protokół 133, Dekret 89, Porozumienie 79, Uchwała 70, Traktat 55, Postanowienie 47, Komunikat 44, Dokument wypowiedzenia 29, Układ 24, Zarządzenie 6, Statut 5, Decyzja 3, Deklaracja 3, Oświadczenie 1, Rezolucja 1, Akt 1. Pozostałe typy z `/eli/types` (28 typów) – 0. Liczby: `type_counts_inforce1.json`.
- **Konstytucja RP nie ma osobnego typu** – to `type=Ustawa` (DU/1997/483, status obowiązujący). `type=Akt` (1 akt) to rewizja konwencji patentowej.
- Brak typu „Rozporządzenie z mocą ustawy” i „Konstytucja” w `/eli/types`; „Dekret” istnieje (89).
- Paginacja: `limit` max 500 (`limit=1000` → count 500; domyślnie 500), `offset`. Wszystkie obowiązujące ustawy = **13 zapytań** (`ustawy_inforce_all_pages.json`, 6134 unikalnych ELI). Obwieszczenia = 7 zapytań (`obwieszczenia_inforce_all_pages.json`, 3184).
- Pozycje z `/acts/search` zawierają pełne metadane: `ELI, address, status, inForce, title, type, year, pos, publisher, announcementDate, entryIntoForce` (brak u obwieszczeń), `promulgation, changeDate, textHTML, textPDF, keywords` (lista stringów), `references` (słownik), `texts` (lista `{type, fileName}`), `prints, authorizedBody, releasedBy, comments`. Próbka: `search_inforce_ustawy.json` (pierwsza strona 500).
- Nie zaobserwowano HTTP 429 ani nagłówków rate-limit (ok. 125 zapytań ELI, pauza 0.3 s).

### ELI – status i inForce

- `status` (wartości w danych): obowiązujący, akt objęty tekstem jednolitym, akt posiada tekst jednolity, akt jednorazowy, uchylony, wygaśnięcie aktu, bez statusu, (w schemacie też: akt indywidualny, brak mocy prawnej, uznany za uchylony, tekst jednolity dla aktu jednorazowego, wydane z naruszeniem prawa, nieobowiązujący - …).
- `inForce` (schema: IN_FORCE / NOT_IN_FORCE / UNKNOWN). Przy `inForce=1` wszystkie 6134 ustawy mają `IN_FORCE`, także uchylone (3), „wygaśnięcie aktu” (1) i „bez statusu” (1). **Pola `inForce` nie wolno używać jako jedynego filtra „obowiązuje”.** Filtrować po `status`.
- Ustawy (`type=Ustawa`, `inForce=1`, n=6134): obowiązujący 2874; akt objęty tekstem jednolitym 1306; akt posiada tekst jednolity 821; akt jednorazowy 1128; uchylony 3; wygaśnięcie 1; bez statusu 1.
- Akty zmieniające: 3638 z 6134 ma w tytule „o zmianie ustawy”. Status „akt objęty tekstem jednolitym” (1306) = akt zmieniający, którego zmiany weszły do TJ aktu zmienianego: 1300/1306 ma w `Akty zmienione` akt, dla którego istnieje obwieszczenie TJ. To jest szum do odfiltrowania z „obowiązujących”. „Obowiązujący” (2874) też zawiera wiele aktów zmieniających (np. DU/2026/1728 – „zmieniająca ustawę…”).
- Obwieszczenia TJ (`type=Obwieszczenie`, `inForce=1`): status obowiązujący 2771, „bez statusu” 392, objęty TJ 9, jednorazowy 8, posiada TJ 3, indywidualny 1. Są obwieszczenia sprostowań i zmian w rozporządzeniach (nie tylko ustaw).

### ELI – mapowanie tekst jednolity (TJ)

- Obwieszczenie TJ ma w `references["Tekst jednolity dla aktu"]` ID aktu bazowego (2707 obwieszczeń). Ten klucz jest **jedynym wiarygodnym łącznikiem** w obu kierunkach.
- Akt bazowy (ustawa) ma `references["Inf. o tekście jednolitym"]` tylko dla 820 aktów (nieposortowane). Akty ze statusem „akt objęty tekstem jednolitym” nie mają tego klucza (0 z 1306 znalezionych w obwieszczeniach) – ich zmiany są w TJ aktu zmienianego (patrz wyżej).
- Ustawy z TJ: 817 z 821 „posiada TJ” ma obwieszczenie TJ w naszym zbiorze. 16 aktów ma >1 obwieszczenie TJ (np. DU/2015/2274 → DU/2025/362 i DU/2026/1367) – wybór: max (rok, poz.).
- Klucz `Nowelizacje po tekście jednolitym` (583 obwieszczeń) wskazuje akty zmieniające PO danym TJ – sygnał, że TJ jest nieaktualny.
- Obwieszczenie może być po dacie TJ nieaktualne: np. DU/1990/179 (Policja) – TJ DU/2025/636, a akt bazowy ma 200+ zmian (m.in. DU/2026/864, DU/2026/821…).

### ELI – pliki i HTML

- `textHTML`: ustawy 5708/6134 mają HTML; **wszystkie 422 akty z 2025+ mają textHTML=false** (potwierdzenie ustaleń z 2026-12-17); z ≤2024 tylko 4 bez HTML.
- Obwieszczenia: ≤2024 – 2067 z HTML, 146 bez; 2025+ – 971 bez HTML.
- Typy plików w `texts`: O (oryginał PDF), I (PDF), H (text.html), T (`…L.pdf`, tekst jednolity w wersji opublikowanej), U (`…Lj.pdf`, tekst ujednolicony), W (docx). U jest w 1432 ustawach (217 z 1169 z lat 2020+).
- Pliki (Accept `*/*`, zakres bajtów; wszystko 206 PDF): DU/1990/179 U = 1 693 262 B (TJ DU/2025/636 U = 1 693 708 B); DU/1997/777 U = 311 140 B; DU/2004/963 U = 493 280 B; DU/2010/44 U = 321 248 B; DU/2015/1916 U = 383 069 B (TJ DU/2026/149 U = 382 988 B); DU/2020/1875 U = 339 849 B; TJ-T (L.pdf) 330–520 KB. Plik U bazowego aktu wydaje się zawierać bieżący tekst (ten sam rozmiar co U obwieszczenia), ale **nie zweryfikowano treści** (brak porównania tekstu).
- Próbka HTML TJ ≤2024: `tj_DU_1996_390_text.html` (obwieszczenie DU/1996/390, 162 KB): `<div class="unit unit_arti …" id="…arti_N">` z `<h3>Art.&nbsp;N.</h3>`, ustępy `unit_pass`, punkty `unit_pint`, przypisy `pro-gloss-inner`/`tooltip`. Wykryto 37 nagłówków „Art.”. Szczegóły: `act_DU_1996_390_TJ.json`.

### ELI – 8 losowych ustaw (lata 1990–2025), szczegóły `act_DU_*.json`

- DU/1990/431 (akt objęty TJ, zmienia DU/1982/230 – TJ DU/2023/2151); DU/1997/692 (obow.); DU/2004/889 (obow.); DU/2010/625 (obow.); DU/2015/1700 (objęty TJ); DU/2020/2023 (obow.); DU/2023/28 (posiada TJ: DU/2025/9, ma U); DU/2025/1191 (obow., bez HTML).
- Większość wylosowanych to akty zmieniające – nie reprezentują aktów bazowych. Próbki baz z TJ: `base_with_tj_sample.json`, `u_file_probe.json`.

### SAOS

- `courtType`: COMMON, SUPREME, CONSTITUTIONAL_TRIBUNAL, NATIONAL_APPEAL_CHAMBER. **ADMINISTRATIVE = 0 wyników** (brak NSA/WSA; query „Wojewódzkiego Sądu Administracyjnego” trafia w COMMON). `search_courttype_administrative_count.json`.
- 1997/602 (Prawo o ruchu drogowym): **totalCount 10 175** (COMMON 10 149, SUPREME 14, TK 11, KIO 1). 1991/350 (PIT): 3438. 1994/83 (prawo autorskie): 1660. 1974/141 (KP): **40 107** (stare 40 099 z 2026-12-17 – dane się zmieniają). 2026/1245 (TJ KP): 0.
- TJ nie daje wyników: lawJournalEntryCode=2024/1251 (TJ 1997/602) → 0; 2023/1465, 2022/1510, 2025/277 → 0. Sądy cytują akt bazowy w formie „Dz. U. z 1997 r. Nr 98, poz. 602” (`referencedRegulations`: `journalYear`, `journalNo`, `journalEntry`, `journalTitle`, `text`). **Wniosek: orzeczenia liczymy po ID aktu bazowego**, nie po TJ.
- Sortowanie: `sortingField=JUDGMENT_DATE`, `sortingDirection=DESC` działa, ale bez filtra daty zwraca anomalię 3013-12-04; z `judgmentDateTo=2026-12-19` najnowsze = **2026-12-16** (546 915 wyników ogółem). Anomalia 2101-04-14 (id 227221) potwierdzona w poprzednim zwiadzie.
- `pageSize`: max 100 (1000 → HTTP 400). Pola wyniku wyszukiwania: `id, href, courtType, courtCases, judgmentType, judgmentDate, judges, division, keywords, textContent` (**pełny tekst** w wyniku wyszukiwania). Szczegóły `/api/judgments/{id}` dodatkowo: `summary, legalBases, referencedRegulations, referencedCourtCases, lowerCourtJudgments, decision, judgmentResult, source` (`judgment_557257_recheck.json`).
- Frazy `all="poz. 1251"` → 1471 wyników (szum – tekst, nie cytowanie aktu). Do wiarygodnego powiązania używać `lawJournalEntryCode`.
- Głębokie stronicowanie: wcześniej `pageNumber=101` przy `pageSize=100` dawało błąd. Przy 40 000 orzeczeń na jeden akt (KP) search nie wystarczy – potrzebny dump lub `courtType`/`judgmentDate` podział. Nie sprawdzono dumpa w tym zwiadzie.
- Rate limit: brak 429 i nagłówków limitów w ok. 25 zapytaniach (pauza 0.3 s).

### Wnioski dla planu „całe prawo”

1. Lista obowiązujących: `/eli/acts/search?publisher=DU&inForce=1&type=<typ>&limit=500&offset=…` (ok. 80 stron dla wszystkich typów; 13 dla ustaw). Filtr „faktycznie obowiązujące” = status ∈ {obowiązujący, akt posiada tekst jednolity}; wykluczyć „akt objęty tekstem jednolitym”, „uchylony”, „wygaśnięcie”.
2. Aktualny tekst ustawy: (a) plik U (`…Lj.pdf`) jeśli jest (1432 ustaw); (b) inaczej najnowsze obwieszczenie TJ z `Tekst jednolity dla aktu` (T/U/HTML); (c) inaczej O/I. HTML jest tylko dla ≤2024 (5708 ustaw); od 2025 wyłącznie PDF.
3. Orzeczenia: po ID aktu bazowego (`lawJournalEntryCode=RRRR/POZ` z `DU` bazowego), nie po TJ; per-akt wyniki mogą wymagać dumpa.
4. Nie zweryfikowano: czy plik U zawiera zmiany po ostatnim TJ (wymaga porównania tekstu) oraz zakres `/saos/dump`.

Próbki: `data/samples/eli/all/` (search_inforce_ustawy.json, ustawy_inforce_all_pages.json, obwieszczenia_inforce_all_pages.json, act_DU_*.json, tj_DU_1996_390_text.html, u_file_probe.json, base_with_tj_sample.json, type_counts_inforce1.json, types.json, statuses.json); `data/samples/saos/all/` (search_ruchu_drogowego_1997_602.json, search_code_*.json, judgment_557257_recheck.json, search_newest_before_today.json, search_courttype_administrative_count.json).

## CBOSA (zwiad 2026-12-19)

Cel: orzeczenia NSA/WSA powołujące akt (np. Prawo o ruchu drogowym Dz.U. 1997 nr 98 poz. 602). Wynik: **nieosiągalna z naszego środowiska, nie udało się pobrać ani jednej strony**.

- Serwer `orzeczenia.nsa.gov.pl` (cert CN=*.nsa.gov.pl, ważny do 2027-06-05) przyjmuje TCP i certyfikat, po handshake zamyka połączenie (`unexpected eof`; kod 000). Test z curl (schannel), curl `--tlsv1.2/1.3`, `--resolve` na drugie IP (195.117.224.237), Python urllib, openssl s_client `-tls1_2/-tls1_3`: ten sam wynik. Ten sam klient działa z `www.nsa.gov.pl`, `www.saos.org.pl`, `api.sejm.gov.pl`. Wniosek: odrzucenie po stronie serwera dla tego IP/sieci (KIDP w piśmie z 2025-10-01 wspomina o blokowaniu adresów IP). Nie obchodziliśmy blokady (bez proxy/VPN). Log: `data/samples/cbosa/probe_log_2026-12-19.txt`.
- **Brak oficjalnego API, JSON, RSS i eksportu zbiorczego** (KIDP, pismo 2025-10-01 – postulat API, bez odpowiedzi w materiałach; `data/samples/cbosa/kidp_pismo_do_NSA_2025-10-01_api.txt`). Według strony Europejskiego portalu e-Justice (e-justice.europa.eu) eksport jest możliwy tylko per orzeczenie jako RTF (`/doc/{id}.rtf`).
- Wyszukiwarka: `https://orzeczenia.nsa.gov.pl/cbo/query` (formularz GET/POST) – kryterium „powołane przepisy (akt prawny, przepis)” istnieje (potwierdzone przez e-justice); DOKŁADNYCH nazw parametrów NIE zweryfikowano (brak dostępu). Nie zgadywać – ustalić w przeglądarce (DevTools, Network) przy jednym ręcznym wyszukiwaniu.
- robots.txt: nie udało się pobrać (WebFetch HTTP 500, curl bez połączenia). Regulamin/„ponowne wykorzystanie”: NSA pismem z 2016-12 (`data/samples/cbosa/nsa_odpowiedz_petycja_2016-12.txt`) usunął z warunków punkt o blokowaniu „nadmiernego korzystania”, ale stwierdził, że masowe pobieranie jest niepożądane (równość dostępu, obciążenie); system nie jest przeznaczony do zbiorczego pobierania. Stan obecny niezweryfikowany.
- Aktualność, selektory HTML listy, struktura /doc/, paginacja, „Znaleziono …”: NIEZWERYFIKOWANE (brak dostępu).
- SAOS: `courtType=ADMINISTRATIVE` jest w enumie API, ale zwraca 0 wyników (także dla `lawJournalEntryCode=1997/98`). Sądów administracyjnych nie ma w SAOS. Próbki: `data/samples/cbosa/saos_courtType_ADMINISTRATIVE.json`, `saos_ADMINISTRATIVE_prawo_ruchu_drogowego_1997_98.json`.
- Ryzyka: automatyczne pobieranie może być blokowane IP (już obserwowane); KIDP podaje, że system nie pozwala szukać po dacie modyfikacji; brak gwarancji stabilności; bulk-scrape obciąża NSA. Jeśli potrzebne – wniosek do NSA o dostęp (API/dump) lub ręczny, ograniczony import wybranych orzeczeń z zachowaniem linku do `/doc/`.

## EUR-Lex / CELLAR (zwiad 2026-12-19)

Ustalenia z wdrożenia (ADR `docs/decyzje/003-prawo-ue.md`): akty sprzed 2004 r. mają po polsku tylko starszy HTML
(`Accept: text/html`, treść w `#TexteOnly`); większe strony SPARQL są wydajniejsze (2500 aktów ≈ 14–20 s, 2500 orzeczeń
≈ 4,5 s, 9000 wersji skonsolidowanych ≈ 4,7 s) – całość w 4 równoległych zakresach ok. 40 s.

Cel: prawo UE (rozporządzenia, dyrektywy, decyzje) dla „Prawa” – szczególnie transport (561/2006, 165/2014, 1071/2009, 1072/2009, 2020/1054, 2020/1055, 2020/1057, 952/2013). Próbki: `data/samples/eurlex/`.

- **SPARQL**: `https://publications.europa.eu/webapi/rdf/sparql`, działa z `POST` (form `query=…`, `Accept: application/sparql-results+json`), UA `RadarPrzepisow/0.1`, pauza 0,6 s. Nie testowano GET.
- **Lista obowiązujących aktów** (`q_list_inforce_keyset_TEMPLATE_LASTCELEX.rq`, na pierwszej stronie `LASTCELEX` = pusty string): filtr `resource_legal_in-force` (literał `xsd:boolean`, porównanie przez `str()` in ("1","true")), `work_has_resource-type` ∈ {REG, REG_IMPL, DIR, DIR_IMPL, DEC, DEC_IMPL}, CELEX `^3[0-9]{4}[RLD][0-9]{4}$`, tytuł PL z `expression_uses_language <…/language/POL>`. Stronicowanie **keyset** po CELEX (`FILTER(str(?celex) > "…")`, LIMIT 500), ok. 2 s/strona. Wynik: **27 239 CELEX** (55 stron) → `list_inforce_merged.json`.
- **Liczby (CELLAR, flaga in-force)**: rozporządzenia REG 6 663 + REG_IMPL 8 133 = **14 796**; dyrektywy DIR 1 103 + DIR_IMPL 71 = **1 174**; decyzje DEC 8 024 + DEC_IMPL 3 245 = **11 269** (nie liczono DEC_ENTSCHEID 18 792 ogółem / 5 385 obowiązujących, ani DEC_DEL, REG_DEL – poza zakresem). Flaga obejmuje też akty z lat 50.–60. – wymaga weryfikacji przed użyciem w UI. Akty z kodem działu 07 (transport): 1 219 (REG 513, DIR 137, DEC 569).
- **Pułapki**: (a) `MIN(?eif)` w Virtuoso zwraca błędną datę (561/2006 → 2026-12-18) – używać `GROUP_CONCAT(DISTINCT STR(?eif))`; (b) `OFFSET` powyżej ok. 11 500 wierszy daje HTTP 500 (Virtuoso) – używać keyset; (c) `resource_legal_type` ma literały typu string i plain – filtrować przez `work_has_resource-type`; (d) 1 493 aktów bez polskiego tytułu w CELLAR; (e) 10 bez daty wejścia w życie.
- **Daty do synchronizacji**: `cdm:work_date_creation` NIE nadaje się do zmian (wartości 2013–2015 także dla aktów z 2026; 0 wyników `>= 2026-11-15`). `cdm:work_date_document` działa (np. 2026-12-17: 32026R2846, 32026D2848…). Brak potwierdzonego kanału RSS/OAI (EUR-Lex RSS: 404; OAI-PMH przekierowany 301 – niezweryfikowane).
- **Wersje skonsolidowane 561/2006** (CELEX `02006R0561-YYYYMMDD`, SPARQL `resource_legal_id_celex` REGEX `^02006R0561-`): 2006-05-01, 2010-06-04, 2015-03-02, 2020-08-20, 2024-05-22, **2024-12-31** (najnowsza w CELLAR).
- **Akty zmieniające/korygujące 561/2006** (`resource_legal_amends/corrects/completes/implicitly_repeals`): zmieniają: 2009/1073, 2014/165, 2020/1054, 2024/1258; uzupełnia: 2022/1012; korekty R(01)–R(13) (ostatnia 2026-12-03). `q_561_amendments.rq`, `q_561_amendments.json`.
- **TSUE** (`cdm:case-law_interpretes_resource_legal`, 19 wyroków/postanowień; ECLI w `cdm:case-law_ecli`): `q_561_cases.rq`, `q_561_cases.json`. Przykłady: C-554/09 Seeger ECLI:EU:C:2011:523; C-210/10 Urbán ECLI:EU:C:2012:64; C-501/14 EL-EM-2001 ECLI:EU:C:2016:777; C-102/16 Vaditrans ECLI:EU:C:2017:1012.
- **Tekst PO POLSKU z CELLAR** (bez blokady; nagłówek `Accept-Language: pol` i `Accept: application/xhtml+xml`; `http://publications.europa.eu/resource/celex/{CELEX}` daje 303 → `…/cellar/{uuid}.{exp}/DOC_1`):
  - oryginał 561/2006: `…/cellar/5cf5ebde-d494-40eb-86a7-2131294ccbd9.0016.03/DOC_1` (L_2006102PL.01000101.xml) → `32006R0561_original_pl_cellar.html`, 193 121 B;
  - skonsolidowany 2024-12-31: `…/cellar/8c19a9e9-bcb1-11ef-91ed-01aa75ed71a1.0019.02/DOC_1` → `02006R0561-20241231_consolidated_pl_cellar.html`, 187 100 B. Tytuł: „TEKST skonsolidowany: 32006R0561 — PL — 31.12.2024”.
  - Struktura oryginału: `p.oj-normal`, `p.oj-ti-art` (30), `div`/`p` `id="art_N"`, `class="eli-subdivision"`, przypisy `oj-note`/`oj-super oj-note-tag`, sygnatura `oj-signatory`.
  - Struktura skonsolidowanego: `p.title-article-norm` (nagłówek artykułu, 33), `id="art_N"` (29), `p.norm`, `p.no-parag`, `span.modref` (odsyłacze do zmian, 78), `span.superscript`, `p.footnote` (13), `div.toc-2`.
- **EUR-Lex (HTML)** `https://eur-lex.europa.eu/legal-content/PL/TXT/HTML/?uri=CELEX:…` (także `CELEX:02006R0561-…`): **blokada AWS WAF** – HTTP 202 z `x-amzn-waf-action: challenge`. Nie obchodziliśmy. Do użycia tylko CELLAR.
- **SAOS** `all="561/2006"` (sort JUDGMENT_DATE DESC, pageSize 5): totalCount **274**; `"rozporządzenia (WE) nr 561/2006"`: **226**; `"561/2006"+czas+jazdy`: **271**. Najtrafniejsza do wyszukiwania: `"561/2006"` (w wynikach trafnie: 88/18, 469/24, 7/24). Próbki: `saos_561_q1.json`, `saos_561_q2.json`, `saos_561_q3.json`. Uwaga: najnowszy wynik to 2025-03-24 – indeks SAOS zapewne nieaktualny.
- **Licencja**: Decyzja Komisji 2011/833/UE (tekst PL z CELLAR: `decyzja_2011_833_pl_cellar.html`, `decyzja_2011_833_en_cellar.html`): art. 4 – dokumenty dostępne do ponownego wykorzystania bez wniosku i bez opłat; art. 6 ust. 2 – warunki mogą obejmować: a) obowiązek podania źródła, b) zachowanie znaczenia/przekazu bez zmian, c) wyłączenie odpowiedzialności Komisji; art. 6 ust. 4 – brak zezwolenia na wprowadzanie w błąd. Treści EUR-Lex/OP: CC BY 4.0 (strona op.europa.eu, dla treści redakcyjnych). **Niezweryfikowane w tym zwiadzie**: dokładna treść noty EUR-Lex o autentyczności Dziennika Urzędowego (strona EUR-Lex zablokowana).
- **Rekomendacja**: (1) tekst aktów brać z CELLAR (PL, XHTML) – nie z EUR-Lex; (2) lista: keyset po CELEX z `GROUP_CONCAT` dat, zapis `list_inforce_merged.json`; (3) przyrost: codziennie SPARQL po `work_date_document >= since` oraz nowe wersje skonsolidowane po REGEX `^02…`; (4) przed UI zweryfikować flagę in-force dla aktów przed 2000 r.; (5) przy każdym akcie podać CELEX, źródło CELLAR, datę pobrania i zastrzeżenie, że autentyczny jest wyłącznie Dziennik Urzędowy UE.
