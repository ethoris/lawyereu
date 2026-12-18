import { describe, expect, it } from 'vitest';

import type { CodeAmendment } from '../data/types';
import {
  actSubject,
  amendedArticleOps,
  amendedArticlesSummary,
  amendmentsCountLabel,
  amendmentsOfArticle,
  articleAmendmentNotice,
  articleCitation,
  articleNumberOfPath,
  groupAmendedArticles,
  isLinkableArticle,
  tocMarker,
  unresolvedAmendmentText,
} from './amendments';

// Kształt jak z RPC code_amendments (lokalna baza: KK – DU/2026/1466, art. 42 i 84).
const kk1466: CodeAmendment = {
  act_eli: 'DU/2026/1466',
  act_title:
    'Ustawa z dnia 8 października 2026 r. o zmianie ustawy - Prawo o ruchu drogowym oraz niektórych innych ustaw',
  act_date: '2026-10-08',
  announcement_date: '2026-11-06',
  entry_into_force: '2026-11-21',
  articles: [
    { article: '42', op: 'change', resolved: true },
    { article: '84', op: 'change', resolved: true },
  ],
  status: 'parsed',
  source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/1466',
  fetched_at: '2026-12-18T16:00:00+00:00',
};

const later: CodeAmendment = {
  ...kk1466,
  act_eli: 'DU/2026/1999',
  act_title: 'Ustawa z dnia 1 grudnia 2026 r. o zmianie ustawy – Kodeks karny',
  entry_into_force: '2027-01-01',
  articles: [
    { article: '42', op: 'repeal', resolved: true },
    { article: '607ya', op: 'add', resolved: true },
    { article: '18^3a', op: 'change', resolved: false },
    { article: '84', op: 'change', resolved: true },
  ],
};

describe('article numbers', () => {
  it('maps paths to amendment numbers and back to citations', () => {
    expect(articleNumberOfPath('art=22^1/par=1')).toBe('22^1');
    expect(articleNumberOfPath('art=94^3@future/par=2')).toBe('94^3');
    expect(articleCitation('18^3a')).toBe('art. 18³ᵃ');
    expect(articleCitation('607ya')).toBe('art. 607ya');
  });
});

describe('amendmentsOfArticle / amendedArticleOps', () => {
  const list = [kk1466, later];

  it('returns every act changing the article, in list order', () => {
    expect(amendmentsOfArticle(list, 'art=42/par=1').map((x) => [x.amendment.act_eli, x.op])).toEqual([
      ['DU/2026/1466', 'change'],
      ['DU/2026/1999', 'repeal'],
    ]);
    expect(amendmentsOfArticle(list, 'art=4')).toEqual([]);
    // '42' nie pasuje do '42a' ani '4'
    expect(amendmentsOfArticle(list, 'art=42a')).toEqual([]);
  });

  it('collects ops per article path', () => {
    const ops = amendedArticleOps(list);
    expect(ops.get('art=42')).toEqual(['change', 'repeal']);
    expect(ops.get('art=18^3a')).toEqual(['change']);
    expect(ops.has('art=1')).toBe(false);
  });

  it('labels TOC markers', () => {
    expect(tocMarker(['repeal']).text).toBe('uchylenie');
    expect(tocMarker(['change', 'repeal']).text).toBe('zmiana');
  });
});

describe('summaries', () => {
  it('groups articles: change → add → repeal', () => {
    expect(groupAmendedArticles(later.articles).map((g) => [g.verb, g.articles.map((a) => a.article)])).toEqual([
      ['zmienia', ['18^3a', '84']],
      ['dodaje', ['607ya']],
      ['uchyla', ['42']],
    ]);
    expect(amendedArticlesSummary(later.articles)).toBe('zmienia art. 18³ᵃ, 84; dodaje art. 607ya; uchyla art. 42');
    expect(amendedArticlesSummary([])).toBe('');
  });

  it('links only existing, resolved, non-added articles', () => {
    const exists = (p: string) => ['art=42', 'art=84', 'art=18^3a'].includes(p);
    expect(later.articles.map((a) => isLinkableArticle(a, exists))).toEqual([true, false, false, true]);
    expect(isLinkableArticle({ article: '999', op: 'change', resolved: true }, exists)).toBe(false);
  });

  it('explains unresolved statuses', () => {
    expect(unresolvedAmendmentText(kk1466)).toBeNull();
    expect(unresolvedAmendmentText({ ...kk1466, status: 'not_found', articles: [] })).toBe(
      'Nie rozpoznano zmienianych artykułów – sprawdź tekst aktu.',
    );
    expect(unresolvedAmendmentText({ ...kk1466, status: 'no_text', articles: [] })).toMatch(/^Nie mamy jeszcze tekstu/);
  });

  it('declines the count', () => {
    expect([1, 2, 4, 5, 12, 22, 25].map(amendmentsCountLabel)).toEqual([
      '1 nowelizacja',
      '2 nowelizacje',
      '4 nowelizacje',
      '5 nowelizacji',
      '12 nowelizacji',
      '22 nowelizacje',
      '25 nowelizacji',
    ]);
  });
});

describe('articleAmendmentNotice', () => {
  const tj = 'Dz.U. 2025 poz. 383';

  it('uses the act title as a lower-case subject with the Dz.U. address', () => {
    expect(actSubject(kk1466.act_title, kk1466.act_eli)).toEqual({
      text: 'ustawa z dnia 8 października 2026 r. o zmianie ustawy - Prawo o ruchu drogowym oraz niektórych innych ustaw (Dz.U. 2026 poz. 1466)',
      feminine: true,
    });
    expect(actSubject('Rozporządzenie X', 'DU/2026/5').text).toBe('akt „Rozporządzenie X” (Dz.U. 2026 poz. 5)');
  });

  it('future change: countdown and wording before the change', () => {
    const n = articleAmendmentNotice({ amendment: kk1466, op: 'change' }, '2026-11-07', tj);
    expect(n.kind).toBe('pending');
    expect(n.title).toBe('Zmiana w drodze');
    expect(n.text).toBe(
      'Ten artykuł zmienia ustawa z dnia 8 października 2026 r. o zmianie ustawy - Prawo o ruchu drogowym oraz niektórych innych ustaw (Dz.U. 2026 poz. 1466). ' +
        'Wchodzi w życie 21 listopada 2026 (za 14 dni). Tekst poniżej to brzmienie przed zmianą.',
    );
    expect(articleAmendmentNotice({ amendment: kk1466, op: 'change' }, '2026-11-20', tj).text).toContain('(jutro)');
    expect(articleAmendmentNotice({ amendment: kk1466, op: 'change' }, '2026-11-21', tj).title).toBe('Zmiana od dziś');
    expect(articleAmendmentNotice({ amendment: kk1466, op: 'change' }, '2026-11-21', tj).text).toContain(
      'Wchodzi w życie dziś (21 listopada 2026).',
    );
  });

  it('future repeal', () => {
    const n = articleAmendmentNotice({ amendment: later, op: 'repeal' }, '2026-12-18', tj);
    expect(n.title).toBe('Uchylenie w drodze');
    expect(n.text).toMatch(/^Ten artykuł uchyla ustawa z dnia 1 grudnia 2026 r\./);
    expect(n.text).toContain('Wchodzi w życie 1 stycznia 2027 (za 14 dni). Do tego dnia obowiązuje tekst poniżej.');
  });

  it('change already in force: the consolidated text does not include it', () => {
    const n = articleAmendmentNotice({ amendment: kk1466, op: 'change' }, '2026-12-18', tj);
    expect(n.kind).toBe('in_force');
    expect(n.title).toBe('Zmiana już obowiązuje');
    expect(n.text).toBe(
      'Ten artykuł zmieniła ustawa z dnia 8 października 2026 r. o zmianie ustawy - Prawo o ruchu drogowym oraz niektórych innych ustaw (Dz.U. 2026 poz. 1466), ' +
        `obowiązująca od 21 listopada 2026. Tekst poniżej (z tekstu jednolitego ${tj}) nie uwzględnia jeszcze tej zmiany – sprawdź akt zmieniający.`,
    );
    const repealed = articleAmendmentNotice({ amendment: later, op: 'repeal' }, '2027-02-01', null);
    expect(repealed.text).toMatch(/^Ten artykuł uchyliła ustawa/);
    expect(repealed.text).toContain('Tekst poniżej nie uwzględnia jeszcze uchylenia');
  });

  it('added article: its text is in the amending act', () => {
    const pending = articleAmendmentNotice({ amendment: later, op: 'add' }, '2026-12-18', tj);
    expect(pending.title).toBe('Nowy artykuł w drodze');
    expect(pending.text).toMatch(/^Artykuł o tym numerze dodaje ustawa/);
    expect(pending.text).toMatch(/Treść nowego artykułu jest w akcie zmieniającym\.$/);
    const inForce = articleAmendmentNotice({ amendment: later, op: 'add' }, '2027-02-01', tj);
    expect(inForce.title).toBe('Nowy artykuł już obowiązuje');
    expect(inForce.text).toContain('dodała ustawa');
    expect(inForce.text).toMatch(/Tekst jednolity Dz\.U\. 2025 poz\. 383 jeszcze go nie zawiera/);
  });

  it('masculine subject for non-statutes, unknown date', () => {
    const odd = { ...kk1466, act_title: 'Rozporządzenie X', entry_into_force: '2026-01-01' };
    expect(articleAmendmentNotice({ amendment: odd, op: 'change' }, '2026-12-18', null).text).toContain(
      'zmienił akt „Rozporządzenie X” (Dz.U. 2026 poz. 1466), obowiązujący od 1 stycznia 2026',
    );
    const n = articleAmendmentNotice({ amendment: { ...kk1466, entry_into_force: null }, op: 'change' }, '2026-12-18', tj);
    expect(n.kind).toBe('unknown');
    expect(n.text).toContain('Nie znamy daty wejścia w życie');
  });
});
