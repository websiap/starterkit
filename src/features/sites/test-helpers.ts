// Shared by the sites plugin's tests: a fake WordPress site with the connector, and the API steps around it.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, vi } from 'vitest'
import { call, cookieOf, secretOf } from '../../../tests/helpers'
import type { EnrollTicket, Site } from './contract'

export const HOME = 'https://wp.example.com'
export const AJAX = `${HOME}/wp-admin/admin-ajax.php`

export const main = () => env.DB.get(env.DB.idFromName('main'))
export const raw = <T>(query: string, ...params: unknown[]) =>
  runInDurableObject(main(), (_, state) => state.storage.sql.exec(query, ...params).toArray() as T[])

/**
 * Runs the queue until it is empty, without waiting for jobs scheduled later (the ping 3 s after an enrolment). Sets
 * the alarm itself, so a job a test wrote straight into the table runs too.
 */
export async function drain() {
  for (let i = 0; i < 20; i++) {
    await raw("UPDATE sit_jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE status = 'queued'")
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    if (!(await raw("SELECT id FROM sit_jobs WHERE status IN ('queued', 'running')")).length) return
  }
  throw new Error('the queue did not empty')
}

/** What a connection code carries. */
export function decode(code: string) {
  const json = atob(code.slice('jagawp1.'.length).replace(/-/g, '+').replace(/_/g, '/'))
  return JSON.parse(json) as { v: number; d: string; s: number; k: string; t: string }
}

/** What the connector's `state` answers. */
export const STATE = {
  wp: '7.2', php: '8.3.0', db: '11.4.2-MariaDB', connector: '0.1.0', file_mods: true,
  plugins: [
    { file: 'akismet/akismet.php', slug: 'akismet', name: 'Akismet Anti-spam', version: '5.7.2', active: true, update: null, package: null },
    { file: 'wordpress-seo/wp-seo.php', slug: 'wordpress-seo', name: 'Yoast SEO', version: '27.1', active: true, update: '27.3', package: true },
  ],
  themes: [{ file: 'astra', slug: 'astra', name: 'Astra', version: '4.12.0', active: true, update: '4.12.2', package: true }],
  core: null as string | null, translations: 2, admins: ['admin', 'editor'],
  maintenance: { on: false, title: 'Sedang dalam pemeliharaan', message: 'Situs sedang dalam pemeliharaan. Silakan kembali beberapa saat lagi.' },
}

/** What the connector does for `update`: installs the offered version and answers it, or `no_update`. */
export function applyUpdate(site: { state: FakeState }, args: UpdateArgs) {
  const { kind, file } = args
  const state = site.state
  let version: string | null = null
  if (kind === 'plugin' || kind === 'theme') {
    const list = kind === 'plugin' ? state.plugins : state.themes
    const item = list.find(c => c.file === file && c.update)
    if (item) {
      version = item.update!
      site.state = { ...state, [kind === 'plugin' ? 'plugins' : 'themes']: list.map(c => c === item ? { ...c, version: c.update!, update: null, package: null } : c) }
    }
  } else if (kind === 'translation' && state.translations) {
    site.state = { ...state, translations: 0 }
    return Response.json({ ok: true, version: null })
  } else if (kind === 'core' && state.core) {
    version = state.core
    site.state = { ...state, wp: state.core, core: null }
  } else if (kind === 'connector' && args.version) {
    version = args.version
    site.state = { ...state, connector: args.version }
  }
  return version ? Response.json({ ok: true, version }) : Response.json({ ok: false, error: 'failed', code: 'no_update', message: '' }, { status: 422 })
}

/**
 * What the connector does for `manage`: changes `state` as WordPress would, or answers `not_installed` (`already_installed`
 * for an install of a slug it has). An install makes `<slug>/<slug>.php` or the theme `<slug>`, from wordpress.org, named
 * after its slug. A rollback sets the version it is given. It enforces no protection: the dashboard's own refusals are
 * what tests look at.
 */
export function applyManage(site: { state: FakeState }, args: ManageArgs) {
  const key = args.kind === 'plugin' ? 'plugins' : 'themes'
  const list = site.state[key]
  const failed = (code: string) => Response.json({ ok: false, error: 'failed', code, message: '' }, { status: 422 })
  if (args.op === 'install') {
    const slug = String(args.slug)
    if (list.some(c => c.slug === slug)) return failed('already_installed')
    const added: FakeComponent = { file: key === 'plugins' ? `${slug}/${slug}.php` : slug, slug, name: slug, version: '1.0', active: !!args.activate, update: null, package: null, origin: 'wporg', parent: null }
    site.state = { ...site.state, [key]: [...(args.activate && key === 'themes' ? list.map(c => ({ ...c, active: false })) : list), added] }
    return Response.json({ ok: true })
  }
  const item = list.find(c => c.file === args.file)
  if (!item) return failed('not_installed')
  // Activating a theme deactivates the active one.
  const next = args.op === 'rollback' ? list.map(c => c === item ? { ...c, version: String(args.version) } : c)
    : args.op === 'delete' ? list.filter(c => c !== item)
    : list.map(c => c === item ? { ...c, active: args.op === 'activate' } : key === 'themes' && args.op === 'activate' ? { ...c, active: false } : c)
  site.state = { ...site.state, [key]: next }
  return Response.json({ ok: true })
}

export type Mode = 'ok' | 'unreachable' | 'timeout' | 'firewall' | 'inactive' | 'error'

/** A plugin or theme as the connector's `state` lists it; `origin` and `parent` come from connector 0.3.0. */
export type FakeComponent = {
  file: string; slug: string; name: string; version: string; active: boolean; update: string | null; package: boolean | null
  origin?: 'wporg' | null; parent?: string | null
}
type FakeState = Omit<typeof STATE, 'plugins' | 'themes'> & { plugins: FakeComponent[]; themes: FakeComponent[]; core: string | null; self_update?: boolean }
/** `file` for components; `version` and `sha256` for the connector. */
type UpdateArgs = { kind: string; file?: string; version?: string; sha256?: string }
/** `file` for a component the site has (and `version` for a rollback); `slug` and `activate` for an install. */
type ManageArgs = { op: string; kind: string; file?: string; slug?: string; activate?: boolean; version?: string }
type FakeSite = {
  key: string | null; id: number; mode: Mode; actions: string[]; logins: string[]; state: FakeState
  /** The posts a `login` was asked to open (SPEC section 14); post 404 does not exist. */
  posts: number[]
  /** Answers `update`; the default applies it to `state` (see `applyUpdate`). May throw, as a timeout does. */
  update: (args: UpdateArgs) => Response | Promise<Response>
  updates: UpdateArgs[]
  /** Answers `manage`; the default applies it to `state` (see `applyManage`). May throw, as a timeout does. */
  manage: (args: ManageArgs) => Response | Promise<Response>
  manages: ManageArgs[]
  /**
   * Answers the other commands (`maintenance`, `cleanup`, `users`, `user_add`, `user_role`, `user_delete`) by name; a command with no
   * handler answers `{ ok: true }`. `maintenance` has one that keeps the switch in `state`. Every such command is kept in `commands`.
   */
  handle: Record<string, (args: Record<string, unknown>) => Response | Promise<Response>>
  commands: { action: string; args: Record<string, unknown> }[]
  /** Answers a visit to any page other than `admin-ajax.php` (the home page check); counted in `visits`. */
  home: () => Response
  visits: number
}
const fakes = new Map<string, FakeSite>()

/**
 * WPVulnerability, as the alarm's lookups see it: answers by path (`plugin/akismet`, `core/7.2`), every other component
 * unknown. Cleared with each first `fakeSite()` of a test; `lookups` lists the paths asked.
 */
export const vulnDb = { answers: new Map<string, unknown>(), lookups: [] as string[] }
const UNKNOWN = { error: 0, message: null, data: { name: null, vulnerability: null }, updated: 0 }

/**
 * wordpress.org's directory, as the Worker's search sees it: `answer` gets the request's URL (by default it lists
 * nothing), `requests` lists what was asked. Reset with each first `mockFetch()` of a test.
 */
export const wporgApi = {
  requests: [] as URL[],
  answer: (_url: URL): Response | Promise<Response> => Response.json({ info: { page: 1, pages: 0, results: 0 }, plugins: [], themes: [] }),
}
const emptyListing = wporgApi.answer

/** A PageSpeed Insights answer with these lab numbers (score 0 to 1). */
export const pagespeedAnswer = (score = 0.87, lcp = 2400) => ({
  lighthouseResult: {
    categories: { performance: { score } },
    audits: {
      'first-contentful-paint': { numericValue: 1200.4 }, 'largest-contentful-paint': { numericValue: lcp },
      'total-blocking-time': { numericValue: 150 }, 'cumulative-layout-shift': { numericValue: 0.01234 }, 'speed-index': { numericValue: 3100 },
    },
  },
})
/** Google PageSpeed Insights: `answer` gets the request's URL, `requests` lists what was asked. Reset with each first `mockFetch()`. */
export const pagespeedApi = {
  requests: [] as URL[],
  answer: (_url: URL): Response | Promise<Response> => Response.json(pagespeedAnswer()),
}
const goodScore = pagespeedApi.answer

/**
 * Puts one `fetch` spy in place for the test (restored by `vi.restoreAllMocks()`): the fake sites (`fakeSite`),
 * WPVulnerability (`vulnDb`), wordpress.org's directory (`wporgApi`), and PageSpeed (`pagespeedApi`) answer; everything else goes through.
 */
export function mockFetch() {
  if (vi.isMockFunction(globalThis.fetch)) return
  fakes.clear()
  vulnDb.answers.clear()
  vulnDb.lookups.length = 0
  wporgApi.requests.length = 0
  wporgApi.answer = emptyListing
  pagespeedApi.requests.length = 0
  pagespeedApi.answer = goodScore
  const original = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.host === 'www.wpvulnerability.net') {
      const path = url.pathname.replace(/^\/|\/$/g, '')
      vulnDb.lookups.push(path)
      return Response.json(vulnDb.answers.get(path) ?? UNKNOWN)
    }
    if (url.host === 'www.googleapis.com') {
      pagespeedApi.requests.push(url)
      return pagespeedApi.answer(url)
    }
    if (url.host === 'api.wordpress.org') {
      wporgApi.requests.push(url)
      return wporgApi.answer(url)
    }
    const fake = fakes.get(url.host)
    return fake ? await answer(fake, url, init) : original(input, init)
  })
}

/**
 * A WordPress site with the connector, at `host`. Only commands signed for `key` and `id` pass; `forget` drops the
 * key; `login` gives a token to a user in `state.admins` (recorded in `logins`). Several hosts share one `fetch` spy (restored by `vi.restoreAllMocks()`).
 */
export function fakeSite(host = 'wp.example.com') {
  const site: FakeSite = { key: null, id: 0, mode: 'ok', actions: [], logins: [], posts: [], state: structuredClone(STATE), updates: [],
    update: args => applyUpdate(site, args), manage: args => applyManage(site, args), manages: [],
    handle: {
      // What the connector does: it keeps the switch and answers it.
      maintenance: args => {
        site.state = { ...site.state, maintenance: { on: args.on as boolean, title: String(args.title), message: String(args.message) } }
        return Response.json({ ok: true, ...site.state.maintenance })
      },
    }, commands: [],
    home: () => new Response('<!doctype html><title>Beranda</title>'), visits: 0 }
  mockFetch()
  fakes.set(host, site)
  return site
}

async function answer(site: FakeSite, url: URL, init?: RequestInit) {
  if (site.mode === 'unreachable') throw new TypeError('Network connection lost.')
  if (site.mode === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
  if (site.mode === 'firewall') return new Response('<html>Blocked</html>', { status: 403 })
  if (site.mode === 'inactive') return new Response('0', { status: 400 })
  if (site.mode === 'error') return new Response('Fatal error', { status: 500 })
  if (!url.pathname.endsWith('/admin-ajax.php')) {
    site.visits++
    return site.home()
  }
  const form = new URLSearchParams(init?.body as URLSearchParams)
  const refuse = (reason: string) => Response.json({ ok: false, error: 'refused', reason }, { status: 403 })
  if (!site.key) return refuse('not_connected')
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(site.key), c => c.charCodeAt(0)), 'Ed25519', false, ['verify'])
  const payload = form.get('payload') ?? ''
  const sig = Uint8Array.from(atob(form.get('sig') ?? ''), c => c.charCodeAt(0))
  if (!await crypto.subtle.verify('Ed25519', key, sig, new TextEncoder().encode(payload))) return refuse('signature')
  const command = JSON.parse(payload) as { site: number; action: string; args: Record<string, unknown> }
  if (command.site !== site.id) return refuse('site')
  site.actions.push(command.action)
  if (command.action === 'forget') site.key = null
  if (command.action === 'state') return Response.json({ ok: true, ...site.state })
  if (command.action === 'update') {
    site.updates.push(command.args as UpdateArgs)
    return site.update(command.args as UpdateArgs)
  }
  if (command.action === 'manage') {
    site.manages.push(command.args as ManageArgs)
    return site.manage(command.args as ManageArgs)
  }
  if (command.action === 'login') {
    const user = String(command.args.user)
    if (!(site.state.admins as string[]).includes(user)) return Response.json({ ok: false, error: 'failed', code: 'not_admin' }, { status: 422 })
    const { post } = command.args
    if (post === 404) return Response.json({ ok: false, error: 'failed', code: 'no_post' }, { status: 422 })
    if (post !== undefined) site.posts.push(post as number)
    site.logins.push(user)
    return Response.json({ ok: true, token: 'f'.repeat(64), title: post === undefined ? null : `Pos ${post}` })
  }
  if (command.action !== 'ping' && command.action !== 'forget') site.commands.push({ action: command.action, args: command.args })
  const handler = site.handle[command.action]
  return handler ? handler(command.args) : Response.json({ ok: true, wp: '7.2', php: '8.3.0', connector: '0.1.0' })
}

export async function member(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'anggota', password: secretOf('member'), role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'anggota', password: secretOf('member') } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf('member'), newPassword: secretOf('member', 'Permanent-member-123!') } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'anggota', password: secretOf('member', 'Permanent-member-123!') } }))
}

export async function addSite(cookie: string, name = 'Zaduna') {
  const response = await call('/api/sites', { method: 'POST', cookie, body: { name } })
  expect(response.status).toBe(201)
  return response.json<EnrollTicket>()
}

/** What the connector sends; no session. */
export const enroll = (code: string, over: Record<string, unknown> = {}) => {
  const { s, t } = decode(code)
  return call('/api/connector/enroll', { method: 'POST', body: { token: t, site: s, home_url: HOME, ajax_url: AJAX, user: 'admin', wp: '7.2', php: '8.3.0', connector: '0.1.0', ...over } })
}

/** Enrols as the connector would: the key is stored only on success. Then runs the ping the enrolment queued. */
export async function connect(site: ReturnType<typeof fakeSite>, ticket: EnrollTicket, host = 'wp.example.com') {
  const home = `https://${host}`
  const response = await enroll(ticket.code, { home_url: home, ajax_url: `${home}/wp-admin/admin-ajax.php` })
  expect(response.status).toBe(200)
  const { k, s } = decode(ticket.code)
  site.key = k
  site.id = s
  await drain()
}

export const getSite = async (cookie: string, id: number) => (await call(`/api/sites/${id}`, { cookie })).json<Site>()
/** Coba lagi (a sync of this site), then the queue: the site as it is after it. */
export async function retry(cookie: string, id: number) {
  const response = await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
  expect(response.status).toBe(202)
  await drain()
  return getSite(cookie, id)
}
