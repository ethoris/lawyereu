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

## Sprawdzanie

```bash
npm test                  # vitest: src/lib (daty, licznik, etapy, ELI, radar, powiadomienia) i src/data (mock, config)
npm run typecheck
npm run export:android    # dowód, że bundel się buduje (wynik w dist/, ignorowany przez git)
# po zmianie app.json dodaj --clear (Metro trzyma w cache manifest dla expo-constants na webie)
```

## Dane przykładowe

`npm run fixtures` (Node ≥ 23.6) przelicza `src/data/mock/fixtures/*.json` z `data/samples/` mapperami backendu
(`supabase/functions/_shared/eli/map.ts`, `sejm/map.ts`), więc wiersze mają kształt tabel z bazy.
Streszczenia AI w danych przykładowych ma tylko DU/2026/1656 i DU/2026/1657 (napisane ręcznie na podstawie PDF).

## Struktura

- `app/` – trasy: `(tabs)/` (Mój radar, W drodze, Weszło, Kodeksy – placeholder, Tematy), `act/[...eli]`,
  `process/[term]/[number]`, `powiadomienia` (historia), `o-aplikacji`
- `src/lib/` – logika bez UI (strefa Europe/Warsaw bez Intl, licznik „za 14 dni”, pasek etapów, ELI,
  „Twoje tematy”, klucze zdarzeń powiadomień, bezpieczne ścieżki z pusha, konfiguracja „O aplikacji”)
- `src/data/` – interfejs `Repository` (dane publiczne + dane użytkownika), implementacje Supabase i mock,
  hooki pobierania, `UserPrefs` (tematy i obserwowane – wspólny stan ekranów)
- `src/push/` – `expo-notifications`: zgoda, token, rejestracja (`PushProvider`), kliknięcie powiadomienia
  (`useNotificationObserver`); pliki `.web.ts` – zaślepki dla przeglądarki
- `src/ui/` – komponenty (karty, pasek etapów, streszczenie AI z etykietą, źródła z datą pobrania, przyciski,
  przełączniki, „Obserwuj”)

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

Teksty z `docs/teksty-zastrzezen.md` (dosłownie). Adres polityki prywatności i e-mail kontaktowy: `app.json`
→ `expo.extra.privacyPolicyUrl` / `contactEmail` (teraz adresy zastępcze `example.com`, oznaczone na ekranie jako
tymczasowe) albo zmienne `EXPO_PUBLIC_PRIVACY_POLICY_URL` / `EXPO_PUBLIC_CONTACT_EMAIL`. Wersja z `expo.version`.
