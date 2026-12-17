// Czas w API Sejmu (procesy).
//
// API podaje daty-czasy BEZ strefy (`changeDate` = '2026-12-17T18:51:47') i tak samo przyjmuje
// `modifiedSince` ('yyyy-MM-ddTHH:mm:ss'; sama data daje 404). Oba są w czasie lokalnym Europe/Warsaw:
// sprawdzone 2026-12-17 o 20:14:42 UTC (nagłówek Date) – /sejm/term10 zwrócił
// prints.lastChanged = '2026-12-17T20:24:38', czyli „w przyszłości” względem UTC, a 10 min temu
// względem czasu polskiego (CET = UTC+1).
//
// Porównanie `modifiedSince` jest OSTRE (changeDate > modifiedSince): zapytanie z modifiedSince równym
// dokładnie changeDate procesu 2415 ('2026-12-17T18:51:47') nie zwraca go. Zadanie dzienne powinno więc
// odejmować margines (np. kilka minut–2 h) od ostatniego udanego uruchomienia; upsert po (term, number)
// jest idempotentny.
//
// Kod tylko z Web API (Intl), działa w Deno i w Node.

export const SEJM_TIME_ZONE = 'Europe/Warsaw';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SEJM_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClockInWarsaw(date: Date): WallClock {
  const parts = new Map<string, number>();
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts.set(part.type, Number(part.value));
  }
  const get = (k: string): number => {
    const v = parts.get(k);
    if (v === undefined || Number.isNaN(v)) throw new Error(`Intl: brak części '${k}' daty`);
    return v;
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** Date → 'yyyy-MM-ddTHH:mm:ss' w czasie Europe/Warsaw (format parametru `modifiedSince`). */
export function formatSejmDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new RangeError('formatSejmDateTime: nieprawidłowa data');
  const w = wallClockInWarsaw(date);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}`;
}

/** Przesunięcie Europe/Warsaw względem UTC (ms) w chwili `utcMs`. */
function warsawOffsetMs(utcMs: number): number {
  const w = wallClockInWarsaw(new Date(utcMs));
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

const NAIVE_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

/**
 * 'yyyy-MM-ddTHH:mm:ss' (Europe/Warsaw, bez strefy) → Date.
 * Godzina podwójna (powrót do czasu zimowego) → wcześniejsza chwila (CEST);
 * godzina nieistniejąca (przejście na letni) → offset sprzed zmiany.
 */
export function parseSejmDateTime(value: string): Date {
  const m = NAIVE_RE.exec(value.trim());
  if (!m) throw new RangeError(`parseSejmDateTime: nieobsługiwany format '${value}'`);
  const [, y, mo, d, h, mi, s] = m;
  const naiveUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  const normalized = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  const DAY = 24 * 3600_000;
  const offsetBefore = warsawOffsetMs(naiveUtc - DAY);
  const offsetAfter = warsawOffsetMs(naiveUtc + DAY);
  const candidates = [...new Set([offsetBefore, offsetAfter])].sort((a, b) => b - a);
  for (const offset of candidates) {
    const instant = new Date(naiveUtc - offset);
    if (formatSejmDateTime(instant) === normalized) return instant;
  }
  return new Date(naiveUtc - offsetBefore);
}

/** changeDate z API → ISO 8601 UTC (kolumna timestamptz). Brak → null. */
export function sejmDateTimeToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  return parseSejmDateTime(value).toISOString();
}
