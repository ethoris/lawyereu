// Kolejka przetwarzania: jeden akt (PDF → tekst → streszczenie) albo jeden projekt ustawy (streszczenie
// z tytułu) na wywołanie funkcji. Limit Edge Functions to 2 s CPU – duże PDF-y odkładamy ('deferred')
// do skryptu offline (decyzja 001, uzupełnienie).

import type { SummaryInput, SummaryResult } from '../ai/summarize.ts';
import type { EliClient } from '../eli/client.ts';
import { pickBestTextFile } from '../eli/map.ts';
import type { EliAct, EliTextType } from '../eli/types.ts';
import { CLEANER_VERSION, cleanActText, type Footnote, type PageOffset } from '../text/clean.ts';
import { EXTRACTOR, extractPages, type ExtractTextFn, joinRawPages } from '../text/extract.ts';

/** Kolumny aktu potrzebne kolejce (podzbiór wiersza zwracanego przez claim_next_act_text). */
export interface QueuedAct {
  eli: string;
  title: string;
  type: string | null;
  entry_into_force: string | null;
  topics: string[];
  topics_source: string | null;
  raw: EliAct;
}

export interface QueuedProcess {
  term: number;
  number: string;
  title: string;
  document_type: string | null;
  topics: string[];
  topics_source: string | null;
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

export interface SummaryUpdate {
  summary_ai: string;
  summary_details: {
    key_changes: string[];
    affected: string[];
    input_truncated: boolean;
    /** Skąd model wziął treść: pełny tekst z PDF czy sam tytuł. */
    input: 'text' | 'title';
    usage: SummaryResult['usage'];
  };
  summary_model: string;
  summary_prompt_version: string;
  summary_generated_at: string;
  topics: string[];
  topics_source: string | null;
}

export interface QueueStore {
  claimNextAct(): Promise<QueuedAct | null>;
  claimNextProcess(): Promise<QueuedProcess | null>;
  /** Zapisuje plik w Storage + wiersz source_files; ten sam sha256 = ten sam wiersz (bez ponownego uploadu). */
  saveSourceFile(file: SourceFileInput): Promise<number>;
  /** Tekst już wyciągnięty tą samą wersją ekstraktora i czyszczenia (ponowna próba po błędzie AI). */
  findCleanText(sourceFileId: number, extractor: string, cleanerVersion: string): Promise<string | null>;
  saveSourceText(text: SourceTextInput): Promise<void>;
  completeAct(eli: string, update: SummaryUpdate): Promise<void>;
  completeProcess(term: number, number: string, update: SummaryUpdate): Promise<void>;
  /** status: 'failed' (spróbuj ponownie), 'deferred' (za duży na Edge Function), 'skipped' (nie ponawiać). */
  setActStatus(eli: string, status: 'failed' | 'deferred' | 'skipped', error: string): Promise<void>;
  setProcessStatus(term: number, number: string, status: 'failed' | 'skipped', error: string): Promise<void>;
  /** Liczba streszczeń AI (akty + projekty) wygenerowanych od podanej chwili – do dziennego limitu kosztów. */
  countSummariesSince(since: Date): Promise<number>;
}

export type Summarizer = (input: SummaryInput) => Promise<SummaryResult>;

export interface QueueDeps {
  store: QueueStore;
  eli: EliClient;
  extractText: ExtractTextFn;
  summarize: Summarizer;
  sha256: (bytes: Uint8Array) => Promise<string>;
  now?: () => Date;
  /** PDF większy niż to (bajty) nie zmieści się w limicie CPU – odkładamy. KP (97 stron, 1,2 MB) ≈ 1,5 s CPU. */
  maxPdfBytes?: number;
  /** Maks. liczba streszczeń AI na dobę (UTC). Po przekroczeniu kolejka czeka do następnego dnia. */
  dailySummaryLimit?: number;
}

export const DEFAULT_MAX_PDF_BYTES = 600_000;

/** Wyjątek, po którym nie ma sensu ponawiać (np. odmowa modelu). */
export class PermanentError extends Error {}

export type ItemOutcome =
  | { kind: 'act' | 'process'; id: string; status: 'done'; input: 'text' | 'title' }
  | { kind: 'act' | 'process'; id: string; status: 'failed' | 'deferred' | 'skipped'; error: string };

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Tematy: AI dokłada swoje do tych ze słów kluczowych; ręcznie ustawionych nie ruszamy.
 * Pusta odpowiedź AI nie kasuje tematów ze słów kluczowych.
 */
export function mergeTopics(
  current: readonly string[],
  currentSource: string | null,
  aiTopics: readonly string[],
): { topics: string[]; topics_source: string | null } {
  if (currentSource === 'manual') return { topics: [...current], topics_source: 'manual' };
  const merged = [...new Set([...current, ...aiTopics])].sort();
  const source = aiTopics.length > 0 ? 'ai' : merged.length > 0 ? currentSource ?? 'keywords' : null;
  return { topics: merged, topics_source: source };
}

function toUpdate(
  result: SummaryResult,
  input: 'text' | 'title',
  current: { topics: string[]; topics_source: string | null },
  now: Date,
): SummaryUpdate {
  return {
    summary_ai: result.summary,
    summary_details: {
      key_changes: result.key_changes,
      affected: result.affected,
      input_truncated: result.inputTruncated,
      input,
      usage: result.usage,
    },
    summary_model: result.model,
    summary_prompt_version: result.promptVersion,
    summary_generated_at: now.toISOString(),
    ...mergeTopics(current.topics, current.topics_source, result.topics),
  };
}

/** Pobiera PDF, zapisuje go i wyciąga tekst (lub bierze wcześniej wyciągnięty). null = brak pliku w API. */
async function loadActText(act: QueuedAct, deps: QueueDeps): Promise<string | null | { deferred: string }> {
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

  const cached = await deps.store.findCleanText(sourceFileId, EXTRACTOR, CLEANER_VERSION);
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
  const cleaned = cleanActText(pages);
  await deps.store.saveSourceText({
    source_file_id: sourceFileId,
    extractor: EXTRACTOR,
    cleaner_version: CLEANER_VERSION,
    raw_text: joinRawPages(pages),
    clean_text: cleaned.cleanText,
    page_offsets: cleaned.pageOffsets,
    footnotes: cleaned.footnotes,
    warnings: cleaned.warnings,
  });
  return cleaned.cleanText;
}

/**
 * Obwieszczenia o tekście jednolitym tylko przedrukowują obowiązujące przepisy (często setki stron) –
 * streszczenie nic nie wnosi, a kosztuje. Kodeksy z tekstów jednolitych przetwarza skrypt offline.
 */
export function isConsolidatedTextNotice(title: string): boolean {
  return /w sprawie ogłoszenia jednolitego tekstu/i.test(title);
}

export async function processAct(act: QueuedAct, deps: QueueDeps): Promise<ItemOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  if (isConsolidatedTextNotice(act.title)) {
    const error = 'tekst jednolity – bez streszczenia';
    await deps.store.setActStatus(act.eli, 'skipped', error);
    return { kind: 'act', id: act.eli, status: 'skipped', error };
  }
  try {
    const text = await loadActText(act, deps);
    if (text !== null && typeof text === 'object') {
      await deps.store.setActStatus(act.eli, 'deferred', text.deferred);
      return { kind: 'act', id: act.eli, status: 'deferred', error: text.deferred };
    }
    const result = await deps.summarize({
      kind: 'act',
      reference: act.eli,
      title: act.title,
      documentType: act.type,
      entryIntoForce: act.entry_into_force,
      text,
    });
    const input = text === null ? 'title' : 'text';
    await deps.store.completeAct(act.eli, toUpdate(result, input, act, now));
    return { kind: 'act', id: act.eli, status: 'done', input };
  } catch (e) {
    const status = e instanceof PermanentError ? 'skipped' : 'failed';
    const error = errorMessage(e);
    await deps.store.setActStatus(act.eli, status, error);
    return { kind: 'act', id: act.eli, status, error };
  }
}

export async function processProcess(p: QueuedProcess, deps: QueueDeps): Promise<ItemOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const id = `${p.term}/${p.number}`;
  try {
    // v1: streszczenie z tytułu (druki projektów to osobne PDF-y – później).
    const result = await deps.summarize({
      kind: 'process',
      reference: `druk nr ${p.number} (Sejm, ${p.term}. kadencja)`,
      title: p.title,
      documentType: p.document_type,
      entryIntoForce: null,
      text: null,
    });
    await deps.store.completeProcess(p.term, p.number, toUpdate(result, 'title', p, now));
    return { kind: 'process', id, status: 'done', input: 'title' };
  } catch (e) {
    const status = e instanceof PermanentError ? 'skipped' : 'failed';
    const error = errorMessage(e);
    await deps.store.setProcessStatus(p.term, p.number, status, error);
    return { kind: 'process', id, status, error };
  }
}

/** Jedno wywołanie funkcji: co najwyżej jeden akt i jeden projekt. */
/** Domyślny dzienny limit: z zapasem na normalny dzień (kilkanaście aktów + projekty), ale chroni przed lawiną. */
export const DEFAULT_DAILY_SUMMARY_LIMIT = 300;

export async function processQueueOnce(deps: QueueDeps): Promise<ItemOutcome[] | 'daily-limit'> {
  const now = (deps.now ?? (() => new Date()))();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const limit = deps.dailySummaryLimit ?? DEFAULT_DAILY_SUMMARY_LIMIT;
  // Sprawdzamy przed pobraniem z kolejki, żeby nie zużywać prób (text_attempts) pozycji, których i tak nie ruszymy.
  if ((await deps.store.countSummariesSince(dayStart)) >= limit) return 'daily-limit';

  const outcomes: ItemOutcome[] = [];
  const act = await deps.store.claimNextAct();
  if (act) outcomes.push(await processAct(act, deps));
  const process = await deps.store.claimNextProcess();
  if (process) outcomes.push(await processProcess(process, deps));
  return outcomes;
}
