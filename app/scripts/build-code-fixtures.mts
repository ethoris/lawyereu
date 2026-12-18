// Generuje dane przykładowe kodeksów (src/data/mock/fixtures/codes*.json) z lokalnej bazy Supabase,
// w której są prawdziwe teksty kodeksów (skrypt `npm run codes:sync` w katalogu głównym) i orzeczenia SAOS
// (`npm run saos:sync`). Czyta przez publiczne API (RPC list_codes, tabele code_units i explanations –
// RLS „public read”), więc wystarczy klucz publiczny.
//
// Uruchomienie (z katalogu app/, Node >= 23.6):
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_KEY=<publishable key> npm run fixtures:codes
//
// Kodeks pracy – fragment (zakres FRAGMENT niżej), żeby bundel aplikacji nie rósł o cały kodeks.
// Wynik jest commitowany – aplikacja w trybie mock nie potrzebuje ani sieci, ani tego skryptu.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'src', 'data', 'mock', 'fixtures');

const url = (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/+$/, '');
const key = process.env.SUPABASE_KEY;
if (!key) {
  console.error('Ustaw SUPABASE_KEY (klucz publiczny: `npx supabase status -o json` → PUBLISHABLE_KEY).');
  process.exit(1);
}

const CODE_ELI = 'DU/1974/141';
/** Nagłówki, których całą zawartość bierzemy (ścieżki code_units.path). */
const FRAGMENT = [
  'dzial=PIERWSZY',
  'dzial=DRUGI/rozdzial=I',
  'dzial=DRUGI/rozdzial=II/oddzial=2',
  'dzial=CZWARTY/rozdzial=I',
  'dzial=CZWARTY/rozdzial=II',
];
const FRAGMENT_LABEL = 'art. 1–18⁵ (dział I), art. 22–24 i 30–31 (dział II), art. 94–101 (dział IV)';

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function rpc<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

interface Unit {
  id: number;
  parent_id: number | null;
  unit_type: string;
  label: string;
  path: string;
  ordinal: number;
  text: string;
  is_repealed: boolean;
  variant: string | null;
  content_hash: string;
}

const codes = await rpc<{ code_eli: string; version_id: number | null }[]>('list_codes', {});
const kp = codes.find((c) => c.code_eli === CODE_ELI);
if (!kp?.version_id) throw new Error(`Brak bieżącej wersji ${CODE_ELI} w bazie`);

const units: Unit[] = [];
for (let offset = 0; ; offset += 1000) {
  const page = await get<Unit[]>(
    `code_units?select=id,parent_id,unit_type,label,path,ordinal,text,is_repealed,variant,content_hash` +
      `&code_version_id=eq.${kp.version_id}&order=ordinal.asc&limit=1000&offset=${offset}`,
  );
  units.push(...page);
  if (page.length < 1000) break;
}

const byId = new Map(units.map((u) => [u.id, u]));
const chain = (u: Unit): Unit[] => {
  const out: Unit[] = [];
  for (let cur: Unit | undefined = u; cur; cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined) out.push(cur);
  return out;
};
const keep = new Set<number>();
for (const u of units) {
  const line = chain(u);
  if (line.some((a) => FRAGMENT.includes(a.path))) for (const a of line) keep.add(a.id);
}
const fragment = units.filter((u) => keep.has(u.id));

// Tekst artykułu/paragrafu zawiera teksty swoich części. Żeby nie trzymać go dwa razy, zapisujemy tylko to,
// co jest poza częściami (text_prefix/text_suffix) – i tylko wtedy, gdy złożenie daje dokładnie ten sam tekst
// (src/data/mock/fixtures.ts składa go z powrotem).
type CompactUnit = Omit<Unit, 'text'> & { text?: string; text_prefix?: string; text_suffix?: string };
const childrenOf = new Map<number, Unit[]>();
for (const u of fragment) {
  if (u.parent_id == null) continue;
  const list = childrenOf.get(u.parent_id) ?? [];
  list.push(u);
  childrenOf.set(u.parent_id, list);
}
const HEADINGS = ['czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial'];
let compacted = 0;
const compact: CompactUnit[] = fragment.map((u) => {
  const children = childrenOf.get(u.id);
  if (!children || HEADINGS.includes(u.unit_type)) return u;
  const joined = children.map((c) => c.text).join('\n');
  const idx = u.text.indexOf(joined);
  if (idx < 0) return u;
  const { text, ...rest } = u;
  compacted++;
  return { ...rest, text_prefix: text.slice(0, idx), text_suffix: text.slice(idx + joined.length) };
});

const explanations = await get<unknown[]>(
  `explanations?select=id,code_eli,kind,path,content_hash,title,content,source_url,details,generated_at` +
    `&code_eli=eq.${CODE_ELI}&kind=in.(official,case_law)&order=path.asc,generated_at.desc`,
);

mkdirSync(outDir, { recursive: true });
const write = (name: string, value: unknown) => {
  const file = join(outDir, name);
  writeFileSync(file, `${JSON.stringify(value)}\n`);
  console.log(`${name}: ${Array.isArray(value) ? value.length : 1} poz.`);
};
write('codes.json', codes);
write('code_kp.json', {
  code_eli: CODE_ELI,
  fragment: FRAGMENT_LABEL,
  generated_at: new Date().toISOString(),
  units: compact,
});
write('code_explanations.json', explanations);
console.log(`Kodeks pracy: ${fragment.length} z ${units.length} jednostek, ${compacted} bez powielonego tekstu.`);
