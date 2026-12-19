import { describe, expect, it } from 'vitest';
import { loadEliSample, loadSeedTopics } from '../eli/test-helpers.ts';
import type { EliAct, EliActList, EliSearchParams } from '../eli/types.ts';
import {
  actSubject,
  buildCatalog,
  buildTjMap,
  catalogStats,
  classifyKind,
  compareEli,
  fetchInForceList,
  isCatalogAct,
  lawActRow,
  referenceList,
  saosCode,
  staleElis,
} from './catalog.ts';

interface Fixture {
  ustawy: EliAct[];
  obwieszczenia: EliAct[];
}

const fixture = loadEliSample<Fixture>('all/law_catalog_fixture.json');
const byEli = (eli: string): EliAct => {
  const a = fixture.ustawy.find((x) => x.ELI === eli);
  if (!a) throw new Error(`brak ${eli} w próbce`);
  return a;
};
const topics = loadSeedTopics();
const NOW = new Date('2026-12-19T06:00:00Z');

describe('actSubject – prawdziwe tytuły z API ELI', () => {
  it.each([
    ['Ustawa z dnia 20 czerwca 1997 r. - Prawo o ruchu drogowym.', 'Prawo o ruchu drogowym'],
    ['Konstytucja Rzeczypospolitej Polskiej z dnia 2 kwietnia 1997 r.', 'Konstytucja Rzeczypospolitej Polskiej'],
    ['Ustawa z dnia 26 lipca 1991 r. o podatku dochodowym od osób fizycznych.', 'o podatku dochodowym od osób fizycznych'],
    ['Ustawa z dnia 26 czerwca 1974 r. - Kodeks pracy.', 'Kodeks pracy'],
    [
      'Ustawa z dnia 6 listopada 2026 r. zmieniająca ustawę o zmianie ustawy - Prawo oświatowe oraz niektórych innych ustaw',
      'zmieniająca ustawę o zmianie ustawy - Prawo oświatowe oraz niektórych innych ustaw',
    ],
    [
      'Rozporządzenie Ministra Zdrowia z dnia 1 grudnia 2026 r. zmieniające rozporządzenie w sprawie ogólnych warunków umów o udzielanie świadczeń opieki zdrowotnej',
      'zmieniające rozporządzenie w sprawie ogólnych warunków umów o udzielanie świadczeń opieki zdrowotnej',
    ],
    [
      'Rozporządzenie Ministra Energii oraz Ministra Klimatu i Środowiska z dnia 29 września 2026 r. w sprawie stypendiów sportowych',
      'w sprawie stypendiów sportowych',
    ],
    ['Dekret z dnia 19 lipca 1977 r. o amnestii.', 'o amnestii'],
    ['Dekret w przedmiocie amnestji z okazji otwarcia Sejmu Ustawodawczego.', 'w przedmiocie amnestji z okazji otwarcia Sejmu Ustawodawczego'],
    // zdublowana data w ISAP (DU/2010/1442)
    [
      'Ustawa z dnia 24 września 24 września 2010 r. o zmianie ustawy o podatku dochodowym od osób fizycznych',
      'o zmianie ustawy o podatku dochodowym od osób fizycznych',
    ],
    [
      'Oświadczenie rządowe z dnia 1 sierpnia 2023 r. w sprawie związania Rzeczypospolitej Polskiej Poprawkami',
      'w sprawie związania Rzeczypospolitej Polskiej Poprawkami',
    ],
    // bez nagłówka z datą – cały tytuł
    ['Wyrok Trybunału Konstytucyjnego z dnia 27 lutego 2024 r. sygn. akt SK 90/22', 'Wyrok Trybunału Konstytucyjnego z dnia 27 lutego 2024 r. sygn. akt SK 90/22'],
    [
      'Umowa między Rządem Rzeczypospolitej Polskiej a Rządem Republiki Greckiej o wzajemnej ochronie informacji niejawnych, sporządzona w Atenach dnia 13 września 2021 r.',
      'Umowa między Rządem Rzeczypospolitej Polskiej a Rządem Republiki Greckiej o wzajemnej ochronie informacji niejawnych, sporządzona w Atenach dnia 13 września 2021 r',
    ],
  ])('%s', (title, subject) => {
    expect(actSubject(title)).toBe(subject);
  });
});

describe('classifyKind', () => {
  it.each([
    ['Prawo o ruchu drogowym', 'base'],
    ['o podatku dochodowym od osób fizycznych', 'base'],
    ['o zmianie ustawy - Prawo o ruchu drogowym oraz ustawy o kierujących pojazdami', 'amending'],
    ['o zmianie niektórych ustaw w związku z deregulacją', 'amending'],
    ['zmieniająca ustawę o systemie oświaty', 'amending'],
    ['zmieniające rozporządzenie w sprawie stypendiów sportowych', 'amending'],
    ['zmieniający rozporządzenie w sprawie …', 'amending'],
    ['w sprawie zmiany rozporządzenia zmieniającego rozporządzenie w sprawie utworzenia Wydziałów', 'amending'],
    ['o ratyfikacji Umowy między Rzecząpospolitą Polską a Republiką Albanii', 'ratification'],
    ['w sprawie zmiany granic niektórych gmin', 'base'],
    ['o zmianach w organizacji', 'base'],
  ] as const)('%s → %s', (subject, kind) => {
    expect(classifyKind(subject)).toBe(kind);
  });

  it('pierwsza strona obwiązujących ustaw (500 najnowszych): kind zgodny z regułą ADR 002', () => {
    const page = loadEliSample<EliActList>('all/search_inforce_ustawy.json');
    const rows = page.items.filter(isCatalogAct).map((i) => ({ subject: actSubject(i.title), kind: classifyKind(actSubject(i.title)) }));
    expect(rows.length).toBeGreaterThan(100);
    for (const r of rows) {
      const amending = /^(o zmianie|zmieniając[aey])\b/i.test(r.subject);
      if (amending) expect(r.kind).toBe('amending');
      if (r.kind === 'base') expect(r.subject).not.toMatch(/^(o zmianie|zmieniając|o ratyfikacji)/i);
      // przedmiot nie zawiera już rodzaju aktu ani daty
      expect(r.subject).not.toMatch(/^Ustawa z dnia/);
    }
    const counts = catalogStats(page.items.filter(isCatalogAct).map((i) => lawActRow(i, new Map(), [], NOW)));
    expect(counts.Ustawa!.amending).toBeGreaterThan(counts.Ustawa!.base);
  });

  it('rozporządzenia (300 najnowszych) – przedmiot „w sprawie …” albo zmieniające', () => {
    const page = loadEliSample<EliActList>('all/search_inforce_rozporzadzenia.json');
    const subjects = page.items.filter(isCatalogAct).map((i) => actSubject(i.title));
    expect(subjects.length).toBeGreaterThan(200);
    for (const s of subjects) expect(s).toMatch(/^(w sprawie|zmieniając|o |w przedmiocie)/);
  });

  it('umowy, konwencje, traktaty, orzeczenia – zawsze base', () => {
    for (const f of ['umowy', 'konwencje', 'traktaty', 'orzeczenia']) {
      const page = loadEliSample<EliActList>(`all/search_inforce_${f}.json`);
      const kinds = new Set(page.items.filter(isCatalogAct).map((i) => classifyKind(actSubject(i.title))));
      expect([...kinds]).toEqual(['base']);
    }
  });
});

describe('isCatalogAct – filtr statusu i typu', () => {
  it('pomija akty objęte TJ, jednorazowe, uchylone; zostawia obowiązujące i z TJ', () => {
    expect(isCatalogAct(byEli('DU/1997/602'))).toBe(true); // akt posiada tekst jednolity
    expect(isCatalogAct(byEli('DU/1997/483'))).toBe(true);
    expect(isCatalogAct(byEli('DU/1990/431'))).toBe(false); // akt objęty tekstem jednolitym
    expect(isCatalogAct(byEli('DU/2026/1617'))).toBe(false); // akt jednorazowy
    expect(isCatalogAct(byEli('DU/1996/113'))).toBe(false); // uchylony
    expect(isCatalogAct({ ...byEli('DU/1997/602'), type: 'Obwieszczenie' })).toBe(false);
    expect(isCatalogAct({ ...byEli('DU/1997/602'), publisher: 'MP' })).toBe(false);
  });
});

describe('buildTjMap – najnowszy tekst jednolity', () => {
  const map = buildTjMap(fixture.obwieszczenia);

  it('Prawo o ruchu drogowym → DU/2024/1251 z nowelizacjami po TJ (posortowane po dacie)', () => {
    const tj = map.get('DU/1997/602')!;
    expect(tj.eli).toBe('DU/2024/1251');
    expect(tj.has_html).toBe(true);
    expect(tj.display).toBe('Dz.U. 2024 poz. 1251');
    expect(tj.announcement_date).toBe('2024-06-21');
    expect(tj.amendments_after.map((a) => a.eli)).toEqual([
      'DU/2025/820', 'DU/2025/1006', 'DU/2025/1676', 'DU/2025/1734', 'DU/2025/1843', 'DU/2025/1872', 'DU/2026/180', 'DU/2026/1466',
    ]);
  });

  it('kilka obwieszczeń dla jednego aktu → największe (rok, pozycja)', () => {
    expect(map.get('DU/2015/2274')!.eli).toBe('DU/2026/1367');
    expect(map.get('DU/1974/141')!.eli).toBe('DU/2026/1245');
  });

  it('obwieszczenie bez „Tekst jednolity dla aktu” nie trafia do mapy; Konstytucja nie ma TJ', () => {
    expect(map.has('DU/1997/483')).toBe(false);
    expect([...map.values()].some((t) => t.eli === 'DU/2026/1720')).toBe(false);
  });
});

describe('lawActRow / buildCatalog', () => {
  const rows = buildCatalog(fixture.ustawy, fixture.obwieszczenia, topics, NOW);
  const row = (eli: string) => rows.find((r) => r.eli === eli)!;

  it('tylko akty z katalogu, bez powtórzeń', () => {
    expect(rows.map((r) => r.eli).sort(compareEli)).toEqual([
      'DU/1974/141', 'DU/1991/350', 'DU/1997/483', 'DU/1997/602', 'DU/2010/1442', 'DU/2026/1728',
    ]);
  });

  it('Prawo o ruchu drogowym – pełny wiersz', () => {
    const r = row('DU/1997/602');
    expect(r).toMatchObject({
      publisher: 'DU',
      year: 1997,
      position: 602,
      subject: 'Prawo o ruchu drogowym',
      type: 'Ustawa',
      status: 'akt posiada tekst jednolity',
      kind: 'base',
      has_html: true,
      tj_eli: 'DU/2024/1251',
      tj_has_html: true,
      code_slug: null,
      saos_code: '1997/602',
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/1997/602',
      isap_url: 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU19970980602',
      fetched_at: NOW.toISOString(),
    });
    expect(r.amending_count).toBe(214);
    expect(r.executive_count).toBeGreaterThan(500);
    expect(r.tk_rulings.length).toBe(12);
    // ELI orzeczeń TK posortowane liczbowo
    expect(r.tk_rulings.map((t) => t.eli)).toEqual([...r.tk_rulings.map((t) => t.eli)].sort(compareEli));
    expect(r.amendments_after_tj).toHaveLength(8);
    expect(r.topics.length).toBeGreaterThan(0);
  });

  it('Konstytucja: bez TJ (amendments_after_tj = [], tj_has_html = null); kodeks pracy ma code_slug', () => {
    const k = row('DU/1997/483');
    expect(k.subject).toBe('Konstytucja Rzeczypospolitej Polskiej');
    expect(k.tj_eli).toBeNull();
    expect(k.tj_has_html).toBeNull();
    expect(k.amendments_after_tj).toEqual([]);
    expect(row('DU/1974/141').code_slug).toBe('kp');
    expect(row('DU/1974/141').subject).toBe('Kodeks pracy');
  });

  it('akt zmieniający ze statusem „obowiązujący” zostaje w katalogu jako amending', () => {
    expect(row('DU/2026/1728').kind).toBe('amending');
    expect(row('DU/2010/1442').kind).toBe('amending');
  });
});

describe('pomocnicze', () => {
  it('saosCode tylko dla Dziennika Ustaw', () => {
    expect(saosCode('DU/1997/602')).toBe('1997/602');
    expect(saosCode('MP/2026/12')).toBeNull();
  });

  it('referenceList: bez powtórzeń, z datą wygrywa, sortowanie po dacie, potem ELI liczbowo', () => {
    expect(
      referenceList([
        { id: 'DU/1999/1216' },
        { id: 'DU/1999/431' },
        { id: 'DU/2025/9', date: '2025-01-01' },
        { id: 'DU/2025/9', date: '2025-01-01' },
        { id: 'DU/1999/431', date: '1999-05-01' },
        { id: '' },
      ]),
    ).toEqual([
      { eli: 'DU/1999/431', date: '1999-05-01' },
      { eli: 'DU/2025/9', date: '2025-01-01' },
      { eli: 'DU/1999/1216', date: null },
    ]);
  });

  it('staleElis – tylko gdy wszystkie listy są pełne', () => {
    const fresh = buildCatalog(fixture.ustawy, [], [], NOW);
    expect(staleElis(['DU/1997/602', 'DU/1990/1'], fresh, true)).toEqual(['DU/1990/1']);
    expect(staleElis(['DU/1997/602', 'DU/1990/1'], fresh, false)).toEqual([]);
  });
});

describe('fetchInForceList – stronicowanie', () => {
  const all = fixture.ustawy;

  function fakeClient(pages: EliAct[][], totalCount: number) {
    const calls: EliSearchParams[] = [];
    return {
      calls,
      search: async (p: EliSearchParams): Promise<EliActList> => {
        calls.push(p);
        const page = pages[calls.length - 1] ?? [];
        return { count: page.length, offset: p.offset ?? 0, totalCount, items: page };
      },
    };
  }

  it('zbiera strony do totalCount, parametry jak w ADR 002', async () => {
    const c = fakeClient([all.slice(0, 4), all.slice(4)], all.length);
    const list = await fetchInForceList(c, 'Ustawa', { pageSize: 4 });
    expect(list.complete).toBe(true);
    expect(list.items).toHaveLength(all.length);
    expect(c.calls[0]).toEqual({ publisher: 'DU', type: 'Ustawa', inForce: true, limit: 4, offset: 0 });
    expect(c.calls[1]!.offset).toBe(4);
  });

  it('pusta strona przed totalCount → lista niepełna', async () => {
    const c = fakeClient([all.slice(0, 4), []], 100);
    const list = await fetchInForceList(c, 'Ustawa', { pageSize: 4 });
    expect(list.complete).toBe(false);
  });

  it('błąd HTTP przerywa (rzuca) – nie wolno wtedy usuwać aktów', async () => {
    const c = { search: async () => Promise.reject(new Error('ELI 503')) };
    await expect(fetchInForceList(c, 'Ustawa')).rejects.toThrow('ELI 503');
  });
});
