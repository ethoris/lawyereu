// Klient Supabase dla aplikacji mobilnej: sesja w AsyncStorage, odświeżanie tokenu tylko na pierwszym planie,
// anonimowe logowanie przy starcie (potrzebne później do user_topics / user_watched_acts / push_tokens).

import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { isAccountGone } from './authErrors';

let client: SupabaseClient | null = null;

export function getSupabaseClient(url: string, anonKey: string): SupabaseClient {
  if (client) return client;
  client = createClient(url, anonKey, {
    auth: {
      // Na webie supabase-js sam używa localStorage.
      ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  if (Platform.OS !== 'web') {
    const db = client;
    AppState.addEventListener('change', (state) => {
      if (state === 'active') void db.auth.startAutoRefresh();
      else void db.auth.stopAutoRefresh();
    });
  }
  return client;
}

export type AuthState = 'pending' | 'signed-in' | 'anonymous-unavailable';

/**
 * Zapewnia sesję: istniejąca z AsyncStorage albo nowy użytkownik anonimowy.
 * Porażka nie blokuje aplikacji – dane publiczne czyta też rola anon (RLS „public read”).
 */
export async function ensureAnonymousSession(db: SupabaseClient): Promise<AuthState> {
  try {
    const { data } = await db.auth.getSession();
    if (data.session) {
      // Konto mogło zostać usunięte („Usuń moje dane” przerwane zamknięciem aplikacji, sprzątanie kont
      // anonimowych) – wtedy JWT z pamięci wskazuje nieistniejącego użytkownika. Bez sieci zostajemy przy sesji.
      const { error: userError } = await db.auth.getUser();
      if (!userError || !isAccountGone(userError)) return 'signed-in';
      console.warn('[auth] Sesja wskazuje nieistniejące konto – zakładam nowe anonimowe.');
      await db.auth.signOut({ scope: 'local' });
    }
    const { error } = await db.auth.signInAnonymously();
    if (error) {
      console.warn('[auth] Logowanie anonimowe nie powiodło się:', error.message);
      return 'anonymous-unavailable';
    }
    return 'signed-in';
  } catch (e) {
    console.warn('[auth] Błąd sesji:', e instanceof Error ? e.message : e);
    return 'anonymous-unavailable';
  }
}

/** Identyfikator bieżącego użytkownika (anonimowego) albo null. */
export async function currentUserId(db: SupabaseClient): Promise<string | null> {
  try {
    const { data } = await db.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Po „Usuń moje dane”: konto już nie istnieje, więc wylogowujemy tylko lokalnie (bez wywołania serwera)
 * i zakładamy nowe konto anonimowe.
 */
export async function resetAnonymousSession(db: SupabaseClient): Promise<AuthState> {
  try {
    await db.auth.signOut({ scope: 'local' });
  } catch (e) {
    console.warn('[auth] Wylogowanie lokalne:', e instanceof Error ? e.message : e);
  }
  return ensureAnonymousSession(db);
}
