// `bun scripts/wilayah/bench.ts`: times the search and the postal lookup on the committed files, cold (first request of
// an isolate: files read and parsed) and warm. The Free plan gives a Worker request 10 ms of CPU; keep the worst warm
// case well under it (docs/wilayah/PLAN.md, Log). Bun is not workerd, so treat the numbers as a guide.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSearchQuery, type SearchQuery } from '../../src/features/wilayah/contract'
import { postalLookup, regionDetail, search } from '../../src/features/wilayah/lookup'
import { answerMcp } from '../../src/features/wilayah/mcp'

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
// Typos: nothing found first, then each word corrected against the dictionary and the search run again. The last one
// has four long misspelled words starting with common letters.
for (const q of ['karang pilang', 'bandung', 'sumber rejo', 'barat tanjung pantai karya',
  'karang pilnag', 'soerabaja', 'sumbre rjeo', 'brata tanjnug pnatai kraya', 'sukamakmurr sindanglayaa sukamajuu sumberjayaa']) {
  memory = new Map()
  const cold = await time(() => search(read, query(q)))
  const warm = await time(() => search(read, query(q)), 20)
  console.log(`search ${q.padEnd(48)} cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(2)} ms`)
}
memory = new Map()
console.log(`postal 97791 (9 kecamatan)          cold ${(await time(() => postalLookup(read, '97791'))).toFixed(1)} ms`)
memory = new Map()
// A kabupaten/kota reads stats.json (552 rows) besides its parent's list.
console.log(`region 35.78 (with stats.json)      cold ${(await time(() => regionDetail(read, '35.78'))).toFixed(1)} ms, warm ${(await time(() => regionDetail(read, '35.78'), 20)).toFixed(2)} ms`)

// MCP: one request builds a server and a transport (SDK) and validates the arguments before the lookup runs.
const mcp = (method: string, params?: unknown) => {
  const body = { jsonrpc: '2.0', id: 1, method, params }
  const request = new Request('https://wilayah.example/api/v1/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' },
    body: JSON.stringify(body),
  })
  return answerMcp(request, body, read).then(response => response.text())
}
await time(() => mcp('tools/list'), 5)
for (const [label, method, params] of [
  ['tools/list', 'tools/list', undefined],
  ['wilayah.region 35.78.01', 'tools/call', { name: 'wilayah.region', arguments: { code: '35.78.01' } }],
  ['wilayah.search karang pilang', 'tools/call', { name: 'wilayah.search', arguments: { query: 'karang pilang' } }],
  ['wilayah.search heaviest', 'tools/call', { name: 'wilayah.search', arguments: { query: 'barat tanjung pantai karya', limit: 50 } }],
] as const) {
  console.log(`mcp ${label.padEnd(44)} warm ${(await time(() => mcp(method, params), 20)).toFixed(2)} ms`)
}
