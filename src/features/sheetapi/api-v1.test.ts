import { createExecutionContext, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import worker from '@/index'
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

async function mockGoogle() {
  const google = { exchanges: [] as string[], writes: [] as { path: string; data: unknown }[], metadataReads: 0, fail: 0, beforeReply: () => {} }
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
      google.writes.push({ path, data: await req.json() })
      return Response.json({})
    }
    if (path.endsWith('/values:batchGet')) {
      const values = url.searchParams.getAll('ranges').map(range => ({ values: range.endsWith('A1:ZZ1') ? [header] : range.endsWith('A2:ZZ') ? rows : range.endsWith('A1') ? [['id']] : [] }))
      return Response.json({ valueRanges: values })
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
    expect(await json(await api(`/${id}?cast_numbers=id&sort_by=id&sort_order=desc&offset=1&limit=1&single_object=true`, { key }))).toEqual({ id: 12, name: 'Ada', active: null })
    expect(await json(await api(`/${id}/name/Ada`, { key }))).toEqual([{ id: '2', name: 'Ada', active: true }, { id: '12', name: 'Ada', active: null }])
    expect(await json(await api(`/${id}/search?name=ad*&id[]=%3E2&id[]=%3C20&cast_numbers=id`, { key }))).toEqual([{ id: 12, name: 'Ada', active: null }])
    expect(await json(await api(`/${id}/search_or?name=ben&id=2&offset=1&limit=1`, { key }))).toEqual([{ id: '10', name: 'Ben', active: false }])
    expect(await json(await api(`/${id}/count`, { key }))).toEqual({ rows: 3 })
    expect(await json(await api(`/${id}/sheets`, { key }))).toEqual({ sheets: ['Sales'] })
    expect(await json(await api(`/${id}/cells/A1,B2`, { key }))).toEqual({ A1: 'id', B2: null })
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
