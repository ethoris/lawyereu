import { describe, expect, it } from 'vitest';
import { addDays, formatDatePl, isQuietHour, warsawParts } from './time.ts';

describe('warsawParts', () => {
  it('zimą Polska = UTC+1', () => {
    expect(warsawParts(new Date('2026-12-18T09:00:00Z'))).toEqual({ date: '2026-12-18', hour: 10 });
  });
  it('latem Polska = UTC+2, a data przechodzi przez północ', () => {
    expect(warsawParts(new Date('2026-07-01T22:30:00Z'))).toEqual({ date: '2026-07-02', hour: 0 });
  });
  it('23:30 UTC zimą to już następny dzień w Polsce', () => {
    expect(warsawParts(new Date('2026-12-31T23:30:00Z'))).toEqual({ date: '2027-01-01', hour: 0 });
  });
});

describe('addDays', () => {
  it('przechodzi przez koniec roku i miesiąca', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29'); // zmiana czasu nie przesuwa daty
  });
});

describe('isQuietHour', () => {
  it('przedział przez północ 21–7', () => {
    expect(isQuietHour(21, 21, 7)).toBe(true);
    expect(isQuietHour(23, 21, 7)).toBe(true);
    expect(isQuietHour(6, 21, 7)).toBe(true);
    expect(isQuietHour(7, 21, 7)).toBe(false);
    expect(isQuietHour(20, 21, 7)).toBe(false);
  });
  it('przedział w ciągu dnia i wyłączona cisza', () => {
    expect(isQuietHour(13, 12, 14)).toBe(true);
    expect(isQuietHour(14, 12, 14)).toBe(false);
    expect(isQuietHour(3, 0, 0)).toBe(false);
  });
});

describe('formatDatePl', () => {
  it('dopełniacz miesiąca, bez zera wiodącego', () => {
    expect(formatDatePl('2027-01-01')).toBe('1 stycznia 2027 r.');
    expect(formatDatePl('2026-10-15')).toBe('15 października 2026 r.');
  });
});
