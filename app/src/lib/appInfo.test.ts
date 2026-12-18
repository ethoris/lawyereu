import { describe, expect, it } from 'vitest';

import { isPlaceholderAddress, resolveAppInfo } from './appInfo';

describe('resolveAppInfo', () => {
  it('app.json extra + wersja', () => {
    const info = resolveAppInfo({
      extra: { privacyPolicyUrl: 'https://example.com/radar/polityka', contactEmail: 'kontakt@example.com' },
      version: '1.0.0',
    });
    expect(info).toEqual({
      privacyPolicyUrl: 'https://example.com/radar/polityka',
      contactEmail: 'kontakt@example.com',
      privacyPolicyIsPlaceholder: true,
      contactIsPlaceholder: true,
      version: '1.0.0',
    });
  });

  it('zmienne EXPO_PUBLIC_* mają pierwszeństwo', () => {
    const info = resolveAppInfo({
      extra: { privacyPolicyUrl: 'https://example.com/p', contactEmail: 'a@example.com' },
      env: { EXPO_PUBLIC_PRIVACY_POLICY_URL: 'https://radar.test/prywatnosc', EXPO_PUBLIC_CONTACT_EMAIL: 'biuro@radar.test' },
    });
    expect(info.privacyPolicyUrl).toBe('https://radar.test/prywatnosc');
    expect(info.privacyPolicyIsPlaceholder).toBe(false);
    expect(info.contactEmail).toBe('biuro@radar.test');
    expect(info.version).toBe('nieznana');
  });

  it('odrzuca adresy bez https i nieprawidłowe e-maile', () => {
    const info = resolveAppInfo({ extra: { privacyPolicyUrl: 'http://x.pl', contactEmail: 'brak' } });
    expect(info.privacyPolicyUrl).toBeNull();
    expect(info.contactEmail).toBeNull();
    expect(info.privacyPolicyIsPlaceholder).toBe(false);
  });

  it('isPlaceholderAddress', () => {
    expect(isPlaceholderAddress('https://www.example.org/x')).toBe(true);
    expect(isPlaceholderAddress('https://notexample.com/x')).toBe(false);
    expect(isPlaceholderAddress('ktos@radar.pl')).toBe(false);
  });
});
