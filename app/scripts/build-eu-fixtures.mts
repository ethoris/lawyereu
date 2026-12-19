// Dane przykładowe prawa UE (src/data/mock/fixtures/law_eu.json) z lokalnej bazy z prawdziwym katalogiem
// (npm run eu:catalog + law:texts w katalogu głównym). Źródło treści: EUR-Lex / CELLAR, © Unia Europejska; SAOS.
//
// Uruchomienie (z katalogu app/, lokalny Supabase z funkcjami):
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_PUBLISHABLE_KEY=… npm run fixtures:eu

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Ustaw SUPABASE_URL i SUPABASE_PUBLISHABLE_KEY (lokalna baza).');

const ACTS = [
  'EU/32006R0561', // czas jazdy i odpoczynku
  'EU/32014R0165', // tachografy
  'EU/32009R1071', // dostęp do zawodu przewoźnika
  'EU/32009R1072', // przewóz rzeczy, kabotaż
  'EU/32009R1073',
  'EU/32020R1054',
  'EU/32020R1055',
  'EU/32020L1057', // delegowanie kierowców
  'EU/32016R0679', // RODO
  'EU/32026L2610', // zmieniająca, nowa
];
/** Jedyny akt z tekstem i orzeczeniami w danych przykładowych. */
const MAIN = 'EU/32006R0561';

const headers = { apikey: key, 'Content-Type': 'application/json' };

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${url}${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const acts: Record<string, unknown>[] = [];
for (const eli of ACTS) {
  const act = await call<Record<string, unknown> | null>('/rest/v1/rpc/law_act', { p_eli: eli });
  if (!act) throw new Error(`Brak ${eli} w katalogu – uruchom npm run eu:catalog.`);
  const { text: _text, ...row } = act;
  acts.push(row);
}
const text = await call<Record<string, unknown> | null>('/rest/v1/rpc/law_text', { p_eli: MAIN });
if (!text) throw new Error(`Brak tekstu ${MAIN} – uruchom npm run law:texts -- --eli=${MAIN}.`);
const cases = await call<{ items: unknown[] }>('/rest/v1/rpc/eu_case_law', { p_eli: MAIN, p_limit: 100 });
const saos = await call<{ total: number; source_url: string; fetched_at: string; items: { fragment: string | null }[] }>(
  `/functions/v1/law-case-law?eli=${encodeURIComponent(MAIN)}`,
);

const out = {
  acts,
  texts: { [MAIN]: text },
  cases: { [MAIN]: cases.items },
  caseLaw: {
    [MAIN]: {
      total: saos.total,
      source_url: saos.source_url,
      fetched_at: saos.fetched_at,
      items: saos.items.map(({ fragment, ...j }) => ({ ...j, text: fragment ?? '' })),
    },
  },
};
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'mock', 'fixtures', 'law_eu.json');
writeFileSync(file, `${JSON.stringify(out)}\n`);
console.log(`${file}: ${acts.length} aktów, ${cases.items.length} orzeczeń TSUE, ${saos.items.length} z SAOS`);
