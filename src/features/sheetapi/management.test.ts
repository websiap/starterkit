import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import worker from '@/index'
import { accountSession, bootstrapAdmin, ORIGIN } from '../../../tests/helpers'
import { adminApi, type ApiDetail, type CreatedApi } from './contract'

let privateKey: string
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-256' }, true, ['sign', 'verify'])
  privateKey = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))))}\n-----END PRIVATE KEY-----`
})
afterEach(() => vi.restoreAllMocks())
const email = 'admin@example.iam.gserviceaccount.com'
const credentials = (client_email = email) => ({ client_email, private_key: privateKey, project_id: 'example' })
const req = (path: string, cookie = '', method = 'GET', body?: unknown) => worker.fetch(new Request(ORIGIN + adminApi + path, {
  method, headers: { Cookie: cookie, Origin: ORIGIN, 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
}), env, createExecutionContext())
const sheetUrl = 'https://docs.google.com/spreadsheets/d/sheet-1/edit'
const configure = (cookie: string, clientEmail?: string) => req('/google', cookie, 'PUT', { credentials: credentials(clientEmail) })
const create = (cookie: string, url = sheetUrl) => req('/apis', cookie, 'POST', { url })
const json = async <T = Record<string, unknown>>(response: Promise<Response> | Response, status = 200): Promise<T> => {
  const result = await response
  expect(result.status).toBe(status)
  return result.json<T>()
}

function google() {
  const state = { oauth: 200, sheet: 200, editor: false, reason: '', probe: async () => {} }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.hostname === 'oauth2.googleapis.com') return state.oauth === 200
      ? Response.json({ access_token: 'test-access' })
      : Response.json({ error: 'invalid_grant', error_description: 'do not return this' }, { status: state.oauth })
    expect(request.method).toBe('GET')
    if (url.hostname === 'www.googleapis.com') {
      expect(url.searchParams.get('fields')).toBe('capabilities(canEdit)')
      await state.probe()
      return Response.json({ capabilities: { canEdit: state.editor } })
    }
    expect(url.hostname).toBe('sheets.googleapis.com')
    expect(url.pathname).toBe('/v4/spreadsheets/sheet-1')
    await state.probe()
    if (state.sheet !== 200) return Response.json({ error: { message: 'Google details', details: [{ reason: state.reason }] } }, { status: state.sheet })
    return Response.json({ properties: { title: 'Orders' } })
  })
  return state
}

function pauseProbe(state: ReturnType<typeof google>) {
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  state.probe = async () => { entered.resolve(); await resume.promise }
  return { entered: entered.promise, resume: resume.resolve }
}

describe('SheetAPI management', () => {
  it('requires an admin and removes the legacy management routes', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await req('/google')).status).toBe(401)
    expect((await req('/apis', await accountSession(cookie))).status).toBe(403)
    for (const path of ['/overview', '/accounts', '/tokens']) expect((await req(path, cookie)).status).toBe(404)
  })

  it('guides sharing, verifies Viewer access, and checks Editor before enabling writes', async () => {
    const { cookie } = await bootstrapAdmin()
    const state = google()
    expect(await json(create(cookie), 409)).toMatchObject({ code: 'google_setup' })
    expect(await json(configure(cookie))).toEqual({ email })
    for (const url of ['not-a-url', 'https://docs.google.com.evil.test/spreadsheets/d/sheet-1/edit', 'http://docs.google.com/spreadsheets/d/sheet-1/edit', 'https://docs.google.com/spreadsheets/d/e%2Fwrong/edit']) {
      expect((await create(cookie, url)).status).toBe(400)
    }
    state.sheet = 404
    expect(await json(create(cookie), 404)).toMatchObject({ code: 'share_required', email, spreadsheet_url: sheetUrl })
    state.sheet = 403; state.reason = 'SERVICE_DISABLED'
    expect(await json(create(cookie), 502)).not.toHaveProperty('code', 'share_required')
    state.reason = 'rateLimitExceeded'
    expect(await json(create(cookie), 503)).not.toHaveProperty('code', 'share_required')
    expect(await json(req('/apis', cookie))).toEqual({ items: [], total: 0 })
    state.sheet = 200
    const response = await create(cookie, 'https://docs.google.com/spreadsheets/u/2/d/sheet-1/edit?usp=sharing#gid=123')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const { api, key } = await json<CreatedApi>(response, 201)
    expect(api).toMatchObject({ name: 'Orders', active: true, public_read: false, permissions: { read: true, search: true, create: false, update: false, delete: false } })
    expect(await json(create(cookie), 409)).toMatchObject({ code: 'duplicate', api_id: api.id })
    expect(await json(req('/apis?q=orders', cookie))).toEqual({ items: [api], total: 1 })
    expect(await json(req('/apis?q=missing', cookie))).toEqual({ items: [], total: 0 })
    const path = `/apis/${api.id}`
    expect(await json(req(path, cookie, 'PATCH', { permissions: { publish: true } }), 400)).toHaveProperty('error')
    const patch = { permissions: { create: true } }
    expect(await json(req(path, cookie, 'PATCH', patch), 403)).toMatchObject({ code: 'editor_required', email })
    expect((await json<ApiDetail>(req(path, cookie))).api).toEqual(api)
    state.editor = true
    expect(await json(req(path, cookie, 'PATCH', patch))).toMatchObject({ permissions: { create: true } })
    expect(await json(req(`${path}/rotate-key`, cookie, 'POST'))).not.toHaveProperty('key', key)
    expect(await json(req(path, cookie, 'DELETE'))).toEqual({ deleted: true })
    expect((await req(path, cookie)).status).toBe(404)
  })

  it('does not replace a working connection when Google rejects the candidate', async () => {
    const { cookie } = await bootstrapAdmin()
    const state = google()
    await json(configure(cookie))
    state.oauth = 400
    const result = await json(configure(cookie, 'new@example.iam.gserviceaccount.com'), 400)
    expect(result.error).not.toContain('do not return this')
    expect(await json(req('/google', cookie))).toEqual({ email })
    expect((await create(cookie)).status).toBe(201)
  })

  it('rejects registration and newly enabled writes checked against replaced credentials', async () => {
    const { cookie } = await bootstrapAdmin()
    const state = google()
    await json(configure(cookie))
    let probe = pauseProbe(state)
    const pending = create(cookie)
    await probe.entered
    await json(configure(cookie, 'next@example.test'))
    probe.resume()
    expect(await json(pending, 409)).toMatchObject({ code: 'connection_changed' })
    expect(await json(req('/apis', cookie))).toEqual({ items: [], total: 0 })
    const { api } = await json<CreatedApi>(create(cookie), 201)
    probe = pauseProbe(state)
    state.editor = true
    const path = `/apis/${api.id}`
    const enabling = req(path, cookie, 'PATCH', { permissions: { update: true } })
    await probe.entered
    await json(configure(cookie, 'third@example.test'))
    probe.resume()
    expect(await json(enabling, 409)).toMatchObject({ code: 'connection_changed' })
    expect((await json<ApiDetail>(req(path, cookie))).api.permissions.update).toBe(false)
  })
})
