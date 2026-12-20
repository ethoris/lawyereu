# Polityka prywatności aplikacji Radar Przepisów

> Szkic. Przed publikacją uzupełnij pola w nawiasach kwadratowych i skonsultuj tekst z prawnikiem.

Obowiązuje od: [data publikacji]

## 1. Administrator danych

Administratorem danych jest [imię i nazwisko / nazwa firmy], [adres], e-mail: [adres kontaktowy].

## 2. Jakie dane przetwarzamy

Aplikacja **nie wymaga rejestracji** i nie prosi o imię, nazwisko, e-mail ani numer telefonu.
Przetwarzamy wyłącznie:

| Dane | Po co | Podstawa prawna |
|---|---|---|
| Anonimowy identyfikator użytkownika (losowy, nadawany przy pierwszym uruchomieniu) | zapamiętanie Twoich ustawień | art. 6 ust. 1 lit. b RODO (świadczenie usługi) |
| Wybrane tematy i obserwowane akty / projekty | dopasowanie treści i powiadomień | art. 6 ust. 1 lit. b RODO |
| Token powiadomień push (Expo, Google, Apple) | wysyłanie powiadomień, na które się zgodzisz | art. 6 ust. 1 lit. a RODO (zgoda w systemie telefonu) |
| Zgłoszenia awarii: opis błędu, model urządzenia, wersja systemu i aplikacji, otwarty ekran (np. numer aktu) – bez identyfikatora użytkownika, bez zapisanego adresu IP i bez wpisywanych fraz | wykrywanie i naprawa błędów | art. 6 ust. 1 lit. f RODO (prawnie uzasadniony interes: działająca aplikacja) |

Nie zbieramy lokalizacji, kontaktów, zdjęć ani danych o innych aplikacjach. Nie używamy reklam ani narzędzi śledzących.

## 3. Komu przekazujemy dane

- **Supabase** (hosting bazy danych, serwery w UE – Frankfurt) – przechowywanie danych z tabeli wyżej.
- **Expo, Google (FCM), Apple (APNs)** – dostarczanie powiadomień push (tylko token urządzenia i treść powiadomienia).
- **Sentry** (Functional Software, Inc.; serwery w UE – Frankfurt) – zgłoszenia awarii z tabeli wyżej. [Zostaw tylko, gdy
  Sentry jest włączone; projekt musi być założony w regionie EU.]

## 4. Jak długo przechowujemy dane

Do czasu usunięcia aplikacji lub danych przez Ciebie. Tokeny push nieaktywne (odrzucone przez Expo/Google/Apple)
usuwamy automatycznie. Zgłoszenia awarii Sentry usuwa po [okres z ustawień planu, np. 30 dni].

## 5. Twoje prawa

Masz prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia oraz sprzeciwu,
a także prawo wycofania zgody na powiadomienia (w ustawieniach telefonu). Przysługuje Ci skarga do Prezesa UODO
(ul. Stawki 2, 00-193 Warszawa).

Usunięcie danych: [opcja „Usuń moje dane” w aplikacji / e-mail na adres administratora].

## 6. Źródła treści

Teksty aktów i dane o projektach ustaw pochodzą z publicznych API Sejmu RP (api.sejm.gov.pl), orzeczenia z SAOS
(saos.org.pl), a prawo Unii Europejskiej i orzeczenia Trybunału Sprawiedliwości UE – z EUR-Lex (© Unia Europejska). Aplikacja nie korzysta ze sztucznej inteligencji i nie udziela porad prawnych.
