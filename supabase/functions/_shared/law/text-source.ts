// Tekst aktu z katalogu „Prawo” (ADR 002): wybór źródła i pobranie → wiersz `law_texts`.
//
// Źródło: najnowszy tekst jednolity (TJ, obwieszczenie) – jeśli jest; inaczej sam akt.
// Format: HTML z API ELI, jeśli jest (akty do 2024 r.) i zawiera treść; inaczej PDF – oryginał z Dziennika (O),
// potem kopia ISAP (T, U). Wyjątek: akt BEZ tekstu jednolitego, który był zmieniany (amending_count > 0) i ma
// tekst ujednolicony ISAP (U, „…Lj.pdf”) – bierzemy U, bo oryginał (O/HTML) nie zawiera zmian (np. Konstytucja).
//
// Używane przez Edge Function `law-text` (PDF do 600 KB – limit 2 s CPU) i skrypt `npm run law:texts` (bez limitu).
// Bez paczek npm: ekstraktor PDF (unpdf) jest wstrzykiwany. Tekst aktu prawnego nie jest przedmiotem prawa
// autorskiego (art. 4 pr. aut.) – zapisujemy go w całości, ze źródłem (URL) i datą pobrania.

import { PRECLEAN_VERSION, removeIsapStamps } from '../codes/preclean.ts';
import type { EliClient } from '../eli/client.ts';
import type { EliAct, EliTextType, TextFileRef } from '../eli/types.ts';
import { CLEANER_VERSION, cleanActText } from '../text/clean.ts';
import { type ExtractTextFn, extractPages } from '../text/extract.ts';
import { HTML_CLEANER_VERSION, htmlToActText } from './html-text.ts';
import { CONSTITUTION_ELI } from './catalog.ts';
import { celexOf } from '../eu/catalog.ts';
import type { CellarClient } from '../eu/client.ts';
import { loadEuText } from '../eu/text-source.ts';

/** PDF większy niż to nie zmieści się w limicie CPU Edge Function (jak DEFAULT_MAX_PDF_BYTES w kolejce). */
export const EDGE_MAX_PDF_BYTES = 600_000;
/** HTML: TJ Prawa o ruchu drogowym (4 MB) → ok. 130 ms w Node. Większe odkładamy do skryptu. */
export const EDGE_MAX_HTML_BYTES = 8_000_000;
/** Po nieudanej próbie Edge Function nie ponawia przez tyle czasu (chroni API ELI przed powtórkami). */
export const FAILED_RETRY_AFTER_MS = 6 * 60 * 60 * 1000;

const ELI_API = 'https://api.sejm.gov.pl/eli/acts/';

export type LawSourceKind = 'tj' | 'act';
export type LawTextFormat = 'html' | 'pdf';
export type LawTextStatus = 'done' | 'deferred' | 'failed';

/** Kolumny `law_acts` potrzebne do wyboru źródła. */
export interface LawActForText {
  eli: string;
  tj_eli: string | null;
  tj_has_html: boolean | null;
  has_html: boolean;
  amending_count: number;
}

export interface LawFootnote {
  label: string;
  page: number | null;
  pages: number[];
  text: string;
}

/** Wiersz `law_texts`. */
export interface LawTextRow {
  eli: string;
  status: LawTextStatus;
  source_eli: string;
  source_kind: LawSourceKind;
  format: LawTextFormat | null;
  file_name: string | null;
  source_url: string | null;
  size_bytes: number | null;
  cleaner_version: string | null;
  clean_text: string | null;
  footnotes: LawFootnote[];
  error: string | null;
  requested_at?: string | null;
  fetched_at: string;
}

/** Kształt `text` w odpowiedzi `law-text` i wynik RPC `law_text` (ADR 002). */
export interface LawTextPayload {
  eli: string;
  source_eli: string;
  source_kind: LawSourceKind;
  format: LawTextFormat | null;
  source_url: string | null;
  fetched_at: string;
  clean_text: string;
  footnotes: LawFootnote[];
}

export interface LawTextDeps {
  eli: Pick<EliClient, 'getAct' | 'getHtml' | 'downloadText'>;
  extractText: ExtractTextFn;
  /** Akty UE (eli 'EU/<CELEX>'); bez klienta akt UE kończy się błędem. */
  cellar?: Pick<CellarClient, 'getPolishHtml'>;
  /** Domyślnie bez limitu (skrypt). Edge Function: EDGE_MAX_PDF_BYTES. */
  maxPdfBytes?: number;
  maxHtmlBytes?: number;
  now?: () => Date;
}

export function htmlUrl(eli: string): string {
  return `${ELI_API}${eli}/text.html`;
}

export function fileUrl(eli: string, file: TextFileRef): string {
  return `${ELI_API}${eli}/text/${file.type}/${file.fileName}`;
}

/** Ogólny adres PDF aktu w API ELI (gdy nie znamy nazwy pliku) – ten sam, do którego linkuje HTML ISAP. */
export function genericPdfUrl(eli: string): string {
  return `${ELI_API}${eli}/text.pdf`;
}

/** Akt, którego tekst pokazujemy: najnowszy TJ albo sam akt. */
export function textSourceEli(act: Pick<LawActForText, 'eli' | 'tj_eli'>): string {
  return act.tj_eli ?? act.eli;
}

export interface PlannedSource {
  sourceEli: string;
  sourceKind: LawSourceKind;
  /** HTML jest w API (akt/TJ do 2024 r.). */
  html: boolean;
  /** Akt bez TJ, ale zmieniany – najpierw sprawdzić tekst ujednolicony U. */
  preferConsolidated: boolean;
}

export function plannedSource(act: LawActForText): PlannedSource {
  if (act.tj_eli) return { sourceEli: act.tj_eli, sourceKind: 'tj', html: act.tj_has_html === true, preferConsolidated: false };
  return { sourceEli: act.eli, sourceKind: 'act', html: act.has_html, preferConsolidated: act.amending_count > 0 };
}

const PDF_ORDER: readonly EliTextType[] = ['O', 'T', 'U'];
const PDF_ORDER_CONSOLIDATED: readonly EliTextType[] = ['U', 'O', 'T'];

/** Plik PDF do wyciągnięcia tekstu: O → T → U (albo U → O → T dla zmienianego aktu bez TJ). */
export function pickLawPdf(detail: Pick<EliAct, 'texts'>, preferConsolidated: boolean): TextFileRef | null {
  const order = preferConsolidated ? PDF_ORDER_CONSOLIDATED : PDF_ORDER;
  for (const type of order) {
    const f = (detail.texts ?? []).find((t) => t.type === type && typeof t.fileName === 'string' && /\.pdf$/i.test(t.fileName));
    if (f) return { type: f.type, fileName: f.fileName };
  }
  return null;
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Pobiera i czyści tekst aktu. Zwraca wiersz `law_texts` do zapisu:
 * 'done' (z tekstem), 'deferred' (plik za duży na ten proces – do skryptu offline) albo 'failed' (z błędem).
 * Nie rzuca – błąd sieci/parsowania trafia do `error`.
 */
export async function loadLawText(act: LawActForText, deps: LawTextDeps): Promise<LawTextRow> {
  if (celexOf(act.eli)) {
    if (!deps.cellar) throw new Error(`Brak klienta CELLAR dla aktu UE ${act.eli}`);
    return await loadEuText(act, { cellar: deps.cellar, maxHtmlBytes: deps.maxHtmlBytes, now: deps.now });
  }
  const now = deps.now ?? (() => new Date());
  const plan = plannedSource(act);
  const base = {
    eli: act.eli,
    source_eli: plan.sourceEli,
    source_kind: plan.sourceKind,
    footnotes: [] as LawFootnote[],
  };
  const failed = (error: string, extra: Partial<LawTextRow> = {}): LawTextRow => ({
    ...base,
    status: 'failed',
    format: null,
    file_name: null,
    source_url: null,
    size_bytes: null,
    cleaner_version: null,
    clean_text: null,
    error,
    fetched_at: now().toISOString(),
    ...extra,
  });

  let detail: EliAct | null = null;
  let htmlNote: string | null = null;
  try {
    // Zmieniany akt bez TJ: tekst ujednolicony ISAP (U) ma zmiany, oryginał (HTML/O) – nie.
    let file: TextFileRef | null = null;
    if (plan.preferConsolidated) {
      detail = await deps.eli.getAct(plan.sourceEli);
      const u = pickLawPdf(detail, true);
      if (u?.type === 'U') file = u;
    }

    if (!file && plan.html) {
      const html = await deps.eli.getHtml(plan.sourceEli);
      const maxHtml = deps.maxHtmlBytes ?? Number.POSITIVE_INFINITY;
      if (html.length > maxHtml) {
        return {
          ...base,
          status: 'deferred',
          format: 'html',
          file_name: 'text.html',
          source_url: htmlUrl(plan.sourceEli),
          size_bytes: html.length,
          cleaner_version: null,
          clean_text: null,
          error: `HTML ${html.length} B > ${maxHtml} B – do przetworzenia offline`,
          fetched_at: now().toISOString(),
        };
      }
      const parsed = html.trim() ? htmlToActText(html) : null;
      if (parsed && !parsed.incomplete && parsed.cleanText.trim()) {
        return {
          ...base,
          status: 'done',
          format: 'html',
          file_name: 'text.html',
          source_url: htmlUrl(plan.sourceEli),
          size_bytes: new TextEncoder().encode(html).length,
          cleaner_version: HTML_CLEANER_VERSION,
          clean_text: parsed.cleanText,
          footnotes: parsed.footnotes,
          error: null,
          fetched_at: now().toISOString(),
        };
      }
      htmlNote = parsed ? 'HTML bez treści aktu („patrz oryginał”)' : 'pusty HTML';
    }

    if (!file) {
      detail ??= await deps.eli.getAct(plan.sourceEli);
      file = pickLawPdf(detail, plan.preferConsolidated);
    }
    if (!file) return failed(['brak pliku PDF w API ELI', htmlNote].filter(Boolean).join('; '));

    const url = fileUrl(plan.sourceEli, file);
    const bytes = await deps.eli.downloadText(plan.sourceEli, file.type, file.fileName);
    const maxPdf = deps.maxPdfBytes ?? Number.POSITIVE_INFINITY;
    const isapCopy = file.type !== 'O';
    const cleanerVersion = isapCopy ? `${CLEANER_VERSION}+${PRECLEAN_VERSION}` : CLEANER_VERSION;
    const fileInfo = { format: 'pdf' as const, file_name: file.fileName, source_url: url, size_bytes: bytes.length };
    if (bytes.length > maxPdf) {
      return {
        ...base,
        ...fileInfo,
        status: 'deferred',
        cleaner_version: null,
        clean_text: null,
        error: `PDF ${bytes.length} B > ${maxPdf} B – do przetworzenia offline`,
        fetched_at: now().toISOString(),
      };
    }
    const { pages } = await extractPages(bytes, deps.extractText);
    // Kopie ISAP (T, U) mają na każdej stronie „©Kancelaria Sejmu s. 2/11” i datę – usuwamy je przed czyszczeniem.
    const cleaned = cleanActText(isapCopy ? removeIsapStamps(pages).pages : pages);
    if (!cleaned.cleanText.trim()) return failed('PDF bez warstwy tekstowej (skan?)', { ...fileInfo });
    return {
      ...base,
      ...fileInfo,
      status: 'done',
      cleaner_version: cleanerVersion,
      clean_text: cleaned.cleanText,
      footnotes: cleaned.footnotes.map((f) => ({ label: f.label, page: f.page, pages: f.pages, text: f.text })),
      error: null,
      fetched_at: now().toISOString(),
    };
  } catch (e) {
    return failed(errorMessage(e));
  }
}

// ---------------------------------------------------------------------------
// Edge Function `law-text`: tekst z bazy albo pobranie na żądanie
// ---------------------------------------------------------------------------

export interface LawTextStore {
  getAct(eli: string): Promise<LawActForText | null>;
  getText(eli: string): Promise<LawTextRow | null>;
  saveText(row: LawTextRow): Promise<void>;
}

export type LawTextResponse =
  | { status: 'ready'; text: LawTextPayload }
  | { status: 'deferred'; pdf_url: string }
  | { status: 'unavailable'; reason: string; pdf_url: string | null };

export function toPayload(row: LawTextRow): LawTextPayload {
  return {
    eli: row.eli,
    source_eli: row.source_eli,
    source_kind: row.source_kind,
    format: row.format,
    source_url: row.source_url,
    fetched_at: row.fetched_at,
    clean_text: row.clean_text ?? '',
    footnotes: row.footnotes ?? [],
  };
}

function pdfUrlOf(row: Pick<LawTextRow, 'format' | 'source_url' | 'source_eli'>): string {
  const celex = celexOf(row.source_eli);
  if (celex) return `https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:${celex}`;
  return row.format === 'pdf' && row.source_url ? row.source_url : genericPdfUrl(row.source_eli);
}

/** Odpowiedź dla zapisanego wiersza (bez sieci). */
export function responseFor(row: LawTextRow): LawTextResponse {
  if (row.status === 'done' && row.clean_text) return { status: 'ready', text: toPayload(row) };
  if (row.status === 'deferred') return { status: 'deferred', pdf_url: pdfUrlOf(row) };
  return { status: 'unavailable', reason: row.error ?? 'nie udało się pobrać tekstu', pdf_url: pdfUrlOf(row) };
}

/** Wersja skonsolidowana UE bywa opublikowana bez polskiego HTML – tekst pierwotny zostaje, ponawiamy po tygodniu. */
export const EU_FALLBACK_RETRY_MS = 7 * 24 * 60 * 60 * 1000;

function isFallbackCurrent(act: LawActForText, t: Pick<LawTextRow, 'status' | 'source_eli' | 'fetched_at'>, now: Date): boolean {
  return (
    celexOf(act.eli) !== null &&
    act.tj_eli !== null &&
    t.status === 'done' &&
    t.source_eli === act.eli &&
    now.getTime() - Date.parse(t.fetched_at) < EU_FALLBACK_RETRY_MS
  );
}

/**
 * POST {eli} w `law-text`: tekst w bazie (dla bieżącego źródła) → ready; brak → pobranie (HTML albo PDF do
 * limitu), zapis i odpowiedź; większy plik → 'deferred' (skrypt `law:texts --deferred`). `null` = brak aktu
 * w katalogu.
 */
export async function resolveLawText(
  eli: string,
  deps: LawTextDeps & { store: LawTextStore },
): Promise<LawTextResponse | null> {
  const now = deps.now ?? (() => new Date());
  const act = await deps.store.getAct(eli);
  if (!act) return null;
  const want = textSourceEli(act);
  const existing = await deps.store.getText(eli);
  if (existing && isFallbackCurrent(act, existing, now())) return responseFor(existing);
  if (existing && existing.source_eli === want) {
    if (existing.status === 'done' || existing.status === 'deferred') return responseFor(existing);
    const age = now().getTime() - Date.parse(existing.requested_at ?? existing.fetched_at);
    if (existing.status === 'failed' && age < FAILED_RETRY_AFTER_MS) return responseFor(existing);
  }
  const row = await loadLawText(act, deps);
  row.requested_at = now().toISOString();
  await deps.store.saveText(row);
  return responseFor(row);
}

// ---------------------------------------------------------------------------
// Skrypt `law:texts`: które akty przetworzyć
// ---------------------------------------------------------------------------

export interface TextCandidateAct extends LawActForText {
  type: string;
  kind: string;
  code_slug: string | null;
}

export interface ExistingTextState {
  eli: string;
  status: LawTextStatus;
  source_eli: string;
}

export interface CandidateOptions {
  /** Tylko akty odłożone przez Edge Function ('deferred'). */
  deferredOnly?: boolean;
  /** Wszystkie pasujące akty, także z aktualnym tekstem. */
  force?: boolean;
  limit?: number;
}

/**
 * Kolejność: brak tekstu albo zmienione źródło (nowy TJ) → ponowienie nieudanych; w każdej grupie Konstytucja,
 * kodeksy, potem akty najczęściej zmieniane (amending_count – przybliżenie „ważności”).
 */
export function selectTextCandidates<A extends TextCandidateAct>(
  acts: readonly A[],
  texts: readonly ExistingTextState[],
  options: CandidateOptions = {},
): A[] {
  const byEli = new Map(texts.map((t) => [t.eli, t]));
  const scored: { act: A; group: number }[] = [];
  for (const act of acts) {
    const t = byEli.get(act.eli);
    const current = t !== undefined && t.source_eli === textSourceEli(act);
    let group: number | null;
    if (options.deferredOnly) group = t?.status === 'deferred' ? 0 : null;
    else if (options.force) group = 0;
    else if (!t || !current) group = 0;
    else if (t.status === 'failed') group = 1;
    else group = null;
    if (group !== null) scored.push({ act, group });
  }
  scored.sort(
    (a, b) =>
      a.group - b.group ||
      Number(b.act.eli === CONSTITUTION_ELI) - Number(a.act.eli === CONSTITUTION_ELI) ||
      Number(b.act.code_slug !== null) - Number(a.act.code_slug !== null) ||
      b.act.amending_count - a.act.amending_count ||
      (a.act.eli < b.act.eli ? -1 : a.act.eli > b.act.eli ? 1 : 0),
  );
  const list = scored.map((s) => s.act);
  return options.limit !== undefined && options.limit > 0 ? list.slice(0, options.limit) : list;
}
