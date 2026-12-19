import { describe, expect, it } from 'vitest';
import { readSampleText } from '../eli/test-helpers.ts';
import type { SaosJudgmentBase, SaosSearchParams, SaosSearchResult } from '../saos/client.ts';
import {
  actMentionPatterns,
  CASE_LAW_CACHE_TTL_MS,
  type CaseLawCache,
  type CaseLawResponse,
  cacheKey,
  getCaseLaw,
  judgmentFragment,
  leadFragment,
  parseCaseLawQuery,
  queryMentionPattern,
  saosPhrase,
  saosSearchParams,
  saosSearchUrl,
  toCaseLawItem,
  warsawDate,
} from './case-law.ts';

const prd = JSON.parse(readSampleText('data/samples/saos/all/search_ruchu_drogowego_1997_602.json')) as SaosSearchResult & {
  items: SaosJudgmentBase[];
};
const judgment = JSON.parse(readSampleText('data/samples/saos/all/judgment_557257_recheck.json')) as { data: SaosJudgmentBase };
const PRD_ACT = { eli: 'DU/1997/602', subject: 'Prawo o ruchu drogowym' };
const NOW = new Date('2026-12-19T06:00:00Z');

describe('parseCaseLawQuery', () => {
  it('poprawne parametry (GET)', () => {
    expect(parseCaseLawQuery(new URLSearchParams('eli=DU/1997/602&court=supreme&q=art.%2010&page=2'))).toEqual({
      eli: 'DU/1997/602',
      court: 'SUPREME',
      q: 'art. 10',
      page: 2,
    });
    expect(parseCaseLawQuery({ eli: 'DU/1997/602' })).toEqual({ eli: 'DU/1997/602', court: null, q: null, page: 0 });
  });
  it('błędy i granice', () => {
    expect(parseCaseLawQuery({ eli: 'MP/2026/1' })).toHaveProperty('error');
    expect(parseCaseLawQuery({ eli: 'DU/1997/602', court: 'ADMINISTRATIVE' })).toHaveProperty('error');
    expect(parseCaseLawQuery({ eli: 'DU/1997/602', page: '-1' })).toHaveProperty('error');
    expect(parseCaseLawQuery({ eli: 'DU/1997/602', page: '500' })).toMatchObject({ page: 99 });
  });
});

describe('parametry SAOS', () => {
  it('akt bazowy, od najnowszych, do dziś, 10 na stronę; fraza w cudzysłowie; sąd', () => {
    const p = saosSearchParams({ eli: 'DU/1997/602', court: 'SUPREME', q: 'art. 10', page: 1 }, { journalEntry: '1997/602' }, '2026-12-19');
    expect(p).toEqual({
      lawJournalEntryCode: '1997/602',
      sortingField: 'JUDGMENT_DATE',
      sortingDirection: 'DESC',
      judgmentDateTo: '2026-12-19',
      pageSize: 10,
      pageNumber: 1,
      courtType: 'SUPREME',
      all: '"art. 10"',
    });
    expect(saosSearchUrl(p)).toBe(
      'https://www.saos.org.pl/api/search/judgments?lawJournalEntryCode=1997%2F602&sortingField=JUDGMENT_DATE&sortingDirection=DESC&judgmentDateTo=2026-12-19&pageSize=10&pageNumber=1&courtType=SUPREME&all=%22art.+10%22',
    );
  });
  it('saosPhrase: jedno słowo bez zmian, fraza już w cudzysłowie bez zmian', () => {
    expect(saosPhrase('alkohol')).toBe('alkohol');
    expect(saosPhrase('"stan nietrzeźwości"')).toBe('"stan nietrzeźwości"');
    expect(saosPhrase('stan nietrzeźwości')).toBe('"stan nietrzeźwości"');
  });
  it('warsawDate – data w Polsce (po północy czasu polskiego)', () => {
    expect(warsawDate(new Date('2026-12-18T23:30:00Z'))).toBe('2026-12-19');
  });
  it('cacheKey bez wielkości liter frazy', () => {
    expect(cacheKey({ eli: 'DU/1997/602', court: null, q: 'Art. 10', page: 0 })).toBe('v1|DU/1997/602||art. 10|0');
  });
});

describe('fragment orzeczenia', () => {
  it('wzorce wzmianki o akcie: „poz. 602” i przedmiot w odmianie', () => {
    const [poz, subj] = actMentionPatterns(PRD_ACT);
    expect(poz!.test('Dz. U. z 1997 r. Nr 98, poz. 602')).toBe(true);
    expect(poz!.test('poz. 6021')).toBe(false);
    expect(subj!.test('ustawy z dnia 20 czerwca 1997 r. Prawo o ruchu drogowym')).toBe(true);
    expect(subj!.test('przepisów Prawa o ruchu drogowym')).toBe(true);
  });

  it('fraza: „art. 10” nie łapie „art. 100”; „art . 135” z podświetlenia SAOS', () => {
    const re = queryMentionPattern('art. 10')!;
    expect(re.test('na podstawie art. 100 ust. 1')).toBe(false);
    expect(re.test('art. 10 ust. 2')).toBe(true);
    expect(queryMentionPattern('"art. 135"')!.test('na podstawie art . 135 ust. 1')).toBe(true);
    expect(queryMentionPattern('  ')).toBeNull();
  });

  it('prawdziwe orzeczenia (SAOS, Prawo o ruchu drogowym): zwykły tekst ≤ 400 znaków', () => {
    const mentions = { query: null, act: actMentionPatterns(PRD_ACT) };
    for (const j of prd.items) {
      const f = judgmentFragment(j.textContent, mentions);
      expect(f).not.toBeNull();
      expect(f!.length).toBeLessThanOrEqual(400);
      expect(f).not.toMatch(/<[a-z/]/i);
    }
  });

  it('pełny tekst orzeczenia: fragment wokół wzmianki o akcie', () => {
    const f = judgmentFragment(judgment.data.textContent, { query: null, act: actMentionPatterns(PRD_ACT) });
    expect(f!.length).toBeLessThanOrEqual(400);
    expect(f).toMatch(/poz\.\s*602|ruchu drogowym/i);
  });

  it('fraza ma pierwszeństwo przed wzmianką o akcie', () => {
    const text = '<p>Wstęp. Prawo o ruchu drogowym (Dz. U. z 1997 r. Nr 98, poz. 602). Dalej art. 178a § 1 k.k.</p>';
    const f = judgmentFragment(text, { query: queryMentionPattern('art. 178a'), act: actMentionPatterns(PRD_ACT) });
    expect(f).toContain('art. 178a');
  });

  it('brak wzmianki → początek uzasadnienia; brak tekstu → null', () => {
    expect(judgmentFragment('<p>Sygn. akt II W 1/26</p><p>UZASADNIENIE</p><p>Sąd ustalił, co następuje.</p>', { query: null, act: [] })).toBe(
      '…UZASADNIENIE Sąd ustalił, co następuje.',
    );
    expect(judgmentFragment('', { query: null, act: [] })).toBeNull();
    const long = leadFragment('słowo '.repeat(200));
    expect(long!.length).toBeLessThanOrEqual(400);
    expect(long!.endsWith('…')).toBe(true);
  });

  it('toCaseLawItem – pola odpowiedzi law-case-law', () => {
    const item = toCaseLawItem(prd.items[0]!, { query: null, act: actMentionPatterns(PRD_ACT) });
    expect(item).toMatchObject({
      id: 557257,
      url: 'https://www.saos.org.pl/judgments/557257',
      court_type: 'COMMON',
      court_name: 'Sąd Rejonowy w Bełchatowie',
      case_numbers: ['II W 721/26'],
      judgment_date: '2026-12-15',
      judgment_type: 'REASONS',
      keywords: [],
    });
    expect(typeof item.fragment).toBe('string');
  });
});

describe('getCaseLaw – cache 24 h', () => {
  class MemCache implements CaseLawCache {
    data = new Map<string, { payload: CaseLawResponse; fetched_at: string }>();
    async get(key: string) {
      return this.data.get(key) ?? null;
    }
    async set(key: string, payload: CaseLawResponse) {
      this.data.set(key, { payload, fetched_at: payload.fetched_at });
    }
  }
  const future = { ...prd.items[0]!, id: 1, judgmentDate: '3013-12-04' };
  const saos = () => {
    const calls: SaosSearchParams[] = [];
    return {
      calls,
      search: async (p: SaosSearchParams): Promise<SaosSearchResult> => {
        calls.push(p);
        return { items: [...prd.items, future], info: { totalResults: 10175 } };
      },
    };
  };
  const q = { eli: 'DU/1997/602', court: null, q: null, page: 0 };

  it('pobiera z SAOS, odrzuca daty z przyszłości, zapisuje w cache; drugi raz z cache; po 24 h ponownie', async () => {
    const s = saos();
    const cache = new MemCache();
    const r = await getCaseLaw(q, { saos_code: '1997/602', subject: 'Prawo o ruchu drogowym' }, { saos: s, cache, now: () => NOW });
    expect(r).toMatchObject({ eli: 'DU/1997/602', total: 10175, page: 0, page_size: 10, fetched_at: NOW.toISOString() });
    expect(r.items.map((i) => i.id)).not.toContain(1);
    expect(r.items).toHaveLength(prd.items.length);
    expect(r.source_url).toContain('lawJournalEntryCode=1997%2F602');
    expect(s.calls[0]!.judgmentDateTo).toBe('2026-12-19');

    await getCaseLaw(q, null, { saos: s, cache, now: () => new Date(NOW.getTime() + 1000) });
    expect(s.calls).toHaveLength(1);
    await getCaseLaw(q, null, { saos: s, cache, now: () => new Date(NOW.getTime() + CASE_LAW_CACHE_TTL_MS + 1) });
    expect(s.calls).toHaveLength(2);
  });

  it('akt spoza katalogu – kod SAOS z ELI', async () => {
    const s = saos();
    await getCaseLaw({ ...q, eli: 'DU/1991/350' }, null, { saos: s, now: () => NOW });
    expect(s.calls[0]!.lawJournalEntryCode).toBe('1991/350');
  });
});
