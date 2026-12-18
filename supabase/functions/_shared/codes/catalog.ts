/**
 * Katalog kodeksów – ta sama lista co tabela `codes` (migracja 20261218100000_codes_explanations.sql).
 * Źródło adresów: data/sources.md, sekcja „Kodeksy” (zweryfikowane 2026-12-17).
 */

export interface CodeCatalogEntry {
  /** Akt bazowy (ELI). Aktualny tekst jednolity: references['Inf. o tekście jednolitym'] tego aktu. */
  codeEli: string
  slug: string
  name: string
  shortName: string
  /** SAOS `lawJournalEntryCode` (ROK/POZ) aktu bazowego. */
  journalEntry: string
}

export const CODES: readonly CodeCatalogEntry[] = [
  { codeEli: 'DU/1974/141', slug: 'kp', name: 'Kodeks pracy', shortName: 'KP', journalEntry: '1974/141' },
  { codeEli: 'DU/1964/93', slug: 'kc', name: 'Kodeks cywilny', shortName: 'KC', journalEntry: '1964/93' },
  { codeEli: 'DU/1997/553', slug: 'kk', name: 'Kodeks karny', shortName: 'KK', journalEntry: '1997/553' },
  { codeEli: 'DU/1971/114', slug: 'kw', name: 'Kodeks wykroczeń', shortName: 'KW', journalEntry: '1971/114' },
  { codeEli: 'DU/1964/59', slug: 'kro', name: 'Kodeks rodzinny i opiekuńczy', shortName: 'KRO', journalEntry: '1964/59' },
  { codeEli: 'DU/1964/296', slug: 'kpc', name: 'Kodeks postępowania cywilnego', shortName: 'KPC', journalEntry: '1964/296' },
  { codeEli: 'DU/1997/555', slug: 'kpk', name: 'Kodeks postępowania karnego', shortName: 'KPK', journalEntry: '1997/555' },
  {
    codeEli: 'DU/1960/168',
    slug: 'kpa',
    name: 'Kodeks postępowania administracyjnego',
    shortName: 'KPA',
    journalEntry: '1960/168',
  },
]

/** Wpis po slugu ('kp') lub ELI ('DU/1974/141'); brak → undefined. */
export function findCode(key: string): CodeCatalogEntry | undefined {
  const k = key.trim()
  return CODES.find((c) => c.slug === k.toLowerCase() || c.codeEli === k.toUpperCase())
}
