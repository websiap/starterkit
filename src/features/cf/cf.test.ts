import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PASSWORD } from '@/features/auth/server'
import { backupNotes } from '@/features/backup/admin/notes'
import BackupNote from './admin/BackupNote'
import client from './client'
import type { ActivityPage, ExportTokensResult, ImportReport, Overview, Token, TokenResult } from './contract'
import { EXPORT_NEEDS_PASSWORD, PERMS } from './contract'
import { fakeCloudflare, tokenValue } from './fake-cloudflare'
import { decryptPortableTokens, encryptPortableTokens, isEncryptedToken } from './portable'
import { SYNC_BUDGET } from './sync'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage, storage: DurableObjectStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql, state.storage))
const ALL = [...PERMS]

let fake: ReturnType<typeof fakeCloudflare>
beforeEach(() => { fake = fakeCloudflare() })
afterEach(() => fake.restore())

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const pribadi = fake.account('Pribadi'), lab = fake.account('Lab'), toko = fake.account('Toko Sinar')
  fake.zone(pribadi, 'contoh.my.id'); fake.zone(pribadi, 'catatan.id'); fake.zone(lab, 'lab.dev'); fake.zone(toko, 'toko.id')
  return { cookie, pribadi, lab, toko }
}

const add = (cookie: string, label: string, token: string) => call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label, token } })
const tokens = async (cookie: string) => (await call('/api/admin/cf/tokens', { cookie })).json<Token[]>()

describe('tokens', () => {
  it('discovers accounts, zones, and permissions, and keeps the token encrypted and out of every response', async () => {
    const { cookie, pribadi, lab } = await setup()
    const value = tokenValue('pribadi')
    fake.token({ value, accounts: [pribadi, lab], perms: ['zone', 'dns', 'tunnel', 'account'] })
    const response = await add(cookie, 'Pribadi', value)
    expect(response.status).toBe(201)
    const text = await response.text()
    expect(text).not.toContain(value)
    const { token } = JSON.parse(text) as TokenResult
    expect(token).toMatchObject({ label: 'Pribadi', last4: value.slice(-4), status: 'ok', legacy: false })
    expect(token.accounts.map((a) => [a.name, a.zones, a.queued])).toEqual([['Lab', 1, true], ['Pribadi', 2, true]])
    expect(token.accounts[0]!.perms).toEqual(['zone', 'dns', 'tunnel', 'account'])

    expect(await (await call('/api/admin/cf/tokens', { cookie })).text()).not.toContain(value)
    const stored = await inDb((sql) => sql.exec<{ ciphertext: string }>('SELECT ciphertext FROM cf_tokens').one().ciphertext)
    expect(stored).not.toContain(value)
    expect(await inDb((sql) => JSON.stringify(sql.exec('SELECT * FROM cf_tokens').toArray()))).not.toContain(value)
    const log = await (await call('/api/admin/cf/activity', { cookie })).json<ActivityPage>()
    expect(log.items[0]).toMatchObject({ kind: 'token', action: 'Tambah token', target: 'Pribadi' })
  })

  it('names missing permissions per account and lists accounts known only through zones', async () => {
    const { cookie, toko } = await setup()
    fake.token({ value: tokenValue('toko'), accounts: [toko], perms: ['zone', 'dns'], listAccounts: false })
    const { token } = await (await add(cookie, 'Toko', tokenValue('toko'))).json<TokenResult>()
    expect(token.accounts).toEqual([expect.objectContaining({ name: 'Toko Sinar', perms: ['zone', 'dns'] })])
  })

  it('refuses a token Cloudflare rejects, one that reaches nothing, and bad input', async () => {
    const { cookie } = await setup()
    fake.token({ value: tokenValue('dead'), accounts: [], perms: ALL, valid: false })
    let response = await add(cookie, 'Mati', tokenValue('dead'))
    expect(response.status).toBe(422)
    expect((await response.json<{ error: string }>()).error).toContain('menolak')
    fake.token({ value: tokenValue('empty'), accounts: [], perms: ALL })
    expect((await add(cookie, 'Kosong', tokenValue('empty'))).status).toBe(422)
    expect((await add(cookie, '', tokenValue('empty'))).status).toBe(400)
    expect((await add(cookie, 'Kunci', 'global-key with spaces')).status).toBe(400)
    expect(await tokens(cookie)).toEqual([])
  })

  it('gives each account to one token: a duplicate is refused, an overlap is skipped and reported', async () => {
    const { cookie, pribadi, lab, toko } = await setup()
    fake.token({ value: tokenValue('a'), accounts: [pribadi], perms: ALL })
    fake.token({ value: tokenValue('b'), accounts: [pribadi], perms: ALL })
    fake.token({ value: tokenValue('c'), accounts: [pribadi, lab, toko], perms: ALL })
    expect((await add(cookie, 'A', tokenValue('a'))).status).toBe(201)
    const duplicate = await add(cookie, 'B', tokenValue('b'))
    expect(duplicate.status).toBe(409)
    expect((await duplicate.json<{ error: string }>()).error).toContain('A')
    const overlap = await (await add(cookie, 'C', tokenValue('c'))).json<TokenResult>()
    expect(overlap.token.accounts.map((a) => a.name)).toEqual(['Lab', 'Toko Sinar'])
    expect(overlap.skipped).toEqual([expect.objectContaining({ name: 'Pribadi', taken_by: 'A' })])
  })

  it('replaces a token only with one that reaches the same accounts, and clears the legacy mark', async () => {
    const { cookie, pribadi, lab } = await setup()
    fake.token({ value: tokenValue('old'), accounts: [pribadi, lab], perms: ['zone', 'dns'] })
    fake.token({ value: tokenValue('narrow'), accounts: [pribadi], perms: ALL })
    fake.token({ value: tokenValue('new'), accounts: [pribadi, lab], perms: ALL })
    const { token } = await (await add(cookie, 'Pribadi', tokenValue('old'))).json<TokenResult>()
    await inDb((sql) => sql.exec('UPDATE cf_tokens SET legacy = 1'))
    const narrow = await call(`/api/admin/cf/tokens/${token.id}`, { method: 'PUT', cookie, body: { token: tokenValue('narrow') } })
    expect(narrow.status).toBe(422)
    expect((await narrow.json<{ error: string }>()).error).toContain('Lab')
    const replaced = await call(`/api/admin/cf/tokens/${token.id}`, { method: 'PUT', cookie, body: { token: tokenValue('new') } })
    expect(replaced.status).toBe(200)
    const after = (await replaced.json<TokenResult>()).token
    expect(after).toMatchObject({ id: token.id, label: 'Pribadi', legacy: false, last4: tokenValue('new').slice(-4) })
    expect(after.accounts[0]!.perms).toEqual(ALL)
    expect((await call('/api/admin/cf/tokens/999', { method: 'PUT', cookie, body: { token: tokenValue('new') } })).status).toBe(404)
  })

  it('deletes a token with its accounts and zones, and keeps the log', async () => {
    const { cookie, pribadi } = await setup()
    fake.token({ value: tokenValue('a'), accounts: [pribadi], perms: ALL })
    const { token } = await (await add(cookie, 'A', tokenValue('a'))).json<TokenResult>()
    expect((await call(`/api/admin/cf/tokens/${token.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await inDb((sql) => sql.exec<{ n: number }>('SELECT (SELECT count(*) FROM cf_accounts) + (SELECT count(*) FROM cf_zones) AS n').one().n)).toBe(0)
    const log = await (await call('/api/admin/cf/activity', { cookie })).json<ActivityPage>()
    expect(log.items.map((l) => l.action)).toEqual(['Hapus token', 'Tambah token'])
    expect((await call(`/api/admin/cf/tokens/${token.id}`, { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('is admin only', async () => {
    const { cookie } = await setup()
    await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'sari', password: PASSWORD, role: 'member' } })
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'sari', password: PASSWORD } }))
    for (const path of ['/api/admin/cf/tokens', '/api/admin/cf/overview', '/api/admin/cf/activity']) expect((await call(path, { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/cf/tokens/export', { method: 'POST', cookie: member, body: { password: PASSWORD, passphrase: 'passphrase-kuat' } })).status).toBe(403)
    expect((await call('/api/admin/cf/tokens')).status).toBe(401)
    expect((await call('/api/admin/cf/tokens/export', { method: 'POST', body: { password: PASSWORD, passphrase: 'passphrase-kuat' } })).status).toBe(401)
  })

  it('exports tokens re-encrypted under a passphrase without leaking plaintext or DB ciphertext, and round-trips in portable crypto', async () => {
    const { cookie, pribadi, toko } = await setup()
    const v1 = tokenValue('pribadi'), v2 = tokenValue('toko')
    fake.token({ value: v1, accounts: [pribadi], perms: ALL })
    fake.token({ value: v2, accounts: [toko], perms: ALL })
    expect((await add(cookie, 'Pribadi', v1)).status).toBe(201)
    expect((await add(cookie, 'Toko', v2)).status).toBe(201)

    expect((await call('/api/admin/cf/tokens/export', { method: 'POST', cookie, body: { password: PASSWORD, passphrase: 'short' } })).status).toBe(400)

    const passphrase = 'kopi-pagi-di-teras-ekspor'
    const res = await call('/api/admin/cf/tokens/export', { method: 'POST', cookie, body: { password: PASSWORD, passphrase } })
    expect(res.status).toBe(200)
    const rawText = await res.text()
    expect(rawText).not.toContain(v1)
    expect(rawText).not.toContain(v2)
    expect(rawText).not.toContain(passphrase)
    const dbCiphertexts = await inDb((sql) => sql.exec<{ ciphertext: string }>('SELECT ciphertext FROM cf_tokens').toArray().map((r) => r.ciphertext))
    for (const ct of dbCiphertexts) expect(rawText).not.toContain(ct)

    const { rows } = JSON.parse(rawText) as ExportTokensResult
    expect(rows.map((r) => [r.label, r.last4, r.accounts])).toEqual([
      ['Pribadi', v1.slice(-4), ['Pribadi']],
      ['Toko', v2.slice(-4), ['Toko Sinar']],
    ])
    expect(rows.every((r) => isEncryptedToken(r.token))).toBe(true)

    const decrypted = await decryptPortableTokens(passphrase, rows.map((r) => r.token))
    expect(decrypted).toEqual([v1, v2])
    await expect(decryptPortableTokens('passphrase-salah', [rows[0]!.token])).rejects.toThrow(/Passphrase salah/)

    const log = await (await call('/api/admin/cf/activity?kind=token', { cookie })).json<ActivityPage>()
    expect(log.items[0]).toMatchObject({ kind: 'token', action: 'Ekspor token', target: '2 token' })
    expect(JSON.stringify(log.items[0])).not.toContain(passphrase)

    // Direct helper round-trip with distinct IVs per token
    const enc = await encryptPortableTokens(passphrase, [v1, v1])
    expect(enc[0]).not.toBe(enc[1])
    expect(await decryptPortableTokens(passphrase, enc)).toEqual([v1, v1])
  })
})

describe('token export asks for the password again', () => {
  const exportWith = (cookie: string, password?: unknown) => call('/api/admin/cf/tokens/export', { method: 'POST', cookie, body: { ...(password === undefined ? {} : { password }), passphrase: 'passphrase-kuat' } })
  async function withToken() {
    const s = await setup()
    fake.token({ value: tokenValue('a'), accounts: [s.pribadi], perms: ALL })
    expect((await add(s.cookie, 'A', tokenValue('a'))).status).toBe(201)
    return s
  }
  const exports = () => inDb((sql) => sql.exec<{ n: number }>("SELECT count(*) AS n FROM cf_activity WHERE action = 'Ekspor token'").one().n)

  it('refuses a missing or wrong password without any token or log entry', async () => {
    const { cookie } = await withToken()
    for (const password of [undefined, '', 12, 'Wrong-password-123!', 'x'.repeat(200)]) {
      await inDb((sql) => sql.exec('DELETE FROM auth_attempts'))
      const response = await exportWith(cookie, password)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'Kata sandi salah.' })
    }
    expect(await exports()).toBe(0)
  })

  it('stops after too many wrong passwords, and a right one clears the count', async () => {
    const { cookie } = await withToken()
    for (let i = 0; i < 4; i++) expect((await exportWith(cookie, 'Wrong-password-123!')).status).toBe(400)
    expect((await exportWith(cookie, PASSWORD)).status).toBe(200)
    for (let i = 0; i < 5; i++) expect((await exportWith(cookie, 'Wrong-password-123!')).status).toBe(400)
    expect((await exportWith(cookie, PASSWORD)).status).toBe(429)
    expect(await exports()).toBe(1)
  })

  it('tells an admin who signs in only with Google to make a password first', async () => {
    const { cookie } = await withToken()
    await inDb((sql) => sql.exec('UPDATE users SET password_hash = ?', NO_PASSWORD))
    const response = await exportWith(cookie, PASSWORD)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: EXPORT_NEEDS_PASSWORD })
    expect(await exports()).toBe(0)
  })
})

it('says on the Backup page that the tokens need CF_TOKEN_KEY', () => {
  expect(backupNotes([client], false)).toEqual([BackupNote])
  expect(renderToStaticMarkup(createElement(BackupNote))).toContain('CF_TOKEN_KEY')
})

describe('sync', () => {
  async function withToken(perms = ALL, before?: (s: Awaited<ReturnType<typeof setup>>) => void) {
    const s = await setup()
    before?.(s)
    fake.token({ value: tokenValue('p'), accounts: [s.pribadi, s.lab], perms })
    await add(s.cookie, 'Pribadi', tokenValue('p'))
    return s
  }
  const accounts = () => inDb((sql) => sql.exec<{ name: string; queued: number; sync_status: string; sync_error: string | null }>(
    'SELECT name, queued, sync_status, sync_error FROM cf_accounts ORDER BY name').toArray())

  it('spends at most the call budget per alarm run and goes on where it stopped, following every page of zones', async () => {
    // Without DNS, so no product adds a step per zone: this test is about the scan alone.
    const { pribadi } = await withToken(['zone', 'account', 'tunnel'], (s) => { for (let i = 0; i < 2000; i++) fake.zone(s.pribadi, `d${i}.contoh.id`) }) // its scan alone costs more than the budget
    fake.calls.length = 0
    expect(await runDurableObjectAlarm(stub())).toBe(true)
    expect((await accounts()).map((a) => [a.name, a.queued, a.sync_status])).toEqual([['Lab', 0, 'partial'], ['Pribadi', 1, 'never']])
    expect(fake.calls.length).toBeLessThanOrEqual(SYNC_BUDGET)
    fake.calls.length = 0
    await runDurableObjectAlarm(stub()) // Pribadi alone: a step larger than the budget runs at the start of a run
    expect(fake.calls.filter((c) => c.startsWith('GET /zones?account.id')).length).toBe(41)
    for (let i = 0; i < 10 && (await accounts()).some((a) => a.queued); i++) {
      fake.calls.length = 0
      await runDurableObjectAlarm(stub())
      expect(fake.calls.length).toBeLessThanOrEqual(SYNC_BUDGET)
    }
    expect((await accounts()).map((a) => [a.queued, a.sync_status])).toEqual([[0, 'partial'], [0, 'partial']])
    expect(await inDb((sql) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM cf_zones WHERE account_id = ?`, pribadi).one().n)).toBe(2002)
    const next = await inDb((_, storage) => storage.getAlarm())
    expect(next! - Date.now()).toBeGreaterThan(5 * 3_600_000)
  })

  it('a periodic run queues every account; turning it off stops it', async () => {
    const { cookie } = await withToken()
    await runDurableObjectAlarm(stub())
    expect((await accounts()).every((a) => !a.queued)).toBe(true)
    await inDb((_, storage) => storage.setAlarm(Date.now()))
    fake.calls.length = 0
    await runDurableObjectAlarm(stub())
    expect(fake.calls.filter((c) => c.startsWith('GET /zones?account.id')).length).toBe(2)
    await call('/api/admin/settings/cf', { method: 'PUT', cookie, body: { changes: { 'cf.syncHours': '0' } } })
    await inDb((_, storage) => storage.setAlarm(Date.now()))
    fake.calls.length = 0
    await runDurableObjectAlarm(stub())
    expect(fake.calls).toEqual([])
    expect(await inDb((_, storage) => storage.getAlarm())).toBe(null)
  })

  it('updates zones that changed and marks a partial sync when a product lacks permission', async () => {
    await withToken(['zone', 'dns', 'account'])
    fake.zone(fake.account('Pribadi'), 'baru.id')
    fake.removeZone('catatan.id')
    await runDurableObjectAlarm(stub())
    const names = await inDb((sql) => sql.exec<{ name: string }>('SELECT name FROM cf_zones ORDER BY name').toArray().map((z) => z.name))
    expect(names).toEqual(['baru.id', 'contoh.my.id', 'lab.dev'])
    expect((await accounts()).map((a) => a.sync_status)).toEqual(['partial', 'partial']) // cftunnel: no Tunnel permission
    expect((await accounts())[0]!.sync_error).toContain('Tunnel: token kurang izin')
  })

  it('marks a token Cloudflare now refuses, and retries a rate-limited account later', async () => {
    const { cookie } = await withToken()
    fake.rateLimit(100)
    await runDurableObjectAlarm(stub())
    expect((await accounts()).map((a) => [a.queued, a.sync_status])).toEqual([[1, 'never'], [1, 'never']]) // still queued
    const retry = await inDb((_, storage) => storage.getAlarm())
    expect(retry! - Date.now()).toBeGreaterThan(20_000)
    fake.rateLimit(0)
    fake.token({ value: tokenValue('p'), accounts: [], perms: ALL, valid: false })
    await runDurableObjectAlarm(stub())
    const list = await tokens(cookie)
    expect(list[0]!.status).toBe('invalid')
    expect(list[0]!.accounts.every((a) => a.sync_status === 'error' && !a.queued)).toBe(true)
    const overview = await (await call('/api/admin/cf/overview', { cookie })).json<Overview>()
    expect(overview.problems.map((p) => p.status)).toEqual(['invalid', 'invalid'])
    expect((await call('/api/admin/cf/sync', { method: 'POST', cookie, body: {} })).status).toBe(200)
    expect((await accounts()).every((a) => !a.queued)).toBe(true) // a refused token is not queued
  })

  it('queues one account or all from the API', async () => {
    const { cookie, lab } = await withToken()
    await runDurableObjectAlarm(stub())
    expect(await (await call('/api/admin/cf/sync', { method: 'POST', cookie, body: { account: lab } })).json()).toEqual({ queued: 1 })
    expect(await (await call('/api/admin/cf/sync', { method: 'POST', cookie, body: {} })).json()).toEqual({ queued: 2 })
    expect((await call('/api/admin/cf/sync', { method: 'POST', cookie, body: { account: 'nope' } })).status).toBe(400)
  })

  it('shows zones, accountList, and counts in the overview', async () => {
    const { cookie, lab, pribadi } = await withToken()
    const overview = await (await call('/api/admin/cf/overview', { cookie })).json<Overview>()
    expect(overview).toMatchObject({ accounts: 2, tokens: 1, queued: 2, problems: [] })
    expect(overview.accountList).toEqual([
      { account_id: lab, name: 'Lab', label: 'Pribadi' },
      { account_id: pribadi, name: 'Pribadi', label: 'Pribadi' },
    ])
    expect(overview.zones.map((z) => [z.name, z.account_name])).toEqual([['catatan.id', 'Pribadi'], ['contoh.my.id', 'Pribadi'], ['lab.dev', 'Lab']])
    expect(overview.next_sync).not.toBe(null)
  })
})

describe('activity', () => {
  it('pages newest first, filters, and forgets entries older than 90 days', async () => {
    const { cookie } = await setup()
    await inDb((sql) => {
      for (let i = 0; i < 60; i++) sql.exec(`INSERT INTO cf_activity (kind, action, target) VALUES ('dns', 'Ubah record', ?)`, `r${i}`)
      sql.exec(`INSERT INTO cf_activity (at, kind, action, target) VALUES ('2020-01-01T00:00:00.000Z', 'tunnel', 'Simpan ingress', 'lama')`)
    })
    const first = await (await call('/api/admin/cf/activity?kind=dns', { cookie })).json<ActivityPage>()
    expect(first.items).toHaveLength(50)
    expect(first.items[0]!.target).toBe('r59')
    const second = await (await call(`/api/admin/cf/activity?kind=dns&before=${first.next}`, { cookie })).json<ActivityPage>()
    expect(second.items.map((l) => l.target)).toEqual(Array.from({ length: 10 }, (_, i) => `r${9 - i}`))
    expect(second.next).toBe(null)
    const searched = await (await call('/api/admin/cf/activity?q=r59', { cookie })).json<ActivityPage>()
    expect(searched.items.map((l) => l.target)).toEqual(['r59'])
    expect((await call('/api/admin/cf/activity?kind=nope', { cookie })).status).toBe(400)
    await runDurableObjectAlarm(stub()).catch(() => false)
    await inDb((_, storage) => storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(stub())
    const tunnel = await (await call('/api/admin/cf/activity?kind=tunnel', { cookie })).json<ActivityPage>()
    expect(tunnel.items).toEqual([])
  })
})

describe('import from the old apps', () => {
  it('groups rows by token, marks them legacy, reports refusals, and adds nothing on a second run', async () => {
    const { cookie, pribadi, lab, toko } = await setup()
    fake.token({ value: tokenValue('shared'), accounts: [pribadi, lab], perms: ['zone', 'dns', 'tunnel', 'account'] })
    fake.token({ value: tokenValue('toko'), accounts: [toko], perms: ['zone', 'dns', 'tunnel', 'account'] })
    fake.token({ value: tokenValue('dead'), accounts: [], perms: ALL, valid: false })
    const rows = [
      { name: 'Pribadi', account_id: pribadi, api_token: tokenValue('shared') },
      { name: 'Lab', account_id: lab, api_token: tokenValue('shared') },
      { name: 'Toko Sinar', account_id: toko, api_token: tokenValue('toko') },
      { name: 'Lama', account_id: 'x', api_token: tokenValue('dead') },
    ]
    const report = await (await call('/api/admin/cf/import', { method: 'POST', cookie, body: { rows } })).json<ImportReport>()
    expect(report.map((r) => [r.label, r.outcome, r.accounts])).toEqual([['Pribadi', 'added', 2], ['Toko Sinar', 'added', 1], ['Lama', 'invalid', 0]])
    expect((await tokens(cookie)).every((t) => t.legacy)).toBe(true)
    const again = await (await call('/api/admin/cf/import', { method: 'POST', cookie, body: { rows } })).json<ImportReport>()
    expect(again.map((r) => r.outcome)).toEqual(['present', 'present', 'invalid'])
    expect(await tokens(cookie)).toHaveLength(2)
    expect((await call('/api/admin/cf/import', { method: 'POST', cookie, body: { rows: [] } })).status).toBe(400)
  })
})

describe('pages', () => {
  it('sends / to the admin area, keeps robots out, and lands the admin on the overview after login', async () => {
    const home = await call('/')
    expect(home.status).toBe(302)
    expect(home.headers.get('location')).toBe('/admin')
    const robots = await call('/robots.txt')
    expect(await robots.text()).toContain('Disallow: /')
    const { cookie } = await bootstrapAdmin()
    const login = await call('/login', { cookie })
    expect(login.headers.get('location')).toBe('/admin')
    for (const path of ['/admin', '/admin/akun', '/admin/aktivitas', '/app']) expect((await call(path, { cookie })).status).toBe(200)
  })
})
