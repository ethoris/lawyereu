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
npm test                  # vitest: src/lib (daty, licznik, etapy, ELI) i src/data (mock, config)
npm run typecheck
npm run export:android    # dowód, że bundel się buduje (wynik w dist/, ignorowany przez git)
```

## Dane przykładowe

`npm run fixtures` (Node ≥ 23.6) przelicza `src/data/mock/fixtures/*.json` z `data/samples/` mapperami backendu
(`supabase/functions/_shared/eli/map.ts`, `sejm/map.ts`), więc wiersze mają kształt tabel z bazy.
Streszczenia AI w danych przykładowych ma tylko DU/2026/1656 i DU/2026/1657 (napisane ręcznie na podstawie PDF).

## Struktura

- `app/` – trasy: `(tabs)/` (Mój radar, W drodze, Weszło, Kodeksy i Tematy – placeholdery), `act/[...eli]`, `process/[term]/[number]`
- `src/lib/` – logika bez UI (strefa Europe/Warsaw bez Intl, licznik „za 14 dni”, pasek etapów, ELI)
- `src/data/` – interfejs `Repository`, implementacje Supabase i mock, hooki pobierania
- `src/ui/` – komponenty (karty, pasek etapów, streszczenie AI z etykietą, źródła z datą pobrania)
