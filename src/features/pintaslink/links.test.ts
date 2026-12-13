import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { database, lockOf } from '@/server/db'
import { plugins } from '@/server/plugins'
import { serverRoutes } from '@/server/routes'
import type { ServerRoute } from '@/server/types'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { CODE_ALPHABET, isCode, parseCode, parseDestination, parseLinkInput, parseLinkPatch, RESERVED_CODES, type Link } from './contract'
import { createLink, randomCode } from './links'

const API = '/api/pintaslink/links'
const create = (cookie: string, body: unknown) => call(API, { method: 'POST', cookie, body })
const made = async (cookie: string, body: unknown) => {
  const response = await create(cookie, body)
  expect(response.status).toBe(201)
  return response.json<Link>()
}
const list = async (cookie: string, query = '') => (await call(`${API}${query}`, { cookie })).json<ListPage<Link>>()
const object = () => env.DB.get(env.DB.idFromName('main'))

describe('contract', () => {
  it('reads destinations', () => {
    const read = (value: unknown) => { const result = parseDestination(value); return result.ok ? result.value : null }
    expect(read(' example.com/a b ')).toBe('https://example.com/a%20b')
    expect(read('http://example.com:8080/x?y=1#z')).toBe('http://example.com:8080/x?y=1#z')
    expect(read('example.com:8080/x')).toBe('https://example.com:8080/x')
    expect(read('https://contoh.id/café')).toBe('https://contoh.id/caf%C3%A9')
    for (const bad of ['', '   ', null, 5, 'javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'mailto:a@example.com',
      'https://user:pass@example.com', 'https://', 'kata', `https://example.com/${'a'.repeat(2048)}`]) expect(read(bad), String(bad)).toBeNull()
  })

  it('reads codes: case, length, characters, reserved words', () => {
    expect(parseCode(' Promo-2026 ')).toEqual({ ok: true, value: 'promo-2026' })
    expect(parseCode('')).toEqual({ ok: true, value: '' })
    for (const bad of ['ab', 'a'.repeat(51), '-abc', 'abc-', 'a--b', 'a b c', 'a.b.c', 'kafé', 'a/b/c', 'LOGIN', 'app', 7]) expect(parseCode(bad).ok, String(bad)).toBe(false)
  })

  it('reads tags and refuses a changed code', () => {
    expect(parseLinkInput({ destination: 'example.com', tags: [' Promo', 'promo', '', 'IG'] })).toMatchObject({ ok: true, value: { tags: ['Promo', 'IG'] } })
    expect(parseLinkInput({ destination: 'example.com', tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }).ok).toBe(false)
    expect(parseLinkPatch({ code: 'baru' }).ok).toBe(false)
    expect(parseLinkPatch({}).ok).toBe(false)
    expect(parseLinkPatch({ state: 'lain' }).ok).toBe(false)
  })

  it('reserves every first path segment the Worker serves', () => {
    const modules = import.meta.glob<ServerRoute>(['/src/features/*/routes/api/**/*.ts', '/src/features/*/routes/public/**/*.tsx'], { eager: true })
    const names = new Set(plugins.all.map(plugin => plugin.name))
    const segments = serverRoutes(modules, names, names, { '/': 'pintaslink' }).map(route => route.path.split('/')[1]!)
    const served = new Set([...segments, 'login', 'setup', 'signup', 'password', 'recover', 'app', 'admin', 'mcp', 'oauth'])
    expect([...served].filter(segment => segment && isCode(segment) && !RESERVED_CODES.has(segment))).toEqual([])
  })

  it('makes readable random codes', () => {
    const codes = Array.from({ length: 500 }, randomCode)
    expect(codes.every(code => code.length === 6 && [...code].every(char => CODE_ALPHABET.includes(char)))).toBe(true)
    expect(new Set(codes).size).toBeGreaterThan(495)
  })
})

describe('links API', () => {
  it('needs a session', async () => {
    expect((await call(API)).status).toBe(401)
    expect((await create('', { destination: 'example.com' })).status).toBe(401)
  })

  it('creates, reads, edits and lists links', async () => {
    const { cookie } = await bootstrapAdmin()
    const auto = await made(cookie, { destination: 'https://www.example.com/a' })
    expect(auto).toMatchObject({ destination: 'https://www.example.com/a', title: 'example.com', state: 'active', tags: [] })
    expect(auto.code).toMatch(/^[2-9a-hjkmnp-z]{6}$/)
    const promo = await made(cookie, { destination: 'contoh.id', code: 'Promo', title: 'Promo akhir tahun', tags: ['ig', 'wa'] })
    expect(promo).toMatchObject({ code: 'promo', tags: ['ig', 'wa'] })

    const edited = await call(`${API}/${promo.id}`, { method: 'PATCH', cookie, body: { destination: 'https://contoh.id/baru', tags: ['ig'] } })
    expect(await edited.json()).toMatchObject({ code: 'promo', title: 'Promo akhir tahun', destination: 'https://contoh.id/baru', tags: ['ig'] })

    const codes = async (query: string) => (await list(cookie, query)).items.map(link => link.code).sort()
    expect(await codes('')).toEqual([auto.code, 'promo'].sort())
    expect(await codes('?q=akhir')).toEqual(['promo'])
    expect(await codes('?q=example.com')).toEqual([auto.code])
    expect(await codes('?tag=ig')).toEqual(['promo'])
    expect(await codes('?tag=wa')).toEqual([])
    expect(await codes('?from=2000-01-01&to=2000-01-02')).toEqual([])
    expect(await codes('?from=2000-01-01&to=2999-01-01')).toHaveLength(2)
    expect(await (await call('/api/pintaslink/tags', { cookie })).json()).toEqual(['ig'])
  })

  it('refuses a taken code, its own domain, and unknown ids', async () => {
    const { cookie } = await bootstrapAdmin()
    await made(cookie, { destination: 'example.org', code: 'satu' })
    expect((await create(cookie, { destination: 'example.org', code: 'SATU' })).status).toBe(409)
    expect((await create(cookie, { destination: 'http://example.com/satu' })).status).toBe(400)
    for (const id of ['99', '0', 'abc', '1e3']) {
      expect((await call(`${API}/${id}`, { cookie })).status).toBe(404)
      expect((await call(`${API}/${id}`, { method: 'DELETE', cookie })).status).toBe(404)
    }
  })

  it('tries another code when a random one is taken', async () => {
    await runInDurableObject(object(), (_, state) => {
      const input = { destination: 'https://example.org/', title: '', tags: [], code: '' }
      const codes = ['aaaaaa', 'aaaaaa', 'bbbbbb']
      const next = () => codes.shift()!
      expect(createLink(state.storage, input, 'x.test', next)).toMatchObject({ link: { code: 'aaaaaa' } })
      expect(createLink(state.storage, input, 'x.test', next)).toMatchObject({ link: { code: 'bbbbbb' } })
      expect(createLink(state.storage, input, 'x.test', () => 'aaaaaa')).toMatchObject({ status: 409 })
    })
  })
})

describe('redirect', () => {
  it('sends visitors to the current destination, never cached', async () => {
    const { cookie } = await bootstrapAdmin()
    const link = await made(cookie, { destination: 'https://example.org/lama', code: 'promo' })
    for (const [path, method] of [['/promo', 'GET'], ['/PROMO', 'GET'], ['/promo?q', 'GET'], ['/promo', 'HEAD']] as const) {
      const response = await call(path, { method })
      expect([response.status, response.headers.get('Location'), response.headers.get('Cache-Control')]).toEqual([302, 'https://example.org/lama', 'no-store'])
    }
    await call(`${API}/${link.id}`, { method: 'PATCH', cookie, body: { destination: 'https://example.org/baru' } })
    expect((await call('/promo')).headers.get('Location')).toBe('https://example.org/baru')
  })

  it('keeps archived links working and hides them from the list', async () => {
    const { cookie } = await bootstrapAdmin()
    const link = await made(cookie, { destination: 'https://example.org', code: 'promo' })
    await call(`${API}/${link.id}`, { method: 'PATCH', cookie, body: { state: 'archived' } })
    expect((await call('/promo')).status).toBe(302)
    expect((await list(cookie)).total).toBe(0)
    expect((await list(cookie, '?state=archived')).total).toBe(1)
  })

  it('answers 410 for a link that is off or deleted, and never reuses its code', async () => {
    const { cookie } = await bootstrapAdmin()
    const link = await made(cookie, { destination: 'https://example.org', code: 'promo', tags: ['x'] })
    await call(`${API}/${link.id}`, { method: 'PATCH', cookie, body: { state: 'off' } })
    const off = await call('/promo')
    expect([off.status, off.headers.get('Location')]).toEqual([410, null])
    expect(await off.text()).toContain('Link ini tidak aktif')
    expect((await call(`${API}/${link.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/promo')).status).toBe(410)
    expect((await create(cookie, { destination: 'https://example.org', code: 'promo' })).status).toBe(409)
    expect((await call(`${API}/${link.id}`, { method: 'PATCH', cookie, body: { state: 'active' } })).status).toBe(404)
    expect((await list(cookie, '?state=off')).total).toBe(0)
    expect(await (await call('/api/pintaslink/tags', { cookie })).json()).toEqual([])
  })

  it('leaves the starter pages and the 404 page alone', async () => {
    expect((await call('/login')).headers.get('Location')).toBe('/setup')
    const { cookie } = await bootstrapAdmin()
    expect((await call('/login')).status).toBe(200)
    for (const path of ['/app', '/admin', '/app/links']) expect((await call(path, { cookie })).status, path).toBe(200)
    for (const path of ['/tidak-ada', '/a.b', '/%E2%9C%93', '/ab']) expect((await call(path)).status, path).toBe(404)
  })

  it('answers while a backup holds the write lock', async () => {
    const { cookie } = await bootstrapAdmin()
    await made(cookie, { destination: 'https://example.org', code: 'promo' })
    await runInDurableObject(object(), instance => { lockOf(instance).held = true })
    expect(await database(env).pintaslinkResolve('promo')).toMatchObject({ destination: 'https://example.org/' })
    await runInDurableObject(object(), instance => { lockOf(instance).held = false })
  })

  it('sends the bare domain to the login page or the address set', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/')).headers.get('Location')).toBe('/login')
    const save = (value: string) => call('/api/admin/settings/pintaslink', { method: 'PUT', cookie, body: { changes: { 'pintaslink.rootRedirect': value } } })
    const saved = await save('https://contoh.id/')
    expect(saved.status, await saved.text()).toBe(200)
    expect((await call('/')).headers.get('Location')).toBe('https://contoh.id/')
    await save('http://example.com/')
    expect((await call('/')).headers.get('Location')).toBe('/login')
  })
})
