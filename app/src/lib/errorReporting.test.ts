import { afterEach, describe, expect, it, vi } from 'vitest';

import { OFFLINE_MESSAGE } from './errors';
import { ANONYMOUS_USER, reportError, resolveDsn, scrubBreadcrumb, scrubEvent, setErrorReporter } from './errorReporting';

afterEach(() => setErrorReporter(null));

describe('resolveDsn', () => {
  it('przyjmuje poprawny DSN, resztę traktuje jako wyłączone', () => {
    expect(resolveDsn(' https://abc@o1.ingest.de.sentry.io/42 ')).toBe('https://abc@o1.ingest.de.sentry.io/42');
    for (const bad of [undefined, '', 'abc', 'https://o1.ingest.sentry.io/42']) expect(resolveDsn(bad)).toBeNull();
  });
});

describe('prywatność zgłoszeń', () => {
  it('usuwa wpisane frazy z adresów', () => {
    const crumb = scrubBreadcrumb({
      category: 'fetch',
      data: { url: 'https://x.supabase.co/rest/v1/law_acts?title=ilike.*rozw%C3%B3d*', method: 'GET', status_code: 200 },
    });
    expect(crumb?.data).toEqual({ url: 'https://x.supabase.co/rest/v1/law_acts', method: 'GET', status_code: 200 });
  });
  it('pomija konsolę i kliknięcia', () => {
    for (const category of ['console', 'ui.click', 'touch']) expect(scrubBreadcrumb({ category })).toBeNull();
  });
  it('podmienia użytkownika i czyści adres strony', () => {
    const event = scrubEvent({
      user: { id: 'urzadzenie-123', ip_address: '1.2.3.4' },
      request: { url: 'https://a.pl/prawo?q=alimenty', headers: { Cookie: 'x' } },
    });
    expect(event.user).toEqual(ANONYMOUS_USER);
    expect(event.request).toEqual({ url: 'https://a.pl/prawo' });
  });
});

describe('reportError', () => {
  it('zgłasza błędy serwera, pomija brak sieci i brak sesji', () => {
    const fn = vi.fn();
    setErrorReporter(fn);
    reportError(new Error('Network request failed'));
    reportError(new Error(OFFLINE_MESSAGE));
    reportError(new Error('Brak sesji'), 'no-session');
    expect(fn).not.toHaveBeenCalled();
    reportError(new Error('permission denied for table acts'), '42501');
    expect(fn).toHaveBeenCalledOnce();
  });
  it('bez konfiguracji nic nie robi', () => {
    expect(() => reportError(new Error('x'))).not.toThrow();
  });
});
