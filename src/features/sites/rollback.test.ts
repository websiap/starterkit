// Plugins and themes: putting the previous version back (SPEC section 10, TC-27), the dashboard's side, against the fake
// site of test-helpers.ts. The dashboard notes, at each sync, the version a component had before it went up; a rollback is
// one `manage` job that asks the connector for that version. What the connector does with it (wordpress.org's list of
// versions, the folder it unpacks into) is wordpress/jagawp-connector/tests/e2e.ts and updates.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import {
  CONNECTOR_FILE, manageApplied, manageRefusal, parseManageItem, parseSnapshot, SITE_MESSAGES, withPrevious,
  type ActivityEntry, type Component, type ManageItem, type RollbackItem, type Snapshot,
} from './contract'
import { addSite, connect, drain, fakeSite, member, raw, retry, STATE, type FakeComponent } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const wporg = (file: string, name: string, over: Partial<FakeComponent> = {}): FakeComponent =>
  ({ file, slug: file.split('/')[0], name, version: '1.0', active: false, update: null, package: null, origin: 'wporg', parent: null, ...over })
const CLASSIC_FILE = 'classic-editor/classic-editor.php'
const PLUGINS = [
  wporg('akismet/akismet.php', 'Akismet Anti-spam', { active: true, version: '5.7.2' }),
  wporg(CLASSIC_FILE, 'Classic Editor', { version: '1.6.5', active: true }),
  wporg('hello.php', 'Hello Dolly', { slug: 'hello-dolly' }),
  wporg('wp-content-folder/premium.php', 'Premium', { slug: 'premium', origin: null, version: '2.0' }),
  wporg('renamed/akismet-copy.php', 'Copy', { slug: 'akismet-copy' }),
  wporg(CONNECTOR_FILE, 'Jagawp Connector', { active: true, origin: null, version: '0.3.0' }),
]
const THEMES = [wporg('astra', 'Astra', { active: true, version: '4.0.0' }), wporg('custom', 'Custom', { origin: null, version: '3.0' })]
const BACK = { op: 'rollback', kind: 'plugin', file: CLASSIC_FILE, version: '1.6.5' } as const satisfies RollbackItem

async function managed(cookie: string, over: Partial<typeof STATE & { self_update: boolean }> = {}) {
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.3.0', self_update: true, plugins: PLUGINS, themes: THEMES, ...over }
  await retry(cookie, ticket.site.id)
  return { site, id: ticket.site.id }
}
/** The site changes a component's version on its own (an update in WP Admin, say), and the dashboard syncs. */
async function change(cookie: string, site: ReturnType<typeof fakeSite>, id: number, kind: 'plugins' | 'themes', file: string, version: string) {
  site.state = { ...site.state, [kind]: site.state[kind].map(component => component.file === file ? { ...component, version } : component) }
  await retry(cookie, id)
}
/** Classic Editor goes 1.6.5 → 1.7.0 and is synced: the dashboard now knows 1.6.5 as its previous version. */
async function updated(cookie: string) {
  const { site, id } = await managed(cookie)
  await change(cookie, site, id, 'plugins', CLASSIC_FILE, '1.7.0')
  return { site, id }
}
const manage = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/components`, { method: 'POST', cookie, body })
const snapshotOf = async (cookie: string, id: number) => (await (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ snapshot: Snapshot }>()).snapshot
const component = async (cookie: string, id: number, file: string, kind: 'plugins' | 'themes' = 'plugins') =>
  (await snapshotOf(cookie, id))[kind].find(other => other.file === file) as Component
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const manageJobs = (id: number) => raw<{ status: string; payload: string; result: string }>("SELECT status, payload, result FROM sit_jobs WHERE site_id = ? AND kind = 'manage' ORDER BY id", id)
  .then(rows => rows.map(job => ({ status: job.status, payload: JSON.parse(job.payload) as Record<string, unknown>, ...JSON.parse(job.result ?? '{}') as Record<string, unknown> })))
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
const failure = (code: string, message = '') => Response.json({ ok: false, error: 'failed', code, message }, { status: 422 })

describe('the previous version, as the dashboard notes it', () => {
  it('records the version a component had before it went up, whoever updated it, and nothing for the others', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    expect((await snapshotOf(cookie, id)).plugins.map(plugin => plugin.previous)).toEqual([null, null, null, null, null, null])

    await change(cookie, site, id, 'plugins', CLASSIC_FILE, '1.7.0')
    expect((await snapshotOf(cookie, id)).plugins.map(plugin => [plugin.file, plugin.previous]).filter(([, previous]) => previous)).toEqual([[CLASSIC_FILE, '1.6.5']])
    // A sync that sees no change keeps it.
    await retry(cookie, id)
    expect((await component(cookie, id, CLASSIC_FILE)).previous).toBe('1.6.5')
    // The next update replaces it: the version before the last one.
    await change(cookie, site, id, 'plugins', CLASSIC_FILE, '1.8.0')
    expect((await component(cookie, id, CLASSIC_FILE)).previous).toBe('1.7.0')
    // Themes have it too.
    await change(cookie, site, id, 'themes', 'astra', '4.1.0')
    expect((await component(cookie, id, 'astra', 'themes')).previous).toBe('4.0.0')
  })

  it('has none after a version goes down, and none for a component that was not there before', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    await change(cookie, site, id, 'plugins', CLASSIC_FILE, '1.6.5')
    expect((await component(cookie, id, CLASSIC_FILE)).previous).toBeNull()

    // Gone and back: a component the previous snapshot did not have has none.
    const all = site.state.plugins
    site.state = { ...site.state, plugins: all.filter(plugin => plugin.file !== 'akismet/akismet.php') }
    await retry(cookie, id)
    site.state = { ...site.state, plugins: all.map(plugin => plugin.file === 'akismet/akismet.php' ? { ...plugin, version: '6.0.0' } : plugin) }
    await retry(cookie, id)
    expect((await component(cookie, id, 'akismet/akismet.php')).previous).toBeNull()
  })

  it('treats a version written another way as the same version', () => {
    const before = parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], version: '1.0' }, { ...STATE.plugins[1], version: '2.0' }] })!
    const next = parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], version: '1.0.0' }, { ...STATE.plugins[1], version: '2.0-beta' }] })!
    const recorded = withPrevious(next, before)
    // 1.0 and 1.0.0 are one version; 2.0-beta is below 2.0, so it went down.
    expect(recorded.plugins.map(plugin => plugin.previous)).toEqual([null, null])
    const stored = withPrevious(parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], version: '1.0.1' }] })!, { ...before, plugins: [{ ...before.plugins[0], previous: '0.9' }] })
    expect(stored.plugins[0].previous).toBe('1.0')
    const same = withPrevious(parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], version: '1.0.0' }] })!, { ...before, plugins: [{ ...before.plugins[0], previous: '0.9' }] })
    expect(same.plugins[0].previous).toBe('0.9')
  })

  it('does not take a recorded version from what the site says', () => {
    const snapshot = parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], previous: '0.1' }] })!
    expect(snapshot.plugins[0].previous).toBeNull()
  })
})

describe('putting the previous version back', () => {
  it('is one job that sends the file and the version, opens the home page around it, then syncs (TC-27)', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    expect((await component(cookie, id, CLASSIC_FILE)).version).toBe('1.7.0')

    const response = await manage(cookie, id, BACK)
    expect([response.status, await response.json()]).toEqual([202, expect.objectContaining({ id, busy: true })])
    const visits = site.visits, before = site.actions.length
    await drain()
    // The command carries what the site needs and nothing the dashboard added: no label, no `from`.
    expect(site.manages).toEqual([BACK])
    expect(site.actions.slice(before)).toEqual(['manage', 'state'])
    expect(site.visits - visits).toBe(2)
    expect(await manageJobs(id)).toEqual([{ status: 'done', payload: { ...BACK, from: '1.7.0', name: 'Classic Editor', actor: 'owner' } }])

    const now = await component(cookie, id, CLASSIC_FILE)
    // Back at 1.6.5, active as before; going down leaves no earlier version to go back to.
    expect([now.version, now.active, now.previous]).toEqual(['1.6.5', true, null])
    expect((await activity(cookie, id)).find(entry => entry.action === 'Kembalikan versi plugin')).toMatchObject({ target: 'Classic Editor', result: 'berhasil', actor_name: 'owner', detail: '' })
  })

  it('does the same for a theme', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    await change(cookie, site, id, 'themes', 'astra', '4.1.0')
    expect((await manage(cookie, id, { op: 'rollback', kind: 'theme', file: 'astra', version: '4.0.0' })).status).toBe(202)
    await drain()
    expect(site.manages).toEqual([{ op: 'rollback', kind: 'theme', file: 'astra', version: '4.0.0' }])
    expect((await component(cookie, id, 'astra', 'themes')).version).toBe('4.0.0')
    expect((await activity(cookie, id)).find(entry => entry.action === 'Kembalikan versi tema')).toMatchObject({ target: 'Astra', result: 'berhasil' })
  })

  it('does not queue it twice, and can be chosen again once the job has ended', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    expect((await manage(cookie, id, BACK)).status).toBe(202)
    const again = await manage(cookie, id, BACK)
    expect([again.status, await again.json()]).toEqual([409, { error: SITE_MESSAGES.manageRunning }])
    await drain()
    expect(site.manages).toEqual([BACK])
    // Nothing is left to put back: the version it went back to has no earlier one on record.
    expect((await manage(cookie, id, BACK)).status).toBe(409)
  })

  it('reports a home page that broke after it, with no undo', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    site.manage = args => {
      site.state = { ...site.state, plugins: site.state.plugins.map(plugin => plugin.file === args.file ? { ...plugin, version: String(args.version) } : plugin) }
      site.home = () => new Response('<body><div class="wp-die-message">Galat kritis.</div></body>')
      return Response.json({ ok: true })
    }
    await manage(cookie, id, BACK)
    await drain()
    expect(await manageJobs(id)).toMatchObject([{ status: 'done', home: 'Beranda menampilkan galat kritis WordPress sesudahnya.' }])
    expect(site.manages).toEqual([BACK])
    expect((await component(cookie, id, CLASSIC_FILE)).version).toBe('1.6.5')
  })

  it('is settled by the next sync when the call timed out: done when the version moved, failed when it did not', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    // It reached the site: the version is back.
    site.manage = args => { site.state = { ...site.state, plugins: site.state.plugins.map(plugin => plugin.file === args.file ? { ...plugin, version: String(args.version) } : plugin) }; return timeout() }
    await manage(cookie, id, BACK)
    await drain()
    expect(await manageJobs(id)).toMatchObject([{ status: 'done', settled: true }])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Kembalikan versi plugin', result: 'berhasil', detail: 'Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.' })

    // It did not: the version is the same.
    await change(cookie, site, id, 'plugins', CLASSIC_FILE, '1.7.0')
    site.manage = () => timeout()
    await manage(cookie, id, BACK)
    await drain()
    expect((await manageJobs(id))[1]).toMatchObject({ status: 'failed', error: SITE_MESSAGES.manageUnchanged, settled: true })
  })

  it('gives each refusal of the connector its sentence', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    const answers: [string, string][] = [
      ['not_wporg', SITE_MESSAGES.rollbackOrigin], ['folder_mismatch', SITE_MESSAGES.rollbackFolder], ['no_version', SITE_MESSAGES.noVersion],
      ['not_found', SITE_MESSAGES.notOnWporg], ['not_installed', SITE_MESSAGES.componentGone], ['file_mods', SITE_MESSAGES.fileMods],
    ]
    const codes = answers.map(([code]) => code)
    site.manage = () => failure(codes.shift()!)
    for (const _ of answers) {
      await manage(cookie, id, BACK)
      await drain()
    }
    expect(await manageJobs(id)).toMatchObject(answers.map(([, error]) => ({ status: 'failed', error })))
  })
})

describe('what the dashboard refuses before any job', () => {
  it('says why, and calls nothing: outside wordpress.org, nothing recorded, another version, a folder wordpress.org does not use', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    // Every one of these has a previous version on record.
    for (const [file, version] of [['wp-content-folder/premium.php', '2.1'], ['hello.php', '1.1'], ['renamed/akismet-copy.php', '1.1'], [CONNECTOR_FILE, '0.4.0']]) {
      await change(cookie, site, id, 'plugins', file, version)
    }
    await change(cookie, site, id, 'themes', 'custom', '3.1')
    const refused: [ManageItem, string][] = [
      // TC-27: a component outside wordpress.org gets the message, a plugin and a theme alike.
      [{ op: 'rollback', kind: 'plugin', file: 'wp-content-folder/premium.php', version: '2.0' }, SITE_MESSAGES.rollbackOrigin],
      [{ op: 'rollback', kind: 'theme', file: 'custom', version: '3.0' }, SITE_MESSAGES.rollbackOrigin],
      [{ op: 'rollback', kind: 'plugin', file: CONNECTOR_FILE, version: '0.3.0' }, SITE_MESSAGES.rollbackOrigin],
      // Never updated since the dashboard saw it, or a version that is not the recorded one.
      [{ op: 'rollback', kind: 'plugin', file: 'akismet/akismet.php', version: '5.7.1' }, SITE_MESSAGES.noPrevious],
      [{ op: 'rollback', kind: 'plugin', file: 'hello.php', version: '1.5' }, SITE_MESSAGES.noPrevious],
      // wordpress.org's package unpacks into a folder named after its slug: a plugin of one file, or in another folder, has none to replace.
      [{ op: 'rollback', kind: 'plugin', file: 'hello.php', version: '1.0' }, SITE_MESSAGES.rollbackFolder],
      [{ op: 'rollback', kind: 'plugin', file: 'renamed/akismet-copy.php', version: '1.0' }, SITE_MESSAGES.rollbackFolder],
      [{ op: 'rollback', kind: 'plugin', file: 'gone/gone.php', version: '1.0' }, SITE_MESSAGES.componentGone],
    ]
    for (const [item, message] of refused) {
      const response = await manage(cookie, id, item)
      expect([response.status, await response.json(), item]).toEqual([409, { error: message }, item])
    }
    expect(site.manages).toEqual([])
    expect(await manageJobs(id)).toEqual([])
  })

  it('does not put a version back on a site that forbids file changes, or whose connector is too old', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    site.state = { ...site.state, file_mods: false }
    await retry(cookie, id)
    const forbidden = await manage(cookie, id, BACK)
    expect([forbidden.status, await forbidden.json()]).toEqual([409, { error: SITE_MESSAGES.fileMods }])

    site.state = { ...site.state, file_mods: true, connector: '0.2.0' }
    await retry(cookie, id)
    const old = await manage(cookie, id, BACK)
    expect([old.status, await old.json()]).toEqual([409, { error: SITE_MESSAGES.manageOld }])
    expect(site.manages).toEqual([])
  })

  it('refuses a malformed choice with 400, and a member with 404 (TC-19)', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await updated(cookie)
    for (const version of [undefined, '', 'trunk', 'TRUNK', ' 1.6.5', '1.6.5 ', '1.6 5', '1.6.5\n', 'x'.repeat(61), '../1.6.5', 5, null]) {
      const response = await manage(cookie, id, { ...BACK, version })
      expect([version, response.status, await response.json()]).toEqual([version, 400, { error: SITE_MESSAGES.badManage }])
    }
    for (const body of [{ ...BACK, file: '' }, { ...BACK, file: 5 }, { ...BACK, kind: 'core' }]) {
      expect((await manage(cookie, id, body)).status).toBe(400)
    }
    expect(site.manages).toEqual([])
    expect((await manage(await member(cookie), id, BACK)).status).toBe(404)
    expect((await manage(cookie, 9999, BACK)).status).toBe(404)
  })

  it('judges the choice by what the snapshot records, the same way on the page and on the server', () => {
    const snapshot = withPrevious(
      parseSnapshot({ ...STATE, connector: '0.3.0', plugins: [{ ...PLUGINS[1], version: '1.7.0' }] })!,
      parseSnapshot({ ...STATE, connector: '0.3.0', plugins: [PLUGINS[1]] })!)
    expect(manageRefusal(snapshot, BACK)).toBeNull()
    expect(manageRefusal(snapshot, { ...BACK, version: '1.6.4' })).toBe(SITE_MESSAGES.noPrevious)
    expect(parseManageItem({ ...BACK, from: '9.9', name: 'x' })).toEqual(BACK)
  })

  it('judges a rollback by the version that moved, or by the asked one when none was noted', () => {
    const snapshot = parseSnapshot({ ...STATE, plugins: [{ ...STATE.plugins[0], file: CLASSIC_FILE, version: '1.6.5' }] })!
    expect([
      manageApplied(snapshot, { ...BACK, from: '1.7.0' }), manageApplied(snapshot, { ...BACK, from: '1.6.5' }),
      manageApplied(snapshot, BACK), manageApplied(snapshot, { ...BACK, version: '1.6.4' }),
      manageApplied(snapshot, { ...BACK, file: 'gone/gone.php', from: '1.7.0' }),
    ]).toEqual([true, false, true, false, false])
  })
})

describe('the plugin slug the site reports', () => {
  it('keeps hello.php from being installed a second time as hello-dolly', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await managed(cookie)
    const response = await manage(cookie, id, { op: 'install', kind: 'plugin', slug: 'hello-dolly', activate: false, name: 'Hello Dolly' })
    expect([response.status, await response.json()]).toEqual([409, { error: SITE_MESSAGES.alreadyInstalled }])
    expect(site.manages).toEqual([])
  })
})
