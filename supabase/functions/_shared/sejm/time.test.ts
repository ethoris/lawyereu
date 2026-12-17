import { describe, expect, it } from 'vitest';
import { formatSejmDateTime, parseSejmDateTime, sejmDateTimeToIso } from './time.ts';

describe('formatSejmDateTime (parametr modifiedSince)', () => {
  it('formatuje w czasie Europe/Warsaw, yyyy-MM-ddTHH:mm:ss, bez strefy i milisekund', () => {
    expect(formatSejmDateTime(new Date('2026-12-17T20:14:42.987Z'))).toBe('2026-12-17T21:14:42'); // CET
    expect(formatSejmDateTime(new Date('2026-07-01T10:00:00Z'))).toBe('2026-07-01T12:00:00'); // CEST
    expect(formatSejmDateTime(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01T00:30:00'); // zmiana dnia/roku
    expect(formatSejmDateTime(new Date('2026-01-05T23:00:00Z'))).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it('północ jako 00, nie 24', () => {
    expect(formatSejmDateTime(new Date('2026-12-16T23:00:00Z'))).toBe('2026-12-17T00:00:00');
  });

  it('odrzuca nieprawidłową datę', () => {
    expect(() => formatSejmDateTime(new Date('x'))).toThrow(RangeError);
  });
});

describe('parseSejmDateTime / sejmDateTimeToIso (changeDate)', () => {
  it('changeDate z próbki → UTC', () => {
    expect(sejmDateTimeToIso('2026-12-16T09:24:41')).toBe('2026-12-16T08:24:41.000Z');
    expect(sejmDateTimeToIso('2026-06-16T09:24:41')).toBe('2026-06-16T07:24:41.000Z');
    expect(sejmDateTimeToIso(undefined)).toBeNull();
  });

  it('round-trip z formatSejmDateTime (poza godziną podwójną 25.10 01:00–02:00 UTC)', () => {
    for (const iso of ['2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:30:00Z', '2026-10-25T02:30:00Z']) {
      const d = new Date(iso);
      expect(parseSejmDateTime(formatSejmDateTime(d)).toISOString()).toBe(d.toISOString());
    }
  });

  it('godzina podwójna (25.10, 02:30) → wcześniejsza chwila (CEST)', () => {
    expect(sejmDateTimeToIso('2026-10-25T02:30:00')).toBe('2026-10-25T00:30:00.000Z');
  });

  it('odrzuca format bez sekund lub ze strefą', () => {
    expect(() => parseSejmDateTime('2026-12-16T09:24')).toThrow(RangeError);
    expect(() => parseSejmDateTime('2026-12-16T09:24:41Z')).toThrow(RangeError);
  });
});
