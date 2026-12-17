// Wczytywanie próbek z data/samples/sejm/ w testach (Node/Vitest).
import { readFileSync } from 'node:fs';
import type { ProcessDetails, ProcessHeader, Term } from './types.ts';

const SAMPLES = new URL('../../../../data/samples/sejm/', import.meta.url);

export function readSample(name: string): string {
  return readFileSync(new URL(name, SAMPLES), 'utf8');
}

export function loadProcess(number: string): ProcessDetails {
  return JSON.parse(readSample(`process_${number}.json`)) as ProcessDetails;
}

export function loadProcessList(): ProcessHeader[] {
  return JSON.parse(readSample('processes_modified.json')) as ProcessHeader[];
}

export function loadTerms(): Term[] {
  return JSON.parse(readSample('terms.json')) as Term[];
}
