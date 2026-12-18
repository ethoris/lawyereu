// Przykładowe objaśnienie AI do trybu bez serwera (dane demonstracyjne). Napisane ręcznie wyłącznie na podstawie
// tekstu art. 22 Kodeksu pracy z tekstu jednolitego Dz.U. 2026 poz. 1245 (bez komentarzy prawniczych),
// w kształcie odpowiedzi funkcji `explain`. Ekran oznacza je jako przykład (`example: true`).

import { AI_EXPLANATION_LABEL, type ExplainResponse } from '../../lib/explain';
import { isapUrlFromEli } from '../../lib/eli';

export const EXAMPLE_EXPLANATIONS: readonly ExplainResponse[] = [
  {
    code_eli: 'DU/1974/141',
    path: 'art=22',
    citation: 'art. 22',
    code_name: 'Kodeks pracy',
    kind: 'ai',
    disclaimer: AI_EXPLANATION_LABEL,
    isap_url: isapUrlFromEli('DU/2026/1245'),
    content_hash: 'b1f682cacd4ac4a2a4eab684e64290c524410d2501eb2729af7b67b52f133538',
    summary:
      'Art. 22 Kodeksu pracy opisuje, czym jest stosunek pracy. Pracownik zobowiązuje się wykonywać pracę ' +
      'określonego rodzaju na rzecz pracodawcy, pod jego kierownictwem, w miejscu i czasie wyznaczonym przez ' +
      'pracodawcę, a pracodawca – zatrudniać go za wynagrodzeniem. Jeśli praca odbywa się w takich warunkach, ' +
      'jest to stosunek pracy bez względu na to, jak strony nazwały umowę.',
    key_points: [
      '§ 1: cechy stosunku pracy – praca określonego rodzaju, na rzecz pracodawcy, pod jego kierownictwem, w miejscu i czasie przez niego wyznaczonym, za wynagrodzeniem.',
      '§ 1¹: o tym, czy jest to stosunek pracy, decydują warunki wykonywania pracy, a nie nazwa umowy.',
      '§ 1²: nie można zastąpić umowy o pracę umową cywilnoprawną, jeśli praca jest wykonywana w warunkach z § 1.',
      '§ 2: pracownikiem może być osoba, która ukończyła 18 lat; osoba młodsza – na warunkach z działu dziewiątego.',
      '§ 3: osoba ograniczona w zdolności do czynności prawnych może sama nawiązać stosunek pracy; przedstawiciel ustawowy może go rozwiązać za zezwoleniem sądu opiekuńczego, gdy sprzeciwia się on dobru tej osoby.',
    ],
    terms: [
      {
        term: 'umowa cywilnoprawna',
        meaning: 'umowa zawierana na podstawie przepisów prawa cywilnego, a nie Kodeksu pracy (np. umowa zlecenia).',
      },
      {
        term: 'przedstawiciel ustawowy',
        meaning: 'osoba, która z mocy prawa działa w imieniu innej osoby, np. rodzic w imieniu dziecka.',
      },
      {
        term: 'sąd opiekuńczy',
        meaning: 'sąd rozstrzygający sprawy opiekuńcze, m.in. sprawy osób niepełnoletnich.',
      },
    ],
    references: ['§ 1', 'dział dziewiąty'],
    source: { tj_eli: 'DU/2026/1245', valid_from: '2026-09-01' },
    model: 'przykład – dane demonstracyjne',
    generated_at: '2026-12-18T12:00:00Z',
    cached: true,
    example: true,
  },
];
