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

1. Utwórz projekt na supabase.com – region **eu-central-1 (Frankfurt)** (dane w UE).
2. Połącz i wgraj schemat:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
   Tematy (`supabase/seed.sql`) wgraj raz przez SQL Editor (db push nie uruchamia seed).
3. Funkcje nie potrzebują własnych sekretów (adres i klucz projektu Supabase dostają automatycznie).
   Opcjonalnie `EXPO_ACCESS_TOKEN` dla `notify` (zob. komentarz w `supabase/functions/notify/index.ts`).
4. Sekrety dla harmonogramu (SQL Editor, raz):
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<secret key z Project Settings → API Keys>', 'secret_key');
   ```
5. Funkcje:
   ```bash
   npx supabase functions deploy
   ```
6. Auth → Providers: włącz **Anonymous sign-ins** (aplikacja nie wymaga rejestracji).
7. Sprawdzenie: w SQL Editor `select * from sync_runs order by id desc;` po pierwszym przebiegu (05:00 UTC)
   albo wywołaj `daily-sync` ręcznie jak w p. 1 (adres projektu zamiast localhost).

## 3. Kodeksy (offline)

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

## 5. Przed publikacją w sklepach

- Polityka prywatności (`docs/polityka-prywatnosci.md`) – uzupełnić dane administratora i opublikować pod stałym adresem.
- Ekran „O aplikacji” z zastrzeżeniami (`docs/teksty-zastrzezen.md`).
- Limity planu Supabase (rozmiar bazy i Storage – PDF-y aktów i kodeksów; wywołania Edge Functions).
- Testy na fizycznym Androidzie i iPhonie (powiadomienia nie działają w symulatorze iOS).
