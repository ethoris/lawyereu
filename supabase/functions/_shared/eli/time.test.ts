import { describe, expect, it } from 'vitest';
import { eliDateTimeToIso, formatEliDateTime, parseEliDateTime } from './time.ts';

describe('formatEliDateTime (parametr since)', () => {
  it('zimą: UTC+1, format yyyy-MM-ddTHH:mm:ss bez strefy i milisekund', () => {
    expect(formatEliDateTime(new Date('2026-12-01T00:00:00.789Z'))).toBe('2026-12-01T01:00:00');
  });

  it('latem: UTC+2', () => {
    expect(formatEliDateTime(new Date('2026-07-01T22:30:05Z'))).toBe('2026-07-02T00:30:05');
  });

  it('pasuje do wzorca wymaganego przez API', () => {
    expect(formatEliDateTime(new Date())).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });

  it('odrzuca nieprawidłową datę', () => {
    expect(() => formatEliDateTime(new Date('nie-data'))).toThrow(RangeError);
  });
});

describe('parseEliDateTime (changeDate)', () => {
  it('zimą odejmuje 1 h', () => {
    expect(parseEliDateTime('2026-12-01T10:00:38').toISOString()).toBe('2026-12-01T09:00:38.000Z');
  });

  it('latem odejmuje 2 h', () => {
    expect(parseEliDateTime('2026-07-01T12:00:00').toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });

  it('północ dnia prawnego', () => {
    expect(parseEliDateTime('2026-12-04T00:00:00').toISOString()).toBe('2026-12-03T23:00:00.000Z');
  });

  it('akceptuje brak sekund i spację zamiast T', () => {
    expect(parseEliDateTime('2026-12-01 10:00').toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });

  it('godzina nieistniejąca (29.03.2026 02:30) → 03:30 CEST', () => {
    expect(parseEliDateTime('2026-03-29T02:30:00').toISOString()).toBe('2026-03-29T01:30:00.000Z');
  });

  it('godzina podwójna (25.10.2026 02:30) → wcześniejsza (CEST)', () => {
    expect(parseEliDateTime('2026-10-25T02:30:00').toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('jest odwrotnością formatEliDateTime', () => {
    for (const iso of ['2026-01-15T08:00:00Z', '2026-06-30T23:59:59Z', '2026-10-25T00:30:00Z', '2026-03-29T01:00:00Z']) {
      // (druga 02:30 z 25.10 – 01:30Z – nie wraca do siebie: czas lokalny jest wtedy niejednoznaczny)
      const d = new Date(iso);
      expect(parseEliDateTime(formatEliDateTime(d)).toISOString()).toBe(d.toISOString());
    }
  });

  it('odrzuca format z offsetem', () => {
    expect(() => parseEliDateTime('2026-12-01T10:00:38Z')).toThrow(RangeError);
  });
});

describe('eliDateTimeToIso', () => {
  it('pusta wartość → null', () => {
    expect(eliDateTimeToIso(undefined)).toBeNull();
    expect(eliDateTimeToIso('')).toBeNull();
  });
});
