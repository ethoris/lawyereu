// „Prawo” w trybie bez serwera: to samo, co RPC search_law / law_act / law_text i funkcje law-text / law-case-law
// (docs/decyzje/002-cale-prawo.md), na danych z src/data/mock/fixtures/law_*.json.

import { eliPdfUrl } from '../../lib/eli';
import { CONSTITUTION_ELI, foldPl, fragmentAround } from '../../lib/law';
import { CASE_LAW_PAGE_SIZE, DEFAULT_PAGE_SIZE, EU_CASES_PAGE_SIZE, type NewEuActsQuery } from '../repository';
import type {
  EuCasePage,
  EuCaseQuery,
  LawAct,
  LawActListItem,
  LawCaseLawPage,
  LawCaseLawQuery,
  LawSearchQuery,
  LawTextResult,
  WatchedLawInfo,
} from '../types';
import type { Fixtures } from './fixtures';

type LawRow = Fixtures['lawActs'][number];

/** Kolejność bez zapytania: Konstytucja, kodeksy, ustawy, reszta; potem nowsze. */
const rank = (a: LawRow): number => (a.eli === CONSTITUTION_ELI ? 0 : a.code_slug ? 1 : a.type === 'Ustawa' ? 2 : 3);

/** Akty UE nie mają daty ogłoszenia – liczy się data aktu (jak w RPC search_law). */
const dateOf = (a: LawRow): string => a.promulgation_date ?? a.announcement_date ?? '';

const newerFirst = (a: LawRow, b: LawRow): number =>
  dateOf(b).localeCompare(dateOf(a)) || b.year - a.year || b.position - a.position;

export function mockSearchLaw(data: Fixtures, q: LawSearchQuery): LawActListItem[] {
  const words = (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const kinds = q.kinds ?? ['base'];
  const query = words.join(' ');
  const rows = data.lawActs
    .filter((a) => !q.types || q.types.includes(a.type))
    .filter((a) => kinds.includes(a.kind))
    .filter((a) => !q.topic || a.topics.includes(q.topic))
    .filter((a) => words.every((w) => `${a.title} ${a.display_address ?? ''}`.toLowerCase().includes(w)))
    .sort((a, b) =>
      words.length > 0
        ? Number((b.display_address ?? '').toLowerCase().includes(query)) -
            Number((a.display_address ?? '').toLowerCase().includes(query)) ||
          Number(b.subject.toLowerCase().startsWith(query)) - Number(a.subject.toLowerCase().startsWith(query)) ||
          Number(b.type === 'Ustawa') - Number(a.type === 'Ustawa') ||
          newerFirst(a, b)
        : rank(a) - rank(b) || newerFirst(a, b),
    );
  const offset = q.offset ?? 0;
  return rows.slice(offset, offset + (q.limit ?? DEFAULT_PAGE_SIZE)).map((a) => listItem(data, a));
}

function listItem(data: Fixtures, a: LawRow): LawActListItem {
  return {
    eli: a.eli,
    title: a.title,
    subject: a.subject,
    type: a.type,
    status: a.status,
    kind: a.kind,
    display_address: a.display_address,
    promulgation_date: a.promulgation_date,
    entry_into_force: a.entry_into_force,
    tj_eli: a.tj_eli,
    code_slug: a.code_slug,
    has_text: Boolean(data.lawTexts[a.eli]),
  };
}

/** Jak select z law_acts w repozytorium Supabase (nowe akty UE z tematów, „Mój radar”). */
export function mockNewEuActs(data: Fixtures, q: NewEuActsQuery): LawActListItem[] {
  return data.lawActs
    .filter((a) => a.publisher === 'EU' && (a.announcement_date ?? '') >= q.since)
    .filter((a) => a.topics.some((t) => q.topics.includes(t)))
    .sort(newerFirst)
    .slice(0, q.limit)
    .map((a) => ({ ...listItem(data, a), announcement_date: a.announcement_date }));
}

/** Jak RPC eu_case_law: każde słowo w sygnaturze, nagłówku, stronach, wniosku albo hasłach. */
export function mockEuCases(data: Fixtures, eli: string, q: EuCaseQuery = {}): EuCasePage {
  const words = foldPl(q.q ?? '').split(/\s+/).filter((w) => w.length >= 2);
  const hits = (data.euCases[eli] ?? []).filter((c) => {
    const hay = foldPl([c.case_number, c.heading, c.parties, c.request, c.keywords].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
  });
  const offset = q.offset ?? 0;
  return { total: hits.length, items: hits.slice(offset, offset + (q.limit ?? EU_CASES_PAGE_SIZE)) };
}

export function mockLawAct(data: Fixtures, eli: string): LawAct | null {
  const row = data.lawActs.find((a) => a.eli === eli);
  if (!row) return null;
  const text = data.lawTexts[eli];
  return {
    ...row,
    text: text
      ? {
          status: 'done',
          source_eli: text.source_eli,
          source_kind: text.source_kind,
          format: text.format,
          source_url: text.source_url,
          fetched_at: text.fetched_at,
        }
      : null,
  };
}

/** Dane do listy obserwowanych (jak select z law_acts w repozytorium Supabase). */
export function watchedLawInfo(act: LawAct | null): WatchedLawInfo | null {
  return act ? { title: act.title, subject: act.subject, type: act.type, display_address: act.display_address } : null;
}

/**
 * Jak funkcja law-text: tekst w danych → ready; kodeks / Konstytucja (duże PDF-y) → deferred;
 * pozostałe akty – w danych przykładowych tekstu nie ma → unavailable.
 */
export function mockLawText(data: Fixtures, eli: string): LawTextResult {
  const text = data.lawTexts[eli];
  if (text) return { status: 'ready', text };
  const row = data.lawActs.find((a) => a.eli === eli);
  const pdf = eliPdfUrl(row?.tj_eli ?? eli);
  if (row && (row.code_slug || row.eli === CONSTITUTION_ELI)) return { status: 'deferred', pdf_url: pdf };
  return {
    status: 'unavailable',
    reason:
      row?.publisher === 'EU'
        ? 'W danych przykładowych jest tylko tekst rozporządzenia (WE) nr 561/2006.'
        : 'W danych przykładowych jest tylko tekst ustawy o pracowniczych ogrodach działkowych.',
    pdf_url: pdf,
  };
}

export function mockLawCaseLaw(data: Fixtures, eli: string, q: LawCaseLawQuery = {}): LawCaseLawPage {
  const set = data.lawCaseLaw[eli];
  const page = Math.max(0, q.page ?? 0);
  const phrase = q.q?.trim() || null;
  const row = data.lawActs.find((a) => a.eli === eli);
  const base = {
    eli,
    page,
    page_size: CASE_LAW_PAGE_SIZE,
    fetched_at: set?.fetched_at ?? new Date().toISOString(),
    source_url: set?.source_url ?? 'https://www.saos.org.pl',
  };
  if (!set) return { ...base, total: 0, items: [] };
  const filtered = set.items
    .filter((j) => !q.court || j.court_type === q.court)
    .filter((j) => !phrase || foldPl(j.text).includes(foldPl(phrase)));
  const mention = (text: string): string | null => {
    // jak w funkcji: fraza z zapytania, wzmianka o akcie („poz. 602”, przedmiot), inaczej początek tekstu
    const needles = [phrase, row ? `poz. ${row.position}` : null, row?.subject ?? null].filter(
      (n): n is string => Boolean(n),
    );
    const hit = needles.find((n) => foldPl(text).includes(foldPl(n)));
    return fragmentAround(text, hit ?? null);
  };
  return {
    ...base,
    // Bez filtrów – liczba z SAOS; z filtrami – tylko to, co jest w próbce.
    total: !q.court && !phrase ? set.total : filtered.length,
    items: filtered
      .slice(page * CASE_LAW_PAGE_SIZE, (page + 1) * CASE_LAW_PAGE_SIZE)
      .map(({ text, ...j }) => ({ ...j, fragment: mention(text) })),
  };
}
