// Objaśnienia przepisów (Edge Function `explain`) – kontrakt odpowiedzi i komunikaty błędów dla UI.
// Kontrakt: supabase/functions/_shared/explain/service.ts (ExplainResponse, ExplainError).

/**
 * Etykieta objaśnienia AI – brzmienie dosłowne z docs/teksty-zastrzezen.md (wymóg CLAUDE.md).
 * Test explain.test.ts pilnuje zgodności z dokumentem.
 */
export const AI_EXPLANATION_LABEL =
  'Wolna interpretacja (AI) — nie jest poradą prawną. Sprawdź tekst przepisu lub skonsultuj się z prawnikiem.';

export const ISAP_LINK_LABEL = 'Tekst przepisu w ISAP';

export interface ExplainResponse {
  code_eli: string;
  path: string;
  /** 'art. 22¹ § 1' */
  citation: string;
  code_name: string;
  kind: 'ai';
  disclaimer: string;
  isap_url: string | null;
  content_hash: string;
  summary: string;
  key_points: string[];
  terms: { term: string; meaning: string }[];
  references: string[];
  source: { tj_eli: string; valid_from: string | null };
  model: string | null;
  generated_at: string;
  cached: boolean;
  /** Tylko dane przykładowe (tryb bez serwera): objaśnienie napisane do demonstracji. */
  example?: boolean;
}

export type ExplainFailureKind = 'limit' | 'repealed' | 'too_long' | 'refused' | 'not_found' | 'bad_request' | 'auth' | 'network' | 'server' | 'unavailable';

export class ExplainFailure extends Error {
  constructor(
    readonly kind: ExplainFailureKind,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'ExplainFailure';
  }

  /** Czy ponowna próba ma sens (błąd chwilowy). */
  get retryable(): boolean {
    return this.kind === 'network' || this.kind === 'server';
  }
}

export const EXPLAIN_MESSAGES: Record<ExplainFailureKind, string> = {
  limit: 'Dzienny limit objaśnień wyczerpany, spróbuj jutro.',
  repealed: 'Ten przepis jest uchylony – nie ma czego objaśniać.',
  too_long: 'Przepis jest zbyt długi na objaśnienie w całości – wybierz jego część (np. paragraf).',
  refused: 'Nie udało się przygotować objaśnienia tego przepisu.',
  not_found: 'Nie znaleziono tego przepisu w bieżącym tekście kodeksu.',
  bad_request: 'Nie można objaśnić tego fragmentu – wybierz artykuł albo jego część.',
  auth: 'Objaśnienia wymagają połączenia z serwerem (brak sesji). Uruchom aplikację ponownie z dostępem do internetu.',
  network: 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.',
  server: 'Nie udało się przygotować objaśnienia – spróbuj później.',
  unavailable: 'W danych przykładowych objaśnienie AI jest dostępne tylko dla całego art. 22 Kodeksu pracy.',
};

/** Odpowiedź błędu funkcji ({error, message} + status HTTP) → błąd dla UI. */
export function explainFailureFrom(status: number | null, code: string | null | undefined): ExplainFailure {
  const kind = failureKind(status, code ?? null);
  return new ExplainFailure(kind, EXPLAIN_MESSAGES[kind], status);
}

function failureKind(status: number | null, code: string | null): ExplainFailureKind {
  if (status === null) return 'network';
  if (status === 429 || code === 'daily_limit') return 'limit';
  if (status === 422) {
    if (code === 'repealed') return 'repealed';
    if (code === 'too_long') return 'too_long';
    return 'refused';
  }
  if (status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'auth';
  if (status === 400) return 'bad_request';
  return 'server';
}

/** Minimalna walidacja odpowiedzi – bez etykiety albo bez treści nie pokazujemy objaśnienia. */
export function isExplainResponse(value: unknown): value is ExplainResponse {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.kind === 'ai' &&
    typeof v.summary === 'string' &&
    v.summary.length > 0 &&
    typeof v.citation === 'string' &&
    typeof v.path === 'string' &&
    Array.isArray(v.key_points)
  );
}
