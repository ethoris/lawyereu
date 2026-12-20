# Radar Przepisów — instrukcje dla Claude Code

Aplikacja mobilna (Android + iOS), która śledzi polskie prawo:
1. **W drodze** – projekty ustaw w Sejmie i ich etapy.
2. **Weszło** – nowe akty w Dzienniku Ustaw, z datą wejścia w życie.
3. **Prawo** – całe obowiązujące prawo z Dziennika Ustaw z orzecznictwem (SAOS), rozporządzenia i dyrektywy UE
   z orzeczeniami TSUE; kodeksy z objaśnieniami do artykułów.

Pełna specyfikacja: `docs/PLAN.md`. Przeczytaj ją przed rozpoczęciem pracy.

## Podział pracy (agenci)

- **Główna sesja = Opus** (uruchamiaj `claude --model opus`). Projektuje, pisze kod, testuje, podejmuje decyzje.
- **`zwiadowca-danych` (Haiku)** – `.claude/agents/zwiadowca-danych.md`. Deleguj do niego WSZYSTKO, co polega na:
  - przeszukiwaniu dokumentacji i stron (API Sejmu/ELI, SAOS, gov.pl),
  - pobieraniu plików (JSON z API, teksty aktów, przykładowe odpowiedzi) do `data/samples/`,
  - sprawdzaniu, czy endpoint działa i jak wygląda jego odpowiedź.
  Zwiadowca nie pisze kodu aplikacji. Zwraca krótki raport + ścieżki zapisanych plików.
- **`budowniczy` (Opus)** – `.claude/agents/budowniczy.md`. Do równoległego budowania niezależnych modułów (np. backend i ekran aplikacji naraz).

**Limit: maksymalnie 5 agentów (subagentów) naraz.** Nie uruchamiaj szóstego, dopóki któryś z działających nie skończy. Zwykle wystarczą 1–2 zwiadowców i 1–3 budowniczych.

Zasada: zanim napiszesz klienta dla jakiegoś API, wyślij zwiadowcę po prawdziwe przykładowe odpowiedzi. Kod piszemy pod rzeczywiste dane, nie pod domysły.

## Stos technologiczny (domyślny – zmień tylko z ważnego powodu)

- Aplikacja: **Expo (React Native) + TypeScript**, Expo Router, powiadomienia: `expo-notifications`.
- Backend: **Supabase** (Postgres, Edge Functions, `pg_cron` do zadania dziennego, Auth anonimowy).
- **Bez AI w działającej aplikacji** (decyzja właściciela, 2026-12-18): żadnych modeli językowych w aplikacji ani w backendzie – bez streszczeń, interpretacji i kategoryzacji przez AI. Tematy przypisujemy deterministycznie (słowa kluczowe ISAP + `topics.title_patterns`).
- Klucze API tylko w zmiennych środowiskowych / sekretach Supabase. Nigdy w repo ani w aplikacji mobilnej.

## Twarde zasady prawne i treściowe

1. **Pokazujemy tylko treści ze źródeł** – tekst aktu, urzędowy opis projektu z Sejmu, orzeczenia, linki do materiałów
   urzędowych. Nie generujemy własnych interpretacji przepisów. Aplikacja informuje, nie doradza
   (brzmienie zastrzeżeń: `docs/teksty-zastrzezen.md`).
2. **Nie kopiujemy komentarzy prawniczych** z LEX, Legalis, blogów kancelarii ani artykułów – są chronione prawem autorskim. Wolno: link + tytuł + własne jednozdaniowe streszczenie.
3. Wolno pobierać i pokazywać w całości: **teksty aktów prawnych i orzeczenia sądów** (nie są przedmiotem prawa autorskiego – art. 4 ustawy o prawie autorskim) oraz oficjalne materiały urzędowe.
4. Opisy projektów ustaw: tylko urzędowe (Sejm), bez ocen politycznych i bez własnych komentarzy.
5. Każda informacja ma źródło (URL/ELI) i datę pobrania.

## Konwencje

- Kod i nazwy w kodzie po angielsku, teksty w UI po polsku.
- Testy dla parserów odpowiedzi API (na plikach z `data/samples/`).
- Kod wspólny backendu: `supabase/functions/_shared/` – działa w Deno (Edge Functions) i w Node (Vitest: `npm test`, `npm run typecheck`).
  Importy względne z rozszerzeniem `.ts`. Paczki npm importujemy gołą nazwą (`'@anthropic-ai/sdk'`, `'zod'`, `'unpdf'`) –
  wersja musi być taka sama w `package.json` i w `deno.json` każdej funkcji, która ich używa. Moduły parserów (eli, sejm, text) nie importują paczek wcale.
- Małe commity, opis po polsku lub angielsku – byle konsekwentnie.
- Po każdym etapie z `docs/PLAN.md` zaktualizuj sekcję „Status” w tym pliku.

## Status

- [x] Etap 0 – rozpoznanie API (zwiadowca) – 2026-12-17. Próbki w `data/samples/`, ustalenia w `data/sources.md`.
  Najważniejsze: akty DU od 2025 r. nie mają HTML ani `/struct` w API ELI – treść tylko w PDF
  (dotyczy tekstów aktów „Weszło” i aktualnych tekstów jednolitych kodeksów). Parametry dat (`since`, `modifiedSince`)
  wymagają formatu `yyyy-MM-ddTHH:mm:ss`.
- [x] Etap 1 – backend: pobieranie dzienne – 2026-12-18. `daily-sync` (metadane ELI + procesy Sejmu, codziennie 05:00 UTC)
  i `process-queue` (co 2 min: jeden akt PDF → Storage → tekst). Sprawdzone na lokalnym Supabase: 187 aktów
  i 65 projektów bez błędów, PDF → tekst działa.
  Lokalnie: `npx supabase start`, `npx supabase functions serve`; sekrety Vault – komentarz w migracji `..._daily_sync_cron.sql`.
- [x] Etap 2 – aplikacja: W drodze / Weszło – 2026-12-18. `app/` (Expo SDK 58): Mój radar, W drodze, Weszło, szczegóły.
  Działa na danych przykładowych (bez `.env`) albo na Supabase (`app/.env.example`). Zapytania sprawdzone na lokalnej bazie.
- [x] Etap 3 – Kodeksy + objaśnienia – 2026-12-18. Parser TJ z PDF (plik O; zgodność z /struct KP: 100% art. i §),
  skrypty offline `codes:sync` / `saos:sync` / `queue:deferred` (`scripts/README.md`). Aplikacja: lista kodeksów,
  spis treści z wyszukiwarką, artykuł z orzecznictwem (SAOS) i oficjalnymi objaśnieniami. Lokalnie w bazie 8 kodeksów.
- [x] Etap 4 – powiadomienia i tematy – 2026-12-18. Backend: funkcja `notify` (cron co 15 min, Expo Push, grupowanie,
  limity, cisza nocna). Aplikacja: Tematy, obserwowanie, rejestracja tokenu, historia, nawigacja z powiadomienia.
  Niesprawdzone na urządzeniu: wymaga `eas init` (projectId) i development build.
- [x] Bez AI – 2026-12-18 (decyzja właściciela). Usunięte: streszczenia (Haiku), funkcja `explain` (Sonnet), klucz
  `ANTHROPIC_API_KEY`, kolumny `summary_*`, limity objaśnień. Zamiast tego: „Weszło” pokazuje tekst aktu z PDF
  (RPC `act_text`), „W drodze” – urzędowy opis projektu z Sejmu (`processes.description`), tematy projektów
  z wzorców w tytule i opisie (`topics.title_patterns`, `_shared/topics.ts`).
- [x] Plan domknięty – 2026-12-18. Kodeksy: „Zmiany po tekście jednolitym” (lista ISAP + rozpoznawanie zmienianych
  artykułów w tekście aktu, `code_amendments`, `npm run codes:amendments`; ramki przy artykułach, znaczniki w spisie)
  i oficjalne objaśnienia (23 zweryfikowane linki urzędowe, `data/official/explanations.json`, `npm run official:sync`).
  Czyszczenie tekstu 1.1.0 (nazwy organów, przypisy w nagłówkach). Etap 5: zastrzeżenia, polityka prywatności, CI –
  gotowe; **niezrobione: testy na fizycznym Androidzie/iPhonie** (brak SDK na tej maszynie; wymaga `eas init`,
  development build albo Expo Go na telefonie) oraz kroki z kontami (`docs/WDROZENIE.md`).
- [x] Całe prawo + orzecznictwo – 2026-12-19 (ADR `docs/decyzje/002-cale-prawo.md`; bez komentarzy prawniczych – decyzja
  właściciela). Katalog `law_acts` (17 481 obowiązujących aktów DU, `npm run law:catalog`), teksty `law_texts`
  (TJ / akt / ujednolicony ISAP; `npm run law:texts`, funkcja `law-text` na żądanie), orzecznictwo z SAOS do każdego
  aktu (funkcja `law-case-law`, cache 24 h). Aplikacja: zakładka „Prawo” (zamiast „Kodeksy”), ekran `/prawo/[...eli]`.
  Sprawdzone na lokalnej bazie i w web; NSA/WSA nie ma w SAOS (osobna baza CBOSA – niezrobione).
- [x] Prawo UE – 2026-12-19 (ADR `docs/decyzje/003-prawo-ue.md`). Katalog obowiązujących rozporządzeń i dyrektyw
  z CELLAR w `law_acts` (`EU/<CELEX>`, ok. 16,7 tys., `npm run eu:catalog`), teksty po polsku (wersje skonsolidowane),
  orzeczenia TSUE (`eu_cases`, ok. 4 tys.) i polskich sądów (SAOS po numerze aktu), powiadomienia `eu_*`.
  Aplikacja: filtr „Prawo UE”, ekran `/prawo/EU/…` (parser `lib/euText.ts`), nowe akty UE w „Moim radarze”.
  Sprawdzone na lokalnej bazie i w web; bez decyzji UE.
- [x] Test na Androidzie – 2026-12-19 (emulator Android 16, Expo Go, lokalna baza; opis w `app/README.md`). Poprawione:
  klawiatura zasłaniająca pola i wyniki wyszukiwania, skok do złego trafienia, przełącznik w trybie ciemnym, duża
  czcionka, komunikat bez internetu. Czyszczenie tekstu 1.2.0: przypisy redakcyjne nie wpadają do przepisów (i odwrotnie);
  istniejące teksty z PDF odświeża `law:texts --eli=…` / `codes:sync`. **Nadal niesprawdzone**: powiadomienia push
  (Expo Go ich nie obsługuje – potrzebny development build), fizyczny telefon, iPhone.
- [x] Supabase w chmurze – 2026-12-20. Projekt `radar-przepisow` (Frankfurt, plan darmowy): migracje, 5 funkcji, harmonogram,
  anonimowe logowanie, pełne dane (prawo PL i UE, kodeksy, TSUE). Klucze w `.env.cloud` (poza repo), aplikacja: `app/.env`.
  Opis: `docs/WDROZENIE.md` p. 2–3. **Niezrobione**: GitHub Actions (brak repo na GitHubie) – do tego czasu katalog prawa, teksty
  i kodeksy odświeża się ręcznie; codziennie same działają „Weszło” i „W drodze”.
- [x] Kontrola błędów (Sentry) – 2026-12-20, kod gotowy, **wyłączony do czasu wpisania DSN** (`docs/WDROZENIE.md` p. 5).
  Aplikacja: `src/monitoring.ts` + `src/lib/errorReporting.ts`; serwer: `_shared/report.ts`.
