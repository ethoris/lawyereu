// Kolejka przetwarzania: jeden akt na wywołanie funkcji – PDF z API ELI → Storage → tekst (source_texts),
// który aplikacja pokazuje w szczegółach aktu. Limit Edge Functions to 2 s CPU – duże PDF-y odkładamy
// ('deferred') do skryptu offline (decyzja 001, uzupełnienie).

import { PRECLEAN_VERSION, removeIsapStamps } from '../codes/preclean.ts';
import type { EliClient } from '../eli/client.ts';
import { pickBestTextFile } from '../eli/map.ts';
import type { EliAct, EliTextType } from '../eli/types.ts';
import { CLEANER_VERSION, cleanActText, type Footnote, type PageOffset } from '../text/clean.ts';
import { EXTRACTOR, extractPages, type ExtractTextFn, joinRawPages } from '../text/extract.ts';

/** Kolumny aktu potrzebne kolejce (podzbiór wiersza zwracanego przez claim_next_act_text). */
export interface QueuedAct {
  eli: string;
  title: string;
  raw: EliAct;
}

export interface SourceFileInput {
  eli: string;
  text_type: EliTextType;
  file_name: string;
  sha256: string;
  size_bytes: number;
  content_type: string;
  source_url: string;
  bytes: Uint8Array;
}

export interface SourceTextInput {
  source_file_id: number;
  extractor: string;
  cleaner_version: string;
  raw_text: string;
  clean_text: string;
  page_offsets: PageOffset[];
  footnotes: Footnote[];
  warnings: string[];
}

export interface QueueStore {
  claimNextAct(): Promise<QueuedAct | null>;
  /** Zapisuje plik w Storage + wiersz source_files; ten sam sha256 = ten sam wiersz (bez ponownego uploadu). */
  saveSourceFile(file: SourceFileInput): Promise<number>;
  /** Tekst już wyciągnięty tą samą wersją ekstraktora i czyszczenia (np. przez skrypt offline). */
  findCleanText(sourceFileId: number, extractor: string, cleanerVersion: string): Promise<string | null>;
  saveSourceText(text: SourceTextInput): Promise<void>;
  /** status: 'done', 'failed' (spróbuj ponownie), 'deferred' (za duży na Edge Function), 'skipped' (nie ponawiać). */
  setActStatus(eli: string, status: 'done' | 'failed' | 'deferred' | 'skipped', error: string | null): Promise<void>;
}

export interface QueueDeps {
  store: QueueStore;
  eli: EliClient;
  extractText: ExtractTextFn;
  sha256: (bytes: Uint8Array) => Promise<string>;
  /** PDF większy niż to (bajty) nie zmieści się w limicie CPU – odkładamy. KP (97 stron, 1,2 MB) ≈ 1,5 s CPU. */
  maxPdfBytes?: number;
}

export const DEFAULT_MAX_PDF_BYTES = 600_000;

export type ItemOutcome =
  | { kind: 'act'; id: string; status: 'done' }
  | { kind: 'act'; id: string; status: 'failed' | 'deferred' | 'skipped'; error: string };

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Pobiera PDF, zapisuje go i wyciąga tekst (lub bierze wcześniej wyciągnięty). null = brak pliku w API.
 * Używane też przez codes:amendments (teksty aktów zmieniających kodeksy).
 */
export async function loadActText(act: QueuedAct, deps: QueueDeps): Promise<string | null | { deferred: string }> {
  const file = pickBestTextFile(act.raw);
  if (!file) return null;

  const bytes = await deps.eli.downloadText(act.eli, file.type, file.fileName);
  const sha256 = await deps.sha256(bytes);
  const sourceFileId = await deps.store.saveSourceFile({
    eli: act.eli,
    text_type: file.type,
    file_name: file.fileName,
    sha256,
    size_bytes: bytes.length,
    content_type: file.fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/html',
    source_url: `https://api.sejm.gov.pl/eli/acts/${act.eli}/text/${file.type}/${file.fileName}`,
    bytes,
  });

  // Kopie ISAP (T, U) mają na każdej stronie stopkę „©Kancelaria Sejmu s. 2/11” i datę – usuwamy je przed czyszczeniem.
  const isapCopy = file.type !== 'O';
  const cleanerVersion = isapCopy ? `${CLEANER_VERSION}+${PRECLEAN_VERSION}` : CLEANER_VERSION;
  const cached = await deps.store.findCleanText(sourceFileId, EXTRACTOR, cleanerVersion);
  if (cached !== null) return cached;

  const maxBytes = deps.maxPdfBytes ?? DEFAULT_MAX_PDF_BYTES;
  if (bytes.length > maxBytes) {
    return { deferred: `PDF ${bytes.length} B > ${maxBytes} B – do przetworzenia offline` };
  }
  if (!file.fileName.toLowerCase().endsWith('.pdf')) {
    // Akty do 2024 r. mają HTML – nowe (od 2025) tylko PDF. HTML-a nie ma w kolejce świeżych aktów.
    return { deferred: `Plik ${file.fileName} nie jest PDF-em – brak parsera HTML w kolejce` };
  }

  const { pages } = await extractPages(bytes, deps.extractText);
  const cleaned = cleanActText(isapCopy ? removeIsapStamps(pages).pages : pages);
  await deps.store.saveSourceText({
    source_file_id: sourceFileId,
    extractor: EXTRACTOR,
    cleaner_version: cleanerVersion,
    raw_text: joinRawPages(pages),
    clean_text: cleaned.cleanText,
    page_offsets: cleaned.pageOffsets,
    footnotes: cleaned.footnotes,
    warnings: cleaned.warnings,
  });
  return cleaned.cleanText;
}

/**
 * Obwieszczenia o tekście jednolitym tylko przedrukowują obowiązujące przepisy (często setki stron).
 * Kodeksy z tekstów jednolitych przetwarza skrypt offline (codes:sync); pozostałe – link do PDF.
 */
export function isConsolidatedTextNotice(title: string): boolean {
  return /w sprawie ogłoszenia jednolitego tekstu/i.test(title);
}

export async function processAct(act: QueuedAct, deps: QueueDeps): Promise<ItemOutcome> {
  const skip = async (error: string): Promise<ItemOutcome> => {
    await deps.store.setActStatus(act.eli, 'skipped', error);
    return { kind: 'act', id: act.eli, status: 'skipped', error };
  };
  if (isConsolidatedTextNotice(act.title)) return skip('tekst jednolity – bez wyciągania tekstu (link do PDF)');
  try {
    const text = await loadActText(act, deps);
    if (text === null) return skip('brak pliku z tekstem w API ELI');
    if (typeof text === 'object') {
      await deps.store.setActStatus(act.eli, 'deferred', text.deferred);
      return { kind: 'act', id: act.eli, status: 'deferred', error: text.deferred };
    }
    await deps.store.setActStatus(act.eli, 'done', null);
    return { kind: 'act', id: act.eli, status: 'done' };
  } catch (e) {
    const error = errorMessage(e);
    await deps.store.setActStatus(act.eli, 'failed', error);
    return { kind: 'act', id: act.eli, status: 'failed', error };
  }
}

/** Jedno wywołanie funkcji: co najwyżej jeden akt (limit 2 s CPU). */
export async function processQueueOnce(deps: QueueDeps): Promise<ItemOutcome[]> {
  const act = await deps.store.claimNextAct();
  return act ? [await processAct(act, deps)] : [];
}
