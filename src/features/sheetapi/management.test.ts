import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '@/index'
import type { AccountRow, CreatedToken, Overview, SpreadsheetDocs } from './contract'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const base = '/api/admin/sheetapi'
const credentials = { client_email: 'admin@example.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nAQID\n-----END PRIVATE KEY-----', project_id: 'example' }
const req = (path: string, cookie = '', method = 'GET', body?: unknown) => call(base + path, { cookie, method, body })
afterEach(() => vi.restoreAllMocks())

describe('SheetAPI management', () => {
  it('requires admin and rejects malformed account and token input', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie, 'member')
    expect((await req('/overview')).status).toBe(401)
    expect((await req('/accounts', member, 'POST', { name: 'Google', credentials })).status).toBe(403)
    expect((await req('/tokens', member)).status).toBe(403)
    expect((await req('/accounts', cookie, 'POST', { name: 'Google', credentials: 'garbage' })).status).toBe(400)
    expect((await req('/tokens/1', cookie, 'PATCH', { active: 'false' })).status).toBe(400)
    expect((await req('/accounts/123.4', cookie)).status).toBe(400)
    expect((await req('/accounts/123/spreadsheets', cookie)).status).toBe(404)
  })

  it('manages accounts and tokens, returns plaintext only once, and reports overview counts', async () => {
    const { cookie } = await bootstrapAdmin()
    const create = await req('/accounts', cookie, 'POST', { name: 'Utama', credentials })
    expect(create.status).toBe(201)
    const a = await create.json<AccountRow>()
    expect(a).toMatchObject({ is_default: true, name: 'Utama', client_email: credentials.client_email })
    expect(a).not.toHaveProperty('private_key')
    const b = await (await req('/accounts', cookie, 'POST', { name: 'Cadangan', credentials: JSON.stringify(credentials) })).json<AccountRow>()
    expect((await req(`/accounts/${b.id}`, cookie, 'PATCH', { is_default: true })).status).toBe(200)
    const list = await (await req('/accounts?q=dang', cookie)).json<{ items: AccountRow[]; total: number }>()
    expect(list).toMatchObject({ items: [{ id: b.id, is_default: true }], total: 1 })
    const detail = await (await req(`/accounts/${a.id}`, cookie)).json<AccountRow>()
    expect(detail).toMatchObject({ id: a.id, is_default: false })
    expect(detail).not.toHaveProperty('private_key')
    const created = await req('/tokens', cookie, 'POST', { name: 'Integrasi', account_id: a.id })
    expect(created.status).toBe(201)
    expect(created.headers.get('cache-control')).toBe('no-store')
    const { token, plaintext } = await created.json<CreatedToken>()
    expect(plaintext).toMatch(/^shapi_[A-Za-z0-9_-]{43}$/)
    const tokens = await (await req('/tokens?q=teg', cookie)).text()
    expect(JSON.parse(tokens)).toEqual({ items: [token], total: 1 })
    expect(tokens).not.toContain(plaintext)
    const blocked = await req(`/accounts/${a.id}`, cookie, 'DELETE')
    expect(blocked.status).toBe(409)
    expect((await req(`/tokens/${token.id}`, cookie, 'PATCH', { active: false, account_id: b.id })).status).toBe(200)
    expect((await req(`/accounts/${a.id}`, cookie, 'DELETE')).status).toBe(200)
    const counts = await (await req('/overview', cookie)).json<Overview>()
    expect(counts).toMatchObject({ accounts: 1, active_tokens: 0, tokens: 1, default_account: { id: b.id, token_count: 1 }, tz_offset: 7, base_url: `${ORIGIN}/api/v1` })
    expect((await req(`/tokens/${token.id}`, cookie, 'DELETE')).status).toBe(200)
    expect((await req(`/accounts/${b.id}`, cookie, 'DELETE')).status).toBe(200)
    expect(await (await req('/overview', cookie)).json()).toMatchObject({ accounts: 0, default_account: null, tokens: 0 })
  })

  it('lists shared spreadsheets and renders Markdown for the selected account', async () => {
    const { cookie } = await bootstrapAdmin()
    const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))))}\n-----END PRIVATE KEY-----`
    const make = (name: string) => req('/accounts', cookie, 'POST', { name, credentials: { ...credentials, private_key: pem, client_email: `${name}@example.test` } })
    await make('first')
    const second = await (await make('second')).json<AccountRow>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.hostname === 'oauth2.googleapis.com') {
        const assertion = String((await request.formData()).get('assertion')).split('.')[1]
        expect(JSON.parse(atob(assertion.replaceAll('-', '+').replaceAll('_', '/'))).iss).toBe('second@example.test')
        return Response.json({ access_token: 'selected' })
      }
      expect(request.headers.get('Authorization')).toBe('Bearer selected')
      if (url.hostname === 'www.googleapis.com') return Response.json({ files: [{ id: 'book', name: 'Orders' }] })
      expect(url.hostname).toBe('sheets.googleapis.com')
      if (url.pathname.endsWith('/missing')) return Response.json({ error: { message: 'Not found' } }, { status: 404 })
      if (url.pathname.endsWith('/values:batchGet')) return Response.json({ valueRanges: [{ values: [['id', 'status']] }] })
      return Response.json({ properties: { title: 'Orders' }, sheets: [{ properties: { title: 'Main' } }] })
    })
    const fetchAdmin = (path: string) => worker.fetch(new Request(`${ORIGIN}${base}/accounts/${second.id}/spreadsheets${path}`, { headers: { Cookie: cookie } }), env, createExecutionContext())
    expect(await (await fetchAdmin('')).json()).toEqual({ spreadsheets: [{ id: 'book', name: 'Orders' }], total: 1 })
    const docs = await (await fetchAdmin('/book/docs')).json<SpreadsheetDocs>()
    expect(docs).toMatchObject({ title: 'Orders', sheets: [{ name: 'Main', headers: ['id', 'status'] }] })
    expect(docs.markdown).toContain(`${ORIGIN}/api/v1/book`)
    expect((await fetchAdmin('/missing/docs')).status).toBe(404)
  })
})
