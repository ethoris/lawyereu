// Wybór źródła danych. Zmienne EXPO_PUBLIC_* są wstawiane do bundla w czasie budowania – dlatego
// czytamy je jawnie (process.env.EXPO_PUBLIC_X), a nie przez dynamiczny klucz.
//
// Klucz anon/publishable Supabase jest publiczny z założenia (dostęp ogranicza RLS). Nigdy nie wstawiaj
// tu klucza service_role ani kluczy Claude API.

export type DataSourceKind = 'supabase' | 'mock';

export interface DataSourceEnv {
  EXPO_PUBLIC_DATA_SOURCE?: string;
  EXPO_PUBLIC_SUPABASE_URL?: string;
  EXPO_PUBLIC_SUPABASE_ANON_KEY?: string;
  /** Nowa nazwa klucza publicznego w Supabase – akceptowana zamiennie z ANON_KEY. */
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
}

export type DataSourceConfig =
  | { kind: 'mock'; reason: 'forced' | 'missing-config' }
  | { kind: 'supabase'; url: string; anonKey: string };

export function resolveDataSource(env: DataSourceEnv): DataSourceConfig {
  const forced = env.EXPO_PUBLIC_DATA_SOURCE?.trim().toLowerCase();
  if (forced === 'mock') return { kind: 'mock', reason: 'forced' };
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = (env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY)?.trim();
  if (!url || !anonKey) return { kind: 'mock', reason: 'missing-config' };
  return { kind: 'supabase', url, anonKey };
}

export function readEnv(): DataSourceEnv {
  return {
    EXPO_PUBLIC_DATA_SOURCE: process.env.EXPO_PUBLIC_DATA_SOURCE,
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}
