import { describe, expect, it } from 'vitest';
import {
  actToRow,
  assignTopicsByKeywords,
  isapUrl,
  latestConsolidatedText,
  pickBestTextFile,
  referencesToRows,
  topicKeywords,
} from './map.ts';
import { loadEliList, loadEliSample, loadSeedTopics } from './test-helpers.ts';
import type { EliAct } from './types.ts';

const ustawa = loadEliSample('act_DU_2024_1562.json');
const rozporzadzenie = loadEliSample('act_DU_2024_474.json');
const obwieszczenie = loadEliSample('act_DU_2022_1225.json');
const kpOriginal = loadEliSample('kp_act_original_DU_1974_141.json');
const kpTj = loadEliSample('kp_tj_DU_2026_1245.json');
const kkTj = loadEliSample('tj_DU_2026_1342.json');

describe('actToRow', () => {
  it('ustawa DU/2024/1562', () => {
    const row = actToRow(ustawa);
    expect(row).toMatchObject({
      eli: 'DU/2024/1562',
      publisher: 'DU',
      year: 2024,
      position: 1562,
      title: expect.stringMatching(/^Ustawa z dnia 1 października 2024 r\./),
      type: 'Ustawa',
      status: 'obowiązujący',
      announcement_date: '2024-10-01',
      promulgation_date: '2024-10-21',
      entry_into_force: '2024-11-05',
      in_force: 'IN_FORCE',
      repeal_date: null,
      keywords: ['finansowanie', 'oświata i wychowanie', 'emerytury i renty'],
      has_html: true,
      has_pdf: true,
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1562',
      isap_url: 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20240001562',
      // changeDate '2026-12-01T09:47:07' (Europe/Warsaw, zima) → UTC
      change_date: '2026-12-01T08:47:07.000Z',
    });
    expect(row.raw).toBe(ustawa);
    expect(row).not.toHaveProperty('fetched_at');
    expect(row).not.toHaveProperty('topics');
  });

  it('rozporządzenie DU/2024/474 – uchylone, z repealDate', () => {
    const row = actToRow(rozporzadzenie);
    expect(row).toMatchObject({
      eli: 'DU/2024/474',
      type: 'Rozporządzenie',
      status: 'uznany za uchylony',
      entry_into_force: '2024-04-01',
      in_force: 'NOT_IN_FORCE',
      repeal_date: '2026-09-21',
      has_html: true,
      isap_url: 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20240000474',
    });
  });

  it('obwieszczenie DU/2022/1225 – bez entryIntoForce', () => {
    expect(obwieszczenie.entryIntoForce).toBeUndefined();
    const row = actToRow(obwieszczenie);
    expect(row.type).toBe('Obwieszczenie');
    expect(row.entry_into_force).toBeNull();
    expect(row.announcement_date).toBe('2022-04-15');
    expect(row.promulgation_date).toBe('2022-06-09');
  });

  it('tekst jednolity z 2026 r. – tylko PDF (has_html=false)', () => {
    const row = actToRow(kpTj);
    expect(row.has_html).toBe(false);
    expect(row.has_pdf).toBe(true);
    expect(row.entry_into_force).toBeNull();
  });

  it('akt sprzed 2012 r. z tomem – adres ISAP z numerem tomu', () => {
    expect(actToRow(kpOriginal).isap_url).toBe('https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU19740240141');
  });

  it('fetched_at tylko gdy podano', () => {
    expect(actToRow(ustawa, new Date('2026-12-17T05:00:00Z')).fetched_at).toBe('2026-12-17T05:00:00.000Z');
  });

  it('mapuje wszystkie elementy changes_acts.json (DU i MP)', () => {
    const list = loadEliList('changes_acts.json');
    const rows = list.items.map((a) => actToRow(a));
    expect(rows).toHaveLength(100);
    for (const row of rows) {
      expect(row.eli).toMatch(/^(DU|MP)\/\d{4}\/\d+$/);
      expect(row.change_date).toMatch(/Z$/);
      expect(row.isap_url).toMatch(/^https:\/\/isap\.sejm\.gov\.pl\/isap\.nsf\/DocDetails\.xsp\?id=W(DU|MP)\d{11}$/);
    }
    // 1 ze 100 elementów nie ma promulgation
    expect(rows.filter((r) => r.promulgation_date === null)).toHaveLength(1);
    const mp = rows.find((r) => r.publisher === 'MP');
    expect(mp?.isap_url).toContain('id=WMP');
  });
});

describe('isapUrl', () => {
  it('odrzuca pusty / dziwny adres', () => {
    expect(isapUrl('')).toBeNull();
    expect(isapUrl(undefined)).toBeNull();
    expect(isapUrl('DU/2026/1')).toBeNull();
  });
});

describe('referencesToRows', () => {
  it('ustawa: Akty uznane za uchylone + wykonawcze + zmienione, z datami', () => {
    const rows = referencesToRows(ustawa);
    expect(rows).toHaveLength(18 + 1 + 6);
    expect(rows).toContainEqual({
      from_eli: 'DU/2024/1562',
      to_eli: 'DU/2017/59',
      ref_type: 'Akty zmienione',
      art: null,
      ref_date: '2024-11-05',
    });
    expect(rows).toContainEqual({
      from_eli: 'DU/2024/1562',
      to_eli: 'MP/2026/1193',
      ref_type: 'Akty wykonawcze',
      art: null,
      ref_date: null,
    });
  });

  it('obwieszczenie: Podstawa prawna z art. ma pole art', () => {
    const rows = referencesToRows(obwieszczenie);
    expect(rows).toContainEqual({
      from_eli: 'DU/2022/1225',
      to_eli: 'DU/2000/718',
      ref_type: 'Podstawa prawna z art.',
      art: 'art. 16 ust. 3',
      ref_date: null,
    });
    expect(rows.map((r) => r.ref_type).sort()).toEqual([
      'Podstawa prawna',
      'Podstawa prawna z art.',
      'Tekst jednolity dla aktu',
      'Uchylenia wynikające z',
    ]);
  });

  it('deduplikuje jak unique (from_eli, to_eli, ref_type, art), woląc wpis z datą', () => {
    const act: EliAct = {
      ...ustawa,
      references: {
        'Akty zmienione': [{ id: 'DU/2020/1' }, { id: 'DU/2020/1', date: '2026-01-01' }, { id: 'DU/2020/1' }],
      },
    };
    expect(referencesToRows(act)).toEqual([
      { from_eli: 'DU/2024/1562', to_eli: 'DU/2020/1', ref_type: 'Akty zmienione', art: null, ref_date: '2026-01-01' },
    ]);
  });

  it('Kodeks pracy (akt bazowy) – wszystkie referencje', () => {
    const total = Object.values(kpOriginal.references).reduce((n, refs) => n + (refs?.length ?? 0), 0);
    expect(referencesToRows(kpOriginal)).toHaveLength(total);
  });
});

describe('latestConsolidatedText', () => {
  it('Kodeks pracy → DU/2026/1245 (lista w API nieposortowana)', () => {
    expect(latestConsolidatedText(kpOriginal)).toBe('DU/2026/1245');
  });

  it('pozostałe kodeksy zgodnie z tabelą w data/sources.md', () => {
    const expected: Record<string, string> = {
      'act_orig_DU_1964_93.json': 'DU/2026/795', // cywilny
      'act_orig_DU_1997_553.json': 'DU/2026/1342', // karny
      'act_orig_DU_1971_114.json': 'DU/2026/1372', // wykroczeń
      'act_orig_DU_1964_59.json': 'DU/2026/236', // rodzinny i opiekuńczy
      'act_orig_DU_1964_296.json': 'DU/2026/468', // postępowania cywilnego
      'act_orig_DU_1997_555.json': 'DU/2026/490', // postępowania karnego
      'act_orig_DU_1960_168.json': 'DU/2025/1691', // postępowania administracyjnego
    };
    for (const [file, tj] of Object.entries(expected)) {
      expect(latestConsolidatedText(loadEliSample(file)), file).toBe(tj);
    }
  });

  it('sortuje po (rok, pozycja), nie po kolejności ani tekstowo', () => {
    const act: EliAct = {
      ...kpOriginal,
      references: {
        'Inf. o tekście jednolitym': [{ id: 'DU/2025/999' }, { id: 'DU/2026/90' }, { id: 'DU/2026/1000' }, { id: 'DU/2026/200' }],
      },
    };
    expect(latestConsolidatedText(act)).toBe('DU/2026/1000');
  });

  it('brak tekstów jednolitych → null', () => {
    expect(latestConsolidatedText(ustawa)).toBeNull();
  });
});

describe('pickBestTextFile', () => {
  it('Kodeks karny DU/2026/1342 → U (tekst ujednolicony)', () => {
    expect(pickBestTextFile(kkTj)).toEqual({ type: 'U', fileName: 'D20261342Lj.pdf' });
  });

  it('Kodeks pracy DU/2026/1245 → T (brak U)', () => {
    expect(pickBestTextFile(kpTj)).toEqual({ type: 'T', fileName: 'D20261245L.pdf' });
  });

  it('akt bez T/U → O (nie H, nie I)', () => {
    expect(pickBestTextFile(rozporzadzenie)).toEqual({ type: 'O', fileName: 'D20240474.pdf' });
  });

  it('brak plików → null', () => {
    expect(pickBestTextFile({ ...ustawa, texts: [{ type: 'H', fileName: 'text.html' }] })).toBeNull();
  });
});

describe('assignTopicsByKeywords', () => {
  const topics = loadSeedTopics();

  it('seed.sql wczytany', () => {
    expect(topics.map((t) => t.slug)).toContain('praca');
    expect(topics.length).toBeGreaterThanOrEqual(10);
  });

  it("akt ze słowem 'kodeks pracy' → temat 'praca'", () => {
    expect(assignTopicsByKeywords(['kodeks pracy'], topics)).toEqual(['praca']);
  });

  it('tekst jednolity Kodeksu pracy → m.in. praca', () => {
    const slugs = assignTopicsByKeywords(topicKeywords(kpTj), topics);
    expect(slugs).toContain('praca');
    expect(slugs).toContain('karne'); // 'wykroczenia'
  });

  it('bez rozróżniania wielkości liter, ale dopasowanie dokładne', () => {
    expect(assignTopicsByKeywords(['  KODEKS PRACY '], topics)).toEqual(['praca']);
    expect(assignTopicsByKeywords(['inspekcja pracy'], topics)).toEqual(['praca']);
    expect(assignTopicsByKeywords(['prawo pracy'], topics)).toEqual([]);
    expect(assignTopicsByKeywords(['kodeks'], topics)).toEqual([]);
  });

  it('keywordsNames też się liczą (np. Inspekcja Pracy)', () => {
    const act: EliAct = { ...ustawa, keywords: [], keywordsNames: ['Inspekcja Pracy'] };
    expect(assignTopicsByKeywords(topicKeywords(act), topics)).toEqual(['praca']);
  });

  it('kolejność wg tematów, bez duplikatów', () => {
    const slugs = assignTopicsByKeywords(['podatki', 'praca', 'czas pracy', 'przedszkola'], topics);
    expect(slugs).toEqual(['praca', 'podatki', 'rodzina', 'edukacja']);
  });

  it('próbki aktów', () => {
    expect(assignTopicsByKeywords(topicKeywords(rozporzadzenie), topics)).toEqual(['mieszkanie']); // 'budowlane prawo'
    expect(assignTopicsByKeywords(topicKeywords(ustawa), topics)).toEqual(['emerytury', 'edukacja']);
    expect(assignTopicsByKeywords(topicKeywords(kkTj), topics)).toEqual(['karne']);
  });

  it('brak dopasowania → pusta lista', () => {
    expect(assignTopicsByKeywords(['finansowanie'], topics)).toEqual([]);
    expect(assignTopicsByKeywords([], topics)).toEqual([]);
  });
});
