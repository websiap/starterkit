// The directory search behind Pasang plugin and Pasang tema (SPEC section 10): `GET /api/wporg/search` asks
// api.wordpress.org once per search, keeps the answer a few minutes, and gives the dialog plain text. wordpress.org is
// the fake of test-helpers.ts (`wporgApi`). Each test searches for words no other test does: the kept answers belong to
// the isolate, not to a test.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { SITE_MESSAGES, WPORG_SEARCH, type WporgResult } from './contract'
import { member, mockFetch, wporgApi } from './test-helpers'
import { parseWporgResults } from './wporg'

afterEach(() => { vi.restoreAllMocks() })

const plugin = (slug: string, over: Record<string, unknown> = {}) => ({
  name: `Plugin ${slug}`, slug, version: '1.2', author: '<a href="https://profiles.wordpress.org/someone/">Someone</a>', rating: 96, active_installs: 8_000_000,
  short_description: 'Does &quot;things&quot; &amp; more', download_link: `https://downloads.wordpress.org/plugin/${slug}.1.2.zip`, ...over,
})
const theme = (slug: string, over: Record<string, unknown> = {}) => ({
  name: `Tema ${slug}`, slug, version: '4.1', author: { user_nicename: 'maker', display_name: 'The Maker' }, rating: 80, description: 'A fast theme.', ...over,
})
const search = (cookie: string, kind: string, q: string) => call(`/api/wporg/search?kind=${kind}&q=${encodeURIComponent(q)}`, { cookie })
const listing = (key: 'plugins' | 'themes', entries: unknown[]) => Response.json({ info: { page: 1, pages: 1, results: entries.length }, [key]: entries })

describe('GET /api/wporg/search', () => {
  it('lists what the directory has for a plugin search, as plain text', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    wporgApi.answer = () => listing('plugins', [plugin('classic-editor'), plugin('classic-widgets', { rating: 0, active_installs: 0 })])
    const response = await search(cookie, 'plugin', 'classic zebra')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual<WporgResult[]>([
      { slug: 'classic-editor', name: 'Plugin classic-editor', version: '1.2', author: 'Someone', description: 'Does "things" & more', installs: 8_000_000, rating: 96 },
      { slug: 'classic-widgets', name: 'Plugin classic-widgets', version: '1.2', author: 'Someone', description: 'Does "things" & more', installs: 0, rating: 0 },
    ])
    expect(wporgApi.requests).toHaveLength(1)
    const asked = wporgApi.requests[0]!
    expect(asked.pathname).toBe('/plugins/info/1.2/')
    expect(Object.fromEntries(asked.searchParams)).toEqual({ action: 'query_plugins', 'request[search]': 'classic zebra', 'request[per_page]': String(WPORG_SEARCH.results) })
  })

  it('lists themes the same way, with the author an object and no install count', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    wporgApi.answer = () => listing('themes', [theme('astra')])
    const response = await search(cookie, 'theme', 'astral quokka')
    expect(await response.json()).toEqual<WporgResult[]>([{ slug: 'astra', name: 'Tema astra', version: '4.1', author: 'The Maker', description: 'A fast theme.', installs: null, rating: 80 }])
    expect(wporgApi.requests[0]!.pathname).toBe('/themes/info/1.2/')
    expect(wporgApi.requests[0]!.searchParams.get('action')).toBe('query_themes')
  })

  it('lists the popular ones for an empty search', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    wporgApi.answer = () => listing('plugins', [plugin('elementor')])
    const response = await search(cookie, 'plugin', '   ')
    expect((await response.json<WporgResult[]>()).map(result => result.slug)).toEqual(['elementor'])
    const params = wporgApi.requests[0]!.searchParams
    expect([params.get('request[browse]'), params.has('request[search]')]).toEqual(['popular', false])
  })

  it('asks wordpress.org once for the same search, however it is typed, and again for another', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    wporgApi.answer = () => listing('plugins', [plugin('seo-thing')])
    await search(cookie, 'plugin', 'seo gadget')
    await search(cookie, 'plugin', '  SEO   Gadget ')
    expect(wporgApi.requests).toHaveLength(1)
    await search(cookie, 'plugin', 'seo gadget two')
    await search(cookie, 'theme', 'seo gadget')
    expect(wporgApi.requests).toHaveLength(3)
  })

  it('says when wordpress.org does not answer, and asks again next time: nothing bad is kept', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    const down = [
      () => new Response('oops', { status: 500 }),
      () => { throw new TypeError('Network connection lost.') },
      () => Response.json({ error: 'maintenance' }),
      () => new Response('<html>not json</html>'),
    ]
    for (const answer of down) {
      wporgApi.answer = answer
      const response = await search(cookie, 'plugin', 'flaky query')
      expect([response.status, await response.json()]).toEqual([502, { error: SITE_MESSAGES.wporgDown }])
    }
    wporgApi.answer = () => listing('plugins', [plugin('flaky-one')])
    const response = await search(cookie, 'plugin', 'flaky query')
    expect([response.status, (await response.json<WporgResult[]>()).map(result => result.slug)]).toEqual([200, ['flaky-one']])
    expect(wporgApi.requests).toHaveLength(5)
  })

  it('is for administrators: a member gets 404, a visitor 401', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    expect((await search(await member(cookie), 'plugin', 'members query')).status).toBe(404)
    expect((await search('', 'plugin', 'visitor query')).status).toBe(401)
    expect(wporgApi.requests).toHaveLength(0)
  })

  it('refuses another kind and a query that is too long, and allows the longest', async () => {
    const { cookie } = await bootstrapAdmin()
    mockFetch()
    for (const [kind, q] of [['core', 'x'], ['', 'x'], ['plugin', 'x'.repeat(WPORG_SEARCH.query + 1)]]) {
      const response = await search(cookie, kind!, q!)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badSearch }])
    }
    expect((await call('/api/wporg/search?q=x', { cookie })).status).toBe(400)
    expect((await search(cookie, 'plugin', 'y'.repeat(WPORG_SEARCH.query))).status).toBe(200)
  })
})

describe('what the directory answers, kept for the dialog', () => {
  it('drops tags, decodes the entities WordPress writes, and cuts a long text', () => {
    const [result] = parseWporgResults('plugin', { plugins: [plugin('tidy', {
      name: 'Tom &amp; Jerry&#8217;s <b>Tools</b>', author: '<a href="x">A &#x26; B</a>', short_description: `${'Kata '.repeat(60)}akhir`,
    })] })!
    expect(result).toMatchObject({ name: 'Tom & Jerry’s Tools', author: 'A & B' })
    expect(result!.description).toHaveLength(220)
    expect(result!.description.endsWith('…')).toBe(true)
  })

  it('leaves out an entry whose slug is not a wordpress.org slug, and keeps no more than a page', () => {
    const entries = [plugin('fine'), plugin('Not Fine'), plugin('../x'), { name: 'No slug' }, null, 'text', plugin('also-fine')]
    expect(parseWporgResults('plugin', { plugins: entries })!.map(result => result.slug)).toEqual(['fine', 'also-fine'])
    const many = Array.from({ length: 30 }, (_, i) => plugin(`plugin-${i}`))
    expect(parseWporgResults('plugin', { plugins: many })).toHaveLength(WPORG_SEARCH.results)
  })

  it('takes a count only when it is a number, and falls back to the slug for a missing name', () => {
    const [result] = parseWporgResults('plugin', { plugins: [plugin('odd', { name: undefined, rating: '98', active_installs: -5 })] })!
    expect(result).toMatchObject({ name: 'odd', rating: null, installs: null })
    expect(parseWporgResults('plugin', { plugins: [plugin('over', { rating: 140 })] })![0]!.rating).toBeNull()
  })

  it('is not a listing unless the kind’s own list is there', () => {
    expect(parseWporgResults('plugin', { themes: [] })).toBeNull()
    expect(parseWporgResults('theme', { plugins: [] })).toBeNull()
    for (const body of [null, 'x', 5, [], { plugins: 'no' }]) expect(parseWporgResults('plugin', body)).toBeNull()
  })
})
