// Wspólne elementy Edge Functions katalogu „Prawo” (law-text, law-case-law): CORS i odpowiedzi JSON.
// Funkcje są publiczne (wołane z aplikacji, także z przeglądarki) – bez danych użytkownika.

export const LAW_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export function jsonResponse(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...LAW_CORS_HEADERS, ...extra },
  });
}

/** Parametry z adresu (GET) albo z ciała JSON (POST); ciało ma pierwszeństwo. */
export async function requestParams(req: Request): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of new URL(req.url).searchParams) out[k] = v;
  if (req.method === 'POST') {
    const text = await req.text();
    if (text.trim()) {
      const body = JSON.parse(text) as unknown;
      if (body && typeof body === 'object' && !Array.isArray(body)) Object.assign(out, body);
    }
  }
  return out;
}
