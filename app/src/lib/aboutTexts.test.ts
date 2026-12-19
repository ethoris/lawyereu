import { describe, expect, it } from 'vitest';

import doc from '../../../docs/teksty-zastrzezen.md?raw';
import { EU_TEXT_NOTE } from './euLaw';
import { ABOUT_CASE_LAW, ABOUT_DISCLAIMER, ABOUT_DISCLAIMER_TITLE, ABOUT_NEUTRALITY } from './aboutTexts';

/** Markdown bez pogrubień i łamania wierszy – porównujemy treść, nie formatowanie. */
const flat = (s: string): string => s.replace(/\*\*|^> /gm, '').replace(/\s+/g, ' ');

describe('teksty „O aplikacji” = docs/teksty-zastrzezen.md', () => {
  it('zastrzeżenie i neutralność słowo w słowo', () => {
    expect(flat(doc)).toContain(`${ABOUT_DISCLAIMER_TITLE} ${ABOUT_DISCLAIMER}`);
    expect(flat(doc)).toContain(`Neutralność. ${ABOUT_NEUTRALITY}`);
    expect(flat(doc)).toContain(`Orzecznictwo. ${ABOUT_CASE_LAW}`);
    expect(flat(doc)).toContain(EU_TEXT_NOTE);
  });

  it('bez wzmianek o AI', () => {
    for (const t of [ABOUT_DISCLAIMER_TITLE, ABOUT_DISCLAIMER, ABOUT_NEUTRALITY, ABOUT_CASE_LAW]) {
      expect(t).not.toMatch(/\bAI\b|streszcz/i);
    }
  });
});
