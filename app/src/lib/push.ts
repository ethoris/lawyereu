// Logika powiadomień push bez zależności od React Native (testowana w vitest).

import { isEuEli, parseEli } from './eli';

/**
 * Cel kliknięcia powiadomienia. Backend (supabase/functions/_shared/notify/messages.ts) wysyła w data.url ścieżkę
 * Expo Router: '/act/DU/2026/1245', '/prawo/EU/32006R0561', '/process/10/2557' albo '/' (push zbiorczy). Przyjmujemy tylko znane ścieżki –
 * nie otwieramy dowolnych adresów z treści powiadomienia.
 */
export function notificationTargetPath(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const url = (data as { url?: unknown }).url;
  if (typeof url !== 'string') return null;
  return safeAppPath(url);
}

const STATIC_PATHS = new Set(['/', '/w-drodze', '/weszlo', '/prawo', '/tematy', '/powiadomienia', '/o-aplikacji']);
const PROCESS_PATH_RE = /^\/process\/(\d{1,3})\/([0-9A-Za-z-]{1,20})$/;

export function safeAppPath(url: string): string | null {
  const path = url.trim();
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (STATIC_PATHS.has(path)) return path;
  if (path.startsWith('/act/')) {
    const eli = path.slice('/act/'.length);
    return parseEli(eli) ? path : null;
  }
  if (path.startsWith('/prawo/')) {
    const eli = path.slice('/prawo/'.length);
    return parseEli(eli) || isEuEli(eli) ? path : null;
  }
  return PROCESS_PATH_RE.test(path) ? path : null;
}

/**
 * projectId EAS potrzebny do getExpoPushTokenAsync: app.json (extra.eas.projectId, dopisuje go `eas init`),
 * konfiguracja wstrzyknięta przez EAS Build (easConfig.projectId) albo zmienna EXPO_PUBLIC_EAS_PROJECT_ID.
 * projectId nie jest sekretem.
 */
export function resolveProjectId(sources: {
  expoConfigExtra?: { eas?: { projectId?: unknown } } | null;
  easConfig?: { projectId?: unknown } | null;
  env?: string | null;
}): string | null {
  const candidates = [sources.expoConfigExtra?.eas?.projectId, sources.easConfig?.projectId, sources.env];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() !== '') return c.trim();
  }
  return null;
}

/** Stan powiadomień na tym urządzeniu (przełącznik w zakładce Tematy). */
export type PushStatus =
  | 'off'
  | 'on'
  | 'denied'
  | 'unsupported-web'
  | 'no-project-id'
  | 'no-session'
  | 'error';

/** Opis pod przełącznikiem; null = bez dodatkowego komunikatu. */
export function pushStatusMessage(status: PushStatus, detail?: string | null): string | null {
  switch (status) {
    case 'off':
      return null;
    case 'on':
      return 'Powiadomienia są włączone na tym urządzeniu.';
    case 'denied':
      return 'Telefon nie zezwala aplikacji na powiadomienia. Zmień to w ustawieniach systemu, a potem włącz przełącznik ponownie.';
    case 'unsupported-web':
      return 'Powiadomienia działają w aplikacji na Androida i iOS, nie w przeglądarce.';
    case 'no-project-id':
      return 'Ta wersja aplikacji nie ma konfiguracji powiadomień (projectId EAS). Powiadomienia będą dostępne w wydaniu ze sklepu.';
    case 'no-session':
      return 'Nie udało się połączyć z serwerem. Spróbuj ponownie za chwilę.';
    case 'error':
      return `Nie udało się włączyć powiadomień${detail ? `: ${detail}` : '.'}`;
  }
}

/** Platforma dla register_push_token (backend przyjmuje tylko android / ios). */
export function pushPlatform(os: string): 'android' | 'ios' | null {
  return os === 'android' || os === 'ios' ? os : null;
}
