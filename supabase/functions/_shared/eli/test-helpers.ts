// Pomocnicze funkcje TYLKO dla testów (Vitest/Node) – nie importować w kodzie produkcyjnym.
import { readFileSync } from 'node:fs';
import type { EliAct, EliActList, TopicKeywords } from './types.ts';

const ROOT = new URL('../../../../', import.meta.url);

export function readSampleText(relativePath: string): string {
  return readFileSync(new URL(relativePath, ROOT), 'utf8');
}

export function loadEliSample<T = EliAct>(fileName: string): T {
  return JSON.parse(readSampleText(`data/samples/eli/${fileName}`)) as T;
}

export function loadEliList(fileName: string): EliActList {
  return loadEliSample<EliActList>(fileName);
}

/** Tematy z supabase/seed.sql (te same, które trafiają do bazy). */
export function loadSeedTopics(): TopicKeywords[] {
  const sql = readSampleText('supabase/seed.sql');
  const topics: TopicKeywords[] = [];
  const rowRe = /\('([a-z_]+)',\s*'[^']*',\s*'[^']*',\s*array\[([^\]]*)\],\s*array\[([^\]]*)\]/g;
  for (const m of sql.matchAll(rowRe)) {
    const slug = m[1] as string;
    const list = m[2] as string;
    const isap_keywords = [...list.matchAll(/'([^']*)'/g)].map((k) => k[1] as string);
    const title_patterns = [...(m[3] as string).matchAll(/'([^']*)'/g)].map((k) => k[1] as string);
    topics.push({ slug, isap_keywords, title_patterns });
  }
  return topics;
}
