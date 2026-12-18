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
| Liczba zamówionych objaśnień AI na dobę | limit kosztów usługi | art. 6 ust. 1 lit. f RODO (prawnie uzasadniony interes) |

Nie zbieramy lokalizacji, kontaktów, zdjęć ani danych o innych aplikacjach. Nie używamy reklam ani narzędzi śledzących.

## 3. Komu przekazujemy dane

- **Supabase** (hosting bazy danych, serwery w UE – Frankfurt) – przechowywanie danych z tabeli wyżej.
- **Expo, Google (FCM), Apple (APNs)** – dostarczanie powiadomień push (tylko token urządzenia i treść powiadomienia).
- **Anthropic (Claude API)** – generowanie streszczeń i objaśnień. Do Anthropic trafiają **wyłącznie publiczne teksty
  aktów prawnych**, nigdy dane użytkownika.

## 4. Jak długo przechowujemy dane

Do czasu usunięcia aplikacji lub danych przez Ciebie. Tokeny push nieaktywne (odrzucone przez Expo/Google/Apple)
usuwamy automatycznie.

## 5. Twoje prawa

Masz prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia oraz sprzeciwu,
a także prawo wycofania zgody na powiadomienia (w ustawieniach telefonu). Przysługuje Ci skarga do Prezesa UODO
(ul. Stawki 2, 00-193 Warszawa).

Usunięcie danych: [opcja „Usuń moje dane” w aplikacji / e-mail na adres administratora].

## 6. Źródła treści

Teksty aktów i dane o projektach ustaw pochodzą z publicznych API Sejmu RP (api.sejm.gov.pl), orzeczenia z SAOS
(saos.org.pl). Streszczenia i objaśnienia generowane przez AI są oznaczone i nie stanowią porady prawnej.
