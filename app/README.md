# Radar Przepisów – aplikacja (Expo)

Expo SDK 58 · React Native 0.88 · Expo Router · TypeScript.

## Uruchomienie

```bash
cd app
npm install
cp .env.example .env      # opcjonalnie; bez URL/klucza aplikacja działa na danych przykładowych
npm start                 # Expo Go / emulator; `npm run web` – przeglądarka
```

Źródło danych (`src/data/config.ts`):
- `EXPO_PUBLIC_DATA_SOURCE=mock` albo brak `EXPO_PUBLIC_SUPABASE_URL`/klucza → dane przykładowe z `src/data/mock/fixtures/`,
- w przeciwnym razie Supabase (`EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_ANON_KEY` lub `..._PUBLISHABLE_KEY`),
  z anonimowym logowaniem przy starcie (sesja w AsyncStorage).

### Emulator Androida (Windows)

Java: `%LOCALAPPDATA%\Android\jdk`, SDK: `%LOCALAPPDATA%\Android\Sdk`, wirtualny telefon: `radar_test` (Android 16).

```bash
# Git Bash; z -gpu host telefon zawieszał się przy starcie
"$LOCALAPPDATA/Android/Sdk/emulator/emulator.exe" -avd radar_test -no-snapshot -gpu swiftshader_indirect -memory 2560
"$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe" reverse tcp:8081 tcp:8081
# w app/: baza lokalna z emulatora ma adres 10.0.2.2
EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:54321 EXPO_PUBLIC_SUPABASE_ANON_KEY=… npx expo start --localhost --go
```

- Potem w Expo Go otwórz `exp://127.0.0.1:8081`.
- Z `--no-dev` Expo Go pokazuje najpierw poprzednią paczkę – po zmianach wyczyść jego dane
  (`adb shell pm clear host.exp.exponent`).
- `expo start` zmienia `app/tsconfig.json` – nie commituj tej zmiany.

## Sprawdzanie

```bash
npm test                  # vitest: src/lib (daty, licznik, etapy, ELI, radar, powiadomienia, kodeksy) i src/data (mock, config)
npm run typecheck
npm run export:android    # dowód, że bundel się buduje (wynik w dist/, ignorowany przez git)
# po zmianie app.json dodaj --clear (Metro trzyma w cache manifest dla expo-constants na webie)
```

## Dane przykładowe

`npm run fixtures` (Node ≥ 23.6) przelicza `src/data/mock/fixtures/*.json` z `data/samples/` mapperami backendu
(`supabase/functions/_shared/eli/map.ts`, `sejm/map.ts`), więc wiersze mają kształt tabel z bazy.
Tekst aktu (`act_texts.json`, kształt RPC `act_text`) mają DU/2026/1656 i DU/2026/1657 – odczytany z PDF w
`data/samples/eli/` tym samym ekstraktorem (`unpdf` z katalogu głównego repo) i czyszczeniem (`_shared/text/clean.ts`)
co w backendzie. Procesy mają `description` z API Sejmu (mapper `sejm/map.ts`).

## Struktura

- `app/` – trasy: `(tabs)/` (Mój radar, W drodze, Weszło, Prawo, Tematy), `act/[...eli]`, `prawo/[...eli]` (akt z katalogu:
  Tekst | Orzecznictwo | Informacje),
  `process/[term]/[number]`, `kodeks/[slug]` (spis treści), `kodeks/[slug]/[...path]` (artykuł),
  `powiadomienia` (historia), `o-aplikacji`
- `src/lib/` – logika bez UI (strefa Europe/Warsaw bez Intl, licznik „za 14 dni”, pasek etapów, ELI,
  „Twoje tematy”, klucze zdarzeń powiadomień, bezpieczne ścieżki z pusha, konfiguracja „O aplikacji”)
- `src/data/` – interfejs `Repository` (dane publiczne + dane użytkownika), implementacje Supabase i mock,
  hooki pobierania, `UserPrefs` (tematy i obserwowane – wspólny stan ekranów)
- `src/push/` – `expo-notifications`: zgoda, token, rejestracja (`PushProvider`), kliknięcie powiadomienia
  (`useNotificationObserver`); pliki `.web.ts` – zaślepki dla przeglądarki
- `src/ui/` – komponenty (karty, pasek etapów, tekst aktu, znaczniki tematów i słów kluczowych, źródła z datą
  pobrania, przyciski, przełączniki, „Obserwuj”)

## Bez AI

Aplikacja nie korzysta z AI (decyzja z 2026-12-18). Pokazuje wyłącznie materiały źródłowe:
- **W drodze** – urzędowy opis projektu z API Sejmu (`processes.description`, „Opis projektu (Sejm)”): na karcie
  3 linie, w szczegółach całość z linkiem do druków; brak opisu → „Sejm nie podał opisu tego projektu.”
- **Weszło** – karta: typ aktu, daty z licznikiem, tematy i do 3 słów kluczowych ISAP (`src/lib/tags.ts`).
  Szczegóły: sekcja „Tekst aktu” z RPC `act_text(p_eli)` – `src/lib/actText.ts` dzieli `clean_text` na nagłówek
  Dziennika Ustaw, rodzaj i tytuł aktu, rozdziały, artykuły, §/ust./pkt/lit. z wcięciami, przepisy nowelizowane
  w cudzysłowie (kreska z lewej) i podpis; odnośniki „¹⁾” zostają w tekście, przypisy pod tekstem. Długie teksty
  zwinięte („Pokaż cały tekst”, potem po 400 akapitów). `null` → „Tekst aktu jest w przygotowaniu” + ISAP i PDF.

## Kodeksy

- Dane: RPC z migracji `supabase/migrations/20261218140000_codes_app_rpc.sql` – `list_codes()` (lista + tekst
  jednolity + data pobrania pliku), `code_toc(code_eli)` (nagłówki i artykuły z początkiem tekstu, jedna wartość
  jsonb – PostgREST oddaje najwyżej 1000 wierszy, a KPC ma > 2 tys. pozycji), `code_article(code_eli, path)`
  (poddrzewo artykułu, brzmienie przyszłe `@future`, nagłówki, poprzedni/następny), `search_code(code_eli, q)`
  (wszystkie słowa, końcówki odcinane – „urlop wypoczynkowy” znajduje „urlopu wypoczynkowego”). Orzecznictwo
  i objaśnienia oficjalne – zwykłe zapytanie do `explanations` (`kind in ('official','case_law')`).
- Adresy: `/kodeks/kp`, `/kodeks/kp/art=22^1` (w URL kodowane), część artykułu `/kodeks/kp/art=22/par=1` – otwiera
  artykuł z wyróżnionym §.
- Spis treści: rozwijane nagłówki, `@shopify/flash-list`; wyszukiwarka rozpoznaje numer („22¹”, „art. 22 § 1”,
  „art. 3 ust. 1 pkt 2”, „22(1)”) bez serwera, inne zapytania (≥ 3 znaki) idą do `search_code`.
- Tekst artykułu: bloki §/ust./pkt (`src/lib/codeText.ts`), bez odnośników przypisów redakcyjnych tekstu jednolitego.
- „Obserwuj” na ekranie kodeksu zapisuje akt bazowy (np. `DU/1974/141`) w `user_watched_acts`; w Moim radarze
  i w Tematach taki wpis prowadzi do ekranu kodeksu.
- Dane przykładowe: `src/data/mock/fixtures/codes.json` (8 kodeksów), `code_kp.json` (fragment Kodeksu pracy:
  art. 1–18⁵, 22–24, 30–31, 94–101; tekst nadrzędnej jednostki bez powtórzeń – składany w `mockCodes.ts`),
  `code_explanations.json` (orzeczenia SAOS do art. 22, 30, 94). Regeneracja z lokalnej bazy z prawdziwymi tekstami:
  `SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_KEY=<publishable> npm run fixtures:codes`.

## Tematy, obserwowane, „Usuń moje dane”

- Sesja: anonimowe konto Supabase przy pierwszym starcie. Tabele `user_topics`, `user_watched_acts`,
  `user_watched_processes` (RLS „own rows”; `user_id` podajemy jawnie – kolumna nie ma domyślnej wartości).
- Jeśli JWT z pamięci wskazuje konto, którego już nie ma (403 `user_not_found`), aplikacja zakłada nowe konto anonimowe.
- „Usuń moje dane” (ekran O aplikacji): RPC `delete_my_data()` (migracja `20261218120000_delete_my_data.sql`)
  → wylogowanie lokalne → nowa sesja anonimowa. Przełącznik powiadomień wraca do „wyłączone”.
- Tryb mock: wszystko w pamięci (znika po zamknięciu aplikacji); historia powiadomień ma 3 przykładowe wpisy.

## Powiadomienia push

- Prośba o zgodę dopiero po włączeniu przełącznika w zakładce Tematy (nie przy starcie).
  Przy starcie i po każdej nowej sesji aplikacja – jeśli przełącznik jest włączony i zgoda jest – pobiera token
  i woła `register_push_token`. Wyłączenie = `delete` z `push_tokens` (token tego urządzenia).
- Kanał Androida: `default` (backend nie podaje `channelId`), ważność „domyślna” – bez dźwięku na pierwszym planie.
- Kliknięcie powiadomienia (także zimny start): `data.url` → `router.push`, tylko znane ścieżki
  (`/`, `/act/DU/…`, `/process/…`, ekrany statyczne) – `src/lib/push.ts`.
- **projectId EAS jest wymagany** do `getExpoPushTokenAsync`. W repo go nie ma (`app.json` bez `extra.eas.projectId`):
  uruchom `eas init` (dopisze go do `app.json`) albo ustaw `EXPO_PUBLIC_EAS_PROJECT_ID`. Bez niego przełącznik
  pokazuje komunikat zamiast błędu.
- **Expo Go nie obsługuje pushy** (Android od SDK 53) – do testów potrzebny development build
  (`npx expo run:android` / `eas build --profile development`) na telefonie lub emulatorze z Usługami Google Play.
  Na webie przełącznik jest nieaktywny.
- Ikona powiadomienia na Androidzie: domyślna (ikona aplikacji). Przed publikacją warto dodać monochromatyczną
  ikonę 96×96 w opcji `icon` pluginu `expo-notifications` w `app.json`.

## O aplikacji

Teksty z `docs/teksty-zastrzezen.md` (dosłownie; stałe w `src/lib/aboutTexts.ts`, zgodność pilnuje test). Adres polityki prywatności i e-mail kontaktowy: `app.json`
→ `expo.extra.privacyPolicyUrl` / `contactEmail` (teraz adresy zastępcze `example.com`, oznaczone na ekranie jako
tymczasowe) albo zmienne `EXPO_PUBLIC_PRIVACY_POLICY_URL` / `EXPO_PUBLIC_CONTACT_EMAIL`. Wersja z `expo.version`.
