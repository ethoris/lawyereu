import { describe, expect, it } from 'vitest';

import { addDays } from '../../lib/dates';
import { RADAR_UPCOMING_DAYS, sinceTimestamp, STAGED_LOOKBACK_DAYS, upcomingEntries } from '../../lib/radar';
import { resolveDataSource } from '../config';
import { ACT_COLUMNS, PROCESS_COLUMNS } from '../types';
import { MockRepository } from './mockRepository';

const repo = new MockRepository();
const TODAY = '2026-12-18';

describe('MockRepository – Weszło', () => {
  it('tylko DU bez obwieszczeń, od najnowszego ogłoszenia', async () => {
    const acts = await repo.listActs({ limit: 100 });
    expect(acts.length).toBeGreaterThan(20);
    expect(acts.every((a) => a.publisher === 'DU' && a.type !== 'Obwieszczenie')).toBe(true);
    for (let i = 1; i < acts.length; i++) {
      expect((acts[i - 1]!.promulgation_date ?? '') >= (acts[i]!.promulgation_date ?? '')).toBe(true);
    }
    expect(acts[0]!.promulgation_date).toBe('2026-12-16');
  });

  it('stronicowanie i filtr tematu', async () => {
    const first = await repo.listActs({ limit: 5, offset: 0 });
    const second = await repo.listActs({ limit: 5, offset: 5 });
    expect(first).toHaveLength(5);
    expect(second[0]!.eli).not.toBe(first[4]!.eli);
    const podatki = await repo.listActs({ topic: 'podatki', limit: 100 });
    expect(podatki.length).toBeGreaterThan(0);
    expect(podatki.every((a) => a.topics.includes('podatki'))).toBe(true);
  });

  it('nowe z ostatnich 7 dni', async () => {
    const acts = await repo.listActs({ publishedSince: addDays(TODAY, -7), limit: 100 });
    expect(acts.every((a) => (a.promulgation_date ?? '') >= '2026-12-11')).toBe(true);
    expect(acts.map((a) => a.eli)).toContain('DU/2026/1713');
  });
});

describe('MockRepository – Mój radar: wchodzą w życie w ciągu 30 dni', () => {
  it('daty główne i etapowe w oknie, rosnąco', async () => {
    const candidates = await repo.listUpcomingActs({
      from: TODAY,
      to: addDays(TODAY, RADAR_UPCOMING_DAYS),
      stagedPublishedSince: addDays(TODAY, -STAGED_LOOKBACK_DAYS),
    });
    const items = upcomingEntries(candidates, TODAY);
    expect(items.length).toBeGreaterThan(5);
    expect(items.every((i) => i.event.date >= TODAY && i.event.date <= '2027-01-17')).toBe(true);
    const dates = items.map((i) => i.event.date);
    expect([...dates].sort()).toEqual(dates);
    // DU/2026/1680: data główna minęła (15.12), etap 29.12 jest w oknie
    expect(items.some((i) => i.act.eli === 'DU/2026/1680' && i.event.date === '2026-12-29')).toBe(true);
    // DU/2026/1609 wchodzi w życie dziś
    expect(items.some((i) => i.act.eli === 'DU/2026/1609' && i.event.date === TODAY)).toBe(true);
  });
});

describe('MockRepository – W drodze', () => {
  it('tylko projekty ustaw (BILL), od ostatniej zmiany', async () => {
    const bills = await repo.listBills();
    expect(bills.map((b) => b.number)).not.toContain('2557');
    expect(bills.every((b) => b.document_type_enum === 'BILL')).toBe(true);
    expect(bills[0]!.change_date! >= bills[bills.length - 1]!.change_date!).toBe(true);
  });

  it('ostatnio zmienione', async () => {
    const bills = await repo.listBills({ changedSince: sinceTimestamp(TODAY, 7) });
    expect(bills.map((b) => b.number).sort()).toEqual(['2007', '258']);
  });

  it('powiązanie projekt ↔ akt przez processes.eli', async () => {
    const process = await repo.getProcess(10, '258');
    expect(process?.eli).toBe('DU/2026/1686');
    const act = await repo.getAct(process!.eli!);
    expect(act?.title).toContain('ochronie przyrody');
    const back = await repo.listProcessesForAct('DU/2026/1686');
    expect(back.map((p) => p.number)).toContain('258');
  });

  it('etapy procesu w kolejności ordinal', async () => {
    const stages = await repo.listProcessStages(10, '3184');
    expect(stages.length).toBeGreaterThan(0);
    expect(stages.map((s) => s.ordinal)).toEqual(stages.map((_, i) => i + 1));
  });

  it('brakujące rekordy → null / pusta lista', async () => {
    expect(await repo.getAct('DU/1999/1')).toBeNull();
    expect(await repo.getProcess(10, '999999')).toBeNull();
    expect(await repo.listProcessStages(10, '999999')).toEqual([]);
  });
});

describe('resolveDataSource', () => {
  it('mock wymuszony zmienną', () => {
    expect(
      resolveDataSource({
        EXPO_PUBLIC_DATA_SOURCE: 'mock',
        EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'k',
      }),
    ).toEqual({ kind: 'mock', reason: 'forced' });
  });

  it('mock, gdy brak URL lub klucza', () => {
    expect(resolveDataSource({})).toEqual({ kind: 'mock', reason: 'missing-config' });
    expect(resolveDataSource({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' }).kind).toBe('mock');
  });

  it('supabase z kluczem anon albo publishable', () => {
    expect(
      resolveDataSource({ EXPO_PUBLIC_SUPABASE_URL: ' https://x.supabase.co ', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon' }),
    ).toEqual({ kind: 'supabase', url: 'https://x.supabase.co', anonKey: 'anon' });
    expect(
      resolveDataSource({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'pub' })
        .kind,
    ).toBe('supabase');
  });
});

describe('MockRepository – tekst aktu i opis projektu', () => {
  it('act_text: tekst z PDF dla dwóch aktów, null dla pozostałych', async () => {
    const text = await repo.getActText('DU/2026/1657');
    expect(text).toMatchObject({ eli: 'DU/2026/1657', text_type: 'O', file_name: 'D20261657.pdf', page_count: 6 });
    expect(text!.source_url).toBe('https://api.sejm.gov.pl/eli/acts/DU/2026/1657/text/O/D20261657.pdf');
    expect(text!.clean_text).toContain('Art. 5. Ustawa wchodzi w życie z dniem 1 marca 2027 r.');
    expect(text!.footnotes).toEqual([expect.objectContaining({ label: '1', page: 1 })]);
    expect(await repo.getActText('DU/2026/1713')).toBeNull();
  });

  it('wiersze mają tylko kolumny z bazy (ACT_COLUMNS / PROCESS_COLUMNS + kolumny wewnętrzne), projekty z opisem', async () => {
    const allowed = (columns: string, extra: string[]) => new Set([...columns.split(','), ...extra]);
    const actCols = allowed(ACT_COLUMNS, ['valid_from', 'has_html', 'has_pdf', 'topics_source']);
    const processCols = allowed(PROCESS_COLUMNS, ['topics_source']);
    const acts = await repo.listActs({ limit: 100 });
    expect(acts.flatMap((a) => Object.keys(a).filter((k) => !actCols.has(k)))).toEqual([]);
    const bills = await repo.listBills({ limit: 100 });
    expect(bills.flatMap((p) => Object.keys(p).filter((k) => !processCols.has(k)))).toEqual([]);
    expect(bills.filter((p) => p.description?.startsWith('projekt dotyczy')).length).toBeGreaterThanOrEqual(5);
  });
});
