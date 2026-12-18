import { describe, expect, it } from 'vitest';

import doc from '../../../docs/teksty-zastrzezen.md?raw';
import { ABOUT_DISCLAIMER, ABOUT_DISCLAIMER_TITLE, ABOUT_NEUTRALITY } from './aboutTexts';

/** Markdown bez pogrubień i łamania wierszy – porównujemy treść, nie formatowanie. */
const flat = (s: string): string => s.replace(/\*\*/g, '').replace(/\s+/g, ' ');

describe('teksty „O aplikacji” = docs/teksty-zastrzezen.md', () => {
  it('zastrzeżenie i neutralność słowo w słowo', () => {
    expect(flat(doc)).toContain(`${ABOUT_DISCLAIMER_TITLE} ${ABOUT_DISCLAIMER}`);
    expect(flat(doc)).toContain(`Neutralność. ${ABOUT_NEUTRALITY}`);
  });

  it('bez wzmianek o AI', () => {
    for (const t of [ABOUT_DISCLAIMER_TITLE, ABOUT_DISCLAIMER, ABOUT_NEUTRALITY]) {
      expect(t).not.toMatch(/\bAI\b|streszcz/i);
    }
  });
});
