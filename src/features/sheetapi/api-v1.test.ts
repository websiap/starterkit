import { createExecutionContext, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import worker from '@/index'
import type { Cell } from './google-auth'
import { bootstrapAdmin, ORIGIN } from '../../../tests/helpers'
const prefix = '/api/v1'
const sheet = 'Sales'
const header = ['id', 'name', 'active']
const rows = [['2', 'Ada', 'TRUE'], ['10', 'Ben', 'FALSE'], ['12', 'Ada', '']]
const credentials = { client_email: 'sheetapi@example.iam.gserviceaccount.com', project_id: 'test', private_key: '' }
let adminCookie: string
beforeAll(async () => {
  const { privateKey: key } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  credentials.private_key = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', key))))}\n-----END PRIVATE KEY-----`
})
beforeEach(async () => {
  const { cookie } = await bootstrapAdmin()
  adminCookie = cookie
})
afterEach(() => vi.restoreAllMocks())

async function register(spreadsheetId: string) {
  const response = await admin(`/apis`, 'POST', { url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` })
  expect(response.status).toBe(201)
  return response.json<{ key: string; api: { id: string } }>()
}

async function admin(path: string, method = 'GET', body?: unknown) {
  const ctx = createExecutionContext()
  const response = await worker.fetch(new Request(`${ORIGIN}/api/admin/sheetapi${path}`, {
    method, headers: { Cookie: adminCookie, Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx)
  await waitOnExecutionContext(ctx)
  return response
}

async function api(path: string, { key, method = 'GET', body, headers = {} }: { key?: string; method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const ctx = createExecutionContext()
  const res = await worker.fetch(new Request(`${ORIGIN}${prefix}${path}`, {
    method, headers: { Origin: 'https://client.example', ...(key ? { 'X-Private-Api-Key': key } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}

type Requests = { requests: { deleteDimension?: { range: { startIndex: number; endIndex: number } } }[] }
type Values = { data: { range: string; values: Cell[][] }[] }
const columnIndex = (letters: string) => [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1

/** What Google answers for `'Tab'!B2:C`: rows without the empty cells at their end, and no empty rows at the end. */
function readRange(grid: Cell[][], range: string): Cell[][] {
  const [, left, top, right = left, bottom] = /!([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(range)!
  const last = range.includes(':') ? Number(bottom) || Infinity : Number(top)
  const rows = grid.slice(Number(top) - 1, last).map(row => row.slice(columnIndex(left), columnIndex(right) + 1))
  for (const row of rows) while (row.length && (row.at(-1) ?? '') === '') row.pop()
  while (rows.length && !rows.at(-1)!.length) rows.pop()
  return rows
}

/** `grid` is the tab Google holds. Writes change it only with `live`; `beforeRead` runs before the nth read of values. */
async function mockGoogle() {
  const google = { grid: [header, ...rows] as Cell[][], live: false, valueReads: 0, beforeRead: (_nth: number): void | Promise<void> => {}, exchanges: [] as string[], writes: [] as { path: string; data: unknown }[], metadataReads: 0, fail: 0, beforeReply: () => {} }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    if (url.hostname === 'oauth2.googleapis.com') {
      const data = await req.formData()
      const segments = String(data.get('assertion')).split('.')
      expect(segments).toHaveLength(3)
      const { iss } = JSON.parse(atob(segments[1].replaceAll('-', '+').replaceAll('_', '/')))
      google.exchanges.push(iss)
      return Response.json({ access_token: iss, expires_in: 3600 })
    }
    if (url.hostname === 'www.googleapis.com') return Response.json({ capabilities: { canEdit: true } })
    expect(url.hostname).toBe('sheets.googleapis.com')
    const path = decodeURIComponent(url.pathname)
    google.beforeReply()
    if (google.fail === 404) return Response.json({ error: { message: 'Requested entity was not found.' } }, { status: 404 })
    if (google.fail === 500) throw new Error('Google network unavailable')
    if (req.method === 'POST') {
      const data = await req.json()
      google.writes.push({ path, data })
      if (google.live) {
        for (const { deleteDimension } of (data as Requests).requests ?? []) {
          if (deleteDimension) google.grid.splice(deleteDimension.range.startIndex, deleteDimension.range.endIndex - deleteDimension.range.startIndex)
        }
        for (const { range, values } of (data as Values).data ?? []) {
          const [, letters, row] = /!([A-Z]+)(\d+)$/.exec(range)!
          google.grid[Number(row) - 1][columnIndex(letters)] = values[0][0]
        }
      }
      return Response.json({})
    }
    if (path.endsWith('/values:batchGet')) {
      await google.beforeRead(++google.valueReads)
      return Response.json({ valueRanges: url.searchParams.getAll('ranges').map(range => ({ values: readRange(google.grid, range) })) })
    }
    if (url.searchParams.get('fields') !== 'properties(title)') google.metadataReads++
    return Response.json({ properties: { title: 'Example' }, sheets: [{ properties: { title: sheet, sheetId: 4, gridProperties: { rowCount: 8 } } }] })
  })
  expect((await admin('/google', 'PUT', { credentials })).status).toBe(200)
  return google
}

const json = async (result: Response, status = 200) => {
  expect(result.status).toBe(status)
  return result.json()
}

describe('SheetAPI v1', () => {
  it('preflights PATCH, adds CORS on errors, and accepts all key channels with precedence', async () => {
    const google = await mockGoogle()
    const a = await register('sheet-first')
    const b = await register('sheet-second')
    const preflight = await api(`/${a.api.id}/name/Ada`, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'Authorization, Content-Type, X-Private-Api-Key' } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
    expect((await api('/spreadsheets')).status).toBe(404)
    const unauthorized = await api(`/${a.api.id}/sheets`, { key: 'invalid', headers: { Authorization: `Bearer ${a.key}` } })
    expect(unauthorized.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(unauthorized.headers.get('Cache-Control')).toBe('no-store')
    expect(await json(unauthorized, 401)).toEqual({ error: 'Unauthorized' })
    for (const options of [{ key: a.key }, { headers: { Authorization: `Bearer ${a.key}` } }]) expect(await json(await api(`/${a.api.id}/sheets`, options))).toEqual({ sheets: ['Sales'] })
    expect(await json(await api(`/${b.api.id}/sheets?key=${b.key}`))).toEqual({ sheets: ['Sales'] })
    const unknown = await api('/00000000-0000-0000-0000-000000000000/sheets')
    expect(await json(unknown, 404)).toMatchObject({ error: 'Not found' })
    expect(unknown.headers.get('Cache-Control')).toBe('no-store')
    google.fail = 404
    const missing = await api(`/${a.api.id}/sheets`, { key: a.key })
    expect(missing.headers.get('Cache-Control')).toBe('no-store')
    expect(await json(missing, 404)).toEqual({ error: 'Requested entity was not found.' })
    google.fail = 500
    const failed = await api(`/${a.api.id}/sheets`, { key: a.key })
    expect(failed.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(failed.headers.get('Cache-Control')).toBe('no-store')
    expect(await json(failed, 500)).toEqual({ error: 'Internal server error' })
  })

  it('serves read, filters, sort, pagination, search, cells, and metadata without leaking row indices', async () => {
    const google = await mockGoogle()
    const { api: registration, key } = await register('book')
    const id = registration.id
    expect(await json(await api(`/${id}?cast_numbers=id&sort_by=id&sort_order=desc&offset=1&limit=1&single_object=true`, { key }))).toEqual({ id: 10, name: 'Ben', active: false })
    expect(await json(await api(`/${id}/name/Ada`, { key }))).toEqual([{ id: '2', name: 'Ada', active: true }, { id: '12', name: 'Ada', active: null }])
    expect(await json(await api(`/${id}/search?name=ad*&id[]=%3E2&id[]=%3C20&cast_numbers=id`, { key }))).toEqual([{ id: 12, name: 'Ada', active: null }])
    expect(await json(await api(`/${id}/search_or?name=ben&id=2&offset=1&limit=1`, { key }))).toEqual([{ id: '10', name: 'Ben', active: false }])
    expect(await json(await api(`/${id}/count`, { key }))).toEqual({ rows: 3 })
    expect(await json(await api(`/${id}/sheets`, { key }))).toEqual({ sheets: ['Sales'] })
    expect(await json(await api(`/${id}/cells/A1,B2`, { key }))).toEqual({ A1: 'id', B2: 'Ada' })
    expect(google.metadataReads).toBe(7)
    expect(google.writes).toEqual([])
  })

  it('creates, updates, and deletes rows and sheets with legacy response shapes', async () => {
    const google = await mockGoogle()
    const { api: registration, key } = await register('book-writer')
    const id = registration.id
    const enable = await admin(`/apis/${id}`, 'PATCH', { permissions: { create: true, update: true, delete: true } })
    expect(enable.ok).toBe(true)
    expect(await json(await api(`/${id}?tz_offset=5.5`, { key, method: 'POST', body: { data: [{ id: 'INCREMENT', date: 'DATETIME', stamp: 'TIMESTAMP' }, { id: 'INCREMENT' }] } }), 201)).toEqual({ created: 2 })
    expect(google.writes[0].data).toEqual({ valueInputOption: 'USER_ENTERED', data: [{ range: "'Sales'!D1", values: [['date']] }, { range: "'Sales'!E1", values: [['stamp']] }] })
    expect(google.writes[1].data).toEqual({ values: [[13, '', '', expect.stringMatching(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/), expect.any(Number)], [14, '', '', '', '']] })
    expect(await json(await api(`/${id}/name/Ada`, { key, method: 'PATCH', body: { id: 'INCREMENT', status: 'done' } }))).toEqual({ updated: 2 })
    expect(google.writes[2].data).toEqual({ valueInputOption: 'USER_ENTERED', data: [
      { range: "'Sales'!D1", values: [['status']] }, { range: "'Sales'!A2", values: [[13]] }, { range: "'Sales'!A4", values: [[13]] }, { range: "'Sales'!D2", values: [['done']] }, { range: "'Sales'!D4", values: [['done']] },
    ] })
    expect(await json(await api(`/${id}/name/Ada`, { key, method: 'DELETE' }))).toEqual({ deleted: 2 })
    expect(google.writes[3].data).toMatchObject({ requests: [{ deleteDimension: { range: { startIndex: 3, endIndex: 4 } } }, { deleteDimension: { range: { startIndex: 1, endIndex: 2 } } }] })
    expect(await json(await api(`/${id}/all`, { key, method: 'DELETE' }))).toEqual({ deleted: 7 })
    expect(await json(await api(`/${id}/all`, { key, method: 'DELETE', body: { with_first_row: true } }))).toEqual({ deleted: 8 })
    expect(google.writes[5].data).toMatchObject({ requests: [{ insertDimension: { range: { startIndex: 0, endIndex: 1 } } }, { deleteDimension: { range: { startIndex: 1, endIndex: 9 } } }] })
    expect(await json(await api(`/${id}/sheet`, { key, method: 'POST', body: { name: 'New', first_row: ['id'] } }), 201)).toEqual({ created: 1 })
    expect(await json(await api(`/${id}/sheet`, { key, method: 'DELETE', body: { name: 'Sales' } }))).toEqual({ deleted: 1 })
    expect(google.writes.at(-1)?.data).toEqual({ requests: [{ deleteSheet: { sheetId: 4 } }] })
    expect(await json(await api(`/${id}/sheet`, { key, method: 'DELETE', body: { name: 'Missing' } }), 404)).toEqual({ error: 'Sheet not found' })
    expect(await json(await api(`/${id}`, { key, method: 'POST', body: { id: 'INCREMENT', name: 'New' } }), 201)).toEqual({ created: 1 })
    expect(google.writes.at(-1)?.data).toEqual({ values: [[13, 'New', '']] })
    const before = google.writes.length
    expect(await json(await api(`/${id}`, { key, method: 'POST', body: { name: { invalid: true } } }), 400)).toEqual({ error: 'Invalid rows' })
    expect(google.writes).toHaveLength(before)
  })

  it('serves registered Markdown only under its read policy and documents the endpoint ID', async () => {
    await mockGoogle()
    const { api: registration, key } = await register('sheet-docs')
    const id = registration.id
    const forbidden = await api(`/${id}/docs`)
    expect(forbidden.status).toBe(401)
    expect((await admin('/../settings/sheetapi', 'PUT', { changes: { 'sheetapi.tzOffset': 9 } })).ok).toBe(true)
    const settings = await admin(`/apis/${id}`, 'PATCH', { public_read: true })
    expect(settings.ok).toBe(true)
    const result = await api(`/${id}/docs`)
    expect(result.status).toBe(200)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(result.headers.get('Content-Type')).toContain('text/markdown')
    const text = await result.text()
    expect(text).toContain('Base URL: `' + ORIGIN + '/api/v1/' + id + '`')
    expect(text).toContain('| Sales | id, name, active |')
    expect(text).toContain('default: `9`')
    expect(text).not.toContain('/api/v1/sheet-docs')
    expect((await api(`/${id}/docs?key=`)).status).toBe(401)
    expect(text).not.toContain(key)
  })
  it('enforces explicit operation groups and API-specific keys', async () => {
    const google = await mockGoogle()
    const { api: first, key: firstKey } = await register('isolated-1')
    const { api: second, key: secondKey } = await register('isolated-2')
    expect((await api(`/${first.id}/sheets`, { key: secondKey })).status).toBe(401)
    const path = `/apis/${first.id}`
    expect((await admin(path, 'PATCH', { public_read: true, permissions: { read: false, search: false } })).ok).toBe(true)
    const denied: [string, string][] = [['GET', '/docs'], ['GET', '/search_or'], ['POST', '/sheet'], ['PATCH', '/name/Ada'], ['DELETE', '/all']]
    for (const [method, suffix] of denied) expect((await api(`/${first.id}${suffix}`, { method, key: firstKey })).status).toBe(403)
    expect(google.metadataReads).toBe(0)
    expect(google.writes).toHaveLength(0)
    expect((await admin(path, 'PATCH', { permissions: { read: true, search: true, create: true } })).ok).toBe(true)
    expect((await api(`/${first.id}/search`)).status).toBe(200)
    expect((await api(`/${first.id}`, { method: 'POST', body: { id: 'new' } })).status).toBe(401)
    expect((await api(`/${first.id}/sheets`)).status).toBe(200)
    expect((await api(`/${first.id}/sheets`, { key: secondKey })).status).toBe(401)
    const rotated = await admin(`${path}/rotate-key`, 'POST')
    expect(rotated.headers.get('Cache-Control')).toBe('no-store')
    const { key: newKey } = await rotated.json<{ key: string }>()
    expect((await api(`/${first.id}/sheets`, { key: firstKey })).status).toBe(401)
    expect((await api(`/${first.id}/sheets`, { key: newKey })).status).toBe(200)
    expect((await api('/isolated-1/sheets', { key: newKey })).status).toBe(404)
    const inactive = await admin(path, 'PATCH', { active: false })
    expect(inactive.ok).toBe(true)
    expect((await api(`/${first.id}/sheets`)).status).toBe(404)
    expect((await api(`/${second.id}/sheets`, { key: secondKey })).status).toBe(200)
  })

  it('counts successful calls under the UTC day they started and isolates counter failures', async () => {
    const google = await mockGoogle()
    const { api: registration, key } = await register('metered')
    const id = registration.id
    const db = database(env)
    const midnight = Math.floor(Date.now() / 86_400_000) * 86_400_000
    const day = new Date(midnight - 1).toISOString().slice(0, 10)
    const now = vi.spyOn(Date, 'now').mockReturnValue(midnight - 1)
    google.beforeReply = () => { now.mockReturnValue(midnight) }
    expect((await api(`/${id}/sheets`, { key })).status).toBe(200)
    google.beforeReply = () => {}
    now.mockRestore()
    expect((await api(`/${id}/sheets`)).status).toBe(401)
    expect((await api(`/${id}/sheets`, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET' } })).status).toBe(204)
    google.fail = 404
    expect((await api(`/${id}/sheets`, { key })).status).toBe(404)
    google.fail = 0
    const usage = (await db.sheetapiGetApiDetail(id))!.usage
    expect(usage).toHaveLength(30)
    expect(usage.filter(row => row.count)).toEqual([{ day, count: 1 }])
    await runInDurableObject(db, (_, state) => state.storage.sql.exec(`CREATE TRIGGER test_reject_usage BEFORE INSERT ON sheetapi_usage_daily BEGIN SELECT RAISE(ABORT, 'test counter failure'); END;`))
    expect((await api(`/${id}/sheets`, { key })).status).toBe(200)
    expect((await db.sheetapiGetApiDetail(id))!.usage.filter(row => row.count)).toEqual([{ day, count: 1 }])
  })
})

/** A registered API that may write, on a tab that really changes. */
async function writable(spreadsheetId: string, grid: Cell[][]) {
  const google = await mockGoogle()
  const { api: { id }, key } = await register(spreadsheetId)
  expect((await admin(`/apis/${id}`, 'PATCH', { permissions: { create: true, update: true, delete: true } })).ok).toBe(true)
  Object.assign(google, { grid, live: true })
  return { google, call: (path: string, method = 'GET', body?: unknown) => api(`/${id}${path}`, { key, method, body }) }
}

describe('rows by column', () => {
  const people = () => [['id', 'name', 'note'], ['1', 'Ada', ''], ['2', 'undefined', 'null'], ['3', 'Ben']]

  it('refuses to change or delete by a column that is not in the header row', async () => {
    const { google, call } = await writable('missing-column', people())
    for (const value of ['undefined', 'null', 'Ada']) {
      expect(await json(await call(`/nama/${value}`, 'DELETE'), 404)).toEqual({ error: 'Column not found' })
      expect(await json(await call(`/nama/${value}`, 'PATCH', { note: 'x' }), 404)).toEqual({ error: 'Column not found' })
      expect(await json(await call(`/nama/${value}`))).toEqual([])
    }
    expect(await json(await call('/__rowIndex/2', 'DELETE'), 404)).toEqual({ error: 'Column not found' })
    expect(google.writes).toEqual([])
    expect(google.grid).toEqual(people())
  })

  it('matches the words "undefined" and "null" only in cells that hold them', async () => {
    const { google, call } = await writable('words', people())
    expect(await json(await call('/note/undefined'))).toEqual([])
    expect(await json(await call('/note/null'))).toEqual([{ id: '2', name: 'undefined', note: 'null' }])
    expect(await json(await call('/search?note=null'))).toEqual([{ id: '2', name: 'undefined', note: 'null' }])
    expect(await json(await call('/search?note=undefined'))).toEqual([])
    expect(await json(await call('/search?missing=undefined'))).toEqual([])
    expect(await json(await call('/note/undefined', 'DELETE'))).toEqual({ deleted: 0 })
    expect(await json(await call('/note/undefined', 'PATCH', { name: 'x' }))).toEqual({ updated: 0 })
    expect(await json(await call('/note/null', 'PATCH', { id: 'changed' }))).toEqual({ updated: 1 })
    expect(await json(await call('/name/undefined', 'DELETE'))).toEqual({ deleted: 1 })
    expect(google.grid).toEqual([people()[0], people()[1], people()[3]])
  })

  it('never reaches rows, or "delete all", through an empty column or value', async () => {
    const { google, call } = await writable('empty-segments', people())
    for (const path of ['', '/', '/name', '/name/', '/name//', '//', '//Ada', '//undefined', '/all/', '/all/.', '/all/x/..', '/name/..', '/name/.']) {
      for (const method of ['DELETE', 'PATCH']) {
        expect((await call(path, method, { note: 'x' })).status, `${method} ${path}`).toBe(404)
      }
    }
    for (const path of ['/all/undefined', '/all/null', '/name/%20']) await call(path, 'DELETE')
    expect(google.writes).toEqual([])
    // An empty search value asks for empty cells; it still only reads.
    expect(await json(await call('/search?note='))).toMatchObject([{ id: '1' }, { id: '3' }])
  })

  it('uses the last of two columns with the same name to find rows, as reading does', async () => {
    const { google, call } = await writable('same-names', [['id', 'tag', 'tag'], ['1', 'a', 'b'], ['2', 'b', 'a']])
    expect(await json(await call('/tag/b'))).toEqual([{ id: '1', tag: 'b' }])
    expect(await json(await call('/tag/b', 'DELETE'))).toEqual({ deleted: 1 })
    expect(google.grid.slice(1)).toEqual([['2', 'b', 'a']])
  })
})

describe('changes during a request', () => {
  const stock = () => [['id', 'name', 'qty'], ['1', 'Ada', '5'], ['2', 'Ben', '6'], ['3', 'Cid', '7']]

  it('hits the right row when somebody moved the rows before the last read', async () => {
    const { google, call } = await writable('moved-rows', stock())
    google.beforeRead = nth => { if (nth === 2) google.grid.splice(1, 0, ['9', 'New', '1']) }
    expect(await json(await call('/name/Ben', 'DELETE'))).toEqual({ deleted: 1 })
    expect(google.grid.map(row => row[1])).toEqual(['name', 'New', 'Ada', 'Cid'])
    google.valueReads = 0
    google.beforeRead = nth => { if (nth === 2) google.grid.push(...google.grid.splice(1, 2)) }
    expect(await json(await call('/name/Cid', 'PATCH', { qty: 'INCREMENT' }))).toEqual({ updated: 1 })
    expect(google.grid).toEqual([['id', 'name', 'qty'], ['3', 'Cid', 8], ['9', 'New', '1'], ['1', 'Ada', '5']])
  })

  it('refuses when the columns moved', async () => {
    const { google, call } = await writable('moved-columns', stock())
    for (const [method, body] of [['DELETE'], ['PATCH', { qty: '1' }]] as const) {
      google.grid = stock()
      google.valueReads = 0
      google.beforeRead = nth => { if (nth === 2) for (const row of google.grid) row.unshift(row.pop()!) }
      expect(await json(await call('/name/Ben', method, body), 409)).toEqual({ error: expect.stringContaining('Nothing was changed') })
    }
    expect(google.writes).toEqual([])
  })

  it('lets writes of the app to one spreadsheet wait for each other, also after a failure', async () => {
    const { google, call } = await writable('two-writers', stock())
    google.beforeRead = () => new Promise(resolve => setTimeout(resolve, 5))
    const answers = await Promise.all([
      call('/name/Ada', 'DELETE'), call('/nope/x', 'DELETE'), call('/name/Ben', 'PATCH', { qty: '60' }), call('/name/Cid', 'DELETE'),
    ])
    expect(answers.map(answer => answer.status)).toEqual([200, 404, 200, 200])
    expect(google.grid).toEqual([['id', 'name', 'qty'], ['2', 'Ben', '60']])
  })

  it('asks Google for little: three reads for a delete without a tab name', async () => {
    const { google, call } = await writable('few-reads', stock())
    google.metadataReads = 0
    await call('/name/Ada', 'DELETE')
    expect({ metadata: google.metadataReads, values: google.valueReads, writes: google.writes.length }).toEqual({ metadata: 1, values: 2, writes: 1 })
  })
})

describe('sorting', () => {
  const values = [['n'], ['10'], ['x'], ['9'], [''], ['-1'], ['2.5'], ['100']]
  const sorted = async (call: (path: string) => Promise<Response>, query: string) => (await json(await call(`?sort_by=n${query}`)) as { n: Cell }[]).map(row => row.n)

  it('sorts a column cast to numbers by size, and any other column by text as before', async () => {
    const { call } = await writable('sorting', values)
    expect(await sorted(call, '&cast_numbers=n')).toEqual([null, -1, 2.5, 9, 10, 100, 'x'])
    expect(await sorted(call, '&cast_numbers=n&sort_order=desc')).toEqual(['x', 100, 10, 9, 2.5, -1, null])
    expect(await sorted(call, '')).toEqual([null, '-1', '10', '100', '2.5', '9', 'x'])
    expect(await sorted(call, '&cast_numbers=other')).toEqual([null, '-1', '10', '100', '2.5', '9', 'x'])
  })
})
