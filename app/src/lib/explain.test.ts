import { describe, expect, it } from 'vitest';

import doc from '../../../docs/teksty-zastrzezen.md?raw';
import backend from '../../../supabase/functions/_shared/explain/explain.ts?raw';

import { AI_EXPLANATION_LABEL, EXPLAIN_MESSAGES, explainFailureFrom, isExplainResponse } from './explain';

describe('AI_EXPLANATION_LABEL', () => {
  it('is word for word the label from docs/teksty-zastrzezen.md', () => {
    expect(doc).toContain(`> ${AI_EXPLANATION_LABEL}`);
  });

  it('matches the label sent by the explain function', () => {
    expect(backend).toContain(`'${AI_EXPLANATION_LABEL}'`);
  });
});

describe('explainFailureFrom', () => {
  it('maps HTTP statuses of the explain function', () => {
    expect(explainFailureFrom(429, 'daily_limit').message).toBe('Dzienny limit objaśnień wyczerpany, spróbuj jutro.');
    expect(explainFailureFrom(422, 'repealed').kind).toBe('repealed');
    expect(explainFailureFrom(422, 'too_long').kind).toBe('too_long');
    expect(explainFailureFrom(422, 'refused').kind).toBe('refused');
    expect(explainFailureFrom(404, 'not_found').kind).toBe('not_found');
    expect(explainFailureFrom(400, 'bad_path').kind).toBe('bad_request');
    expect(explainFailureFrom(401, 'unauthorized').kind).toBe('auth');
    expect(explainFailureFrom(500, 'internal').kind).toBe('server');
    expect(explainFailureFrom(503, undefined).kind).toBe('server');
    expect(explainFailureFrom(null, null).kind).toBe('network');
  });

  it('marks only transient failures as retryable', () => {
    expect(explainFailureFrom(500, 'internal').retryable).toBe(true);
    expect(explainFailureFrom(null, null).retryable).toBe(true);
    expect(explainFailureFrom(429, 'daily_limit').retryable).toBe(false);
    expect(explainFailureFrom(422, 'repealed').retryable).toBe(false);
  });

  it('has a Polish message for every kind', () => {
    for (const msg of Object.values(EXPLAIN_MESSAGES)) expect(msg.length).toBeGreaterThan(10);
  });
});

describe('isExplainResponse', () => {
  it('accepts the function response and rejects errors', () => {
    expect(
      isExplainResponse({ kind: 'ai', summary: 'Art. 22 § 1…', citation: 'art. 22 § 1', path: 'art=22/par=1', key_points: [] }),
    ).toBe(true);
    expect(isExplainResponse({ error: 'internal', message: 'x' })).toBe(false);
    expect(isExplainResponse({ kind: 'ai', summary: '', citation: 'x', path: 'x', key_points: [] })).toBe(false);
    expect(isExplainResponse(null)).toBe(false);
  });
});
