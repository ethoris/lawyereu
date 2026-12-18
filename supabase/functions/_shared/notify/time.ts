// Czas polski dla powiadomień: cisza nocna, „jutro” w zdarzeniach act_entry, daty w treści.
// Intl działa tak samo w Deno i w Node – bez paczek.

export const TIME_ZONE = 'Europe/Warsaw';

const PARTS_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

/** Data (yyyy-mm-dd) i godzina (0–23) w Polsce. */
export function warsawParts(d: Date): { date: string; hour: number } {
  const parts = Object.fromEntries(PARTS_FORMAT.formatToParts(d).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** yyyy-mm-dd + n dni (kalendarzowo, bez stref). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Czy godzina wypada w ciszy nocnej [start, end) – przedział może przechodzić przez północ. */
export function isQuietHour(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

const MONTHS_GENITIVE = [
  'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
  'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia',
];

/** '2027-01-01' → '1 stycznia 2027 r.' */
export function formatDatePl(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const month = MONTHS_GENITIVE[(m ?? 1) - 1];
  if (!y || !month || !d) return date;
  return `${d} ${month} ${y} r.`;
}
