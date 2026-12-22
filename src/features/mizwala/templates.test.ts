import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import type { Screen, Snapshot } from './contract'
import { displayConfig, tvName } from './lib/config'
import { parseLook } from './lib/look'
import { parseStored } from './tv/sync'

/** Two paired TVs and what an administrator does with them. */
async function twoTvs() {
  const { cookie } = await bootstrapAdmin()
  const pair = async (name: string) => {
    const response = await call('/api/tv/pair', { method: 'POST', body: {} })
    const { code } = await response.json<{ code: string }>()
    const { screens } = await (await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name } })).json<{ screens: Screen[] }>()
    return { screen: cookieOf(response), id: screens.find(item => item.name === name)!.id }
  }
  const first = await pair('TV utama'), second = await pair('TV teras')
  const patch = (id: number, body: unknown, as = cookie) => call(`/api/admin/mizwala/screens/${id}`, { method: 'PATCH', cookie: as, body })
  /** Fetches the snapshot and reports it as shown, like a TV does. */
  const sync = async (screen: string) => {
    const response = await call('/api/tv/snapshot', { cookie: screen })
    const etag = response.headers.get('ETag')!
    await call('/api/tv/snapshot', { cookie: screen, headers: { 'If-None-Match': etag, 'X-Mizwala-Applied': etag } })
    const data = await response.json<Snapshot>()
    return { etag, data, shown: displayConfig(data.settings, data.look) }
  }
  const current = async () => Object.fromEntries((await (await call('/api/admin/mizwala/screens', { cookie })).json<{ screens: Screen[] }>()).screens.map(item => [item.name, item.upToDate]))
  const general = (changes: Record<string, unknown>) => call('/api/admin/settings/tampilan', { method: 'PUT', cookie, body: { changes } })
  return { cookie, first, second, patch, sync, current, general }
}

describe('a look per TV', () => {
  it('gives each TV its own look and version, both current after a sync (TC-01)', async () => {
    const { first, second, patch, sync, current } = await twoTvs()
    const before = [await sync(first.screen), await sync(second.screen)]
    expect(before[0].etag).toBe(before[1].etag)
    const answer = await patch(second.id, { look: { template: 'fokus', palette: null } })
    expect(answer.status).toBe(200)
    expect((await answer.json<{ screens: Screen[] }>()).screens.find(item => item.id === second.id)!.look).toEqual({ template: 'fokus', palette: null })
    expect(await current()).toEqual({ 'TV utama': true, 'TV teras': false })
    const after = [await sync(first.screen), await sync(second.screen)]
    expect(after[0].etag).toBe(before[0].etag)
    expect(after[1].etag).not.toBe(after[0].etag)
    expect(after.map(tv => [tv.shown.template, tv.shown.palette])).toEqual([['mozaik', 'pelangi'], ['fokus', 'pelangi']])
    expect(await current()).toEqual({ 'TV utama': true, 'TV teras': true })
  })

  it('follows the general look later only where the TV has none of its own (TC-02)', async () => {
    const { first, second, patch, sync, general } = await twoTvs()
    await patch(second.id, { look: { template: 'klasik', palette: null } })
    expect((await general({ 'mizwala.template': 'panggung', 'mizwala.palette': 'langit' })).status).toBe(200)
    expect((await sync(first.screen)).shown).toMatchObject({ template: 'panggung', palette: 'langit' })
    expect((await sync(second.screen)).shown).toMatchObject({ template: 'klasik', palette: 'langit' })
    await patch(second.id, { look: { template: null, palette: null } })
    expect((await sync(second.screen)).shown).toMatchObject({ template: 'panggung', palette: 'langit' })
  })

  it('refuses unknown values, and anyone but an administrator (TC-03)', async () => {
    const { cookie, first, patch, general } = await twoTvs()
    const refused = async (look: unknown) => { const response = await patch(first.id, { look }); return [response.status, (await response.json<{ error: string }>()).error] }
    expect(await refused({ template: 'bento', palette: null })).toEqual([400, 'Template tidak dikenal.'])
    expect(await refused({ template: null, palette: 'ungu' })).toEqual([400, 'Warna tidak dikenal.'])
    expect((await patch(999, { look: { template: null, palette: null } })).status).toBe(404)
    expect((await patch(first.id, { look: { template: 'fokus' } }, await accountSession(cookie))).status).toBe(403)
    expect((await general({ 'mizwala.template': 'sidebar' })).status).toBe(422)
    expect(parseLook({})).toEqual({ template: null, palette: null })
  })
})

describe('the upgrade to templates (TC-04)', () => {
  /** Rewinds a fresh database to before `mizwala_0008_templates`, prepares it, upgrades it, and answers its settings. */
  const upgrade = (prepare: (sql: SqlStorage) => void) => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    sql.exec("ALTER TABLE mizwala_screens DROP COLUMN template; ALTER TABLE mizwala_screens DROP COLUMN palette; DELETE FROM _migrations WHERE name = 'mizwala_0008_templates'")
    prepare(sql)
    applyMigrations(storage)
    return Object.fromEntries(sql.exec<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'mizwala.%'").toArray().map(row => [row.key, JSON.parse(row.value)]))
  })
  const set = (sql: SqlStorage, key: string, value: string) => sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, '2026-12-12T00:00:00.000Z')", key, JSON.stringify(value))
  const screen = (sql: SqlStorage) => sql.exec("INSERT INTO mizwala_screens (name, token_hash) VALUES ('TV', 'x')")

  it('keeps the look of a mosque that has a screen', async () => {
    expect(await upgrade(screen)).toEqual({ 'mizwala.template': 'klasik', 'mizwala.palette': 'zaitun' })
    expect(await upgrade(sql => { screen(sql); set(sql, 'mizwala.layout', 'bottom'); set(sql, 'mizwala.palette', 'malam') })).toEqual({ 'mizwala.template': 'panggung', 'mizwala.palette': 'malam' })
    expect(await upgrade(sql => { screen(sql); set(sql, 'mizwala.layout', 'portrait') })).toEqual({ 'mizwala.template': 'klasik', 'mizwala.palette': 'zaitun' })
  })

  it('gives a mosque without a screen the new defaults', async () => {
    expect(await upgrade(sql => set(sql, 'mizwala.layout', 'bottom'))).toEqual({})
    expect(displayConfig({})).toMatchObject({ template: 'mozaik', palette: 'pelangi' })
  })

  it('runs after the settings table exists on a new database', () => {
    const names = migrations.map(migration => migration.name)
    expect(names.indexOf('mizwala_0008_templates')).toBeGreaterThan(names.indexOf('0004_settings'))
  })
})

describe('what the TV shows', () => {
  it('still shows a snapshot stored by an older build, with the general look (TC-05)', () => {
    const data = { settings: { 'mizwala.layout': 'bottom', 'mizwala.palette': 'malam' }, monthStarts: [], agenda: [], schedule: [] }
    const stored = parseStored(JSON.stringify({ etag: '"a"', data }))!
    expect(displayConfig(stored.data.settings, stored.data.look)).toMatchObject({ template: 'mozaik', palette: 'malam' })
  })

  it('prefers the short name', () => {
    expect(tvName({ 'site.title': 'Masjid Jami’ Baitul Muttaqin', 'mizwala.shortName': ' ' })).toBe('Masjid Jami’ Baitul Muttaqin')
    expect(tvName({ 'site.title': 'Masjid Jami’ Baitul Muttaqin', 'mizwala.shortName': 'Baitul Muttaqin' })).toBe('Baitul Muttaqin')
  })
})
