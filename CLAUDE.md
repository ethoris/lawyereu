# Radar Przepisów — instrukcje dla Claude Code

Aplikacja mobilna (Android + iOS), która śledzi polskie prawo:
1. **W drodze** – projekty ustaw w Sejmie i ich etapy.
2. **Weszło** – nowe akty w Dzienniku Ustaw, z datą wejścia w życie.
3. **Kodeksy** – teksty obowiązujących kodeksów (pracy, karny, cywilny itd.) z objaśnieniami.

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
- AI w działającej aplikacji: Claude API – `claude-haiku-5-5` do kategoryzacji i streszczeń, `claude-sonnet-5-5` do objaśnień przepisów. Model trzymaj w konfiguracji, nie na sztywno w kodzie.
- Klucze API tylko w zmiennych środowiskowych / sekretach Supabase. Nigdy w repo ani w aplikacji mobilnej.

## Twarde zasady prawne i treściowe

1. **Każde objaśnienie wygenerowane przez AI** musi mieć widoczną etykietę:
   „Wolna interpretacja (AI) — nie jest poradą prawną. Sprawdź tekst przepisu lub skonsultuj się z prawnikiem.”
   Interpretacja zawsze podaje artykuł/paragraf i link do tekstu źródłowego w ISAP.
2. **Nie kopiujemy komentarzy prawniczych** z LEX, Legalis, blogów kancelarii ani artykułów – są chronione prawem autorskim. Wolno: link + tytuł + własne jednozdaniowe streszczenie.
3. Wolno pobierać i pokazywać w całości: **teksty aktów prawnych i orzeczenia sądów** (nie są przedmiotem prawa autorskiego – art. 4 ustawy o prawie autorskim) oraz oficjalne materiały urzędowe.
4. Streszczenia projektów ustaw: neutralne, bez ocen politycznych, bez przymiotników wartościujących.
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
  (dotyczy streszczeń „Weszło” i aktualnych tekstów jednolitych kodeksów). Parametry dat (`since`, `modifiedSince`)
  wymagają formatu `yyyy-MM-ddTHH:mm:ss`.
- [x] Etap 1 – backend: pobieranie dzienne – 2026-12-18. `daily-sync` (metadane ELI + procesy Sejmu, codziennie 05:00 UTC)
  i `process-queue` (co 2 min: jeden akt PDF → Storage → tekst → streszczenie Haiku, jeden projekt). Sprawdzone na lokalnym
  Supabase: 187 aktów i 63 projekty bez błędów, PDF → tekst działa. Streszczenia AI czekają na klucz `ANTHROPIC_API_KEY`.
  Lokalnie: `npx supabase start`, `npx supabase functions serve`; sekrety Vault – komentarz w migracji `..._daily_sync_cron.sql`.
- [x] Etap 2 – aplikacja: W drodze / Weszło – 2026-12-18. `app/` (Expo SDK 58): Mój radar, W drodze, Weszło, szczegóły.
  Działa na danych przykładowych (bez `.env`) albo na Supabase (`app/.env.example`). Zapytania sprawdzone na lokalnej bazie.
- [x] Etap 3 – Kodeksy + objaśnienia – 2026-12-18. Parser TJ z PDF (plik O; zgodność z /struct KP: 100% art. i §),
  skrypty offline `codes:sync` / `saos:sync` / `queue:deferred` (`scripts/README.md`), funkcja `explain` (Sonnet, cache
  po treści przepisu, limity dzienne). Aplikacja: lista kodeksów, spis treści z wyszukiwarką, artykuł z trzema warstwami
  objaśnień. Lokalnie w bazie 8 kodeksów; generacja AI czeka na klucz.
- [x] Etap 4 – powiadomienia i tematy – 2026-12-18. Backend: funkcja `notify` (cron co 15 min, Expo Push, grupowanie,
  limity, cisza nocna). Aplikacja: Tematy, obserwowanie, rejestracja tokenu, historia, nawigacja z powiadomienia.
  Niesprawdzone na urządzeniu: wymaga `eas init` (projectId) i development build.
