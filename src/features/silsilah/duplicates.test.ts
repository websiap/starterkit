import { describe, expect, it } from 'vitest'
import { distance, findPairs, nameSimilarity, tokens, type Candidate } from './duplicates'

const person = (id: string, name: string, extra: Partial<Candidate> = {}): Candidate => ({ id, name, gender: 'unspecified', birthDate: null, city: '', ...extra })
const none = () => false

describe('names', () => {
  it('drops accents, case, and punctuation', () => {
    expect(tokens('  Sitì  Aminah-Rahayu ')).toEqual(['siti', 'aminah', 'rahayu'])
  })

  it('measures edit distance up to a limit', () => {
    expect(distance('muhammad', 'mohammad', 3)).toBe(1)
    expect(distance('abc', 'xyzxyz', 2)).toBe(3)
  })

  it('scores words in another order as the same, and near spellings high', () => {
    expect(nameSimilarity(tokens('Budi Santoso'), tokens('Santoso Budi'))).toBe(1)
    expect(nameSimilarity(tokens('Muhammad Ali'), tokens('Mohammad Ali'))).toBeGreaterThan(0.85)
    expect(nameSimilarity(tokens('Budi'), tokens('Dewi'))).toBe(0)
  })
})

describe('findPairs', () => {
  it('pairs the same person written twice, best first', () => {
    const pairs = findPairs([
      person('1', 'Budi Santoso', { birthDate: '1966-01-15', city: 'Solo' }),
      person('2', 'Budi Santosa', { birthDate: '1966-01-15', city: 'solo' }),
      person('3', 'Budi Santoso', { birthDate: '1990-05-05' }),
      person('4', 'Dewi Lestari'),
    ], none)
    expect(pairs.map((pair) => [pair.a.id, pair.b.id].sort().join('-'))).toEqual(['1-2'])
  })

  it('keeps a pair of similar names whose birth years are within one, and drops others', () => {
    const near = findPairs([person('1', 'Sari Dewi', { birthDate: '1990-01-01' }), person('2', 'Sari Dewi', { birthDate: '1991-12-31' })], none)
    expect(near).toHaveLength(1)
    expect(findPairs([person('1', 'Sari Dewi', { birthDate: '1990-01-01' }), person('2', 'Sari Dewi', { birthDate: '1995-01-01' })], none)).toEqual([])
  })

  it('does not pair a man and a woman, and skips people who are already related', () => {
    expect(findPairs([person('1', 'Nur Hadi', { gender: 'male' }), person('2', 'Nur Hadi', { gender: 'female' })], none)).toEqual([])
    expect(findPairs([person('1', 'Budi Santoso'), person('2', 'Budi Santoso')], (a, b) => a === '1' && b === '2')).toEqual([])
  })

  it('finds a match when only the last word shares its start, and lists a pair once', () => {
    const pairs = findPairs([person('1', 'Agus Hidayat'), person('2', 'Aguz Hidayat')], none)
    expect(pairs).toHaveLength(1)
  })
})
