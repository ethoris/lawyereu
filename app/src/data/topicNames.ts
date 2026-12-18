// Nazwy tematów (tabela topics) do wyświetlania na kartach – jedno zapytanie na repozytorium, wspólne dla
// wszystkich kart (lista tematów zmienia się rzadko; po błędzie kolejne użycie spróbuje ponownie).

import { useEffect, useState } from 'react';

import { useRepository } from './DataProvider';
import type { Repository } from './repository';
import type { Topic } from './types';

const cache = new WeakMap<Repository, Promise<Topic[]>>();

function topicsOf(repo: Repository): Promise<Topic[]> {
  let p = cache.get(repo);
  if (!p) {
    p = repo.listTopics().catch((e: unknown) => {
      cache.delete(repo);
      throw e;
    });
    cache.set(repo, p);
  }
  return p;
}

/** slug → nazwa; pusta mapa, dopóki tematy się nie wczytają (karta pokazuje wtedy same słowa kluczowe). */
export function useTopicNames(): ReadonlyMap<string, string> {
  const repo = useRepository();
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let cancelled = false;
    topicsOf(repo)
      .then((topics) => {
        if (!cancelled) setNames(new Map(topics.map((t) => [t.slug, t.name])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [repo]);
  return names;
}
