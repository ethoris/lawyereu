// Zgłaszanie błędów do Sentry – część bez React Native (testowalna). Zasady prywatności (docs/polityka-prywatnosci.md):
// bez identyfikatora użytkownika i urządzenia, bez adresu IP, bez wpisywanych fraz (parametry adresów URL),
// bez zapisu kliknięć i dziennika konsoli. Brak internetu u użytkownika to nie błąd aplikacji – nie zgłaszamy.

import { OFFLINE_MESSAGE, userErrorMessage } from './errors';

/** Stała „tożsamość” wszystkich zgłoszeń – zastępuje losowy identyfikator instalacji i adres IP. */
export const ANONYMOUS_USER = { id: 'anonymous', ip_address: '0.0.0.0' } as const;

const EXPECTED_CODES = new Set(['no-session']);

/** DSN z EXPO_PUBLIC_SENTRY_DSN (publiczny z założenia); pusty albo niepoprawny → null = zgłaszanie wyłączone. */
export function resolveDsn(raw: string | undefined): string | null {
  const dsn = raw?.trim();
  return dsn && /^https:\/\/[^@/\s]+@[^/\s]+\/\d+$/.test(dsn) ? dsn : null;
}

export function shouldReport(message: string, code?: string): boolean {
  if (code && EXPECTED_CODES.has(code)) return false;
  // DataError ma już komunikat dla użytkownika, inne błędy – oryginalny tekst z systemu.
  return message.trim() !== '' && message !== OFFLINE_MESSAGE && userErrorMessage(message) === message;
}

const stripQuery = (url: string): string => url.replace(/[?#].*$/s, '');

interface BreadcrumbLike {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

/** null = pomiń wpis. Z adresów zostaje sama ścieżka. */
export function scrubBreadcrumb<T extends BreadcrumbLike>(crumb: T): T | null {
  if (crumb.category === 'console' || crumb.category?.startsWith('ui.') || crumb.category === 'touch') return null;
  if (!crumb.data) return crumb;
  const data = Object.fromEntries(
    Object.entries(crumb.data).map(([k, v]) => [k, typeof v === 'string' ? stripQuery(v) : v]),
  );
  return { ...crumb, data };
}

interface EventLike {
  user?: unknown;
  request?: { url?: string };
}

export function scrubEvent<T extends EventLike>(event: T): T {
  const out = { ...event, user: { ...ANONYMOUS_USER } };
  if (event.request) out.request = event.request.url ? { url: stripQuery(event.request.url) } : {};
  return out;
}

type Reporter = (error: Error) => void;
let reporter: Reporter | null = null;

export function setErrorReporter(fn: Reporter | null): void {
  reporter = fn;
}

/** Błąd obsłużony w aplikacji (użytkownik zobaczył komunikat), o którym mimo to chcemy wiedzieć. */
export function reportError(error: Error, code?: string): void {
  if (reporter && shouldReport(error.message, code)) reporter(error);
}
