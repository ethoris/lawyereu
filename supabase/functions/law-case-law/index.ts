// Orzecznictwo do aktu (ADR 002): GET ?eli=DU/1997/602&court=SUPREME&q=art.%2010&page=0 (albo POST z tymi polami).
// SAOS – akt bazowy (lawJournalEntryCode), od najnowszych, do dziś, 10 na stronę; cache 24 h w law_case_law_cache.
// Odpowiedź: {eli, total, page, page_size, fetched_at, source_url, items: [{id, url, court_type, court_name,
// case_numbers, judgment_date, judgment_type, keywords, fragment}]}. Publiczna (verify_jwt=false, auth 'none').

import { withSupabase } from '@supabase/server';
import { getCaseLaw, parseCaseLawQuery } from '../_shared/law/case-law.ts';
import { jsonResponse, LAW_CORS_HEADERS, requestParams } from '../_shared/law/http.ts';
import { SupabaseCaseLawCache } from '../_shared/law/supabase-store.ts';
import { SaosClient } from '../_shared/saos/client.ts';

export default {
  fetch: withSupabase({ auth: 'none', cors: { headers: LAW_CORS_HEADERS } }, async (req, ctx) => {
    if (req.method !== 'GET' && req.method !== 'POST') return jsonResponse({ error: 'Metoda: GET ?eli=…' }, 405);
    let params: Record<string, unknown>;
    try {
      params = await requestParams(req);
    } catch {
      return jsonResponse({ error: 'Niepoprawny JSON' }, 400);
    }
    const query = parseCaseLawQuery(params);
    if ('error' in query) return jsonResponse({ error: query.error }, 400);
    const cache = new SupabaseCaseLawCache(ctx.supabaseAdmin);
    try {
      const act = await cache.getActForCaseLaw(query.eli);
      const result = await getCaseLaw(query, act, { saos: new SaosClient({ maxRetries: 1 }), cache });
      return jsonResponse(result, 200, { 'Cache-Control': 'public, max-age=3600' });
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error(JSON.stringify({ eli: query.eli, error: reason }));
      return jsonResponse({ error: 'Serwis orzeczeń (SAOS) nie odpowiada – spróbuj później', reason }, 502);
    }
  }),
};
