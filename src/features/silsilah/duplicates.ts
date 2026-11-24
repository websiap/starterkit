// Finding people who may be the same person entered twice. Pure: names and dates in, scored pairs out. The server
// feeds it rows; the merge itself is in server.ts.
export type Candidate = { id: string; name: string; gender: string; birthDate: string | null; city: string }

export const tokens = (name: string): string[] =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)

/** Edit distance between two strings, giving up (returning `limit + 1`) once it must exceed `limit`. */
export function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, row[j]!)
    }
    if (best > limit) return limit + 1
    previous = row
  }
  return previous[b.length]!
}

/** 1 for the same words in any order, else 1 minus the relative edit distance of the names (0 when too different). */
export function nameSimilarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  if ([...a].sort().join(' ') === [...b].sort().join(' ')) return 1
  const left = a.join(' ')
  const right = b.join(' ')
  const limit = Math.floor(Math.max(left.length, right.length) * 0.18)
  const edits = distance(left, right, limit)
  return edits > limit ? 0 : 1 - edits / Math.max(left.length, right.length)
}

const year = (date: string | null) => (date ? Number(date.slice(0, 4)) : undefined)

/**
 * Pairs that look alike: similar names, birth years within one, genders that do not disagree. Equal birth dates and
 * cities raise the score. `related` is called for a pair that would otherwise count: parents, children, siblings, and
 * partners often share a name and are not duplicates. Blocks by the first letters of the first and last word keep this
 * from comparing everyone with everyone; a block is capped.
 */
export function findPairs(people: Candidate[], related: (a: string, b: string) => boolean, limit = 50): { a: Candidate; b: Candidate; score: number }[] {
  const words = new Map(people.map((person) => [person.id, tokens(person.name)]))
  const blocks = new Map<string, Candidate[]>()
  for (const person of people) {
    const list = words.get(person.id)!
    if (!list.length) continue
    for (const key of new Set([`f:${list[0]!.slice(0, 2)}`, `l:${list[list.length - 1]!.slice(0, 2)}`])) {
      const block = blocks.get(key) ?? []
      if (block.length < 300) block.push(person)
      blocks.set(key, block)
    }
  }
  const seen = new Set<string>()
  const pairs: { a: Candidate; b: Candidate; score: number }[] = []
  for (const block of blocks.values()) {
    for (let i = 0; i < block.length; i += 1) {
      for (let j = i + 1; j < block.length; j += 1) {
        const [a, b] = [block[i]!, block[j]!]
        const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`
        if (seen.has(key)) continue
        seen.add(key)
        if (a.gender !== 'unspecified' && b.gender !== 'unspecified' && a.gender !== b.gender) continue
        const [ya, yb] = [year(a.birthDate), year(b.birthDate)]
        if (ya !== undefined && yb !== undefined && Math.abs(ya - yb) > 1) continue
        const similarity = nameSimilarity(words.get(a.id)!, words.get(b.id)!)
        if (similarity === 0 || related(a.id, b.id)) continue
        const score = similarity + (a.birthDate && a.birthDate === b.birthDate ? 0.2 : 0) + (a.city && a.city.toLowerCase() === b.city.toLowerCase() ? 0.05 : 0)
        pairs.push({ a, b, score })
      }
    }
  }
  return pairs.sort((x, y) => y.score - x.score).slice(0, limit)
}
