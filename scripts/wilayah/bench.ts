// `bun scripts/wilayah/bench.ts`: times the search and the postal lookup on the committed files, cold (first request of
// an isolate: files read and parsed) and warm. The Free plan gives a Worker request 10 ms of CPU; keep the worst warm
// case well under it (docs/wilayah/PLAN.md, Log). Bun is not workerd, so treat the numbers as a guide.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSearchQuery, type SearchQuery } from '../../src/features/wilayah/contract'
import { postalLookup, search } from '../../src/features/wilayah/lookup'

const root = join(import.meta.dirname, '..', '..', 'public', 'api', 'v1')
let memory = new Map<string, unknown>()
const read = async <T>(path: string): Promise<T | null> => {
  if (!memory.has(path)) {
    try { memory.set(path, JSON.parse(readFileSync(join(root, path), 'utf8'))) } catch { return null }
  }
  return memory.get(path) as T
}
const query = (q: string) => parseSearchQuery(new URLSearchParams({ q, limit: '50' })) as SearchQuery
const time = async (run: () => Promise<unknown>, times = 1) => {
  const start = performance.now()
  for (let i = 0; i < times; i++) await run()
  return (performance.now() - start) / times
}

await time(() => search(read, query('warm up the JIT')), 5)
// The heaviest query reads the four largest shards (bar, tan, pan, kar).
for (const q of ['karang pilang', 'bandung', 'sumber rejo', 'barat tanjung pantai karya']) {
  memory = new Map()
  const cold = await time(() => search(read, query(q)))
  const warm = await time(() => search(read, query(q)), 20)
  console.log(`search ${q.padEnd(28)} cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(2)} ms`)
}
memory = new Map()
console.log(`postal 97791 (9 kecamatan)          cold ${(await time(() => postalLookup(read, '97791'))).toFixed(1)} ms`)
