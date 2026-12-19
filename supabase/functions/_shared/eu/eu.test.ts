import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EU_ALIASES } from './aliases.ts';
import { caseNumber, euCaseRow, parseCaseTitle } from './cases.ts';
import {
  celexOf,
  cleanEuTitle,
  euActRow,
  euKind,
  euNumber,
  euSubject,
  euTopics,
  fetchKeyset,
  fetchRanges,
  inForceActsQuery,
  latestConsolidated,
} from './catalog.ts';
import { CellarClient, parseSparqlResults, type SparqlRow } from './client.ts';
import { euEvents } from './events.ts';
import { euHtmlToText, GRAPHIC_MARK } from './html-text.ts';
import { loadEuText } from './text-source.ts';

const sample = (name: string): string =>
  readFileSync(new URL(`../../../../data/samples/eurlex/${name}`, import.meta.url), 'utf8');
const NOW = new Date('2026-12-19T06:00:00Z');
const RT = 'http://publications.europa.eu/resource/authority/resource-type/';

const T561 =
  'Rozporządzenie (WE) nr\u00a0561/2006 Parlamentu Europejskiego i\u00a0Rady z\u00a0dnia 15\u00a0marca 2006\u00a0r. w\u00a0sprawie harmonizacji niektórych przepisów socjalnych odnoszących się do transportu drogowego (Tekst mający znaczenie dla EOG)  - Deklaracja';

describe('tytuł aktu UE', () => {
  it('czyści tytuł i wydziela przedmiot', () => {
    expect(cleanEuTitle(T561)).toBe(
      'Rozporządzenie (WE) nr 561/2006 Parlamentu Europejskiego i Rady z dnia 15 marca 2006 r. w sprawie harmonizacji niektórych przepisów socjalnych odnoszących się do transportu drogowego',
    );
    expect(euSubject(T561)).toBe(
      'w sprawie harmonizacji niektórych przepisów socjalnych odnoszących się do transportu drogowego',
    );
    expect(euSubject('Rozporządzenie (WE) nr 1760/2000 Parlamentu Europejskiego i Rady z 17 lipca 2000 r. ustanawiające system')).toBe('ustanawiające system');
    expect(euSubject('Rozporządzenie Rady (EWG) nr 1370/72 Z DNIA 27 CZERWCA 1972 R. zmieniające warunki')).toBe('zmieniające warunki');
    expect(euSubject('Dyrektywa Komisji 91/322/EWG z dnia 29 maja 1991 w sprawie wartości granicznych')).toBe('w sprawie wartości granicznych');
    expect(euSubject('Dyrektywa Rady z dnia 8 lipca 1996 r.')).toBe('Dyrektywa Rady z dnia 8 lipca 1996 r');
    expect(euSubject('Dyrektywa dotycząca portówTekst mający znaczenie dla EOG.')).toBe('Dyrektywa dotycząca portów');
  });

  it.each([
    [T561, '32006R0561', '(WE) nr 561/2006'],
    ['Dyrektywa Parlamentu Europejskiego i Rady (UE) 2020/1057 z dnia 15 lipca 2020 r. ustanawiająca', '32020L1057', '(UE) 2020/1057'],
    ['Dyrektywa 96/71/WE Parlamentu Europejskiego i Rady z dnia 16 grudnia 1996 r. dotycząca', '31996L0071', '96/71/WE'],
    ['Rozporządzenie Komisji (EWG) NR 12/90 z dnia 1 stycznia 1990 r. x', '31990R0012', '(EWG) nr 12/90'],
    ['Rozporządzenie Rady (WE, EURATOM) nr 5/2005 z dnia 1 stycznia 2005 r. x', '32005R0005', '(WE, Euratom) nr 5/2005'],
    // numer innego aktu w przedmiocie nie może stać się numerem tego aktu
    ['Dyrektywa Komisji z dnia 5 maja 1977 r. zmieniająca dyrektywę 70/156/EWG', '31977L0249', '77/249/EWG'],
  ])('numer: %s', (title, celex, expected) => {
    expect(euNumber(title, celex)).toBe(expected);
  });

  it('rodzaj: zmieniający / podstawowy', () => {
    expect(euKind('zmieniające rozporządzenie (WE) nr 561/2006')).toBe('amending');
    expect(euKind('w sprawie zmiany dyrektywy 1999/62/WE')).toBe('amending');
    expect(euKind('dotycząca zmiany dyrektywy 2009/16/WE')).toBe('amending');
    expect(euKind('w sprawie tachografów i uchylające rozporządzenie')).toBe('base');
  });
});

describe('katalog UE', () => {
  it('tematy z urzędowych kodów; klasyfikacja taryfowa nie trafia do logistyki', () => {
    expect(euTopics(['07204010', '05205000'], 'w sprawie x')).toEqual(['kierowcy', 'logistyka', 'praca']);
    expect(euTopics(['02301000'], 'dotyczące klasyfikacji niektórych towarów')).toEqual([]);
    expect(euTopics(['02100000'], 'zmieniające załącznik I do rozporządzenia w sprawie nomenklatury taryfowej')).toEqual([]);
    expect(euTopics(['02100000'], 'ustanawiające unijny kodeks celny')).toEqual(['logistyka']);
  });

  it('najnowsza wersja skonsolidowana, bez przyszłych', () => {
    const rows = parseSparqlResults(JSON.parse(sample('q_561_consolidated.json')));
    const m = latestConsolidated(rows.map((r) => r.celex ?? ''), '2026-12-19');
    expect(m.get('32006R0561')).toBe('02006R0561-20241231');
    expect(latestConsolidated(['02006R0561-20200820', '02006R0561-20241231'], '2024-12-30').get('32006R0561')).toBe('02006R0561-20200820');
  });

  it('wiersz law_acts', () => {
    const row = euActRow(
      { celex: '32006R0561', rtype: `${RT}REG`, date: '2006-03-15', eifs: '2007-04-11 2006-05-01', title: T561, dirs: 'http://x/fd_555/072040 052050' },
      new Map([['32006R0561', '02006R0561-20241231']]),
      NOW,
    );
    expect(row).toMatchObject({
      eli: 'EU/32006R0561',
      publisher: 'EU',
      year: 2006,
      position: 561,
      type: 'Rozporządzenie UE',
      kind: 'base',
      display_address: '(WE) nr 561/2006',
      entry_into_force: '2006-05-01',
      announcement_date: '2006-03-15',
      topics: ['kierowcy', 'logistyka', 'praca'],
      tj_eli: 'EU/02006R0561-20241231',
      tj_display: 'wersja skonsolidowana z 31.12.2024',
      tj_announcement_date: '2024-12-31',
    });
  });

  it('data wejścia w życie: błędna data sprzed wydania aktu ustępuje późniejszej, zaślepka 9999 odpada', () => {
    const base = { celex: '32022R2065', rtype: `${RT}REG`, title: 'Rozporządzenie (UE) 2022/2065 z dnia 19 października 2022 r. w sprawie usług', dirs: '' };
    expect(euActRow({ ...base, date: '2022-10-19', eifs: '2022-02-17 2022-11-16' }, new Map(), NOW)?.entry_into_force).toBe('2022-11-16');
    expect(euActRow({ ...base, date: '2022-10-19', eifs: '9999-12-31' }, new Map(), NOW)?.entry_into_force).toBeNull();
  });

  it('pomija akty bez polskiego tytułu i inne typy', () => {
    const r = { celex: '31992R0881', rtype: `${RT}REG`, date: '1992-03-26', dirs: '' };
    expect(euActRow(r, new Map(), NOW)).toBeNull();
    expect(euActRow({ ...r, title: 'Council Regulation (EEC) No 881/92' }, new Map(), NOW)).toBeNull();
    expect(euActRow({ ...r, rtype: `${RT}DEC`, title: 'Decyzja x' }, new Map(), NOW)).toBeNull();
  });

  it('CELEX z ELI; potoczne nazwy mają poprawne klucze', () => {
    expect(celexOf('EU/32006R0561')).toBe('32006R0561');
    expect(celexOf('EU/02006R0561-20241231')).toBe('02006R0561-20241231');
    expect(celexOf('DU/1997/602')).toBeNull();
    expect(celexOf('EU/32006R0561/x')).toBeNull();
    for (const k of Object.keys(EU_ALIASES)) expect(celexOf(`EU/${k}`)).toBe(k);
  });

  it('stronicowanie po kluczu i zakresy', async () => {
    const all = ['31999R0001', '32001R0001', '32012R0001', '32013R0001', '32020R0001'];
    const calls: string[] = [];
    const client = {
      sparql: async (q: string): Promise<SparqlRow[]> => {
        calls.push(q);
        const [after, before] = q.split('|') as [string, string];
        return all.filter((c) => c > after && c < (before || '4')).slice(0, 2).map((celex) => ({ celex }));
      },
    };
    const query = (a: string, b?: string) => `${a}|${b ?? ''}`;
    expect((await fetchKeyset(client, query, 'celex', 2)).map((r) => r.celex)).toEqual(all);
    const ranged = await fetchRanges(client, query, 'celex', 2, ['', '32012']);
    expect(ranged.map((r) => r.celex)).toEqual(all);
    expect(inForceActsQuery('32012', '32018')).toContain('str(?celex) > "32012" && str(?celex) < "32018"');
  });
});

describe('orzeczenia TSUE', () => {
  const rows = parseSparqlResults(JSON.parse(sample('q_561_cases.json')));

  it('19 orzeczeń do 561/2006 – każde z numerem, stronami i hasłami', () => {
    const out = rows.map((r) =>
      euCaseRow({ case: r.celex!, date: r.date!, ecli: r.ecli!, title: r.titlePL!, acts: '32006R0561 32014R0165 31985R3821' }, new Set(['EU/32006R0561']), NOW),
    );
    expect(out).toHaveLength(19);
    expect(out.every((c) => c && c.parties && c.keywords && c.request && c.act_elis.length === 1)).toBe(true);
    expect(out[0]).toMatchObject({
      celex: '62009CJ0554',
      ecli: 'ECLI:EU:C:2011:523',
      case_number: 'C-554/09',
      judgment_date: '2011-07-28',
      judgment_type: 'SENTENCE',
      heading: 'Wyrok Trybunału (pierwsza izba) z dnia 28 lipca 2011 r.',
      parties: 'Andreas Michael Seeger.',
      source_url: 'https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:62009CJ0554',
    });
    expect(out[0]!.keywords).toMatch(/^Transport drogowy - Obowiązek używania tachografu/);
    expect(out.filter((c) => c!.judgment_type === 'DECISION').map((c) => c!.case_number)).toEqual(['C-325/15', 'C-834/18']);
  });

  it('numery spraw i brak tytułu', () => {
    expect(caseNumber('62015TJ0123')).toBe('T-123/15');
    expect(parseCaseTitle(undefined).heading).toBeNull();
    const c = euCaseRow({ case: '61978CJ0173', date: '1979-05-29', acts: '31971R1408' }, new Set(['EU/31971R1408']), NOW);
    expect(c?.heading).toBe('Wyrok Trybunału z dnia 29 maja 1979 r.');
    expect(euCaseRow({ case: '61978CJ0173', acts: '31971R1408' }, new Set(), NOW)).toBeNull(); // akt spoza katalogu
    expect(euCaseRow({ case: '62015CC0245', acts: '31971R1408' }, new Set(['EU/31971R1408']), NOW)).toBeNull(); // opinia rzecznika
  });
});

describe('tekst aktu UE', () => {
  it('wersja skonsolidowana: artykuły, ustępy, litery, przypisy, bez znaczników zmian', () => {
    const r = euHtmlToText(sample('02006R0561-20241231_consolidated_pl_cellar.html'));
    const lines = r.cleanText.split('\n');
    expect(lines[0]).toBe('ROZPORZĄDZENIE (WE) NR 561/2006 PARLAMENTU EUROPEJSKIEGO I RADY');
    expect(lines[1]).toBe('z dnia 15 marca 2006 r.');
    const i = lines.indexOf('Artykuł 6');
    expect(lines.slice(i, i + 5)).toEqual([
      'Artykuł 6',
      '1. Dzienny czas prowadzenia pojazdu nie może przekroczyć 9 godzin.',
      'Jednakże dzienny czas prowadzenia pojazdu może zostać przedłużony do nie więcej niż 10 godzin nie częściej niż dwa razy w tygodniu.',
      '2. Tygodniowy czas prowadzenia pojazdu nie może przekroczyć 56 godzin i nie może skutkować przekroczeniem maksymalnego tygodniowego czasu pracy ustalonego w dyrektywie 2002/15/WE.',
      '3. Łączny czas prowadzenia pojazdu w ciągu dwóch kolejnych tygodni nie może przekroczyć 90 godzin.',
    ]);
    expect(lines).toContain('a) dwa regularne tygodniowe okresy odpoczynku; lub');
    expect(r.cleanText).not.toMatch(/[►▼◄]|nie ma mocy prawnej|zmienione przez/);
    expect(r.cleanText).toContain('nr 165/2014²⁾)'.replace(')', '')); // odnośnik przypisu jako indeks górny
    expect(r.footnotes.find((f) => f.label === '9')?.text).toBe('Dz.U. L 123 z 12.5.2016, s. 1.');
    expect(r.stats.articles).toBeGreaterThanOrEqual(30);
  });

  it('tekst z Dziennika Urzędowego: preambuła, litery z tabel, bez nagłówka Dziennika', () => {
    const r = euHtmlToText(sample('32006R0561_original_pl_cellar.html'));
    const lines = r.cleanText.split('\n');
    expect(lines[0]).toBe('ROZPORZĄDZENIE (WE) nr 561/2006 PARLAMENTU EUROPEJSKIEGO I RADY');
    expect(r.cleanText).not.toContain('Dziennik Urzędowy Unii Europejskiej');
    expect(lines.some((l) => l.startsWith('a) „przewóz drogowy” oznacza'))).toBe(true);
    expect(lines.some((l) => /^\(1\) /.test(l))).toBe(true);
    expect(r.footnotes.length).toBeGreaterThanOrEqual(12);
    expect(r.cleanText).toContain(GRAPHIC_MARK);
  });

  it('starszy HTML: przypisy [n], bez linii kresek', () => {
    const r = euHtmlToText(sample('32002R2004_legacy_pl.html'));
    expect(r.cleanText.split('\n')[0]).toBe('Rozporządzenie Komisji (WE) nr 2004/2002');
    expect(r.stats.articles).toBe(3);
    expect(r.footnotes).toHaveLength(7);
    expect(r.footnotes[0]).toMatchObject({ label: '1', text: 'Dz.U. L 282 z 1.11.1975, str. 1.' });
    expect(r.cleanText).toContain('rynku wieprzowiny¹⁾,');
    expect(r.cleanText).not.toMatch(/-{5}|\[1\]|TIFF|informacja prawna/);
    expect(r.cleanText).toContain(GRAPHIC_MARK);
  });

  it('nagłówek dokumentu w tabeli (lista zmian „►B”, logo Dziennika) nie trafia do tekstu', () => {
    const consolidated = euHtmlToText(
      '<body><p class="disclaimer">Dokument…</p><table><tr><td><p class="arrow"><a>►B</a></p></td><td><p class="title-doc-first">ROZPORZĄDZENIE NR 1</p></td></tr></table>' +
        '<p class="hd-modifiers">zmienione przez:</p><table><tr><td><p class="arrow">►M1</p></td><td><p class="title-fam-member-star">ROZPORZĄDZENIE NR 2</p></td><td><p class="toc-1">L 1</p></td></tr></table>' +
        '<p class="arrow">▼B</p><p class="title-doc-first">ROZPORZĄDZENIE NR 1</p><p class="norm">Treść</p></body>',
    );
    expect(consolidated.cleanText).toBe('ROZPORZĄDZENIE NR 1\nTreść');
    const journal = euHtmlToText(
      '<body><table><tr><td><img src="flag.gif"/></td><td><p class="oj-hd-ti">Dziennik Urzędowy</p></td><td><p class="oj-hd-lg">PL</p></td></tr></table><p class="oj-doc-ti">DYREKTYWA</p></body>',
    );
    expect(journal).toMatchObject({ cleanText: 'DYREKTYWA', stats: { graphics: 0 } });
  });

  it('pusty dokument', () => {
    expect(euHtmlToText('').cleanText).toBe('');
  });
});

describe('loadEuText', () => {
  const act = { eli: 'EU/32006R0561', tj_eli: 'EU/02006R0561-20241231' };
  const original = sample('32006R0561_original_pl_cellar.html');

  it('wersja skonsolidowana; brak → tekst z Dziennika; brak obu → failed', async () => {
    const cons = sample('02006R0561-20241231_consolidated_pl_cellar.html');
    const ok = await loadEuText(act, { cellar: { getPolishHtml: async (celex) => ({ celex, html: cons }) }, now: () => NOW });
    expect(ok).toMatchObject({ status: 'done', source_eli: act.tj_eli, source_kind: 'tj', source_url: 'http://publications.europa.eu/resource/celex/02006R0561-20241231' });
    const fb = await loadEuText(act, { cellar: { getPolishHtml: async (celex) => (celex.startsWith('3') ? { celex, html: original } : null) }, now: () => NOW });
    expect(fb).toMatchObject({ status: 'done', source_eli: act.eli, source_kind: 'act' });
    const none = await loadEuText(act, { cellar: { getPolishHtml: async () => null }, now: () => NOW });
    expect(none).toMatchObject({ status: 'failed', clean_text: null });
    expect(none.error).toContain('brak polskiego tekstu');
  });

  it('za duży plik → deferred, błąd sieci → failed', async () => {
    const big = await loadEuText(act, { cellar: { getPolishHtml: async (celex) => ({ celex, html: original }) }, maxHtmlBytes: 100, now: () => NOW });
    expect(big.status).toBe('deferred');
    const err = await loadEuText(act, { cellar: { getPolishHtml: async () => Promise.reject(new Error('CELLAR 503')) }, now: () => NOW });
    expect(err).toMatchObject({ status: 'failed', error: 'CELLAR 503' });
  });
});

describe('CellarClient', () => {
  it('XHTML, potem text/html; 404 w obu → null; 500 ponawia', async () => {
    const seen: string[] = [];
    const client = (statuses: number[]) =>
      new CellarClient({
        sleep: async () => {},
        fetch: async (_url, init) => {
          seen.push(new Headers(init?.headers).get('accept')!);
          const status = statuses.shift()!;
          return new Response(status === 200 ? '<p>x</p>' : 'brak', { status });
        },
      });
    expect((await client([404, 200]).getPolishHtml('32002R2004'))?.html).toBe('<p>x</p>');
    expect(seen).toEqual(['application/xhtml+xml', 'text/html']);
    expect(await client([404, 404]).getPolishHtml('32002R2004')).toBeNull();
    expect((await client([500, 200]).getPolishHtml('32002R2004'))?.html).toBe('<p>x</p>');
    await expect(client([403]).getPolishHtml('32002R2004')).rejects.toThrow('CELLAR 403');
    await expect(client([]).getPolishHtml('../x')).rejects.toThrow('CELEX');
  });
});

describe('zdarzenia powiadomień', () => {
  const row = (over: SparqlRow, cons = new Map<string, string>()) =>
    euActRow({ celex: '32026R0001', rtype: `${RT}REG`, date: '2026-12-10', title: 'Rozporządzenie (UE) 2026/1 z dnia 10 grudnia 2026 r. w sprawie x', dirs: '0720', ...over }, cons, NOW)!;
  const kase = euCaseRow({ case: '62025CJ0001', date: '2026-12-01', acts: '32006R0561' }, new Set(['EU/32006R0561']), NOW)!;

  it('pierwsze wczytanie nie tworzy zdarzeń', () => {
    expect(euEvents({ acts: new Map(), cases: new Set() }, [row({})], [kase], new Set(['EU/32006R0561']), NOW)).toEqual([]);
  });

  it('nowy akt z tematem, nowa wersja i orzeczenie do obserwowanego aktu', () => {
    const watchedAct = row({ celex: '32006R0561', date: '2006-03-15' }, new Map([['32006R0561', '02006R0561-20270101']]));
    const old = row({ celex: '32019R0001', date: '2019-01-01' });
    const before = { acts: new Map([['EU/32006R0561', 'EU/02006R0561-20241231']]), cases: new Set(['62009CJ0554']) };
    const events = euEvents(before, [row({}), watchedAct, old, row({ celex: '32026R0002', dirs: '' })], [kase], new Set(['EU/32006R0561']), NOW);
    expect(events.map((e) => e.event_key)).toEqual([
      'eu_published:EU/32026R0001',
      'eu_consolidated:EU/32006R0561:2027-01-01',
      'eu_case:EU/32006R0561:62025CJ0001',
    ]);
    // bez obserwujących – tylko zdarzenie do tematu
    expect(euEvents(before, [row({}), watchedAct], [kase], new Set(), NOW)).toHaveLength(1);
  });
});
