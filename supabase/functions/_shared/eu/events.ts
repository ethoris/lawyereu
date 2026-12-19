// Zdarzenia powiadomień o prawie UE: porównanie katalogu przed zapisem i po (skrypt eu:catalog).
// Pierwsze wczytanie katalogu nie tworzy zdarzeń – inaczej użytkownik dostałby tysiące „nowości”.

import type { EuActRow } from './catalog.ts';
import type { EuCaseRow } from './cases.ts';

export interface EuEventRow {
  event_key: string;
  kind: 'eu_published' | 'eu_consolidated' | 'eu_case';
  act_eli: string;
  payload: Record<string, unknown>;
}

/** CELLAR dopisuje akty z opóźnieniem do kilku tygodni; starsze pozycje to uzupełnienia archiwum, nie nowości. */
export const EU_NEW_ACT_DAYS = 45;
export const EU_NEW_CASE_DAYS = 90;

export interface EuStateBefore {
  /** eli → tj_eli z bazy. */
  acts: ReadonlyMap<string, string | null>;
  cases: ReadonlySet<string>;
}

const daysBefore = (now: Date, days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);

export function euEvents(
  before: EuStateBefore,
  acts: readonly EuActRow[],
  cases: readonly EuCaseRow[],
  watched: ReadonlySet<string>,
  now: Date,
): EuEventRow[] {
  const out: EuEventRow[] = [];
  if (before.acts.size > 0) {
    const since = daysBefore(now, EU_NEW_ACT_DAYS);
    for (const a of acts) {
      if (!before.acts.has(a.eli)) {
        if (a.topics.length > 0 && a.announcement_date !== null && a.announcement_date >= since) {
          out.push({ event_key: `eu_published:${a.eli}`, kind: 'eu_published', act_eli: a.eli, payload: {} });
        }
        continue;
      }
      const old = before.acts.get(a.eli) ?? null;
      if (watched.has(a.eli) && a.tj_eli && (old === null || a.tj_eli > old)) {
        out.push({
          event_key: `eu_consolidated:${a.eli}:${a.tj_announcement_date}`,
          kind: 'eu_consolidated',
          act_eli: a.eli,
          payload: { date: a.tj_announcement_date },
        });
      }
    }
  }
  if (before.cases.size > 0) {
    const since = daysBefore(now, EU_NEW_CASE_DAYS);
    for (const c of cases) {
      if (before.cases.has(c.celex) || c.judgment_date === null || c.judgment_date < since) continue;
      for (const eli of c.act_elis) {
        if (!watched.has(eli)) continue;
        out.push({
          event_key: `eu_case:${eli}:${c.celex}`,
          kind: 'eu_case',
          act_eli: eli,
          payload: { case_number: c.case_number, heading: c.heading, date: c.judgment_date },
        });
      }
    }
  }
  return out;
}
