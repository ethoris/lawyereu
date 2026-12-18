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

/** Lista stronicowana offsetem. Strona krótsza niż pageSize = koniec danych. */
export function usePagedList<T>(
  fetchPage: (page: { limit: number; offset: number }) => Promise<T[]>,
  deps: readonly unknown[],
  pageSize: number,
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
          setItems(page);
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
      .current({ limit: pageSize, offset: items.length })
      .then((page) => {
        if (gen !== generation.current) return;
        setItems((prev) => [...prev, ...page]);
        setHasMore(page.length >= pageSize);
      })
      .catch((e: unknown) => {
        if (gen === generation.current) setError(toError(e));
      })
      .finally(() => {
        if (gen === generation.current) setLoadingMore(false);
      });
  }, [loading, refreshing, loadingMore, hasMore, error, items.length, pageSize]);

  const refresh = useCallback(() => loadFirst('refresh'), [loadFirst]);

  return { items, error, loading, refreshing, loadingMore, hasMore, loadMore, refresh };
}
