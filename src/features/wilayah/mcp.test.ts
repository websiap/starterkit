// The public MCP server (docs/wilayah/SPEC.md, "MCP") through the Worker, on the fixture dataset: no account, no
// Origin (AI apps call from their servers), read-only tools over the same lookups as the HTTP endpoints.
import { exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useFileReader } from './files'
import { input } from './fixture'
import { generate } from './generate'

const { files } = generate(input())
const REVISION = '2025-11-25'
let ipCounter = 0

const send = (body: unknown, { method = 'POST', headers = {} as Record<string, string>, ip = `198.51.100.${++ipCounter % 250}` } = {}) =>
  exports.default.fetch(new Request('https://wilayah.example/api/v1/mcp', {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': REVISION, 'CF-Connecting-IP': ip, ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  }))
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params })
type ToolResult = { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> }
const callTool = async (name: string, args: Record<string, unknown>) => {
  const response = await send(rpc('tools/call', { name, arguments: args }))
  expect(response.status).toBe(200)
  return (await response.json() as { result: ToolResult }).result
}

beforeEach(() => useFileReader(async path => files.get(path) ?? null))
afterEach(() => useFileReader(null))

describe('public MCP server', () => {
  it('initializes without an account or an Origin, and names itself', async () => {
    const response = await send(rpc('initialize', { protocolVersion: REVISION, capabilities: {}, clientInfo: { name: 'test', version: '0' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const { result } = await response.json() as { result: { protocolVersion: string; serverInfo: { name: string }; instructions: string; capabilities: object } }
    expect(result.protocolVersion).toBe(REVISION)
    expect(result.serverInfo.name).toBe('wilayah')
    expect(result.instructions).toContain('Cahya DSN')
    expect(result.capabilities).toHaveProperty('tools')
  })

  it('lists four read-only tools', async () => {
    const { result } = await (await send(rpc('tools/list'))).json() as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } }
    expect(result.tools.map(tool => tool.name)).toEqual(['wilayah.search', 'wilayah.region', 'wilayah.children', 'wilayah.postalCode'])
    expect(result.tools.every(tool => tool.annotations.readOnlyHint)).toBe(true)
  })

  it('wilayah.search finds by name, corrects typos, filters by level', async () => {
    const found = await callTool('wilayah.search', { query: 'karang pilang', limit: 1 })
    expect(found.structuredContent).toEqual({ query: 'karang pilang', data: [{ code: '35.78.01', name: 'Karang Pilang', level: 'district', path: 'Karang Pilang, Kota Surabaya, Jawa Timur' }] })
    expect(JSON.parse(found.content[0]!.text)).toEqual(found.structuredContent)
    expect((await callTool('wilayah.search', { query: 'karang pilnag' })).structuredContent).toMatchObject({ corrected: 'karang pilang' })
    const villages = (await callTool('wilayah.search', { query: 'karang', levels: ['village'] })).structuredContent as { data: { level: string }[] }
    expect(villages.data.every(hit => hit.level === 'village')).toBe(true)
  })

  it('wilayah.region, wilayah.children, and wilayah.postalCode answer like the HTTP endpoints', async () => {
    expect((await callTool('wilayah.region', { code: '35.78.01' })).structuredContent).toMatchObject({ name: 'Karang Pilang', postal_codes: ['60221', '60222', '60223'] })
    expect((await callTool('wilayah.region', { code: '35' })).structuredContent).toMatchObject({ area_km2: 350.54, population: { total: 3020000 } })
    const provinces = (await callTool('wilayah.children', {})).structuredContent as { data: { code: string }[] }
    expect(provinces.data.map(item => item.code)).toEqual(['11', '35'])
    const villages = (await callTool('wilayah.children', { code: '35.78.01' })).structuredContent as { parents: { code: string }[]; data: { code: string; postal_code: string }[] }
    expect(villages.parents.map(parent => parent.code)).toEqual(['35', '35.78', '35.78.01'])
    expect(villages.data[0]).toEqual({ code: '35.78.01.1001', name: 'Karang Pilang', postal_code: '60221' })
    const postal = (await callTool('wilayah.postalCode', { postal_code: '60221' })).structuredContent as { districts: { villages: { code: string }[] }[] }
    expect(postal.districts[0]!.villages.map(village => village.code)).toEqual(['35.78.01.1001', '35.78.01.1004'])
  })

  it('answers a refused or unknown value as a tool error in Indonesian', async () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['wilayah.region', { code: '35.99' }, 'Kode wilayah 35.99 tidak ditemukan.'],
      ['wilayah.children', { code: '35.78.01.1001' }, 'Desa/kelurahan tidak punya wilayah di bawahnya.'],
      ['wilayah.children', { code: '35.99' }, 'Kode wilayah 35.99 tidak ditemukan.'],
      ['wilayah.postalCode', { postal_code: '99999' }, 'Kode pos 99999 tidak ditemukan.'],
      ['wilayah.search', { query: 'a b' }, 'Kata kunci minimal 3 huruf.'],
    ]
    for (const [name, args, message] of cases) {
      const result = await callTool(name, args)
      expect(result.isError, name).toBe(true)
      expect(result.content[0]!.text, name).toBe(message)
    }
    const shape = await callTool('wilayah.region', { code: 'x' })
    expect(shape.isError).toBe(true)
    const extra = await callTool('wilayah.region', { code: '35', owner: 'me' })
    expect(extra.isError).toBe(true)
  })

  it('says when no data is deployed', async () => {
    useFileReader(async () => null)
    const result = await callTool('wilayah.region', { code: '35' })
    expect(result).toMatchObject({ isError: true, content: [{ text: 'Data wilayah belum tersedia.' }] })
  })

  it('refuses GET, a batch, bad JSON, and a large body; counts against the rate limit', async () => {
    const get = await send(undefined, { method: 'GET' })
    expect(get.status).toBe(405)
    expect(get.headers.get('Allow')).toBe('POST, OPTIONS')
    expect((await send([rpc('tools/list')])).status).toBe(400)
    expect((await send('{')).status).toBe(400)
    expect((await send(rpc('tools/call', { name: 'wilayah.search', arguments: { query: 'x'.repeat(20_000) } }))).status).toBe(413)

    const ip = '198.51.100.251'
    let last = 200
    for (let i = 0; i < 125 && last !== 429; i++) last = (await send(rpc('tools/list'), { ip })).status
    expect(last).toBe(429)
  })
})
