// Restore (SPEC section 12, TC-39; TC-37 itself runs on the local WordPress in the connector's tests/restore.ts): the
// typed address, the fresh backup first, the connector's steps with presigned GETs, and what an active restore locks.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { ActivityEntry } from '@/features/sites/contract'
import { addSite, connect, drain, fakeSite, raw, retry } from '@/features/sites/test-helpers'
import { BACKUP_MESSAGES, sameAddress, type Backup, type Restore, type SiteBackups } from './contract'
import { RESTORE_RETRY_DELAYS_MS } from './restore'
import { fakeBackupConnector, fakeRestoreConnector, fakeS3, saveStorage } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

async function ready() {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.4.0' }
  await retry(cookie, ticket.site.id)
  const s3 = fakeS3()
  const backups = fakeBackupConnector(site)
  const restores = fakeRestoreConnector(site)
  await saveStorage(cookie)
  return { cookie, site, s3, backups, restores, id: ticket.site.id }
}
const tab = async (cookie: string, id: number) => (await call(`/api/sites/${id}/backups`, { cookie })).json<SiteBackups>()
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
async function backup(cookie: string, id: number) {
  const response = await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })
  expect(response.status).toBe(202)
  const started = await response.json<Backup>()
  await drain()
  return started
}
const restore = (cookie: string, id: number, body: Record<string, unknown>) => call(`/api/sites/${id}/restores`, { method: 'POST', cookie, body })

describe('restore', () => {
  it('compares the typed address without scheme, case, or trailing slash', () => {
    expect(sameAddress('wp.example.com', 'https://wp.example.com')).toBe(true)
    expect(sameAddress(' HTTPS://WP.example.com/ ', 'https://wp.example.com')).toBe(true)
    expect(sameAddress('wp.example.co', 'https://wp.example.com')).toBe(false)
    expect(sameAddress('', 'https://wp.example.com')).toBe(false)
  })

  it('TC-39: needs the typed address and a finished backup of the site', async () => {
    const { cookie, id, restores } = await ready()
    const source = await backup(cookie, id)
    for (const body of [{ backup: source.id, scope: 'both', confirm: 'wp.example.org' }, { backup: source.id, scope: 'both', confirm: '' }]) {
      const response = await restore(cookie, id, body)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: BACKUP_MESSAGES.badConfirm })
    }
    for (const body of [{ backup: crypto.randomUUID(), scope: 'both', confirm: 'wp.example.com' }, { backup: source.id, scope: 'all', confirm: 'wp.example.com' }]) {
      expect(await (await restore(cookie, id, body)).json()).toEqual({ error: BACKUP_MESSAGES.badRestore })
    }
    // Nothing started: no backup made, the site never asked.
    expect((await tab(cookie, id)).backups).toHaveLength(1)
    expect(restores.calls).toEqual([])
  })

  it('TC-39: does not start when the fresh backup fails', async () => {
    const { cookie, id, s3, restores } = await ready()
    const source = await backup(cookie, id)
    s3.failWith = { status: 403, code: 'AccessDenied' }
    const response = await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'https://wp.example.com/' })
    expect(response.status).toBe(202)
    expect(await response.json<Restore>()).toMatchObject({ status: 'waiting', step: 'backup', backup_id: source.id, scope: 'both' })
    await drain()
    const after = await tab(cookie, id)
    expect(after.backups[0]).toMatchObject({ kind: 'restore', status: 'failed' })
    expect(after.restores[0]).toMatchObject({ status: 'failed', error: BACKUP_MESSAGES.beforeFailed })
    expect(restores.calls).toEqual([])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Pulihkan situs', result: 'gagal', detail: BACKUP_MESSAGES.beforeFailed })
  })

  it('restores after the fresh backup, with presigned GETs only inside the site and backup, then syncs', async () => {
    const { cookie, id, s3, backups, restores } = await ready()
    await saveStorage(cookie, { 'sitebackup.keep': 1 })
    const source = await backup(cookie, id)
    backups.files = { 'uploads/a.jpg': 'gambar a diubah', 'uploads/baru.jpg': 'baru' }
    const response = await restore(cookie, id, { backup: source.id, scope: 'db', confirm: 'wp.example.com' })
    expect(response.status).toBe(202)
    const started = await response.json<Restore>()

    // While it waits, the site takes no other backup, and the backup being restored cannot be deleted.
    expect((await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })).status).toBe(409)
    expect(await (await call(`/api/backups/${source.id}`, { method: 'DELETE', cookie })).json()).toEqual({ error: BACKUP_MESSAGES.inUse })
    await drain()

    const after = await tab(cookie, id)
    expect(after.restores[0]).toMatchObject({ id: started.id, status: 'done', step: 'done', before_id: after.backups[0]!.id })
    expect(after.backups[0]).toMatchObject({ kind: 'restore', status: 'done' })
    // Keep is 1, yet the backup being restored outlived the fresh backup's retention run.
    expect(after.backups.map(b => b.id)).toContain(source.id)
    expect(restores.restored).toEqual({ 'uploads/a.jpg': 'gambar a', 'plugins/x/x.php': '<?php // x' })
    expect(restores.calls[0]).toMatchObject({ restore: started.id, backup: source.id, scope: 'db', urls: [] })
    const urls = (restores.calls[1]!.urls as { key: string; url: string }[])
    expect(urls.map(u => u.key).sort()).toEqual(['@db/db-0001.sql.gz', ...Object.keys(Object.fromEntries((await Promise.all(['gambar a', '<?php // x'].map(async text =>
      [`blobs/${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')}`, 1])))))].sort())
    for (const { url } of urls) {
      expect(new URL(url).searchParams.has('X-Amz-Signature')).toBe(true)
      expect(new URL(url).pathname).toMatch(new RegExp(`^/jagawp-test/sites/${id}/`))
    }
    expect(s3.requests.filter(r => r.method === 'GET' && r.presigned && r.key.includes(`backups/${source.id}/`)).length).toBeGreaterThanOrEqual(2)
    // Never stored: the URLs live only in the call.
    const stored = JSON.stringify(await raw('SELECT payload, result FROM sit_jobs')) + JSON.stringify(await raw('SELECT * FROM bak_restores'))
    expect(stored).not.toContain('X-Amz-Signature')
    expect(await raw("SELECT status FROM sit_jobs WHERE kind = 'sync' ORDER BY id DESC LIMIT 1")).toEqual([{ status: 'done' }])
    expect((await activity(cookie, id)).find(e => e.action === 'Pulihkan situs')).toMatchObject({ result: 'berhasil' })
  })

  it('fails with what to do when the site refuses an unsigned backup', async () => {
    const { cookie, id, restores } = await ready()
    const source = await backup(cookie, id)
    restores.refuse = 'restore_not_allowed'
    await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })
    await drain()
    const [last] = (await tab(cookie, id)).restores
    expect(last).toMatchObject({ status: 'failed', step: 'check' })
    expect(last!.error).toContain('Izinkan pemulihan')
    // Over: a new backup may start, and the restored backup may be deleted.
    expect((await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })).status).toBe(202)
  })

  it('sends a step again while the site shows its maintenance page, longer than WordPress keeps it up', async () => {
    expect(RESTORE_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0)).toBeGreaterThan(10 * 60_000)
    const { cookie, id, restores } = await ready()
    const source = await backup(cookie, id)
    restores.maintenance = RESTORE_RETRY_DELAYS_MS.length
    await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })
    await drain()
    expect((await tab(cookie, id)).restores[0]).toMatchObject({ status: 'done', error: null })
    // The first step, the refused ones, and the one that went through: always the same restore.
    expect(restores.calls).toHaveLength(RESTORE_RETRY_DELAYS_MS.length + 2)
    expect(new Set(restores.calls.map(args => args.restore)).size).toBe(1)
  })

  it('gives up on a site that never answers, and says what it may show', async () => {
    const { cookie, id, restores } = await ready()
    const source = await backup(cookie, id)
    restores.maintenance = Infinity
    await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })
    await drain()
    const [last] = (await tab(cookie, id)).restores
    expect(last).toMatchObject({ status: 'failed', step: 'fetch' })
    expect(last!.error).toContain('HTTP 503')
    expect(last!.error).toContain(BACKUP_MESSAGES.restoreStopped)
    expect(restores.calls).toHaveLength(RESTORE_RETRY_DELAYS_MS.length + 2)
  })

  it('fails when the connector asks for a key outside its backup', async () => {
    const { cookie, id, restores } = await ready()
    const source = await backup(cookie, id)
    restores.extraNeed = '../../sites/2/blobs/x'
    await restore(cookie, id, { backup: source.id, scope: 'files', confirm: 'wp.example.com' })
    await drain()
    expect((await tab(cookie, id)).restores[0]).toMatchObject({ status: 'failed', error: BACKUP_MESSAGES.restoreAnswer })
    expect(restores.calls).toHaveLength(1)
  })

  it('refuses a second restore while one is active, and another site\'s backup', async () => {
    const { cookie, id } = await ready()
    const source = await backup(cookie, id)
    expect((await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })).status).toBe(202)
    const second = await restore(cookie, id, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })
    expect(second.status).toBe(409)
    expect(await second.json()).toEqual({ error: BACKUP_MESSAGES.restoring })
    await drain()
    expect((await restore(cookie, 999, { backup: source.id, scope: 'both', confirm: 'wp.example.com' })).status).toBe(404)
  })
})
