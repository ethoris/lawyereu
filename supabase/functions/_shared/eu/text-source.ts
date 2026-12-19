// Tekst aktu UE → wiersz `law_texts`: najnowsza wersja skonsolidowana (z naniesionymi zmianami), a gdy jej nie ma po
// polsku – tekst z Dziennika Urzędowego UE. Źródło: CELLAR (Urząd Publikacji UE). Bez paczek npm.

import type { LawActForText, LawTextRow } from '../law/text-source.ts';
import { celexOf } from './catalog.ts';
import { type CellarClient, celexUrl } from './client.ts';
import { EU_HTML_CLEANER_VERSION, euHtmlToText } from './html-text.ts';

export interface EuTextDeps {
  cellar: Pick<CellarClient, 'getPolishHtml'>;
  maxHtmlBytes?: number;
  now?: () => Date;
}

export async function loadEuText(act: Pick<LawActForText, 'eli' | 'tj_eli'>, deps: EuTextDeps): Promise<LawTextRow> {
  const now = (deps.now ?? (() => new Date()))().toISOString();
  const row = (sourceEli: string, extra: Partial<LawTextRow>): LawTextRow => ({
    eli: act.eli,
    status: 'failed',
    source_eli: sourceEli,
    source_kind: sourceEli === act.eli ? 'act' : 'tj',
    format: null,
    file_name: null,
    source_url: celexUrl(celexOf(sourceEli) ?? ''),
    size_bytes: null,
    cleaner_version: null,
    clean_text: null,
    footnotes: [],
    error: null,
    fetched_at: now,
    ...extra,
  });
  const sources = act.tj_eli ? [act.tj_eli, act.eli] : [act.eli];
  try {
    for (const source of sources) {
      const celex = celexOf(source);
      if (!celex) throw new RangeError(`Nieprawidłowy adres aktu UE: ${source}`);
      const doc = await deps.cellar.getPolishHtml(celex);
      if (!doc) continue;
      const size = new TextEncoder().encode(doc.html).length;
      if (deps.maxHtmlBytes !== undefined && size > deps.maxHtmlBytes) {
        return row(source, { status: 'deferred', format: 'html', size_bytes: size, error: `HTML ${size} B > ${deps.maxHtmlBytes} B – do przetworzenia offline` });
      }
      const parsed = euHtmlToText(doc.html);
      if (!parsed.cleanText.trim()) continue;
      return row(source, {
        status: 'done',
        format: 'html',
        file_name: celex,
        size_bytes: size,
        cleaner_version: EU_HTML_CLEANER_VERSION,
        clean_text: parsed.cleanText,
        footnotes: parsed.footnotes,
      });
    }
    return row(sources[0]!, { error: 'brak polskiego tekstu w formacie HTML w serwisie Urzędu Publikacji UE' });
  } catch (e) {
    return row(sources[0]!, { error: e instanceof Error ? e.message : String(e) });
  }
}
