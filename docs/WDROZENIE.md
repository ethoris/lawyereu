# Wdrożenie Radaru Przepisów

Kroki, których nie da się zrobić z repozytorium: wymagają kont (Supabase, Expo, Google Play, Apple).
Aplikacja nie korzysta z modeli AI – nie ma kluczy ani kosztów po stronie dostawcy AI.
Klucze trafiają wyłącznie do sekretów Supabase / EAS – nigdy do repozytorium ani do aplikacji.

## 1. Lokalnie (bez kont)

```bash
npm ci
npx supabase start            # wymaga działającego Docker Desktop; tworzy bazę z migracji i seed.sql
npx supabase functions serve  # funkcje na http://127.0.0.1:54321/functions/v1/<nazwa>
```

Jednorazowe wywołanie synchronizacji (klucz `SECRET_KEY` z `npx supabase status`):

```bash
curl -X POST http://127.0.0.1:54321/functions/v1/daily-sync -H "apikey: <SECRET_KEY>"
```

Tekst nowych aktów (PDF → tekst) wyciąga `process-queue` – lokalnie wywołuj ją tak samo jak `daily-sync`
(w chmurze robi to `pg_cron` co 2 min).

## 2. Projekt Supabase (chmura)

**Zrobione 2026-12-20:** projekt `radar-przepisow` (ref `bvvlrwmorbqabwcgfmni`, Frankfurt), kroki 1–7. Adres, klucze i hasło
bazy są w `.env.cloud` (poza repozytorium); hasło można zresetować w panelu: Project Settings → Database.
Skrypty z p. 3 na chmurze (Git Bash): `set -a; . ./.env.cloud; set +a; npm run law:texts -- --deferred`.

1. Utwórz projekt na supabase.com – region **eu-central-1 (Frankfurt)** (dane w UE).
2. Połącz i wgraj schemat:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push --remote --include-seed   # bez --remote CLI 3.x działa na lokalnej bazie; --include-seed = tematy
   ```
   Najpierw podgląd: dopisz `--dry-run`.
3. Funkcje nie potrzebują własnych sekretów (adres i klucz projektu Supabase dostają automatycznie).
   Opcjonalnie `EXPO_ACCESS_TOKEN` dla `notify` (zob. komentarz w `supabase/functions/notify/index.ts`).
4. Sekrety dla harmonogramu (SQL Editor, raz):
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<secret key z Project Settings → API Keys>', 'secret_key');
   ```
5. Funkcje:
   ```bash
   npx supabase functions deploy --use-api   # --use-api = bez Dockera
   ```
6. Auth → Providers: włącz **Anonymous sign-ins** (aplikacja nie wymaga rejestracji). Nie używaj `supabase config push`
   z `supabase/config.jsonc` – to ustawienia lokalne, w chmurze wyłączyłyby m.in. potwierdzanie adresów e-mail.
7. Sprawdzenie: w SQL Editor `select * from sync_runs order by id desc;` po pierwszym przebiegu (05:00 UTC)
   albo wywołaj `daily-sync` ręcznie jak w p. 1 (adres projektu zamiast localhost).

## 3. Kodeksy (offline)

Najpierw projekty ustaw i ostatnie akty (daily-sync sięga na start tylko 3 dni wstecz): `npm run sync:backfill`.

Teksty jednolite kodeksów są za duże na limit 2 s CPU Edge Functions – przetwarza je skrypt Node
(opis w `scripts/README.md`). Pierwsze wypełnienie ręcznie:

```bash
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SECRET_KEY=<secret> npm run codes:sync
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run saos:sync -- kp --max-articles=30 --per-article=3
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run codes:amendments          # zmiany po tekście jednolitym
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run official:sync -- --check-links   # oficjalne objaśnienia
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run law:catalog                 # katalog całego prawa (~17,5 tys. aktów, ~40 s)
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run law:texts -- --types=Ustawa --kinds=base   # teksty ustaw (~1200, długo)
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run eu:catalog                  # prawo UE i orzeczenia TSUE (~45 s)
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run law:texts -- --topic=logistyka --types="Rozporządzenie UE,Dyrektywa UE" --kinds=base --limit=400   # teksty transportowe UE
```

Teksty pozostałych aktów (rozporządzenia, umowy) pobiera funkcja `law-text` przy pierwszym otwarciu w aplikacji;
większe PDF-y odkłada, a dokańcza je codzienny `law:texts -- --deferred`. Miejsce w bazie: cała
lokalna baza z tekstami ustaw i prawem UE ma ok. 260 MB – przy planie darmowym (500 MB) pilnuj rozmiaru bazy.

Potem automatycznie: workflow `.github/workflows/offline-jobs.yml` (kodeksy co tydzień, odłożone duże akty
codziennie, katalog prawa polskiego i UE oraz teksty codziennie). Sekrety repozytorium GitHub: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`.

## 4. Aplikacja mobilna (Expo / EAS)

1. `app/.env` (lub zmienne EAS): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   (klucz **publishable** – może być w aplikacji; nigdy klucza secret).
2. Konto Expo, `npx eas login`, `npx eas build:configure`.
3. Powiadomienia push: Android – projekt Firebase i klucz FCM w EAS; iOS – konto Apple Developer, klucz APNs w EAS.
4. Buildy: `npx eas build -p android` / `-p ios`, publikacja: `npx eas submit`.

## 5. Kontrola błędów (Sentry) – opcjonalna, wyłączona bez DSN

Kod jest gotowy: aplikacja zgłasza awarie i błędy serwera (`app/src/monitoring.ts`), a funkcje `daily-sync`, `process-queue`
i `notify` – nieudane zadania (`_shared/report.ts`). Nie wysyłamy identyfikatora użytkownika, adresu IP ani wpisywanych fraz.

1. Konto na sentry.io. Przy zakładaniu organizacji wybierz region danych **European Union** – później nie da się go zmienić.
2. Projekt „React Native” → skopiuj DSN (jest publiczny, może być w aplikacji).
3. Aplikacja: `EXPO_PUBLIC_SENTRY_DSN` w `app/.env` i w zmiennych EAS. Działa w zbudowanej aplikacji, nie w trybie deweloperskim.
4. Serwer: `npx supabase secrets set SENTRY_DSN=<dsn> --remote`.
5. Czytelne ślady błędów w buildach EAS: zmienne `SENTRY_ORG`, `SENTRY_PROJECT` i sekret `SENTRY_AUTH_TOKEN`. Bez nich ustaw
   `SENTRY_DISABLE_AUTO_UPLOAD=true`, inaczej build zatrzyma się na wysyłaniu map źródeł.
6. Security & Privacy w ustawieniach projektu: włącz „Prevent Storing of IP Addresses”. Alert e-mail o nowych błędach jest domyślny.

## 6. Przed publikacją w sklepach

- Polityka prywatności (`docs/polityka-prywatnosci.md`) – uzupełnić dane administratora i opublikować pod stałym adresem.
- Ekran „O aplikacji” z zastrzeżeniami (`docs/teksty-zastrzezen.md`).
- Limity planu Supabase (rozmiar bazy i Storage – PDF-y aktów i kodeksów; wywołania Edge Functions).
- Testy na fizycznym Androidzie i iPhonie (powiadomienia nie działają w symulatorze iOS).
