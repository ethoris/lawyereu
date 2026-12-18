import { describe, expect, it } from 'vitest';

import acts from '../data/mock/fixtures/acts.json';
import { actPath, eliDisplay, eliFromRouteParam, eliPdfUrl, isapUrlFromEli, parseEli, processPath, sejmProcessPageUrl } from './eli';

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

describe('eliPdfUrl', () => {
  it('plik PDF w API ELI', () => {
    expect(eliPdfUrl('DU/2026/1657')).toBe('https://api.sejm.gov.pl/eli/acts/DU/2026/1657/text.pdf');
    expect(eliPdfUrl('x')).toBeNull();
  });
});
