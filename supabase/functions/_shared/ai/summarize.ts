// Streszczenia AI nowych aktów i projektów ustaw + przypisanie tematów (Claude Haiku).
//
// Importy npm są „gołe” (bez prefiksu npm:): w Node rozwiązuje je node_modules (Vitest),
// w Edge Functions – mapa importów w deno.json każdej funkcji. Wersje muszą być zgodne w obu miejscach.
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'

/** Wersja promptu – zapisywana w bazie, żeby wiedzieć, które streszczenia przeliczyć po jego zmianie. */
export const SUMMARY_PROMPT_VERSION = 'summary-v1'

/**
 * Górna granica długości tekstu wysyłanego do modelu (znaki). Teksty dłuższe (np. ustawa budżetowa)
 * są jawnie przycinane, a wynik dostaje flagę `inputTruncated` – nigdy po cichu.
 * ~300 tys. znaków to ok. 80–100 tys. tokenów: poniżej progu wyższej stawki Haiku za długie prompty.
 */
export const MAX_INPUT_CHARS = 300_000

export interface TopicForPrompt {
  slug: string
  name: string
  description: string | null
}

export interface SummaryInput {
  kind: 'act' | 'process'
  /** ELI aktu (DU/2026/1245) lub numer druku projektu – do logów i promptu */
  reference: string
  title: string
  /** Typ aktu lub dokumentu, np. „Ustawa”, „Rozporządzenie”, „projekt ustawy” */
  documentType: string | null
  /** Data wejścia w życie (tylko akty) – ISO yyyy-mm-dd */
  entryIntoForce: string | null
  /** Pełny tekst (oczyszczony z PDF) – może być null, gdy mamy tylko tytuł */
  text: string | null
}

export const SummarySchema = z.object({
  summary: z.string().describe('2–4 zdania prostym językiem: czego dotyczy akt i co zmienia'),
  key_changes: z.array(z.string()).describe('Najważniejsze zmiany, maks. 5 krótkich punktów'),
  affected: z.array(z.string()).describe('Kogo dotyczy, np. „pracodawcy”, „kierowcy zawodowi”; maks. 5'),
  topics: z.array(z.string()).describe('Slugi tematów z listy; pusta lista, jeśli żaden nie pasuje'),
})

export type SummaryOutput = z.infer<typeof SummarySchema>

export interface SummaryResult extends SummaryOutput {
  model: string
  promptVersion: string
  inputTruncated: boolean
  usage: {
    inputTokens: number
    outputTokens: number
    cacheReadInputTokens: number
    cacheCreationInputTokens: number
  }
}

export class SummaryRefusedError extends Error {
  constructor(public readonly category: string | null, message: string) {
    super(message)
    this.name = 'SummaryRefusedError'
  }
}

/** Prompt systemowy – stały w ramach uruchomienia (lista tematów), więc cache'owalny. */
export function buildSystemPrompt(topics: TopicForPrompt[]): string {
  const topicLines = [...topics]
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((t) => `- ${t.slug}: ${t.name}${t.description ? ` (${t.description})` : ''}`)
    .join('\n')

  return `Piszesz streszczenia polskich aktów prawnych i projektów ustaw dla aplikacji „Radar Przepisów”. Czytają je zwykli ludzie, nie prawnicy.

Zasady streszczenia:
- Pisz po polsku, prostym językiem, krótkimi zdaniami. Wyjaśniaj skróty i terminy prawnicze.
- Opisuj tylko to, co wynika z podanego tekstu. Nie dopowiadaj skutków ani kontekstu, których w tekście nie ma.
- Pisz neutralnie: bez ocen politycznych i bez przymiotników wartościujących (np. „korzystny”, „kontrowersyjny”, „długo oczekiwany”). Nie oceniaj, czy zmiana jest dobra.
- Nie udzielaj porad prawnych i nie pisz, co czytelnik powinien zrobić.
- Jeśli tekstu jest mało (np. tylko tytuł), napisz streszczenie wyłącznie na podstawie tytułu i nie zgaduj szczegółów; key_changes zostaw puste.
- Jeśli akt to obwieszczenie o tekście jednolitym, napisz, że porządkuje treść istniejącego aktu i sam niczego nie zmienia.
- Daty wejścia w życie nie powtarzaj w summary – aplikacja pokazuje ją osobno.

Tematy – wybierz wszystkie, które realnie dotyczą aktu (zwykle 0–3), używając wyłącznie slugów z listy:
${topicLines}`
}

/** Przygotowanie tekstu: jawne przycięcie zbyt długich aktów. */
export function prepareText(text: string | null): { text: string | null; truncated: boolean } {
  if (text === null || text.trim() === '') return { text: null, truncated: false }
  if (text.length <= MAX_INPUT_CHARS) return { text, truncated: false }
  return { text: text.slice(0, MAX_INPUT_CHARS), truncated: true }
}

export function buildUserMessage(input: SummaryInput, preparedText: string | null, truncated: boolean): string {
  const header = [
    `Rodzaj: ${input.kind === 'act' ? 'akt opublikowany w Dzienniku Ustaw' : 'projekt ustawy w Sejmie'}`,
    `Oznaczenie: ${input.reference}`,
    `Typ dokumentu: ${input.documentType ?? 'nieznany'}`,
    `Tytuł: ${input.title}`,
    input.entryIntoForce ? `Wejście w życie: ${input.entryIntoForce}` : null,
  ].filter((line): line is string => line !== null)

  if (preparedText === null) {
    return `${header.join('\n')}\n\nTreść niedostępna – streść na podstawie tytułu.`
  }
  const note = truncated
    ? '\n\nUwaga: tekst jest bardzo długi i został przycięty – poniżej tylko jego początek. Streść to, co widać, i nie zgaduj reszty.'
    : ''
  return `${header.join('\n')}${note}\n\n<tekst>\n${preparedText}\n</tekst>`
}

/** Porządkuje wynik modelu: tylko znane tematy, bez duplikatów, limity długości list. */
export function sanitizeOutput(output: SummaryOutput, knownTopics: ReadonlySet<string>): SummaryOutput {
  const clean = (items: string[], max: number) =>
    [...new Set(items.map((s) => s.trim()).filter((s) => s.length > 0))].slice(0, max)
  return {
    summary: output.summary.trim(),
    key_changes: clean(output.key_changes, 5),
    affected: clean(output.affected, 5),
    topics: clean(output.topics, 5).filter((t) => knownTopics.has(t)),
  }
}

export interface SummarizeOptions {
  model: string
  /** Prompt systemowy z buildSystemPrompt – podaj ten sam obiekt dla wszystkich wywołań w uruchomieniu (cache). */
  systemPrompt: string
  knownTopics: ReadonlySet<string>
}

export async function summarize(
  client: Anthropic,
  input: SummaryInput,
  options: SummarizeOptions,
): Promise<SummaryResult> {
  const { text, truncated } = prepareText(input.text)

  const response = await client.messages.parse({
    model: options.model,
    max_tokens: 4000,
    // Streszczenie to prosta praca – niski wysiłek wystarcza i jest tańszy (domyślnie Haiku 5.5 ma 'medium').
    output_config: { effort: 'low', format: zodOutputFormat(SummarySchema) },
    system: [{ type: 'text', text: options.systemPrompt, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: buildUserMessage(input, text, truncated) }],
  })

  if (response.stop_reason === 'refusal') {
    throw new SummaryRefusedError(
      response.stop_details?.category ?? null,
      `Model odmówił streszczenia ${input.reference}: ${response.stop_details?.explanation ?? 'brak wyjaśnienia'}`,
    )
  }
  if (response.stop_reason === 'max_tokens' || response.parsed_output === null || response.parsed_output === undefined) {
    throw new Error(`Niepełna odpowiedź modelu dla ${input.reference} (stop_reason: ${response.stop_reason})`)
  }

  return {
    ...sanitizeOutput(response.parsed_output, options.knownTopics),
    model: response.model,
    promptVersion: SUMMARY_PROMPT_VERSION,
    inputTruncated: truncated,
    usage: {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadInputTokens: response.usage.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: response.usage.cache_creation_input_tokens ?? 0,
    },
  }
}
