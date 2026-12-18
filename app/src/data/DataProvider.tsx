import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { readEnv, resolveDataSource, type DataSourceConfig } from './config';
import { MockRepository, emptyUserState, sampleNotificationLog } from './mock/mockRepository';
import type { Repository } from './repository';
import {
  currentUserId,
  ensureAnonymousSession,
  getSupabaseClient,
  resetAnonymousSession,
  type AuthState,
} from './supabase/client';
import { SupabaseRepository } from './supabase/supabaseRepository';

interface DataContextValue {
  repository: Repository;
  config: DataSourceConfig;
  /** Stan sesji Supabase; w trybie mock zawsze 'signed-in' (nie ma czego logować). */
  auth: AuthState;
  /** Identyfikator użytkownika (anonimowego); zmienia się po „Usuń moje dane”. W trybie mock – stały napis. */
  userId: string | null;
  /** Nowa sesja anonimowa po usunięciu danych (stara nie ma już konta). */
  resetSession: () => Promise<void>;
}

const DataContext = createContext<DataContextValue | null>(null);

const MOCK_USER = 'mock-user';

export function DataProvider({ children, config: override }: { children: ReactNode; config?: DataSourceConfig }) {
  const config = useMemo(() => override ?? resolveDataSource(readEnv()), [override]);

  const { repository, db } = useMemo(() => {
    if (config.kind === 'supabase') {
      const supabase = getSupabaseClient(config.url, config.anonKey);
      return { repository: new SupabaseRepository(supabase) as Repository, db: supabase };
    }
    // Tryb bez serwera: dane użytkownika w pamięci + przykładowa historia powiadomień.
    const user = { ...emptyUserState(), notificationLog: sampleNotificationLog() };
    return { repository: new MockRepository(undefined, 0, user) as Repository, db: null };
  }, [config]);

  const [auth, setAuth] = useState<AuthState>(db ? 'pending' : 'signed-in');
  const [userId, setUserId] = useState<string | null>(null);
  // W trybie mock „nowa sesja” = nowy identyfikator, żeby ekrany przeładowały dane użytkownika.
  const [mockGeneration, setMockGeneration] = useState(0);

  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    void ensureAnonymousSession(db).then(async (state) => {
      const id = state === 'signed-in' ? await currentUserId(db) : null;
      if (cancelled) return;
      setAuth(state);
      setUserId(id);
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const resetSession = useCallback(async () => {
    if (!db) {
      setMockGeneration((g) => g + 1);
      return;
    }
    setAuth('pending');
    setUserId(null);
    const state = await resetAnonymousSession(db);
    setAuth(state);
    setUserId(state === 'signed-in' ? await currentUserId(db) : null);
  }, [db]);

  const effectiveUserId = db ? userId : `${MOCK_USER}-${mockGeneration}`;

  const value = useMemo(
    () => ({ repository, config, auth, userId: effectiveUserId, resetSession }),
    [repository, config, auth, effectiveUserId, resetSession],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

function useDataContext(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useRepository() poza <DataProvider>');
  return ctx;
}

export function useRepository(): Repository {
  return useDataContext().repository;
}

export function useDataSource(): { config: DataSourceConfig; auth: AuthState } {
  const { config, auth } = useDataContext();
  return { config, auth };
}

/** Sesja użytkownika: identyfikator (null = brak/oczekiwanie) i reset po usunięciu danych. */
export function useSession(): { auth: AuthState; userId: string | null; resetSession: () => Promise<void> } {
  const { auth, userId, resetSession } = useDataContext();
  return { auth, userId, resetSession };
}
