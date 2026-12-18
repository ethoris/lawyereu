// Rozpoznawanie błędów Supabase Auth (bez zależności od React Native – testowane w vitest).

/** Odpowiedź serwera „nie ma takiego użytkownika / sesji” (a nie błąd sieci – ten ma status 0 lub brak). */
export function isAccountGone(error: { status?: number; code?: string }): boolean {
  if (error.code === 'user_not_found' || error.code === 'session_not_found' || error.code === 'bad_jwt') return true;
  return error.status === 401 || error.status === 403 || error.status === 404;
}
