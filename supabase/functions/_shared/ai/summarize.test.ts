import { describe, expect, it } from 'vitest'
import {
  MAX_INPUT_CHARS,
  buildSystemPrompt,
  buildUserMessage,
  prepareText,
  sanitizeOutput,
  type SummaryInput,
} from './summarize.ts'

const topics = [
  { slug: 'praca', name: 'Praca', description: 'Zatrudnienie, wynagrodzenia' },
  { slug: 'podatki', name: 'Podatki', description: null },
]

const act: SummaryInput = {
  kind: 'act',
  reference: 'DU/2026/1245',
  title: 'Obwieszczenie w sprawie ogłoszenia jednolitego tekstu ustawy – Kodeks pracy',
  documentType: 'Obwieszczenie',
  entryIntoForce: null,
  text: 'Art. 1. Kodeks pracy określa prawa i obowiązki pracowników i pracodawców.',
}

describe('buildSystemPrompt', () => {
  it('zawiera tematy posortowane po slugu i zasady neutralności', () => {
    const prompt = buildSystemPrompt(topics)
    expect(prompt.indexOf('- podatki: Podatki')).toBeLessThan(prompt.indexOf('- praca: Praca (Zatrudnienie, wynagrodzenia)'))
    expect(prompt).toContain('bez ocen politycznych')
    expect(prompt).toContain('Nie udzielaj porad prawnych')
  })

  it('jest deterministyczny (warunek działania cache) niezależnie od kolejności tematów', () => {
    expect(buildSystemPrompt(topics)).toBe(buildSystemPrompt([...topics].reverse()))
  })
})

describe('prepareText', () => {
  it('pusty tekst traktuje jako brak treści', () => {
    expect(prepareText('   ')).toEqual({ text: null, truncated: false })
    expect(prepareText(null)).toEqual({ text: null, truncated: false })
  })

  it('jawnie przycina zbyt długi tekst', () => {
    const long = 'a'.repeat(MAX_INPUT_CHARS + 10)
    const result = prepareText(long)
    expect(result.truncated).toBe(true)
    expect(result.text).toHaveLength(MAX_INPUT_CHARS)
  })
})

describe('buildUserMessage', () => {
  it('zawiera metadane i tekst w znacznikach', () => {
    const msg = buildUserMessage(act, act.text, false)
    expect(msg).toContain('Oznaczenie: DU/2026/1245')
    expect(msg).toContain('<tekst>\nArt. 1.')
    expect(msg).not.toContain('Wejście w życie')
  })

  it('bez tekstu prosi o streszczenie z tytułu', () => {
    expect(buildUserMessage(act, null, false)).toContain('Treść niedostępna')
  })

  it('informuje model o przycięciu', () => {
    expect(buildUserMessage(act, 'x', true)).toContain('został przycięty')
  })
})

describe('sanitizeOutput', () => {
  it('odrzuca nieznane tematy, duplikaty i puste pozycje, ogranicza listy do 5', () => {
    const out = sanitizeOutput(
      {
        summary: '  Streszczenie.  ',
        key_changes: ['a', 'a', ' ', 'b', 'c', 'd', 'e', 'f'],
        affected: ['pracodawcy'],
        topics: ['praca', 'nieznany', 'praca'],
      },
      new Set(['praca', 'podatki']),
    )
    expect(out).toEqual({
      summary: 'Streszczenie.',
      key_changes: ['a', 'b', 'c', 'd', 'e'],
      affected: ['pracodawcy'],
      topics: ['praca'],
    })
  })
})
