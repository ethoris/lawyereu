import { describe, expect, it } from 'vitest';

import { notificationTargetPath, pushPlatform, pushStatusMessage, resolveProjectId, safeAppPath } from './push';

describe('notificationTargetPath – cel kliknięcia powiadomienia', () => {
  it('ścieżki wysyłane przez backend (notify/messages.ts)', () => {
    expect(notificationTargetPath({ url: '/act/DU/2026/1245', kind: 'act_published' })).toBe('/act/DU/2026/1245');
    expect(notificationTargetPath({ url: '/process/10/2557' })).toBe('/process/10/2557');
    expect(notificationTargetPath({ url: '/', kind: 'digest', count: 8 })).toBe('/');
    expect(notificationTargetPath({ url: '/process/9/8270-z' })).toBe('/process/9/8270-z');
    expect(notificationTargetPath({ url: '/prawo/EU/32006R0561', kind: 'eu_case' })).toBe('/prawo/EU/32006R0561');
  });

  it('odrzuca adresy spoza aplikacji i nieznane ścieżki', () => {
    for (const url of [
      'https://example.com',
      '//evil.example/act/DU/2026/1',
      'radarprzepisow://act/DU/2026/1',
      '/act/DU/2026/abc',
      '/act/../../etc',
      '/prawo/EU/../x',
      '/act/EU/32006R0561',
      '/process/10/2557/extra',
      '/admin',
      '',
    ]) {
      expect(safeAppPath(url)).toBeNull();
    }
    expect(notificationTargetPath(null)).toBeNull();
    expect(notificationTargetPath({ url: 42 })).toBeNull();
    expect(notificationTargetPath('url')).toBeNull();
  });

  it('ekrany statyczne', () => {
    expect(safeAppPath('/tematy')).toBe('/tematy');
    expect(safeAppPath(' /powiadomienia ')).toBe('/powiadomienia');
  });
});

describe('resolveProjectId', () => {
  it('kolejność: app.json → EAS Build → zmienna', () => {
    expect(resolveProjectId({ expoConfigExtra: { eas: { projectId: 'a' } }, easConfig: { projectId: 'b' }, env: 'c' })).toBe(
      'a',
    );
    expect(resolveProjectId({ expoConfigExtra: {}, easConfig: { projectId: 'b' }, env: 'c' })).toBe('b');
    expect(resolveProjectId({ env: ' c ' })).toBe('c');
  });

  it('brak → null (aplikacja pokazuje komunikat zamiast błędu)', () => {
    expect(resolveProjectId({})).toBeNull();
    expect(resolveProjectId({ expoConfigExtra: { eas: { projectId: '' } }, easConfig: null, env: '  ' })).toBeNull();
  });
});

describe('komunikaty i platforma', () => {
  it('pushStatusMessage', () => {
    expect(pushStatusMessage('off')).toBeNull();
    expect(pushStatusMessage('denied')).toContain('ustawieniach');
    expect(pushStatusMessage('error', 'brak sieci')).toBe('Nie udało się włączyć powiadomień: brak sieci');
    expect(pushStatusMessage('error')).toBe('Nie udało się włączyć powiadomień.');
  });

  it('pushPlatform', () => {
    expect(pushPlatform('android')).toBe('android');
    expect(pushPlatform('ios')).toBe('ios');
    expect(pushPlatform('web')).toBeNull();
  });
});
