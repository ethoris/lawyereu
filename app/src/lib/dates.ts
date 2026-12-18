// Daty w strefie Europe/Warsaw i ich zapis po polsku.
//
// Nie używamy Intl z opcją timeZone: silnik Hermes (Android/iOS) nie gwarantuje pełnych danych stref
// czasowych. Polska stosuje unijne reguły czasu letniego (od 1996 r.): CEST (UTC+2) od ostatniej niedzieli
// marca 01:00 UTC do ostatniej niedzieli października 01:00 UTC, poza tym CET (UTC+1).

/** Data kalendarzowa 'YYYY-MM-DD' (tak zwraca ją Postgres dla kolumn typu date). */
export type IsoDate = string;

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const MONTHS_GENITIVE = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
] as const;

/** Dzień miesiąca ostatniej niedzieli w danym miesiącu (month0: 0 = styczeń). */
function lastSunday(year: number, month0: number): number {
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));
  return lastDay.getUTCDate() - lastDay.getUTCDay();
}

/** Przesunięcie czasu Europe/Warsaw względem UTC w minutach (60 albo 120) dla danej chwili. */
export function warsawOffsetMinutes(instant: Date): number {
  const year = instant.getUTCFullYear();
  const dstStart = Date.UTC(year, 2, lastSunday(year, 2), 1);
  const dstEnd = Date.UTC(year, 9, lastSunday(year, 9), 1);
  const t = instant.getTime();
  return t >= dstStart && t < dstEnd ? 120 : 60;
}

interface WarsawParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
}

function warsawParts(instant: Date): WarsawParts {
  const shifted = new Date(instant.getTime() + warsawOffsetMinutes(instant) * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Dzisiejsza data w Polsce. */
export function warsawToday(now: Date = new Date()): IsoDate {
  const p = warsawParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Rozbiór 'YYYY-MM-DD' (także początek dłuższego napisu ISO). null przy błędnej dacie. */
export function parseIsoDate(value: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const m = ISO_DATE_RE.exec(value.slice(0, 10));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

function epochDay(value: IsoDate): number {
  const p = parseIsoDate(value);
  if (!p) throw new Error(`Nieprawidłowa data: ${value}`);
  return Date.UTC(p.year, p.month - 1, p.day) / DAY_MS;
}

/** Liczba dni kalendarzowych od `from` do `to` (ujemna, gdy `to` jest wcześniej). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return epochDay(to) - epochDay(from);
}

export function addDays(value: IsoDate, days: number): IsoDate {
  const d = new Date((epochDay(value) + days) * DAY_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** '2027-01-01' → '1 stycznia 2027'. Błędna data → napis bez zmian. */
export function formatDatePl(value: IsoDate | null | undefined): string {
  if (!value) return '';
  const p = parseIsoDate(value);
  if (!p) return value;
  return `${p.day} ${MONTHS_GENITIVE[p.month - 1]} ${p.year}`;
}

/** Znacznik czasu (ISO z offsetem, np. z kolumny timestamptz) → '17 grudnia 2026, 21:50' w czasie polskim. */
export function formatDateTimePl(value: string | null | undefined): string {
  if (!value) return '';
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return value;
  const p = warsawParts(instant);
  return `${p.day} ${MONTHS_GENITIVE[p.month - 1]} ${p.year}, ${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Znacznik czasu → data kalendarzowa w Polsce ('YYYY-MM-DD'). */
export function warsawDateOf(value: string): IsoDate | null {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  return warsawToday(instant);
}
