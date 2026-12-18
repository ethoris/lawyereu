import { describe, expect, it } from 'vitest';

import {
  articlePathOf,
  baseArticlePath,
  codeByEli,
  codeEliForSlug,
  codeIsapUrl,
  isContentPath,
  parseProvisionQuery,
  pathToCitation,
  provisionPathFromRouteParam,
  provisionScreenPath,
  relativeCitation,
  withVariant,
} from './provisions';

describe('pathToCitation', () => {
  it('formats paths like the backend', () => {
    expect(pathToCitation('art=22^1/par=1/pkt=2')).toBe('art. 22¹ § 1 pkt 2');
    expect(pathToCitation('art=94^3a')).toBe('art. 94³ᵃ');
    expect(pathToCitation('art=94^3@future/par=4')).toBe('art. 94³ § 4 (brzmienie przyszłe)');
    expect(pathToCitation('art=3/ust=1/pkt=2/lit=a')).toBe('art. 3 ust. 1 pkt 2 lit. a');
    expect(pathToCitation('dzial=PIERWSZY')).toBe('dzial=PIERWSZY');
  });

  it('relativeCitation names the part of the article', () => {
    expect(relativeCitation('art=22')).toBe('cały artykuł');
    expect(relativeCitation('art=22/par=1^1')).toBe('§ 1¹');
    expect(relativeCitation('art=94^3@future/par=4/pkt=2')).toBe('§ 4 pkt 2');
  });
});

describe('article paths', () => {
  it('extracts the article and strips the variant', () => {
    expect(articlePathOf('art=94^3@future/par=1')).toBe('art=94^3@future');
    expect(baseArticlePath('art=94^3@future/par=1')).toBe('art=94^3');
    expect(baseArticlePath('art=22')).toBe('art=22');
    expect(withVariant('art=94^3/par=2', true)).toBe('art=94^3@future/par=2');
    expect(withVariant('art=94^3@future/par=2', false)).toBe('art=94^3/par=2');
  });

  it('validates content paths', () => {
    expect(isContentPath('art=22^1/par=1')).toBe(true);
    expect(isContentPath('art=94^3@future/par=4/pkt=7')).toBe(true);
    expect(isContentPath('dzial=PIERWSZY')).toBe(false);
    expect(isContentPath("art=1'; drop")).toBe(false);
  });
});

describe('screen paths', () => {
  it('round-trips through the route param', () => {
    const href = provisionScreenPath('kp', 'art=22^1/par=1');
    expect(href).toBe('/kodeks/kp/art%3D22%5E1/par%3D1');
    const segments = href.split('/').slice(3);
    expect(provisionPathFromRouteParam(segments)).toBe('art=22^1/par=1');
    // Expo Router zwykle podaje już zdekodowane segmenty
    expect(provisionPathFromRouteParam(['art=94^3@future'])).toBe('art=94^3@future');
    expect(provisionPathFromRouteParam('art=22/par=1')).toBe('art=22/par=1');
  });

  it('rejects junk', () => {
    expect(provisionPathFromRouteParam(undefined)).toBeNull();
    expect(provisionPathFromRouteParam(['%E0%A4%A'])).toBeNull();
    expect(provisionPathFromRouteParam(['dzial=I'])).toBeNull();
  });
});

describe('parseProvisionQuery', () => {
  it.each([
    ['22', 'art=22'],
    ['22¹', 'art=22^1'],
    ['art. 94', 'art=94'],
    ['Art. 94³ᵃ', 'art=94^3a'],
    ['art 18^3a', 'art=18^3a'],
    ['art. 22(1)', 'art=22^1'],
    ['art. 22 § 1', 'art=22/par=1'],
    ['art. 22 §1¹', 'art=22/par=1^1'],
    ['art. 22§1', 'art=22/par=1'],
    ['22 par. 2', 'art=22/par=2'],
    ['art. 3 ust. 1 pkt 2 lit. a)', 'art=3/ust=1/pkt=2/lit=a'],
    ['art. 3 ust. 1 pkt 2) lit. b', 'art=3/ust=1/pkt=2/lit=b'],
    ['ARTYKUŁ 41a', 'art=41a'],
    ['  art.   30  ', 'art=30'],
  ])('%s → %s', (q, path) => {
    expect(parseProvisionQuery(q)).toBe(path);
  });

  it.each(['urlop wypoczynkowy', '2 lata', 'art.', '§ 1', '', 'art. 22 urlop', 'mobbing'])('„%s” is not a number', (q) => {
    expect(parseProvisionQuery(q)).toBeNull();
  });
});

describe('codeIsapUrl', () => {
  it('links base acts of codes', () => {
    expect(codeIsapUrl('DU/1974/141')).toBe('https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU19740240141');
    expect(codeIsapUrl('DU/2026/1')).toBeNull();
  });

  it('resolves slugs', () => {
    expect(codeEliForSlug('kpc')).toBe('DU/1964/296');
    expect(codeEliForSlug('KP')).toBe('DU/1974/141');
    expect(codeEliForSlug('xx')).toBeNull();
    expect(codeEliForSlug(undefined)).toBeNull();
    expect(codeByEli('DU/1974/141')).toEqual({ slug: 'kp', name: 'Kodeks pracy' });
    expect(codeByEli('DU/2026/1245')).toBeNull();
  });
});
