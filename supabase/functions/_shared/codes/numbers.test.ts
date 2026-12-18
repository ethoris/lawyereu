import { describe, expect, it } from 'vitest'
import {
  compareNumbers,
  numberToLabel,
  numberToPath,
  parseRange,
  parseSingle,
  rangeToLabel,
  rangeToPath,
  resolveFlattened,
  type UnitNumber,
} from './numbers.ts'

const n = (s: string): UnitNumber => {
  const r = parseSingle(s)
  if (!r) throw new Error(s)
  return r
}

describe('parseSingle / path / label', () => {
  it('parses superscripts and letters', () => {
    expect(parseSingle('22¹')).toEqual({ digits: 22, letters: '', sup: '1' })
    expect(parseSingle('18³ᵃ')).toEqual({ digits: 18, letters: '', sup: '3a' })
    expect(parseSingle('41a')).toEqual({ digits: 41, letters: 'a', sup: '' })
    expect(parseSingle('505¹¹')).toEqual({ digits: 505, letters: '', sup: '11' })
    expect(parseSingle('a')).toBeNull()
  })
  it('formats paths and labels', () => {
    expect(numberToPath(n('18³ᵃ'))).toBe('18^3a')
    expect(numberToLabel(n('18³ᵃ'))).toBe('18³ᵃ')
    expect(numberToPath(n('41a'))).toBe('41a')
  })
  it('handles ranges', () => {
    const r = parseRange('266–280')
    expect(r && rangeToPath(r)).toBe('266-280')
    expect(r && rangeToLabel(r)).toBe('266–280')
    expect(parseRange('1-2-3')).toBeNull()
  })
})

describe('compareNumbers', () => {
  it('orders 22 < 22¹ < 22¹ᵃ < 22² < 22¹⁰ < 23 and 41 < 41a < 41b', () => {
    const order = ['22', '22¹', '22¹ᵃ', '22²', '22¹⁰', '23', '41', '41a', '41b'].map(n)
    for (let i = 1; i < order.length; i++) {
      expect(compareNumbers(order[i - 1] as UnitNumber, order[i] as UnitNumber)).toBeLessThan(0)
    }
  })
})

describe('resolveFlattened (PDFs without superscripts)', () => {
  const resolve = (printed: string, prev: string | null): string => {
    const r = resolveFlattened(printed, prev === null ? null : n(prev))
    return r ? numberToPath(r) : 'null'
  }
  it('natural successor stays a plain number', () => {
    expect(resolve('19', '18')).toBe('19')
    expect(resolve('181', '180')).toBe('181')
    expect(resolve('11', '10')).toBe('11')
    expect(resolve('101', '100')).toBe('101')
  })
  it('number continuing the previous base is a superscript', () => {
    expect(resolve('181', '18')).toBe('18^1')
    expect(resolve('183a', '18²')).toBe('18^3a')
    expect(resolve('184', '18³ᵉ')).toBe('18^4')
    expect(resolve('221', '22')).toBe('22^1')
    expect(resolve('11', '1')).toBe('1^1')
    expect(resolve('12', '1¹')).toBe('1^2')
    expect(resolve('1001', '100')).toBe('100^1')
  })
  it('a forward gap stays a plain number', () => {
    expect(resolve('22', '18⁵')).toBe('22')
    expect(resolve('2', '1²')).toBe('2')
    expect(resolve('41b', '41a')).toBe('41b')
  })
  it('without a previous number the printed one is used', () => {
    expect(resolve('221', null)).toBe('221')
  })
})
