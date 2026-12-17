// Czas w API ELI.
//
// API ELI podaje i przyjmuje daty-czasy BEZ strefy: `changeDate` = '2026-12-01T10:00:38',
// parametr `since` w /eli/changes/acts = 'yyyy-MM-ddTHH:mm:ss' (z 'Z', offsetem lub milisekundami
// – nie jest to format z dokumentacji; sama data daje 400).
//
// Przyjmujemy, że oba są w czasie lokalnym Europe/Warsaw (CET/CEST), bo:
// - ISAP/ELI to system Kancelarii Sejmu, rekordy edytowane ręcznie w godzinach pracy urzędu;
// - w changes_acts.json 32 ze 100 zmian ma changeDate dokładnie 'T00:00:00' – to północ dnia
//   prawnego (np. zmiana statusu w dniu wejścia w życie), co ma sens tylko w czasie polskim;
// - `since` jest porównywany z `changeDate`, więc musi być w tej samej strefie.
// Gdyby API jednak liczyło w UTC, wysyłanie czasu warszawskiego przesuwa okno o 1–2 h do przodu
// – dlatego zadanie dzienne powinno odejmować margines (np. 2 h) od ostatniego udanego uruchomienia;
// upsert po `eli` jest idempotentny, więc ponowne pobranie tych samych aktów nic nie psuje.

export const ELI_TIME_ZONE = 'Europe/Warsaw';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ELI_TIME_ZONE,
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
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const get = (k: string): number => {
    const v = parts[k];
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

/** Date → 'yyyy-MM-ddTHH:mm:ss' w czasie Europe/Warsaw (format parametru `since`). */
export function formatEliDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new RangeError('formatEliDateTime: nieprawidłowa data');
  const w = wallClockInWarsaw(date);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}`;
}

/** Przesunięcie Europe/Warsaw względem UTC w ms (3600000 zimą, 7200000 latem) dla chwili `utcMs`. */
function warsawOffsetMs(utcMs: number): number {
  const w = wallClockInWarsaw(new Date(utcMs));
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

const NAIVE_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * 'yyyy-MM-ddTHH:mm[:ss]' (czas Europe/Warsaw, bez strefy) → Date.
 * Godzina nieistniejąca (przestawienie na czas letni, np. 02:30) przesuwa się o godzinę do przodu;
 * godzina podwójna (powrót do zimowego) – bierzemy wcześniejszą chwilę (CEST).
 * Uwaga: wartości o nieprawidłowym kalendarzu (np. 2026-02-31) nie są odrzucane – Date.UTC je normalizuje.
 */
export function parseEliDateTime(value: string): Date {
  const m = NAIVE_RE.exec(value.trim());
  if (!m) throw new RangeError(`parseEliDateTime: nieobsługiwany format '${value}'`);
  const [, y, mo, d, h, mi, s] = m;
  const naiveUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? '0'));
  const normalized = `${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}`;
  const DAY = 24 * 3600_000;
  const offsetBefore = warsawOffsetMs(naiveUtc - DAY);
  const offsetAfter = warsawOffsetMs(naiveUtc + DAY);
  // Większy offset pierwszy → przy godzinie podwójnej wygrywa wcześniejsza chwila (CEST).
  const candidates = [...new Set([offsetBefore, offsetAfter])].sort((a, b) => b - a);
  for (const offset of candidates) {
    const instant = new Date(naiveUtc - offset);
    if (formatEliDateTime(instant) === normalized) return instant;
  }
  // Godzina nieistniejąca: interpretujemy ją z offsetem sprzed zmiany (wynik o godzinę później).
  return new Date(naiveUtc - offsetBefore);
}

/** changeDate z API → ISO 8601 UTC (do kolumny timestamptz). null/undefined/'' → null. */
export function eliDateTimeToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  return parseEliDateTime(value).toISOString();
}
