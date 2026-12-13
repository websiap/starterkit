// The OpenAPI document (docs/wilayah/SPEC.md, "OpenAPI"): served per installation, and true to the API: every route
// and every kind of generated file is described, and what they answer parses with the document's own schemas.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { call, ORIGIN } from '../../../tests/helpers'
import { changelogFiles, diffSnapshots, snapshotOf, type ChangeEntry } from './changes'
import { useFileReader } from './files'
import { input, POSTAL, REGIONS } from './fixture'
import { generate } from './generate'
import { fileOperation, MCP_PATH, OPENAPI_PATH, OPERATIONS } from './openapi'

const generated = generate(input())
// Two changelog entries: the committed first one, and one made from the fixture with every kind of change.
const changed = generate(input({
  regions: { ...input().regions, rows: [...REGIONS.filter(([code]) => code !== '11.01.02.2019'), ['35.78.02.1002', 'Pagesangan']]
    .map(([code, name]): [string, string] => code === '35.78.01.1002' ? [code, 'Kebraon Baru'] : [code, name]) },
  postal: { ...input().postal, rows: [...POSTAL.filter(([code]) => code !== '11.01.02.2019'), ['35.78.02.1002', '60233']]
    .map(([code, postal]): [string, string] => code === '35.78.01.1003' ? [code, '60224'] : [code, postal]) },
}))
const firstEntry = Object.values(import.meta.glob<ChangeEntry>('/scripts/wilayah/changelog/*.json', { import: 'default', eager: true }))[0]!
const diff = diffSnapshots(snapshotOf(generated.files), snapshotOf(changed.files))
const files = new Map([...generated.files, ...changelogFiles([firstEntry, {
  version: changed.version, previous: firstEntry.version, source_edited: firstEntry.source_edited,
  source_commits: firstEntry.source_commits, counts: changed.counts, ...diff, stats: [['35.78', 'Kota Surabaya']],
}])])

let ipCounter = 0
const get = (path: string, headers: Record<string, string> = {}) => call(path, { ip: `198.51.100.${++ipCounter % 250}`, headers })

beforeEach(() => useFileReader(async path => files.get(path) ?? null))
afterEach(() => useFileReader(null))

type Document = { openapi: string; info: { version: string; description: string }; servers: { url: string }[]; paths: Record<string, Record<string, unknown>> }

describe('GET /api/v1/openapi.json', () => {
  it('describes this installation, with the data attribution, from any origin', async () => {
    const response = await get('/api/v1/openapi.json', { Origin: 'https://contoh.test' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    const document = await response.json() as Document
    expect(document.openapi).toBe('3.1.0')
    expect(document.servers).toEqual([{ url: `${ORIGIN}/api/v1` }])
    expect(document.info.description).toContain('Cahya DSN')
  })

  it('answers 304 to its own ETag', async () => {
    const etag = (await get('/api/v1/openapi.json')).headers.get('ETag')!
    expect(etag).toMatch(/^"[0-9a-f]{8}"$/)
    const again = await get('/api/v1/openapi.json', { 'If-None-Match': etag })
    expect(again.status).toBe(304)
  })

  it('resolves every $ref', async () => {
    const document = await (await get('/api/v1/openapi.json')).json() as Record<string, unknown>
    const refs = [...JSON.stringify(document).matchAll(/"\$ref":"#\/([^"]+)"/g)].map(match => match[1]!)
    expect(refs.length).toBeGreaterThan(20)
    for (const ref of new Set(refs)) {
      const target = ref.split('/').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], document)
      expect(target, ref).toBeDefined()
    }
  })
})

describe('the document covers the API', () => {
  it('describes every route file under /api/v1, and no other route', async () => {
    const routes = Object.keys(import.meta.glob('./routes/api/v1/**/*.ts'))
      .map(file => file.slice('./routes/api/v1'.length, -'.ts'.length).replace(/\[\w+\]/g, '{}'))
    const described = [...OPERATIONS.filter(operation => operation.kind === 'worker').map(operation => operation.path), MCP_PATH, OPENAPI_PATH]
      .map(path => path.replace(/\{\w+\}/g, '{}'))
    expect(routes.sort()).toEqual(described.sort())
    const document = await (await get('/api/v1/openapi.json')).json() as Document
    expect(Object.keys(document.paths).sort()).toEqual([...OPERATIONS.map(operation => operation.path), MCP_PATH].sort())
  })

  it('describes every generated file but the internal index and the license text, each kind at least once', () => {
    const seen = new Set<string>()
    for (const [path, body] of files) {
      if (path.startsWith('_index/') || path === 'LICENSE-DATA.txt') continue
      const operation = fileOperation(path)
      expect(operation, path).toBeDefined()
      seen.add(operation!.path)
      const parsed = operation!.schema.safeParse(JSON.parse(body))
      expect(parsed.success, `${path}: ${parsed.error?.message}`).toBe(true)
    }
    expect([...seen].sort()).toEqual(OPERATIONS.filter(operation => operation.kind === 'file').map(operation => operation.path).sort())
  })

  it('parses what the Worker endpoints answer, errors included', async () => {
    const schemaOf = (path: string) => OPERATIONS.find(operation => operation.path === path)!.schema
    const ok = [
      ['/search', '/api/v1/search?q=karang+pilang'],
      ['/search', '/api/v1/search?q=karang+pilnag&level=district,village&limit=3'],
      ['/regions/{code}', '/api/v1/regions/35'],
      ['/regions/{code}', '/api/v1/regions/35.78'],
      ['/regions/{code}', '/api/v1/regions/35.78.01'],
      ['/regions/{code}', '/api/v1/regions/35.78.01.1001'],
      ['/postal-codes/{postal_code}', '/api/v1/postal-codes/60221'],
    ]
    for (const [path, url] of ok) {
      const response = await get(url!)
      expect(response.status, url).toBe(200)
      const parsed = schemaOf(path!).safeParse(await response.json())
      expect(parsed.success, `${url}: ${parsed.error?.message}`).toBe(true)
    }
    const document = await (await get('/api/v1/openapi.json')).json() as { components: { schemas: Record<string, unknown> } }
    expect(document.components.schemas.Error).toBeDefined()
    for (const [url, status] of [['/api/v1/search?q=ab', 400], ['/api/v1/regions/99', 404], ['/api/v1/postal-codes/1234', 400]] as const) {
      const response = await get(url)
      expect(response.status, url).toBe(status)
      expect(Object.keys(await response.json() as object)).toEqual(['error'])
    }
  })
})
