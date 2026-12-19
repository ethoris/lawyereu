# 003 – Prawo UE i orzeczenia TSUE

Data: 2026-12-19. Status: przyjęte (właściciel pracuje w logistyce; priorytet: transport).

## Kontekst

Czas jazdy, tachografy, licencje, kabotaż, delegowanie kierowców, cło i ADR regulują głównie rozporządzenia
i dyrektywy UE, których nie ma w Dzienniku Ustaw. Dotąd aplikacja pokazywała tylko prawo polskie.

## Decyzja

1. **Źródło: CELLAR** (Urząd Publikacji UE): lista aktów i orzeczeń przez SPARQL, teksty po polsku po numerze CELEX.
   Samego EUR-Lex nie odpytujemy (blokuje automaty) – aplikacja tylko do niego linkuje.
   Wykorzystanie: decyzja Komisji 2011/833/UE (podanie źródła, bez zmiany treści); autentyczny jest Dziennik Urzędowy UE.
2. **Wspólny katalog.** Akty UE są w `law_acts` obok polskich: `publisher = 'EU'`, `eli = 'EU/<CELEX>'`
   (np. `EU/32006R0561`). Dzięki temu działa na nich to samo wyszukiwanie, tematy, obserwowanie i ekran aktu.
3. **Zakres:** obowiązujące rozporządzenia i dyrektywy (także wykonawcze i delegowane) z polskim tytułem – ok. 16,7 tys.
   Bez decyzji: są adresowane do konkretnych podmiotów i zalałyby wyniki.
4. **Aktualny tekst** = najnowsza wersja skonsolidowana, która już obowiązuje (`tj_eli = 'EU/02006R0561-20241231'`);
   gdy jej nie ma – tekst z Dziennika Urzędowego. Brzmienie zostaje urzędowe („Artykuł 6”, „1. …”, „a) …”).
5. **Orzecznictwo, dwie części:** TSUE i Sąd UE z tabeli `eu_cases` (powiązanie z aktem, hasła i nagłówek z CELLAR;
   bez streszczeń i komentarzy) oraz sądy polskie z SAOS – po numerze aktu w treści, bo SAOS nie wiąże orzeczeń z prawem UE.
6. **Tematy** z urzędowych kodów działów EUR-Lex (`EU_TOPIC_CODES`), bez AI. Potoczne nazwy („RODO”, „pakiet mobilności”,
   „tachografy”) – ręczna lista `_shared/eu/aliases.ts`, działa tylko w wyszukiwaniu.
7. **Powiadomienia:** `eu_published` (nowy akt w temacie), `eu_consolidated` i `eu_case` (zmiana tekstu albo nowe
   orzeczenie do obserwowanego aktu). Pierwsze wczytanie katalogu nie tworzy zdarzeń.

## Konsekwencje

- `npm run eu:catalog` codziennie (ok. 45 s), teksty na żądanie (`law-text`) i z góry dla tematu logistyka.
- Rozmiar: katalog i orzeczenia ok. 45 MB, 281 tekstów transportowych ok. 9 MB.
- Wersja skonsolidowana pojawia się w EUR-Lex z opóźnieniem – świeża zmiana może być tylko w osobnym akcie zmieniającym
  („Pokaż też akty zmieniające”).
- Wyszukiwanie w SAOS po numerze bywa niepełne (inne zapisy numeru) i może trafić na samą wzmiankę.

## Niezrobione

Decyzje UE, umowa AETR i CMR spoza Dziennika Ustaw, orzeczenia TSUE bez polskiej wersji językowej.
