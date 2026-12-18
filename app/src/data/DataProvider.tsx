import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { readEnv, resolveDataSource, type DataSourceConfig } from './config';
import { MockRepository } from './mock/mockRepository';
import type { Repository } from './repository';
import { ensureAnonymousSession, getSupabaseClient, type AuthState } from './supabase/client';
import { SupabaseRepository } from './supabase/supabaseRepository';

interface DataContextValue {
  repository: Repository;
  config: DataSourceConfig;
  /** Stan sesji Supabase; w trybie mock zawsze 'signed-in' (nie ma czego logować). */
  auth: AuthState;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({ children, config: override }: { children: ReactNode; config?: DataSourceConfig }) {
  const config = useMemo(() => override ?? resolveDataSource(readEnv()), [override]);

  const { repository, db } = useMemo(() => {
    if (config.kind === 'supabase') {
      const supabase = getSupabaseClient(config.url, config.anonKey);
      return { repository: new SupabaseRepository(supabase) as Repository, db: supabase };
    }
    return { repository: new MockRepository() as Repository, db: null };
  }, [config]);

  const [auth, setAuth] = useState<AuthState>(db ? 'pending' : 'signed-in');

  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    void ensureAnonymousSession(db).then((state) => {
      if (!cancelled) setAuth(state);
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const value = useMemo(() => ({ repository, config, auth }), [repository, config, auth]);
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
