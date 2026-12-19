// „Mój radar” → „Twoje tematy”: obserwowane + nowości z wybranych tematów (logika bez UI).

export const MY_TOPICS_DAYS = 30;
export const MY_TOPICS_LIMIT = 10;
/** Ile nowych aktów UE z wybranych tematów pokazać w „Moim radarze”. */
export const MY_EU_LIMIT = 5;

/** Klucz projektu ustawy (jak w tabelach: term + number). */
export function processKey(term: number, number: string): string {
  return `${term}/${number}`;
}

export function parseProcessKey(key: string): { term: number; number: string } | null {
  const m = /^(\d+)\/(.+)$/.exec(key);
  return m ? { term: Number(m[1]), number: m[2]! } : null;
}

/** Zwraca nową listę z elementem dodanym (na początek) albo usuniętym; bez duplikatów. */
export function withMembership<T>(list: readonly T[], item: T, member: boolean, same: (a: T, b: T) => boolean): T[] {
  const without = list.filter((x) => !same(x, item));
  return member ? [item, ...without] : without;
}

interface ActLike {
  eli: string;
  promulgation_date: string | null;
  topics: readonly string[];
}

interface BillLike {
  term: number;
  number: string;
  change_date: string | null;
  topics: readonly string[];
}

export type FeedItem<A, B> = { kind: 'act'; key: string; date: string; item: A } | { kind: 'bill'; key: string; date: string; item: B };

/**
 * Akty (data ogłoszenia) i projekty (ostatnia zmiana) z wybranych tematów w jednej liście, od najnowszych.
 * Pomija pozycje obserwowane (są w osobnej sekcji) i takie, które nie mają żadnego z tematów.
 */
export function topicFeed<A extends ActLike, B extends BillLike>(
  acts: readonly A[],
  bills: readonly B[],
  opts: { topics: readonly string[]; watchedElis?: readonly string[]; watchedProcesses?: readonly string[]; limit?: number },
): FeedItem<A, B>[] {
  const topics = new Set(opts.topics);
  if (topics.size === 0) return [];
  const watchedElis = new Set(opts.watchedElis ?? []);
  const watchedProcesses = new Set(opts.watchedProcesses ?? []);
  const matches = (t: readonly string[]) => t.some((x) => topics.has(x));

  const items: FeedItem<A, B>[] = [];
  const seen = new Set<string>();
  for (const a of acts) {
    const key = `act:${a.eli}`;
    if (seen.has(key) || watchedElis.has(a.eli) || !matches(a.topics)) continue;
    seen.add(key);
    items.push({ kind: 'act', key, date: a.promulgation_date ?? '', item: a });
  }
  for (const b of bills) {
    const pk = processKey(b.term, b.number);
    const key = `bill:${pk}`;
    if (seen.has(key) || watchedProcesses.has(pk) || !matches(b.topics)) continue;
    seen.add(key);
    // change_date to znacznik czasu; porównujemy po dniu, żeby akt i projekt z tego samego dnia były obok siebie.
    items.push({ kind: 'bill', key, date: (b.change_date ?? '').slice(0, 10), item: b });
  }
  items.sort((x, y) => y.date.localeCompare(x.date) || (x.kind === y.kind ? 0 : x.kind === 'act' ? -1 : 1));
  return items.slice(0, opts.limit ?? MY_TOPICS_LIMIT);
}
