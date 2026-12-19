// Błędy sieci z fetch / supabase-js (po angielsku, różne na Androidzie, iOS i w web) → komunikat dla użytkownika.

export const OFFLINE_MESSAGE = 'Brak połączenia z internetem albo serwer nie odpowiada. Sprawdź połączenie i spróbuj ponownie.';

const NETWORK_RE =
  /failed to fetch|fetch failed|network request (?:failed|timed out)|networkerror|java\.net\.|unable to resolve host|failed to send a request to the edge function|internet connection appears to be offline|load failed/i;

export function userErrorMessage(message: string): string {
  return NETWORK_RE.test(message) ? OFFLINE_MESSAGE : message;
}
