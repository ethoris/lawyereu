// npm run official:sync -- [--check-links] [--dry-run]
//
// Oficjalne objaśnienia (linki do materiałów urzędowych) z data/official/explanations.json → explanations
// (kind 'official'). Plik jest źródłem prawdy: wiersze 'official' są zastępowane w całości. Wpis wskazuje
// artykuł bieżącej wersji kodeksu – artykułu brak (np. uchylony w nowym tekście jednolitym) → wpis pominięty.
// --check-links: pobiera każdy adres i pomija te, które nie odpowiadają 200 (po przekierowaniach).
// Uruchamiać po codes:sync. Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CODES } from '../supabase/functions/_shared/codes/catalog.ts';
import { type OfficialEntry, toOfficialRows } from '../supabase/functions/_shared/codes/official.ts';
import { adminClient, errorMessage, parseArgs } from './lib.ts';

const FILE = resolve(import.meta.dirname, '../data/official/explanations.json');

async function linkOk(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'RadarPrzepisow/1.0 (link check)' } });
    await res.body?.cancel();
    return res.status === 200;
  } catch {
    return false;
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  let entries = JSON.parse(readFileSync(FILE, 'utf8')) as OfficialEntry[];
  console.log(`Wpisów w pliku: ${entries.length}`);

  if (args.flags.has('check-links')) {
    const ok: OfficialEntry[] = [];
    const cache = new Map<string, boolean>();
    for (const e of entries) {
      if (!cache.has(e.url)) cache.set(e.url, await linkOk(e.url));
      if (cache.get(e.url)) ok.push(e);
      else console.log(`  martwy link – pominięty: ${e.url}`);
    }
    entries = ok;
  }

  const db = adminClient();
  const hashes = new Map<string, string>();
  for (const code of CODES) {
    const paths = [...new Set(entries.filter((e) => e.code === code.slug).map((e) => `art=${e.article}`))];
    if (paths.length === 0) continue;
    const v = await db.from('code_versions').select('id').eq('code_eli', code.codeEli).eq('is_current', true).maybeSingle();
    if (v.error) throw new Error(`code_versions: ${v.error.message}`);
    if (!v.data) continue;
    const units = await db
      .from('code_units')
      .select('path, content_hash')
      .eq('code_version_id', v.data.id)
      .is('variant', null)
      .in('path', paths);
    if (units.error) throw new Error(`code_units: ${units.error.message}`);
    for (const u of units.data ?? []) hashes.set(`${code.codeEli}|${u.path}`, u.content_hash as string);
  }

  const { rows, skipped } = toOfficialRows(entries, (codeEli, path) => hashes.get(`${codeEli}|${path}`) ?? null);
  for (const s of skipped) console.log(`  pominięty ${s.entry.code} art. ${s.entry.article}: ${s.reason}`);
  console.log(`Do zapisu: ${rows.length}, pominiętych: ${skipped.length}`);
  if (args.flags.has('dry-run')) return 0;

  const del = await db.from('explanations').delete().eq('kind', 'official');
  if (del.error) throw new Error(`delete: ${del.error.message}`);
  if (rows.length > 0) {
    const ins = await db.from('explanations').insert(rows);
    if (ins.error) throw new Error(`insert: ${ins.error.message}`);
  }
  console.log('Zapisano.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
