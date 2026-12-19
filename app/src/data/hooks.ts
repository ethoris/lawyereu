// Proste hooki pobierania danych (bez dodatkowych bibliotek): jednorazowe zapytanie i lista stronicowana.

import { useCallback, useEffect, useRef, useState } from 'react';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  refreshing: boolean;
  /** Ponowne pobranie (np. pull-to-refresh lub „Spróbuj ponownie”). */
  refresh: () => void;
}

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

/** `deps` – jak w useEffect: zmiana któregokolwiek = nowe pobranie. */
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  const isRefresh = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (isRefresh.current) setRefreshing(true);
    else setLoading(true);
    setError(null);
    fn()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(toError(e));
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setRefreshing(false);
        isRefresh.current = false;
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const refresh = useCallback(() => {
    isRefresh.current = true;
    setTick((t) => t + 1);
  }, []);

  return { data, error, loading, refreshing, refresh };
}

export interface PagedState<T> {
  items: T[];
  error: Error | null;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
}

/**
 * Lista stronicowana offsetem. Strona krótsza niż pageSize = koniec danych.
 * `keep` – pozycje pomijane na liście (np. pokazane już wyżej); offset liczy się od pobranych, nie pokazanych.
 */
export function usePagedList<T>(
  fetchPage: (page: { limit: number; offset: number }) => Promise<T[]>,
  deps: readonly unknown[],
  pageSize: number,
  keep?: (item: T) => boolean,
): PagedState<T> {
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const generation = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const keepRef = useRef(keep);
  keepRef.current = keep;
  /** Ile pozycji pobrano (przed `keep`) – offset następnej strony. */
  const fetched = useRef(0);
  const visible = (page: T[]): T[] => (keepRef.current ? page.filter(keepRef.current) : page);

  const loadFirst = useCallback(
    (mode: 'initial' | 'refresh') => {
      const gen = ++generation.current;
      if (mode === 'refresh') setRefreshing(true);
      else {
        setLoading(true);
        setItems([]);
      }
      setError(null);
      fetchRef
        .current({ limit: pageSize, offset: 0 })
        .then((page) => {
          if (gen !== generation.current) return;
          fetched.current = page.length;
          setItems(visible(page));
          setHasMore(page.length >= pageSize);
        })
        .catch((e: unknown) => {
          if (gen === generation.current) setError(toError(e));
        })
        .finally(() => {
          if (gen !== generation.current) return;
          setLoading(false);
          setRefreshing(false);
        });
    },
    [pageSize],
  );

  useEffect(() => {
    loadFirst('initial');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, loadFirst]);

  const loadMore = useCallback(() => {
    if (loading || refreshing || loadingMore || !hasMore || error) return;
    const gen = generation.current;
    setLoadingMore(true);
    fetchRef
      .current({ limit: pageSize, offset: fetched.current })
      .then((page) => {
        if (gen !== generation.current) return;
        fetched.current += page.length;
        setItems((prev) => [...prev, ...visible(page)]);
        setHasMore(page.length >= pageSize);
      })
      .catch((e: unknown) => {
        if (gen === generation.current) setError(toError(e));
      })
      .finally(() => {
        if (gen === generation.current) setLoadingMore(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, refreshing, loadingMore, hasMore, error, pageSize]);

  const refresh = useCallback(() => loadFirst('refresh'), [loadFirst]);

  return { items, error, loading, refreshing, loadingMore, hasMore, loadMore, refresh };
}

/** Wartość opóźniona o `ms` (np. pole wyszukiwania – zapytanie dopiero po przerwie w pisaniu). */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}
