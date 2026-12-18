// npm run saos:sync -- kp [kc …] [--articles=22,22^1,30] [--max-articles=10] [--per-article=5] [--dry-run]
//
// Orzecznictwo z SAOS do artykułów kodeksu → explanations (kind 'case_law': link, sąd, data, sygnatura,
// krótki fragment). Uruchamiane ręcznie, z limitem – nie z aplikacji. Każde orzeczenie = 1 zapytanie do SAOS
// (przerwa 0,5 s między zapytaniami). Bez --articles bierze pierwsze --max-articles nieuchylonych artykułów
// bieżącej wersji kodeksu. Już zapisane orzeczenia (ten sam URL) są pomijane.
// --dry-run: czyta bazę, pyta SAOS, wypisuje wynik, nic nie zapisuje.
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import type { SupabaseClient } from '@supabase/supabase-js';
import { findCode } from '../supabase/functions/_shared/codes/catalog.ts';
import { findCaseLaw } from '../supabase/functions/_shared/saos/case-law.ts';
import { SaosClient } from '../supabase/functions/_shared/saos/client.ts';
import { adminClient, errorMessage, intOption, parseArgs } from './lib.ts';

const DELAY_MS = 500;

interface ArticleRow {
  path: string;
  content_hash: string;
}

async function currentArticles(db: SupabaseClient, codeEli: string): Promise<ArticleRow[]> {
  const v = await db.from('code_versions').select('id').eq('code_eli', codeEli).eq('is_current', true).maybeSingle();
  if (v.error) throw new Error(`code_versions: ${v.error.message}`);
  if (!v.data) throw new Error(`${codeEli}: brak bieżącej wersji – najpierw npm run codes:sync`);
  const out: ArticleRow[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await db
      .from('code_units')
      .select('path, content_hash')
      .eq('code_version_id', v.data.id)
      .eq('unit_type', 'art')
      .eq('is_repealed', false)
      .is('variant', null)
      .order('ordinal')
      .range(from, from + 999);
    if (res.error) throw new Error(`code_units: ${res.error.message}`);
    out.push(...(res.data as ArticleRow[]));
    if (res.data.length < 1000) return out;
  }
}

async function knownUrls(db: SupabaseClient, codeEli: string, path: string): Promise<Set<string>> {
  const res = await db
    .from('explanations')
    .select('source_url')
    .eq('code_eli', codeEli)
    .eq('path', path)
    .eq('kind', 'case_law');
  if (res.error) throw new Error(`explanations: ${res.error.message}`);
  return new Set((res.data as { source_url: string }[]).map((r) => r.source_url));
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.positional.length === 0) throw new Error('Podaj kodeks, np. npm run saos:sync -- kp --articles=22');
  const dryRun = args.flags.has('dry-run');
  const perArticle = intOption(args, 'per-article', 5);
  const maxArticles = intOption(args, 'max-articles', 10);
  const wanted = args.options.get('articles')?.split(',').map((a) => `art=${a.trim()}`);
  const today = new Date().toISOString().slice(0, 10);

  const db = adminClient();
  const saos = new SaosClient();
  const delay = () => new Promise<void>((r) => setTimeout(r, DELAY_MS));
  let failed = 0;

  for (const key of args.positional) {
    const code = findCode(key);
    if (!code) throw new Error(`Nieznany kodeks '${key}'`);
    const all = await currentArticles(db, code.codeEli);
    const articles = wanted ? all.filter((a) => wanted.includes(a.path)) : all.slice(0, maxArticles);
    if (wanted && articles.length < wanted.length) {
      const found = new Set(articles.map((a) => a.path));
      console.warn(`${code.shortName}: brak (lub uchylone): ${wanted.filter((w) => !found.has(w)).join(', ')}`);
    }

    for (const a of articles) {
      try {
        const skipUrls = await knownUrls(db, code.codeEli, a.path);
        const rows = await findCaseLaw(saos, {
          codeEli: code.codeEli,
          journalEntry: code.journalEntry,
          articlePath: a.path,
          contentHash: a.content_hash,
          limit: perArticle,
          skipUrls,
          today,
          delay,
        });
        if (!dryRun && rows.length > 0) {
          const res = await db.from('explanations').insert(rows);
          if (res.error) throw new Error(`explanations: ${res.error.message}`);
        }
        console.log(`${code.shortName} ${a.path}: ${rows.length} nowych orzeczeń${dryRun ? ' (dry-run)' : ''}`);
        if (dryRun) for (const r of rows) console.log(`  ${r.title}\n  ${r.source_url}\n  ${r.content ?? '(bez fragmentu)'}`);
      } catch (e) {
        failed++;
        console.error(`${code.shortName} ${a.path}: BŁĄD ${errorMessage(e)}`);
      }
    }
  }
  return failed > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
