import { createExecutionContext, waitOnExecutionContext, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import worker from '@/index'
import { database } from '@/server/db'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const prefix = '/api/v1'
const sheet = 'Sales'
const header = ['id', 'name', 'active']
const rows = [['2', 'Ada', 'TRUE'], ['10', 'Ben', 'FALSE'], ['12', 'Ada', '']]
let privateKey: string
beforeAll(async () => {
  const { privateKey: key } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  privateKey = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', key))))}\n-----END PRIVATE KEY-----`
})
afterEach(() => vi.restoreAllMocks())

async function account(name: string) {
  const db = database(env)
  const account = await db.sheetapiCreateAccount({ name, credentials: { client_email: `${name}@example.test`, project_id: 'test', private_key: privateKey } })
  const { plaintext, token } = (await db.sheetapiCreateToken({ name, account_id: account.id }))!
  return { account, plaintext, token }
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

function mockGoogle() {
  const google = { exchanges: [] as string[], writes: [] as { path: string; data: unknown }[], metadataReads: 0 }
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
    if (url.hostname === 'www.googleapis.com') {
      const id = req.headers.get('Authorization')!.replace('Bearer ', '')
      if (!url.searchParams.has('pageToken')) return Response.json({ files: [{ id, name: 'First' }], nextPageToken: 'a+b' })
      expect(url.searchParams.get('pageToken')).toBe('a+b')
      return Response.json({ files: [{ id: `${id}/next`, name: 'Second' }] })
    }
    expect(url.hostname).toBe('sheets.googleapis.com')
    const path = decodeURIComponent(url.pathname)
    if (path.includes('/missing')) return Response.json({ error: { message: 'Requested entity was not found.' } }, { status: 404 })
    if (path.includes('/unavailable')) throw new Error('Google network unavailable')
    if (req.method === 'POST') {
      google.writes.push({ path, data: await req.json() })
      return Response.json({})
    }
    if (path.endsWith('/values:batchGet')) {
      const values = url.searchParams.getAll('ranges').map(range => ({ values: range.endsWith('A1:ZZ1') ? [header] : range.endsWith('A2:ZZ') ? rows : range.endsWith('A1') ? [['id']] : [] }))
      return Response.json({ valueRanges: values })
    }
    google.metadataReads++
    return Response.json({ properties: { title: 'Example' }, sheets: [{ properties: { title: sheet, sheetId: 4, gridProperties: { rowCount: 8 } } }] })
  })
  return google
}

const json = async (result: Response, status = 200) => {
  expect(result.status).toBe(status)
  return result.json()
}

describe('SheetAPI v1', () => {
  it('preflights PATCH, adds CORS on errors, and accepts all token channels with precedence', async () => {
    const google = mockGoogle()
    const a = await account('first')
    const b = await account('second')
    const preflight = await api('/data/id/2', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'Authorization, Content-Type, X-Private-Api-Key' } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
    const unauthorized = await api('/spreadsheets', { key: 'invalid', headers: { Authorization: `Bearer ${a.plaintext}` } })
    expect(unauthorized.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await json(unauthorized, 401)).toEqual({ error: 'Unauthorized' })
    for (const options of [{ key: a.plaintext }, { headers: { Authorization: `Bearer ${a.plaintext}` } }]) {
      expect(await json(await api('/spreadsheets', options))).toMatchObject({ total: 2, spreadsheets: [{ id: 'first@example.test' }, { id: 'first@example.test/next' }] })
    }
    expect(await json(await api(`/spreadsheets?key=${b.plaintext}`))).toMatchObject({ total: 2, spreadsheets: [{ id: 'second@example.test' }, { id: 'second@example.test/next' }] })
    expect(google.exchanges).toEqual(['first@example.test', 'second@example.test'])
    const db = database(env)
    const old = await runInDurableObject(db, (_, state) => state.storage.sql.exec('UPDATE sheetapi_tokens SET last_used_at = unixepoch() - 30 WHERE id = ? RETURNING last_used_at', a.token.id).one().last_used_at)
    await api('/spreadsheets', { key: a.plaintext })
    expect((await db.sheetapiResolveToken(a.plaintext))?.lastUsedAt).toBe(old)
    await db.sheetapiUpdateToken(a.token.id, { active: false })
    expect((await api('/spreadsheets', { key: a.plaintext })).status).toBe(401)
    const missing = await api('/missing/sheets', { key: b.plaintext })
    expect(missing.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await json(missing, 404)).toEqual({ error: 'Requested entity was not found.' })
    const failed = await api('/unavailable/sheets', { key: b.plaintext })
    expect(failed.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await json(failed, 500)).toEqual({ error: 'Internal server error' })
  })

  it('serves read, filters, sort, pagination, search, cells, and metadata without leaking row indices', async () => {
    const google = mockGoogle()
    const { plaintext: key } = await account('reader')
    expect(await json(await api('/book?cast_numbers=id&sort_by=id&sort_order=desc&offset=1&limit=1&single_object=true', { key }))).toEqual({ id: 12, name: 'Ada', active: null })
    expect(await json(await api('/book/name/Ada', { key }))).toEqual([{ id: '2', name: 'Ada', active: true }, { id: '12', name: 'Ada', active: null }])
    expect(await json(await api('/book/search?name=ad*&id[]=%3E2&id[]=%3C20&cast_numbers=id', { key }))).toEqual([{ id: 12, name: 'Ada', active: null }])
    expect(await json(await api('/book/search_or?name=ben&id=2&offset=1&limit=1', { key }))).toEqual([{ id: '10', name: 'Ben', active: false }])
    expect(await json(await api('/book/count', { key }))).toEqual({ rows: 3 })
    expect(await json(await api('/book/sheets', { key }))).toEqual({ sheets: ['Sales'] })
    expect(await json(await api('/book/cells/A1,B2', { key }))).toEqual({ A1: 'id', B2: null })
    expect(google.metadataReads).toBe(7)
    expect(google.writes).toEqual([])
  })

  it('creates, updates, and deletes rows and sheets with legacy response shapes', async () => {
    const google = mockGoogle()
    const { plaintext: key } = await account('writer')
    expect(await json(await api('/book?tz_offset=5.5', { key, method: 'POST', body: { data: [{ id: 'INCREMENT', date: 'DATETIME', stamp: 'TIMESTAMP' }, { id: 'INCREMENT' }] } }), 201)).toEqual({ created: 2 })
    expect(google.writes[0].data).toEqual({ valueInputOption: 'USER_ENTERED', data: [{ range: "'Sales'!D1", values: [['date']] }, { range: "'Sales'!E1", values: [['stamp']] }] })
    expect(google.writes[1].data).toEqual({ values: [[13, '', '', expect.stringMatching(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/), expect.any(Number)], [14, '', '', '', '']] })
    expect(await json(await api('/book/name/Ada', { key, method: 'PATCH', body: { id: 'INCREMENT', status: 'done' } }))).toEqual({ updated: 2 })
    expect(google.writes[2].data).toEqual({ valueInputOption: 'USER_ENTERED', data: [
      { range: "'Sales'!D1", values: [['status']] }, { range: "'Sales'!A2", values: [[13]] }, { range: "'Sales'!A4", values: [[13]] }, { range: "'Sales'!D2", values: [['done']] }, { range: "'Sales'!D4", values: [['done']] },
    ] })
    expect(await json(await api('/book/name/Ada', { key, method: 'DELETE' }))).toEqual({ deleted: 2 })
    expect(google.writes[3].data).toMatchObject({ requests: [{ deleteDimension: { range: { startIndex: 3, endIndex: 4 } } }, { deleteDimension: { range: { startIndex: 1, endIndex: 2 } } }] })
    expect(await json(await api('/book/all', { key, method: 'DELETE' }))).toEqual({ deleted: 7 })
    expect(await json(await api('/book/all', { key, method: 'DELETE', body: { with_first_row: true } }))).toEqual({ deleted: 8 })
    expect(google.writes[5].data).toMatchObject({ requests: [{ insertDimension: { range: { startIndex: 0, endIndex: 1 } } }, { deleteDimension: { range: { startIndex: 1, endIndex: 9 } } }] })
    expect(await json(await api('/book/sheet', { key, method: 'POST', body: { name: 'New', first_row: ['id'] } }), 201)).toEqual({ created: 1 })
    expect(await json(await api('/book/sheet', { key, method: 'DELETE', body: { name: 'Sales' } }))).toEqual({ deleted: 1 })
    expect(await json(await api('/book/sheet', { key, method: 'DELETE', body: { name: 'Missing' } }), 404)).toEqual({ error: 'Sheet not found' })
    expect(await json(await api('/book', { key, method: 'POST', body: { id: 'INCREMENT', name: 'New' } }), 201)).toEqual({ created: 1 })
    expect(google.writes.at(-1)?.data).toEqual({ values: [[13, 'New', '']] })
    const before = google.writes.length
    expect(await json(await api('/book', { key, method: 'POST', body: { name: { invalid: true } } }), 400)).toEqual({ error: 'Invalid rows' })
    expect(google.writes).toHaveLength(before)
  })

  it('serves Markdown with a token or the enabled default account, never with an invalid supplied token', async () => {
    mockGoogle()
    const { cookie } = await bootstrapAdmin()
    expect((await api('/book/docs')).status).toBe(401)
    const settings = await call('/api/admin/settings/sheetapi', { method: 'PUT', cookie, body: { changes: { 'sheetapi.publicDocs': true, 'sheetapi.tzOffset': 9 } } })
    expect(settings.ok).toBe(true)
    expect((await api('/book/docs')).status).toBe(401)
    const { plaintext } = await account('docs')
    expect((await api('/book/docs', { key: 'invalid' })).status).toBe(401)
    expect((await api('/book/docs?key=')).status).toBe(401)
    for (const key of [undefined, plaintext]) {
      const result = await api('/book/docs', { key })
      expect(result.status).toBe(200)
      expect(result.headers.get('Content-Type')).toContain('text/markdown')
      const text = await result.text()
      expect(text).toContain('| Sales | id, name, active |')
      expect(text).toContain('default: `9`')
    }
  })
})
