import { describe, expect, it } from 'vitest';

import {
  addDays,
  daysBetween,
  formatDatePl,
  formatDateTimePl,
  parseIsoDate,
  warsawDateOf,
  warsawOffsetMinutes,
  warsawToday,
} from './dates';

describe('warsawOffsetMinutes', () => {
  it('zimą UTC+1, latem UTC+2', () => {
    expect(warsawOffsetMinutes(new Date('2026-12-18T12:00:00Z'))).toBe(60);
    expect(warsawOffsetMinutes(new Date('2026-07-01T12:00:00Z'))).toBe(120);
  });

  it('zmiana czasu w 2026: 29 marca i 25 października o 01:00 UTC', () => {
    expect(warsawOffsetMinutes(new Date('2026-03-29T00:59:59Z'))).toBe(60);
    expect(warsawOffsetMinutes(new Date('2026-03-29T01:00:00Z'))).toBe(120);
    expect(warsawOffsetMinutes(new Date('2026-10-25T00:59:59Z'))).toBe(120);
    expect(warsawOffsetMinutes(new Date('2026-10-25T01:00:00Z'))).toBe(60);
  });

  it('zmiana czasu w 2027: 28 marca i 31 października', () => {
    expect(warsawOffsetMinutes(new Date('2027-03-28T01:00:00Z'))).toBe(120);
    expect(warsawOffsetMinutes(new Date('2027-10-31T01:00:00Z'))).toBe(60);
  });
});

describe('warsawToday', () => {
  it('po 23:00 UTC zimą w Polsce jest już następny dzień', () => {
    expect(warsawToday(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
    expect(warsawToday(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
  });

  it('latem granica dnia to 22:00 UTC', () => {
    expect(warsawToday(new Date('2026-06-30T21:59:00Z'))).toBe('2026-06-30');
    expect(warsawToday(new Date('2026-06-30T22:00:00Z'))).toBe('2026-07-01');
  });
});

describe('parseIsoDate / daysBetween / addDays', () => {
  it('odrzuca nieistniejące daty', () => {
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseIsoDate('1.01.2026')).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
    expect(parseIsoDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it('liczy dni kalendarzowe niezależnie od zmiany czasu', () => {
    expect(daysBetween('2026-12-18', '2027-01-01')).toBe(14);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-12-18', '2026-12-15')).toBe(-3);
  });

  it('dodaje dni przez granicę roku', () => {
    expect(addDays('2026-12-18', 30)).toBe('2027-01-17');
    expect(addDays('2026-12-18', -7)).toBe('2026-12-11');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('formatowanie po polsku', () => {
  it('data z miesiącem w dopełniaczu', () => {
    expect(formatDatePl('2027-01-01')).toBe('1 stycznia 2027');
    expect(formatDatePl('2026-09-30')).toBe('30 września 2026');
    expect(formatDatePl('2026-10-22')).toBe('22 października 2026');
    expect(formatDatePl(null)).toBe('');
    expect(formatDatePl('bzdura')).toBe('bzdura');
  });

  it('data i godzina w czasie polskim (fetched_at z bazy w UTC)', () => {
    expect(formatDateTimePl('2026-12-17T20:50:00+00:00')).toBe('17 grudnia 2026, 21:50');
    expect(formatDateTimePl('2026-12-16T08:24:41.000Z')).toBe('16 grudnia 2026, 09:24');
    expect(formatDateTimePl('2026-07-01T22:30:00Z')).toBe('2 lipca 2026, 00:30');
  });

  it('data kalendarzowa z timestampu', () => {
    expect(warsawDateOf('2026-12-31T23:30:00Z')).toBe('2027-01-01');
    expect(warsawDateOf('nie-data')).toBeNull();
  });
});
