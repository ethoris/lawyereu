import { describe, expect, it } from 'vitest';

import { EU_LAW_TYPES } from '../../lib/euLaw';
import { CONSTITUTION_ELI } from '../../lib/law';
import { fixtures } from './fixtures';
import { MockRepository } from './mockRepository';

const repo = new MockRepository();

describe('katalog „Prawo” w danych przykładowych', () => {
  it('kształt wierszy wg kontraktu (law_acts)', () => {
    expect(fixtures.lawActs.length).toBeGreaterThan(40);
    for (const a of fixtures.lawActs) {
      expect(a.eli).toMatch(a.publisher === 'EU' ? /^EU\/3\d{4}[RL]\d{4}$/ : /^DU\/\d{4}\/\d+$/);
      expect(['base', 'amending', 'ratification']).toContain(a.kind);
      expect(a.subject.length).toBeGreaterThan(3);
      expect(a.subject).not.toMatch(/^Ustawa z dnia/);
      expect(Array.isArray(a.amendments_after_tj)).toBe(true);
    }
    const konst = fixtures.lawActs.find((a) => a.eli === CONSTITUTION_ELI)!;
    expect(konst.subject).toBe('Konstytucja Rzeczypospolitej Polskiej');
    const prd = fixtures.lawActs.find((a) => a.eli === 'DU/1997/602')!;
    expect(prd.subject).toBe('Prawo o ruchu drogowym');
    expect(prd.tj_eli).toBe('DU/2024/1251');
    expect(prd.amendments_after_tj).toHaveLength(8);
    expect(prd.tk_rulings).toHaveLength(12);
    expect(prd.saos_code).toBe('1997/602');
  });
});

describe('prawo UE w danych przykładowych', () => {
  it('wyszukiwanie po numerze i filtr typów', async () => {
    expect((await repo.searchLaw({ query: '561/2006' }))[0]!.eli).toBe('EU/32006R0561');
    const eu = await repo.searchLaw({ types: EU_LAW_TYPES, kinds: ['base', 'amending'] });
    expect(eu.length).toBe(10);
    expect(eu.every((a) => a.eli.startsWith('EU/'))).toBe(true);
  });

  it('orzeczenia TSUE: od najnowszych, stronicowane, z filtrem słów', async () => {
    const first = await repo.listEuCases('EU/32006R0561');
    expect(first.total).toBe(19);
    expect(first.items).toHaveLength(10);
    expect((await repo.listEuCases('EU/32006R0561', { offset: 10 })).items).toHaveLength(9);
    const hits = await repo.listEuCases('EU/32006R0561', { q: 'C-164/23' });
    expect(hits.items.map((c) => c.case_number)).toEqual(['C-164/23']);
    expect((await repo.listEuCases('EU/32009R1072')).total).toBe(0);
  });

  it('nowe akty z tematów i tytuły do powiadomień', async () => {
    const news = await repo.listNewEuActs({ topics: ['logistyka'], since: '2026-11-01', limit: 5 });
    expect(news.map((a) => a.eli)).toEqual(['EU/32026L2610']);
    expect(news[0]!.announcement_date).toBe('2026-11-25');
    expect((await repo.getLawTitles(['EU/32006R0561', 'EU/39999R0001'])).map((t) => t.display_address)).toEqual(['(WE) nr 561/2006']);
  });
});

describe('searchLaw', () => {
  it('bez zapytania: Konstytucja, kodeksy, potem ustawy od najnowszych; tylko akty bazowe', async () => {
    const list = await repo.searchLaw({ limit: 100 });
    expect(list[0]!.eli).toBe(CONSTITUTION_ELI);
    const codes = list.slice(1, 9);
    expect(codes.every((a) => a.code_slug !== null)).toBe(true);
    expect(list.every((a) => a.kind === 'base')).toBe(true);
    const rest = list.slice(9).filter((a) => a.type === 'Ustawa');
    const dates = rest.map((a) => a.promulgation_date ?? '');
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('zapytanie: wszystkie słowa w tytule, przedmiot od zapytania na początku', async () => {
    const list = await repo.searchLaw({ query: 'prawo o ruchu' });
    expect(list[0]!.eli).toBe('DU/1997/602');
    expect(await repo.searchLaw({ query: 'RUCHU drogowym', kinds: ['base', 'amending', 'ratification'] })).toHaveLength(3);
  });

  it('filtry typu i akty zmieniające', async () => {
    const rozp = await repo.searchLaw({ types: ['Rozporządzenie'], kinds: ['base'] });
    expect(rozp.length).toBeGreaterThan(0);
    expect(rozp.every((a) => a.type === 'Rozporządzenie' && a.kind === 'base')).toBe(true);
    const all = await repo.searchLaw({ kinds: ['base', 'amending'], limit: 200 });
    expect(all.some((a) => a.kind === 'amending')).toBe(true);
  });

  it('stronicowanie', async () => {
    const p1 = await repo.searchLaw({ limit: 10, offset: 0 });
    const p2 = await repo.searchLaw({ limit: 10, offset: 10 });
    expect(p1).toHaveLength(10);
    expect(p2[0]!.eli).not.toBe(p1[0]!.eli);
    expect(new Set([...p1, ...p2].map((a) => a.eli)).size).toBe(20);
  });
});

describe('getLawAct / getLawText', () => {
  it('akt z tekstem jednolitym w bazie', async () => {
    const act = await repo.getLawAct('DU/1981/58');
    expect(act!.text).toMatchObject({ status: 'done', source_eli: 'DU/1996/390', source_kind: 'tj', format: 'html' });
    const text = await repo.getLawText('DU/1981/58');
    expect(text.status).toBe('ready');
    if (text.status === 'ready') {
      expect(text.text.clean_text).toMatch(/^Tekst jednolity ustawy z dnia 6 maja 1981/);
      expect(text.text.footnotes.length).toBeGreaterThan(10);
    }
  });

  it('kodeks bez tekstu → deferred z PDF tekstu jednolitego; inny akt → unavailable; nieznany → null', async () => {
    expect(await repo.getLawText('DU/1964/93')).toEqual({
      status: 'deferred',
      pdf_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/795/text.pdf',
    });
    expect((await repo.getLawText('DU/1997/602')).status).toBe('unavailable');
    expect(await repo.getLawAct('DU/1990/1')).toBeNull();
  });
});

describe('listLawCaseLaw', () => {
  it('bez filtrów: liczba z SAOS, fragment ≤ 400 znaków, link do orzeczenia', async () => {
    const page = await repo.listLawCaseLaw('DU/1997/602');
    expect(page.total).toBe(10175);
    expect(page.items).toHaveLength(5);
    for (const j of page.items) {
      expect(j.url).toMatch(/^https:\/\/www\.saos\.org\.pl\/judgments\/\d+$/);
      expect(j.case_numbers.length).toBeGreaterThan(0);
      expect((j.fragment ?? '').length).toBeLessThanOrEqual(402);
    }
    expect(page.items[0]!.court_name).toBe('Sąd Rejonowy w Bełchatowie');
  });

  it('filtr sądu i frazy, strony', async () => {
    expect((await repo.listLawCaseLaw('DU/1997/602', { court: 'SUPREME' })).total).toBe(0);
    const phrase = await repo.listLawCaseLaw('DU/1997/602', { q: 'karty parkingowej' });
    expect(phrase.total).toBeGreaterThan(0);
    expect(phrase.items[0]!.fragment).toMatch(/karty parkingowej/);
    expect((await repo.listLawCaseLaw('DU/1997/602', { page: 1 })).items).toEqual([]);
    expect((await repo.listLawCaseLaw('DU/2026/1003')).total).toBe(0);
  });
});
