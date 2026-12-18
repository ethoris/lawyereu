// Ustawienia użytkownika wspólne dla ekranów: wybrane tematy i obserwowane akty / projekty.
// Zmiany są natychmiast widoczne w UI (optymistycznie), a przy błędzie zapisu wracają do poprzedniego stanu.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { processKey, withMembership } from '../lib/myRadar';
import { useRepository, useSession } from './DataProvider';
import type { WatchedAct, WatchedItems, WatchedProcess } from './types';

export type PrefsStatus = 'loading' | 'ready' | 'unavailable' | 'error';

interface UserPrefsValue {
  status: PrefsStatus;
  /** Błąd wczytania (status 'error') albo ostatniego zapisu. */
  error: Error | null;
  topics: string[];
  watched: WatchedItems;
  isActWatched: (eli: string) => boolean;
  isProcessWatched: (term: number, number: string) => boolean;
  setTopicFollowed: (slug: string, followed: boolean) => Promise<void>;
  setActWatched: (eli: string, watched: boolean) => Promise<void>;
  setProcessWatched: (term: number, number: string, watched: boolean) => Promise<void>;
  reload: () => void;
  /** Rośnie przy każdej zmianie – ekrany zależne (Mój radar) mogą wtedy przeładować dane. */
  revision: number;
}

const EMPTY: WatchedItems = { acts: [], processes: [] };

const UserPrefsContext = createContext<UserPrefsValue | null>(null);

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export function UserPrefsProvider({ children }: { children: ReactNode }) {
  const repo = useRepository();
  const { auth, userId } = useSession();
  const [status, setStatus] = useState<PrefsStatus>('loading');
  const [error, setError] = useState<Error | null>(null);
  const [topics, setTopics] = useState<string[]>([]);
  const [watched, setWatched] = useState<WatchedItems>(EMPTY);
  const [revision, setRevision] = useState(0);
  const [tick, setTick] = useState(0);
  // Aktualny stan do wycofania zmian (bez zależności callbacków od stanu).
  const topicsRef = useRef(topics);
  topicsRef.current = topics;
  const watchedRef = useRef(watched);
  watchedRef.current = watched;

  useEffect(() => {
    if (auth === 'anonymous-unavailable') {
      setStatus('unavailable');
      return;
    }
    if (auth !== 'signed-in' || !userId) {
      setStatus('loading');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    setError(null);
    Promise.all([repo.listMyTopics(), repo.listWatched()])
      .then(([t, w]) => {
        if (cancelled) return;
        setTopics(t);
        setWatched(w);
        setStatus('ready');
        setRevision((r) => r + 1);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(toError(e));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [repo, auth, userId, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const refreshWatched = useCallback(async () => {
    try {
      setWatched(await repo.listWatched());
    } catch {
      // zostaje stan optymistyczny; pełne dane przy następnym wczytaniu
    }
  }, [repo]);

  const setTopicFollowed = useCallback(
    async (slug: string, followed: boolean) => {
      const before = topicsRef.current;
      setTopics(followed ? [...before.filter((t) => t !== slug), slug] : before.filter((t) => t !== slug));
      setError(null);
      try {
        await repo.setTopicFollowed(slug, followed);
        setRevision((r) => r + 1);
      } catch (e) {
        setTopics(before);
        setError(toError(e));
        throw e;
      }
    },
    [repo],
  );

  const setActWatched = useCallback(
    async (eli: string, on: boolean) => {
      const before = watchedRef.current;
      const item: WatchedAct = { eli, created_at: new Date().toISOString(), act: null };
      setWatched({ ...before, acts: withMembership(before.acts, item, on, (a, b) => a.eli === b.eli) });
      setError(null);
      try {
        await repo.setActWatched(eli, on);
        setRevision((r) => r + 1);
        if (on) await refreshWatched();
      } catch (e) {
        setWatched(before);
        setError(toError(e));
        throw e;
      }
    },
    [repo, refreshWatched],
  );

  const setProcessWatched = useCallback(
    async (term: number, number: string, on: boolean) => {
      const before = watchedRef.current;
      const item: WatchedProcess = { term, number, created_at: new Date().toISOString(), process: null };
      const same = (a: WatchedProcess, b: WatchedProcess) => a.term === b.term && a.number === b.number;
      setWatched({ ...before, processes: withMembership(before.processes, item, on, same) });
      setError(null);
      try {
        await repo.setProcessWatched(term, number, on);
        setRevision((r) => r + 1);
        if (on) await refreshWatched();
      } catch (e) {
        setWatched(before);
        setError(toError(e));
        throw e;
      }
    },
    [repo, refreshWatched],
  );

  const value = useMemo<UserPrefsValue>(() => {
    const elis = new Set(watched.acts.map((w) => w.eli));
    const processes = new Set(watched.processes.map((w) => processKey(w.term, w.number)));
    return {
      status,
      error,
      topics,
      watched,
      isActWatched: (eli) => elis.has(eli),
      isProcessWatched: (term, number) => processes.has(processKey(term, number)),
      setTopicFollowed,
      setActWatched,
      setProcessWatched,
      reload,
      revision,
    };
  }, [status, error, topics, watched, setTopicFollowed, setActWatched, setProcessWatched, reload, revision]);

  return <UserPrefsContext.Provider value={value}>{children}</UserPrefsContext.Provider>;
}

export function useUserPrefs(): UserPrefsValue {
  const ctx = useContext(UserPrefsContext);
  if (!ctx) throw new Error('useUserPrefs() poza <UserPrefsProvider>');
  return ctx;
}
