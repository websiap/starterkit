// One-click login (SPEC section 6), the dashboard's side, against the fake site of test-helpers.ts. The connector's
// side of TC-13 (once, 60 seconds, administrators only, clean address) is in wordpress/jagawp-connector/tests/e2e.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { SITE_MESSAGES, type ActivityEntry, type LoginResult } from './contract'
import { addSite, AJAX, connect, fakeSite, getSite, member, raw } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const TOKEN = 'f'.repeat(64)

async function connected() {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  return { cookie, site, id: ticket.site.id }
}
const login = (cookie: string, id: number) => call(`/api/sites/${id}/login`, { method: 'POST', cookie })
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const setUser = (cookie: string, id: number, login_user: unknown) => call(`/api/sites/${id}`, { method: 'PATCH', cookie, body: { login_user } })

describe('WP Admin', () => {
  it('answers a one-time link as the user who connected the site, and logs the user only (TC-04)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    const response = await login(cookie, id)
    expect(response.status).toBe(200)
    const { url } = await response.json<LoginResult>()
    expect(url).toBe(`${AJAX}?action=jagawp_login&token=${TOKEN}`)
    expect(site.logins).toEqual(['admin'])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Login WP Admin', target: 'admin', result: 'berhasil', detail: '' })
    // The link is in no stored row and no other answer.
    const stored = JSON.stringify(await raw('SELECT * FROM sit_activity')) + JSON.stringify(await raw('SELECT * FROM sit_jobs'))
      + JSON.stringify(await getSite(cookie, id)) + JSON.stringify(await activity(cookie, id))
    expect(stored).not.toContain(TOKEN)
  })

  it('uses the chosen administrator, and refuses one the site does not list', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    const refused = await setUser(cookie, id, 'stranger')
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({ error: SITE_MESSAGES.notAdmin })
    expect((await setUser(cookie, id, '')).status).toBe(400)

    const saved = await setUser(cookie, id, 'editor')
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ login_user: 'editor' })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Ubah pengguna login', target: 'editor', result: 'berhasil' })
    expect((await login(cookie, id)).status).toBe(200)
    expect(site.logins).toEqual(['editor'])
  })

  it('shows the site’s refusal of a user who is no longer an administrator, and logs it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    site.state = { ...site.state, admins: ['editor'] }
    const response = await login(cookie, id)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Pengguna login bukan administrator di situs ini. Pilih pengguna lain.' })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Login WP Admin', target: 'admin', result: 'gagal', detail: SITE_MESSAGES.notAdmin })
    expect((await getSite(cookie, id)).status).toBe('connected')
  })

  it('says why an unreachable site gives no link, and keeps its status', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    site.mode = 'unreachable'
    const response = await login(cookie, id)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Situs tidak bisa dihubungi. Periksa alamat dan DNS-nya.' })
    expect((await getSite(cookie, id)).status).toBe('connected')
  })

  it('does not contact a paused or unconnected site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    const calls = site.actions.length
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await (await login(cookie, id)).json()).toEqual({ error: SITE_MESSAGES.paused })
    const pending = await addSite(cookie, 'Baru')
    const response = await login(cookie, pending.site.id)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: SITE_MESSAGES.notConnected })
    expect(site.actions.length).toBe(calls)
  })

  it('answers 404 to a member, who can neither log in nor choose the user (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await connected()
    const other = await member(cookie)
    expect((await login(other, id)).status).toBe(404)
    expect((await setUser(other, id, 'editor')).status).toBe(404)
    expect(site.logins).toEqual([])
    expect((await getSite(cookie, id)).login_user).toBe('admin')
  })
})
