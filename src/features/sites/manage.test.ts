// Plugins and themes (SPEC section 10), the dashboard's side, against the fake site of test-helpers.ts: each action
// (activate, deactivate, delete, and install from wordpress.org) is one job in the queue, the dashboard refuses what the
// last snapshot says cannot be done without calling the site, and the connector's own refusals come back as sentences.
// The connector's side (TC-26) is wordpress/jagawp-connector/tests/e2e.ts and updates.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import {
  ACTIVITY_ACTIONS, CONNECTOR_FILE, MANAGE_ACTIVITY, manageAction, manageApplied, parseManageItem, parseSnapshot, SITE_MESSAGES,
  type ActivityEntry, type ComponentItem, type InstallItem, type ManageItem, type Site, type Snapshot,
} from './contract'
import { addSite, applyManage, connect, drain, fakeSite, member, raw, retry, STATE, type FakeComponent } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const wporg = (file: string, name: string, over: Partial<FakeComponent> = {}): FakeComponent =>
  ({ file, slug: file.split('/')[0], name, version: '1.0', active: false, update: null, package: null, origin: 'wporg', parent: null, ...over })
const PLUGINS = [
  wporg('akismet/akismet.php', 'Akismet Anti-spam', { active: true }),
  wporg('classic-editor/classic-editor.php', 'Classic Editor'),
  wporg('hello-dolly/hello.php', 'Hello Dolly'),
  wporg(CONNECTOR_FILE, 'Jagawp Connector', { active: true, origin: null, version: '0.3.0' }),
]
const THEMES = [
  wporg('astra', 'Astra'),
  wporg('astra-child', 'Astra Child', { active: true, origin: null, parent: 'astra' }),
  wporg('twentytwentyfour', 'Twenty Twenty-Four'),
]
const CLASSIC = { op: 'activate', kind: 'plugin', file: 'classic-editor/classic-editor.php' } as const
const HELLO = { op: 'delete', kind: 'plugin', file: 'hello-dolly/hello.php' } as const
const INSTALL = { op: 'install', kind: 'plugin', slug: 'wp-super-cache', activate: false, name: 'WP Super Cache' } as const satisfies InstallItem
const NEW_THEME = { op: 'install', kind: 'theme', slug: 'twentytwentyone', activate: true, name: 'Twenty Twenty-One' } as const satisfies InstallItem
/** What the site is told of an install: the slug and whether to activate, never the label. */
const sent = ({ name: _name, ...args }: InstallItem) => args

/** A connected site whose connector (0.3.0) lists these plugins and themes; synced, so the dashboard has the snapshot. A test with more than one site gives each its own `host`. */
async function managed(cookie: string, over: Partial<typeof STATE & { self_update: boolean }> = {}, host = 'wp.example.com') {
  const site = fakeSite(host)
  const ticket = await addSite(cookie)
  await connect(site, ticket, host)
  site.state = { ...site.state, connector: '0.3.0', self_update: true, plugins: PLUGINS, themes: THEMES, ...over }
  await retry(cookie, ticket.site.id)
  return { site, id: ticket.site.id }
}
const manage = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/components`, { method: 'POST', cookie, body })
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const snapshotOf = async (cookie: string, id: number) => (await (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ snapshot: Snapshot }>()).snapshot
const manageJobs = (id: number) => raw<{ status: string; result: string }>("SELECT status, result FROM sit_jobs WHERE site_id = ? AND kind = 'manage' ORDER BY id", id)
  .then(rows => rows.map(job => ({ status: job.status, ...JSON.parse(job.result ?? '{}') as Record<string, unknown> })))
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
const failure = (code: string, message = '') => Response.json({ ok: false, error: 'failed', code, message }, { status: 422 })

describe('Plugin & tema: the actions', () => {
  it('activates and deactivates a plugin through a job, then syncs, and logs each action', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const response = await manage(cookie, id, CLASSIC)
    const body = await response.json()
    expect([response.status, body]).toEqual([202, expect.anything()])
    expect(body).toMatchObject<Partial<Site>>({ id, busy: true })

    const before = site.actions.length
    await drain()
    expect(site.manages).toEqual([CLASSIC])
    expect(site.actions.slice(before)).toEqual(['manage', 'state'])
    expect((await snapshotOf(cookie, id)).plugins.find(p => p.file === CLASSIC.file)?.active).toBe(true)

    await manage(cookie, id, { op: 'deactivate', kind: 'plugin', file: 'akismet/akismet.php' })
    await drain()
    expect((await snapshotOf(cookie, id)).plugins.find(p => p.file === 'akismet/akismet.php')?.active).toBe(false)
    expect(await manageJobs(id)).toEqual([{ status: 'done' }, { status: 'done' }])
    expect((await activity(cookie, id)).filter(entry => entry.action !== 'Sinkronkan').slice(0, 2).map(entry => [entry.action, entry.target, entry.result, entry.actor_name])).toEqual([
      ['Nonaktifkan plugin', 'Akismet Anti-spam', 'berhasil', 'owner'],
      ['Aktifkan plugin', 'Classic Editor', 'berhasil', 'owner'],
    ])
  })

  it('deletes an inactive plugin and an inactive theme, and activates a theme', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    await manage(cookie, id, HELLO)
    await drain()
    await manage(cookie, id, { op: 'activate', kind: 'theme', file: 'twentytwentyfour' })
    await drain()
    await manage(cookie, id, { op: 'delete', kind: 'theme', file: 'astra-child' })
    await drain()
    const snapshot = await snapshotOf(cookie, id)
    expect(snapshot.plugins.map(p => p.file)).not.toContain(HELLO.file)
    expect(snapshot.themes.map(t => [t.file, t.active])).toEqual([['astra', false], ['twentytwentyfour', true]])
    expect(site.manages.map(args => `${args.op} ${args.kind}`)).toEqual(['delete plugin', 'activate theme', 'delete theme'])
    expect((await activity(cookie, id)).filter(entry => entry.action !== 'Sinkronkan').slice(0, 3).map(entry => [entry.action, entry.target, entry.result])).toEqual([
      ['Hapus tema', 'Astra Child', 'berhasil'],
      ['Aktifkan tema', 'Twenty Twenty-Four', 'berhasil'],
      ['Hapus plugin', 'Hello Dolly', 'berhasil'],
    ])
  })

  it('opens the home page before and after an activation or deactivation, and not around a deletion', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const visits = async (item: ManageItem) => {
      const before = site.visits
      await manage(cookie, id, item)
      await drain()
      return site.visits - before
    }
    expect(await visits(CLASSIC)).toBe(2)
    expect(await visits({ ...CLASSIC, op: 'deactivate' })).toBe(2)
    expect(await visits(HELLO)).toBe(0)
  })

  it('reports a home page that broke after the action, with no undo; a page broken before is not blamed on it', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const broken = () => new Response('<body><div class="wp-die-message">Galat kritis.</div></body>')
    site.manage = args => { const answer = applyManage(site, args); site.home = broken; return answer }
    await manage(cookie, id, CLASSIC)
    await drain()
    expect(await manageJobs(id)).toEqual([{ status: 'done', home: 'Beranda menampilkan galat kritis WordPress sesudahnya.' }])
    expect((await activity(cookie, id)).find(entry => entry.action === 'Aktifkan plugin')).toMatchObject({ result: 'berhasil', detail: 'Beranda menampilkan galat kritis WordPress sesudahnya.' })
    // Nothing undid it: the plugin stays active, and only the one command went to the site.
    expect(site.manages).toEqual([CLASSIC])
    expect((await snapshotOf(cookie, id)).plugins.find(p => p.file === CLASSIC.file)?.active).toBe(true)

    // Broken before as well: the action is not blamed.
    await manage(cookie, id, { ...CLASSIC, op: 'deactivate' })
    await drain()
    expect((await manageJobs(id))[1]).toEqual({ status: 'done' })
  })

  it('does not queue the same component twice, but queues another one', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    expect((await manage(cookie, id, CLASSIC)).status).toBe(202)
    const again = await manage(cookie, id, CLASSIC)
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: SITE_MESSAGES.manageRunning })
    expect((await manage(cookie, id, HELLO)).status).toBe(202)
    await drain()
    expect(site.manages).toEqual([CLASSIC, HELLO])
    // Done, it can be chosen again (what the snapshot shows decides).
    expect((await manage(cookie, id, { ...CLASSIC, op: 'deactivate' })).status).toBe(202)
  })
})

describe('Plugin & tema: what the dashboard refuses before any job', () => {
  it('says why, and calls nothing, for what the snapshot shows cannot be done', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const refused: [ManageItem, string][] = [
      [{ op: 'deactivate', kind: 'plugin', file: CONNECTOR_FILE }, SITE_MESSAGES.connectorSelf],
      [{ op: 'delete', kind: 'plugin', file: CONNECTOR_FILE }, SITE_MESSAGES.connectorSelf],
      [{ op: 'delete', kind: 'plugin', file: 'akismet/akismet.php' }, SITE_MESSAGES.pluginActive],
      [{ op: 'delete', kind: 'theme', file: 'astra-child' }, SITE_MESSAGES.activeTheme],
      [{ op: 'delete', kind: 'theme', file: 'astra' }, SITE_MESSAGES.parentTheme],
      [{ op: 'activate', kind: 'plugin', file: 'akismet/akismet.php' }, SITE_MESSAGES.alreadyActive],
      [{ op: 'activate', kind: 'theme', file: 'astra-child' }, SITE_MESSAGES.alreadyActive],
      [{ op: 'deactivate', kind: 'plugin', file: CLASSIC.file }, SITE_MESSAGES.alreadyInactive],
      [{ op: 'activate', kind: 'plugin', file: 'gone/gone.php' }, SITE_MESSAGES.componentGone],
      [{ op: 'activate', kind: 'theme', file: CLASSIC.file }, SITE_MESSAGES.componentGone],
    ]
    for (const [item, message] of refused) {
      const response = await manage(cookie, id, item)
      expect([response.status, await response.json(), item]).toEqual([409, { error: message }, item])
    }
    expect(site.manages).toEqual([])
    expect(await manageJobs(id)).toEqual([])
  })

  it('refuses a malformed choice with 400, and a member with 404 (TC-19)', async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    for (const body of [undefined, {}, { ...CLASSIC, op: 'install' }, { ...CLASSIC, kind: 'core' }, { ...CLASSIC, file: '' },
      { ...CLASSIC, file: 'x'.repeat(301) }, { op: 'deactivate', kind: 'theme', file: 'astra' }, { ...CLASSIC, file: 5 }]) {
      const response = await manage(cookie, id, body)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badManage }])
    }
    expect((await manage(await member(cookie), id, CLASSIC)).status).toBe(404)
    expect((await manage(cookie, 9999, CLASSIC)).status).toBe(404)
    expect(site.manages).toEqual([])
  })

  it('does not delete on a site that forbids file changes, but still activates', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie, { file_mods: false })
    const refused = await manage(cookie, id, HELLO)
    expect([refused.status, await refused.json()]).toEqual([409, { error: SITE_MESSAGES.fileMods }])
    expect((await manage(cookie, id, CLASSIC)).status).toBe(202)
    await drain()
    expect(site.manages).toEqual([CLASSIC])
  })

  it('needs a connector that answers `manage`, and says to update it', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    for (const connector of ['0.1.0', '0.2.0', '0.2.9']) {
      const { site, id } = await managed(cookie, { connector })
      const response = await manage(cookie, id, CLASSIC)
      expect([connector, response.status, await response.json()]).toEqual([connector, 409, { error: SITE_MESSAGES.manageOld }])
      expect(site.manages).toEqual([])
      await call(`/api/sites/${id}`, { method: 'DELETE', cookie })
    }
  })

  it('is refused for a site that is paused, not connected, or never synced', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    await raw('DELETE FROM sit_snapshots WHERE site_id = ?', id)
    const unsynced = await manage(cookie, id, CLASSIC)
    expect([unsynced.status, await unsynced.json()]).toEqual([409, { error: SITE_MESSAGES.notSynced }])
    await retry(cookie, id)
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    const paused = await manage(cookie, id, CLASSIC)
    expect([paused.status, await paused.json()]).toEqual([409, { error: SITE_MESSAGES.paused }])
    const pending = await addSite(cookie, 'Baru')
    const waiting = await manage(cookie, pending.site.id, CLASSIC)
    expect([waiting.status, await waiting.json()]).toEqual([409, { error: SITE_MESSAGES.notConnected }])
    expect(site.manages).toEqual([])
  })
})

describe('Plugin & tema: what the connector answers', () => {
  it('gives each refusal of the connector its sentence, and WordPress’s own words', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const answers: [string, string, string][] = [
      ['connector_self', '', SITE_MESSAGES.connectorSelf],
      ['plugin_active', '', SITE_MESSAGES.pluginActive],
      ['active_theme', '', SITE_MESSAGES.activeTheme],
      ['parent_theme', '', SITE_MESSAGES.parentTheme],
      ['not_installed', '', SITE_MESSAGES.componentGone],
      ['file_mods', '', SITE_MESSAGES.fileMods],
      ['credentials', '', SITE_MESSAGES.credentials],
      ['bad_command', '', 'Situs menolak perintah yang tidak lengkap.'],
      ['manage_failed', 'Plugin ini membutuhkan\n PHP 99.0.', 'Tindakan gagal di situs: Plugin ini membutuhkan PHP 99.0.'],
      ['manage_failed', '', 'Tindakan gagal di situs.'],
    ]
    const codes = answers.map(([code, message]) => ({ code, message }))
    site.manage = () => { const next = codes.shift()!; return failure(next.code, next.message) }
    for (const _ of answers) {
      await manage(cookie, id, CLASSIC)
      await drain()
    }
    expect(await manageJobs(id)).toEqual(answers.map(([, , error]) => ({ status: 'failed', error })))
    expect((await activity(cookie, id)).find(entry => entry.action === 'Aktifkan plugin')).toMatchObject({ result: 'gagal', detail: 'Tindakan gagal di situs.' })
  })

  it('treats an old connector’s refusal of the action as a failure with its message', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    site.manage = () => Response.json({ ok: false, error: 'refused', reason: 'action' }, { status: 403 })
    await manage(cookie, id, CLASSIC)
    await drain()
    expect(await manageJobs(id)).toEqual([{ status: 'failed', error: 'Connector Jagawp di situs terlalu lama untuk perintah ini. Perbarui connector-nya.' }])
  })

  it('ends a command the site’s firewall blocks as failed, not unknown: nothing reached WordPress', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    site.manage = () => { site.mode = 'firewall'; return new Response('blocked', { status: 403 }) }
    await manage(cookie, id, CLASSIC)
    await drain()
    expect((await manageJobs(id))[0]).toMatchObject({ status: 'failed', error: 'Diblokir firewall situs (HTTP 403).' })
  })
})

describe('Plugin & tema: installing from wordpress.org', () => {
  it('installs through a job, then syncs, and logs it by the name the person saw', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const response = await manage(cookie, id, INSTALL)
    expect([response.status, await response.json()]).toEqual([202, expect.objectContaining({ id, busy: true })])
    const before = site.actions.length
    await drain()
    expect(site.manages).toEqual([sent(INSTALL)])
    expect(site.actions.slice(before)).toEqual(['manage', 'state'])
    expect((await snapshotOf(cookie, id)).plugins.find(p => p.slug === INSTALL.slug)).toMatchObject({ active: false, origin: 'wporg' })
    expect(await manageJobs(id)).toEqual([{ status: 'done' }])
    expect((await activity(cookie, id)).find(entry => entry.action === 'Pasang plugin')).toMatchObject({ target: 'WP Super Cache', result: 'berhasil', actor_name: 'owner' })
  })

  it('installs a theme and activates it when asked', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    await manage(cookie, id, NEW_THEME)
    await drain()
    expect(site.manages).toEqual([sent(NEW_THEME)])
    expect((await snapshotOf(cookie, id)).themes.map(t => [t.slug, t.active])).toEqual([['astra', false], ['astra-child', false], ['twentytwentyfour', false], ['twentytwentyone', true]])
    expect((await activity(cookie, id)).find(entry => entry.action === 'Pasang tema')).toMatchObject({ target: 'Twenty Twenty-One', result: 'berhasil' })
  })

  it('opens the home page around an install that activates, and not around one that does not', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const visits = async (item: InstallItem) => {
      const before = site.visits
      await manage(cookie, id, item)
      await drain()
      return site.visits - before
    }
    expect(await visits(INSTALL)).toBe(0)
    expect(await visits({ ...INSTALL, slug: 'redirection', name: 'Redirection', activate: true })).toBe(2)
    // Broken after, as it was fine before: told, never undone.
    site.manage = args => { const answer = applyManage(site, args); site.home = () => new Response('<body><div class="wp-die-message">Galat kritis.</div></body>'); return answer }
    await manage(cookie, id, { ...INSTALL, slug: 'broken-one', name: 'Broken One', activate: true })
    await drain()
    expect((await manageJobs(id)).at(-1)).toEqual({ status: 'done', home: 'Beranda menampilkan galat kritis WordPress sesudahnya.' })
    expect(site.manages.at(-1)).toMatchObject({ op: 'install', slug: 'broken-one' })
  })

  it('refuses, and calls nothing, what the site has already or cannot take', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    for (const item of [{ ...INSTALL, slug: 'akismet' }, { ...INSTALL, kind: 'theme', slug: 'astra' }] as const) {
      const response = await manage(cookie, id, item)
      expect([response.status, await response.json()]).toEqual([409, { error: SITE_MESSAGES.alreadyInstalled }])
    }
    const forbidden = await managed(cookie, { file_mods: false }, 'closed.example.com')
    const refused = await manage(cookie, forbidden.id, INSTALL)
    expect([refused.status, await refused.json()]).toEqual([409, { error: SITE_MESSAGES.fileMods }])
    const old = await managed(cookie, { connector: '0.2.0' }, 'old.example.com')
    const tooOld = await manage(cookie, old.id, INSTALL)
    expect([tooOld.status, await tooOld.json()]).toEqual([409, { error: SITE_MESSAGES.manageOld }])
    expect([site.manages, forbidden.site.manages, old.site.manages]).toEqual([[], [], []])
    expect(await manageJobs(id)).toEqual([])
  })

  it('refuses a malformed install with 400', async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    for (const body of [{ ...INSTALL, slug: '' }, { ...INSTALL, slug: 'Akismet' }, { ...INSTALL, slug: '../x' }, { ...INSTALL, slug: 'a b' }, { ...INSTALL, slug: 'x'.repeat(101) },
      { ...INSTALL, slug: 5 }, { ...INSTALL, activate: 'yes' }, { ...INSTALL, kind: 'core' }, { op: 'install', kind: 'plugin', file: 'a/a.php' }, { op: 'install', kind: 'plugin' }]) {
      const response = await manage(cookie, id, body)
      expect([response.status, await response.json(), body]).toEqual([400, { error: SITE_MESSAGES.badManage }, body])
    }
    expect(site.manages).toEqual([])
  })

  it('takes the slug as the label when the name is missing, blank, or too long', () => {
    expect(parseManageItem({ op: 'install', kind: 'plugin', slug: 'x' })).toEqual({ op: 'install', kind: 'plugin', slug: 'x', activate: false, name: 'x' })
    for (const name of ['', '   ', 'N'.repeat(151), 5]) expect(parseManageItem({ ...INSTALL, name })).toMatchObject({ slug: INSTALL.slug, name: INSTALL.slug })
    expect(parseManageItem({ ...INSTALL, name: '  Nama  ' })).toMatchObject({ name: 'Nama' })
    expect(parseManageItem({ ...INSTALL, kind: 'theme', activate: undefined })).toMatchObject({ kind: 'theme', activate: false })
  })

  it('does not queue the same install twice, but queues another slug, or the same slug as the other kind', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    expect((await manage(cookie, id, INSTALL)).status).toBe(202)
    const again = await manage(cookie, id, INSTALL)
    expect([again.status, await again.json()]).toEqual([409, { error: SITE_MESSAGES.manageRunning }])
    expect((await manage(cookie, id, { ...INSTALL, slug: 'other-plugin', name: 'Other' })).status).toBe(202)
    expect((await manage(cookie, id, { ...INSTALL, kind: 'theme', activate: false })).status).toBe(202)
    await drain()
    expect(site.manages.map(args => `${args.op} ${args.kind} ${args.slug}`)).toEqual(['install plugin wp-super-cache', 'install plugin other-plugin', 'install theme wp-super-cache'])
  })

  it('gives each answer of the connector to an install its sentence, and WordPress’s own words', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const answers: [string, string, string][] = [
      ['already_installed', '', SITE_MESSAGES.alreadyInstalled],
      ['not_found', 'Plugin not found.', SITE_MESSAGES.notOnWporg],
      ['file_mods', '', SITE_MESSAGES.fileMods],
      ['credentials', '', SITE_MESSAGES.credentials],
      ['manage_failed', 'Terpasang, tetapi tidak bisa diaktifkan: Boom.', 'Tindakan gagal di situs: Terpasang, tetapi tidak bisa diaktifkan: Boom.'],
    ]
    const codes = answers.map(([code, message]) => ({ code, message }))
    site.manage = () => { const next = codes.shift()!; return failure(next.code, next.message) }
    for (const _ of answers) {
      await manage(cookie, id, INSTALL)
      await drain()
    }
    expect(await manageJobs(id)).toEqual(answers.map(([, , error]) => ({ status: 'failed', error })))
    expect((await activity(cookie, id)).find(entry => entry.action === 'Pasang plugin')).toMatchObject({ result: 'gagal', detail: 'Tindakan gagal di situs: Terpasang, tetapi tidak bisa diaktifkan: Boom.' })
  })

  it('is not sent again after a timeout, and the next sync decides: there is done, absent is failed', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    site.manage = args => { applyManage(site, args); return timeout() }
    await manage(cookie, id, INSTALL)
    await drain()
    expect(site.manages).toEqual([sent(INSTALL)])
    expect(await manageJobs(id)).toEqual([{ status: 'done', settled: true }])
    expect((await activity(cookie, id)).filter(entry => entry.action === 'Pasang plugin').map(entry => entry.result)).toEqual(['berhasil', 'tidak diketahui'])

    site.manage = () => timeout()
    await manage(cookie, id, { ...INSTALL, slug: 'never-arrived', name: 'Never Arrived' })
    await drain()
    expect((await manageJobs(id))[1]).toEqual({ status: 'failed', error: SITE_MESSAGES.manageUnchanged, settled: true })
  })
})

describe('TC-10 for manage: a change whose result is unknown', () => {
  it('is not sent again, and the next sync marks it done when the site shows it applied', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    site.manage = args => { applyManage(site, args); return timeout() }
    await manage(cookie, id, CLASSIC)
    await drain()
    expect(site.manages).toEqual([CLASSIC])
    expect(await manageJobs(id)).toEqual([{ status: 'done', settled: true }])
    expect((await activity(cookie, id)).slice(0, 3).map(entry => [entry.action, entry.result, entry.detail])).toEqual([
      ['Aktifkan plugin', 'berhasil', 'Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.'],
      ['Sinkronkan', 'berhasil', ''],
      ['Aktifkan plugin', 'tidak diketahui', 'Waktu habis: situs tidak menjawab dalam 120 detik. Sinkronisasi berikutnya memastikan hasilnya.'],
    ])
  })

  it('is marked failed by the next sync when the site shows it unchanged', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    site.manage = () => timeout()
    await manage(cookie, id, HELLO)
    await drain()
    expect(await manageJobs(id)).toEqual([{ status: 'failed', error: SITE_MESSAGES.manageUnchanged, settled: true }])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Hapus plugin', result: 'gagal', detail: `${SITE_MESSAGES.manageUnchanged} Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.` })
  })

  it('judges an action by what the snapshot shows, for each op and kind', () => {
    const snapshot = parseSnapshot({ ...STATE, plugins: PLUGINS, themes: THEMES })!
    const applied = (op: ComponentItem['op'], kind: ComponentItem['kind'], file: string) => manageApplied(snapshot, { op, kind, file })
    expect([
      applied('activate', 'plugin', 'akismet/akismet.php'), applied('activate', 'plugin', CLASSIC.file), applied('activate', 'theme', 'astra-child'), applied('activate', 'theme', 'astra'),
      applied('deactivate', 'plugin', CLASSIC.file), applied('deactivate', 'plugin', 'akismet/akismet.php'),
      applied('delete', 'plugin', 'gone/gone.php'), applied('delete', 'plugin', CLASSIC.file), applied('delete', 'theme', 'gone'), applied('delete', 'theme', 'astra'),
    ]).toEqual([true, false, true, false, true, false, true, false, true, false])
    // An install is applied once the slug is there, active or not.
    expect([
      manageApplied(snapshot, { ...INSTALL, slug: 'akismet' }), manageApplied(snapshot, INSTALL), manageApplied(snapshot, { ...INSTALL, slug: 'astra-child', kind: 'theme', activate: true }),
      manageApplied(snapshot, { ...INSTALL, slug: 'akismet', kind: 'theme' }),
    ]).toEqual([true, false, true, false])
  })
})

describe('Plugin & tema: the snapshot and the log', () => {
  it('keeps `origin` and `parent` from a 0.3.0 connector, and null where an older one sent none', () => {
    const snapshot = parseSnapshot({ ...STATE, connector: '0.3.0', plugins: PLUGINS, themes: THEMES })!
    expect(snapshot.plugins.map(p => p.origin)).toEqual(['wporg', 'wporg', 'wporg', null])
    expect(snapshot.themes.map(t => [t.file, t.parent])).toEqual([['astra', null], ['astra-child', 'astra'], ['twentytwentyfour', null]])
    const old = parseSnapshot(STATE)!
    expect([...old.plugins, ...old.themes].map(c => [c.origin, c.parent])).toEqual([[null, null], [null, null], [null, null]])
    const odd = parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], origin: 'elsewhere', parent: 5 }] })!
    expect([odd.plugins[0].origin, odd.plugins[0].parent]).toEqual([null, null])
  })

  it('names every manage action in the activity log, so the filter lists it and the page reports its outcome', () => {
    const items: ManageItem[] = [
      ...(['plugin', 'theme'] as const).flatMap(kind => (['activate', 'deactivate', 'delete'] as const).map(op => ({ op, kind, file: 'x' }))),
      ...(['plugin', 'theme'] as const).map(kind => ({ op: 'install' as const, kind, slug: 'x', activate: false, name: 'X' })),
      ...(['plugin', 'theme'] as const).map(kind => ({ op: 'rollback' as const, kind, file: 'x', version: '1.0' })),
    ].filter(item => parseManageItem(item))
    expect(items).toHaveLength(9)
    for (const item of items) {
      expect(ACTIVITY_ACTIONS).toContain(manageAction(item))
      expect(MANAGE_ACTIVITY).toContain(manageAction(item))
    }
    expect(MANAGE_ACTIVITY).toHaveLength(new Set(items.map(manageAction)).size)
  })
})
