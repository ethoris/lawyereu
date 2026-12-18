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

Wniosek: dla nowych aktów jedynym źródłem treści jest PDF. Streszczenia „Weszło” i teksty kodeksów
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
