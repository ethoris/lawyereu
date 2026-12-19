// Tekst aktu z katalogu „Prawo” na żądanie aplikacji (ADR 002): POST {eli} (albo GET ?eli=…).
// Tekst w bazie → {status:'ready', text}. Brak: HTML albo PDF ≤ 600 KB → pobiera z API ELI, czyści, zapisuje
// (law_texts) i zwraca 'ready'; większy PDF → {status:'deferred', pdf_url} (skrypt `npm run law:texts -- --deferred`);
// Akty UE (EU/<CELEX>): polski HTML z CELLAR (Urząd Publikacji UE), najnowsza wersja skonsolidowana.
// błąd → {status:'unavailable', reason, pdf_url}. Publiczna (verify_jwt=false, auth 'none'); zapis kluczem secret.

import { withSupabase } from '@supabase/server';
import { extractText } from 'unpdf';
import { EliClient } from '../_shared/eli/client.ts';
import { CellarClient } from '../_shared/eu/client.ts';
import { jsonResponse, LAW_CORS_HEADERS, requestParams } from '../_shared/law/http.ts';
import { SupabaseLawTextStore } from '../_shared/law/supabase-store.ts';
import { EDGE_MAX_HTML_BYTES, EDGE_MAX_PDF_BYTES, resolveLawText } from '../_shared/law/text-source.ts';

const ELI_RE = /^(?:DU\/\d{4}\/\d{1,6}|EU\/3\d{4}[RL]\d{4})$/;

export default {
  fetch: withSupabase({ auth: 'none', cors: { headers: LAW_CORS_HEADERS } }, async (req, ctx) => {
    if (req.method !== 'POST' && req.method !== 'GET') return jsonResponse({ error: 'Metoda: POST {eli}' }, 405);
    let eli: unknown;
    try {
      eli = (await requestParams(req)).eli;
    } catch {
      return jsonResponse({ error: 'Niepoprawny JSON' }, 400);
    }
    if (typeof eli !== 'string' || !ELI_RE.test(eli.trim())) {
      return jsonResponse({ error: 'Parametr eli: oczekiwano np. DU/1997/602 albo EU/32006R0561' }, 400);
    }
    const result = await resolveLawText(eli.trim(), {
      store: new SupabaseLawTextStore(ctx.supabaseAdmin),
      eli: new EliClient(),
      cellar: new CellarClient({ maxRetries: 1, timeoutMs: 30_000 }),
      extractText,
      maxPdfBytes: EDGE_MAX_PDF_BYTES,
      maxHtmlBytes: EDGE_MAX_HTML_BYTES,
    });
    if (!result) {
      return jsonResponse(
        { status: 'unavailable', reason: 'Brak aktu w katalogu obowiązującego prawa', pdf_url: null },
        404,
      );
    }
    console.log(JSON.stringify({ eli, status: result.status }));
    return jsonResponse(result);
  }),
};
