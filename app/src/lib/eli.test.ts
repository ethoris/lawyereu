import { describe, expect, it } from 'vitest';

import acts from '../data/mock/fixtures/acts.json';
import {
  actPath,
  eliDisplay,
  eliFromRouteParam,
  eliPdfUrl,
  eurLexUrl,
  isapUrlFromEli,
  isEuEli,
  parseEli,
  parseEuEli,
  processPath,
  sejmProcessPageUrl,
} from './eli';

describe('eliFromRouteParam', () => {
  it('segmenty trasy catch-all', () => {
    expect(eliFromRouteParam(['DU', '2026', '1245'])).toBe('DU/2026/1245');
  });

  it('napis z ukośnikami lub zakodowany', () => {
    expect(eliFromRouteParam('DU/2026/1245')).toBe('DU/2026/1245');
    expect(eliFromRouteParam('DU%2F2026%2F1245')).toBe('DU/2026/1245');
    expect(eliFromRouteParam('/du/2026/1245/')).toBe('DU/2026/1245');
  });

  it('odrzuca błędne', () => {
    expect(eliFromRouteParam(undefined)).toBeNull();
    expect(eliFromRouteParam(['DU', '2026'])).toBeNull();
    expect(eliFromRouteParam('XX/2026/1')).toBeNull();
    expect(eliFromRouteParam('%E0%A4%A')).toBeNull();
  });
});

describe('ścieżki i adresy', () => {
  it('ścieżki ekranów', () => {
    expect(actPath('DU/2026/1686')).toBe('/act/DU/2026/1686');
    expect(processPath(10, '258')).toBe('/process/10/258');
  });

  it('opis adresu publikacyjnego', () => {
    expect(eliDisplay('DU/2026/1686')).toBe('Dz.U. 2026 poz. 1686');
    expect(eliDisplay('MP/2026/1188')).toBe('M.P. 2026 poz. 1188');
    expect(eliDisplay('coś')).toBe('coś');
    expect(parseEli('DU/2026/1686')).toEqual({ publisher: 'DU', year: 2026, position: 1686 });
  });

  it('link ISAP z ELI zgadza się z isap_url wyliczonym przez backend z pola address', () => {
    for (const act of acts) {
      if (act.year >= 2012) expect(isapUrlFromEli(act.eli)).toBe(act.isap_url);
    }
    expect(isapUrlFromEli('DU/1974/141')).toBeNull();
  });

  it('strona procesu w Sejmie', () => {
    expect(sejmProcessPageUrl(10, '3159')).toBe('https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=3159');
  });
});

describe('akty UE (EU/<CELEX>)', () => {
  it('rozpoznaje akt i wersję skonsolidowaną, także z parametru trasy', () => {
    expect(parseEuEli('EU/32006R0561')).toEqual({ celex: '32006R0561', year: 2006, number: 561, kind: 'R', consolidated: null });
    expect(parseEuEli('EU/02006R0561-20241231')).toMatchObject({ celex: '02006R0561-20241231', consolidated: '2024-12-31' });
    expect(eliFromRouteParam(['EU', '32006R0561'])).toBe('EU/32006R0561');
    expect(eliFromRouteParam('eu/32006r0561')).toBe('EU/32006R0561');
    for (const bad of ['EU/561/2006', 'EU/32006R0561/x', 'EU/', 'DU/32006R0561', null]) expect(isEuEli(bad)).toBe(false);
    expect(parseEli('EU/32006R0561')).toBeNull();
  });

  it('numer tak, jak się go powołuje; ekran w „Prawie”; linki do EUR-Lex', () => {
    expect(eliDisplay('EU/32006R0561')).toBe('UE 561/2006');
    expect(eliDisplay('EU/02006R0561-20241231')).toBe('UE 561/2006');
    expect(eliDisplay('EU/32020R1055')).toBe('UE 2020/1055');
    expect(eliDisplay('EU/32006L0126')).toBe('UE 2006/126');
    expect(eliDisplay('EU/31985R3821')).toBe('UE 3821/85');
    expect(eliDisplay('EU/31996L0053')).toBe('UE 96/53');
    expect(actPath('EU/32006R0561')).toBe('/prawo/EU/32006R0561');
    expect(isapUrlFromEli('EU/32020R1055')).toBeNull();
    expect(eliPdfUrl('EU/32006R0561')).toBe('https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:32006R0561');
    expect(eurLexUrl('62023CJ0164')).toBe('https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:62023CJ0164');
  });
});

describe('eliPdfUrl', () => {
  it('plik PDF w API ELI', () => {
    expect(eliPdfUrl('DU/2026/1657')).toBe('https://api.sejm.gov.pl/eli/acts/DU/2026/1657/text.pdf');
    expect(eliPdfUrl('x')).toBeNull();
  });
});
