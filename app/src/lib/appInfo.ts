// Ekran „O aplikacji”: adres polityki prywatności, kontakt, wersja. Wartości z app.json (expo.extra) albo
// ze zmiennych EXPO_PUBLIC_* (mają pierwszeństwo). To dane publiczne – bez sekretów.

export interface AppInfoSources {
  extra?: { privacyPolicyUrl?: unknown; contactEmail?: unknown } | null;
  env?: { EXPO_PUBLIC_PRIVACY_POLICY_URL?: string; EXPO_PUBLIC_CONTACT_EMAIL?: string };
  version?: string | null;
}

export interface AppInfo {
  privacyPolicyUrl: string | null;
  contactEmail: string | null;
  /** Adres zastępczy (example.com) – do podmiany przed publikacją w sklepie. */
  privacyPolicyIsPlaceholder: boolean;
  contactIsPlaceholder: boolean;
  version: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Domeny zarezerwowane na przykłady (RFC 2606) – oznaczają adres jeszcze nieuzupełniony. */
export function isPlaceholderAddress(value: string): boolean {
  return /(^|[@./])example\.(com|org|net)(\/|$)/i.test(value);
}

export function resolveAppInfo(src: AppInfoSources): AppInfo {
  const url = str(src.env?.EXPO_PUBLIC_PRIVACY_POLICY_URL) ?? str(src.extra?.privacyPolicyUrl);
  const privacyPolicyUrl = url && /^https:\/\//i.test(url) ? url : null;
  const mail = str(src.env?.EXPO_PUBLIC_CONTACT_EMAIL) ?? str(src.extra?.contactEmail);
  const contactEmail = mail && EMAIL_RE.test(mail) ? mail : null;
  return {
    privacyPolicyUrl,
    contactEmail,
    privacyPolicyIsPlaceholder: privacyPolicyUrl !== null && isPlaceholderAddress(privacyPolicyUrl),
    contactIsPlaceholder: contactEmail !== null && isPlaceholderAddress(contactEmail),
    version: str(src.version) ?? 'nieznana',
  };
}
