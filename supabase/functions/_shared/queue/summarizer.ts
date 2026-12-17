// Złożenie streszczacza dla kolejki: model z konfiguracji, jeden prompt systemowy na wywołanie (cache),
// odmowa modelu → PermanentError (nie ponawiamy – kolejna próba skończyłaby się tak samo, a kosztuje).

import type Anthropic from '@anthropic-ai/sdk';
import { buildSystemPrompt, summarize, SummaryRefusedError, type TopicForPrompt } from '../ai/summarize.ts';
import { readEnv } from '../env.ts';
import { PermanentError, type Summarizer } from './process.ts';

/** Model streszczeń – nadpisywalny sekretem SUMMARY_MODEL bez zmiany kodu. */
export const DEFAULT_SUMMARY_MODEL = 'claude-haiku-5-5';

export function summaryModel(): string {
  return readEnv('SUMMARY_MODEL') || DEFAULT_SUMMARY_MODEL;
}

export function makeSummarizer(client: Anthropic, topics: TopicForPrompt[], model = summaryModel()): Summarizer {
  const systemPrompt = buildSystemPrompt(topics);
  const knownTopics = new Set(topics.map((t) => t.slug));
  return async (input) => {
    try {
      return await summarize(client, input, { model, systemPrompt, knownTopics });
    } catch (e) {
      if (e instanceof SummaryRefusedError) throw new PermanentError(e.message);
      throw e;
    }
  };
}
