// Zmiany kodeksów po tekście jednolitym w trybie bez serwera (to samo, co RPC code_amendments).
//
// UWAGA: to dane ILUSTRACYJNE do pokazania interfejsu – akty o pozycjach Dz.U. 2026 poz. 9101–9104 nie istnieją
// (w prawdziwym Dzienniku Ustaw tak wysokich pozycji nie ma). Prawdziwe dane daje skrypt `npm run codes:amendments`
// w katalogu głównym repo (lista ISAP „Nowelizacje po tekście jednolitym” + rozpoznanie artykułów z tekstu aktu).
// Artykuły dobrane tak, żeby były we fragmencie Kodeksu pracy z danych przykładowych (art. 22, 30, 94³, 99).

import type { CodeAmendment } from '../types';

const FETCHED_AT = '2026-12-18T06:00:00+00:00';
const source = (eli: string) => `https://api.sejm.gov.pl/eli/acts/${eli}`;

const KP_AMENDMENTS: CodeAmendment[] = [
  {
    act_eli: 'DU/2026/9101',
    act_title: 'Ustawa z dnia 14 października 2026 r. o zmianie ustawy – Kodeks pracy oraz niektórych innych ustaw',
    act_date: '2026-10-14',
    announcement_date: '2026-10-30',
    entry_into_force: '2026-11-14',
    articles: [
      { article: '22', op: 'change', resolved: true },
      { article: '94^3', op: 'change', resolved: true },
    ],
    status: 'parsed',
    source_url: source('DU/2026/9101'),
    fetched_at: FETCHED_AT,
  },
  {
    act_eli: 'DU/2026/9103',
    act_title: 'Ustawa z dnia 27 listopada 2026 r. o zmianie ustawy – Kodeks pracy',
    act_date: '2026-11-27',
    announcement_date: '2026-12-10',
    entry_into_force: '2027-01-01',
    articles: [
      { article: '29^2', op: 'add', resolved: true },
      { article: '99', op: 'repeal', resolved: true },
    ],
    status: 'parsed',
    source_url: source('DU/2026/9103'),
    fetched_at: FETCHED_AT,
  },
  {
    act_eli: 'DU/2026/9102',
    act_title: 'Ustawa z dnia 20 listopada 2026 r. o zmianie ustawy – Kodeks pracy oraz ustawy o systemie ubezpieczeń społecznych',
    act_date: '2026-11-20',
    announcement_date: '2026-12-04',
    entry_into_force: '2027-03-01',
    articles: [
      { article: '22', op: 'change', resolved: true },
      { article: '30', op: 'change', resolved: true },
    ],
    status: 'parsed',
    source_url: source('DU/2026/9102'),
    fetched_at: FETCHED_AT,
  },
  {
    act_eli: 'DU/2026/9104',
    act_title: 'Ustawa z dnia 4 grudnia 2026 r. o zmianie niektórych ustaw w celu deregulacji prawa gospodarczego',
    act_date: '2026-12-04',
    announcement_date: '2026-12-15',
    entry_into_force: '2027-06-01',
    articles: [],
    status: 'not_found',
    source_url: source('DU/2026/9104'),
    fetched_at: FETCHED_AT,
  },
];

/** Wg code_eli; kodeksy bez wpisu – brak zmian po tekście jednolitym. */
export const mockCodeAmendments: Readonly<Record<string, CodeAmendment[]>> = {
  'DU/1974/141': KP_AMENDMENTS,
};

/** Kolejność jak w RPC: entry_into_force rosnąco (bez daty na końcu), potem act_eli. */
export function sortAmendments(list: readonly CodeAmendment[]): CodeAmendment[] {
  return [...list].sort((a, b) => {
    if (a.entry_into_force !== b.entry_into_force) {
      if (a.entry_into_force === null) return 1;
      if (b.entry_into_force === null) return -1;
      return a.entry_into_force.localeCompare(b.entry_into_force);
    }
    return a.act_eli.localeCompare(b.act_eli);
  });
}
