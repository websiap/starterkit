// "Backup dulu": the updates of a site run only after its backup is done (SPEC section 12).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { applyUpdate, addSite, connect, drain, fakeSite, raw, retry } from '@/features/sites/test-helpers'
import type { ActivityEntry, Batch, BatchResult } from '@/features/sites/contract'
import { BACKUP_MESSAGES, type Backup, type SiteBackups } from './contract'
import { fakeBackupConnector, fakeS3, saveStorage } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const YOAST = { kind: 'plugin', file: 'wordpress-seo/wp-seo.php' }
type Refused = { site: number; name: string; error: string }

async function ready(name = 'Zaduna', host = 'wp.example.com', connector = '0.4.0') {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  site.state = { ...site.state, connector }
  await retry(cookie, ticket.site.id)
  return { cookie, site, id: ticket.site.id }
}
async function storage(cookie: string) {
  const s3 = fakeS3()
  await saveStorage(cookie)
  return s3
}
const withBackup = (cookie: string, items: unknown) => call('/api/backup/updates', { method: 'POST', cookie, body: { items } })
const tab = async (cookie: string, id: number) => (await call(`/api/sites/${id}/backups`, { cookie })).json<SiteBackups>()
const batchOf = async (cookie: string, batch: string) => (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()

describe('Backup dulu', () => {
  it('holds the updates until the backup is done, then runs them', async () => {
    const { cookie, site, id } = await ready()
    await storage(cookie)
    const backups = fakeBackupConnector(site)
    const events: string[] = []
    const step = site.handle.backup_step!
    site.handle.backup_step = args => { events.push('backup'); return step(args) }
    site.update = args => { events.push('update'); return applyUpdate(site, args) }

    const response = await withBackup(cookie, [{ site: id, ...YOAST }])
    expect(response.status).toBe(202)
    const result = await response.json<BatchResult & { refused: Refused[] }>()
    expect(result).toMatchObject({ queued: 1, skipped: 0, refused: [] })

    // Queued, but held: the batch says so, and nothing is due for the alarm.
    const waiting = await batchOf(cookie, result.batch)
    expect(waiting.items[0]).toMatchObject({ status: 'queued', held: true })
    expect(await raw("SELECT kind, status FROM sit_jobs WHERE kind IN ('backup', 'update') ORDER BY id")).toEqual([{ kind: 'backup', status: 'queued' }, { kind: 'update', status: 'queued' }])

    await drain()
    expect(backups.calls.length).toBeGreaterThan(0)
    expect(events.at(-1)).toBe('update')
    expect(events.filter(event => event === 'update')).toHaveLength(1)
    expect(events.indexOf('update')).toBeGreaterThan(events.lastIndexOf('backup'))
    const after = await batchOf(cookie, result.batch)
    expect(after.items[0]).toMatchObject({ status: 'done', held: false })
    expect((await tab(cookie, id)).backups[0]).toMatchObject({ kind: 'update', status: 'done' })
  })

  it('ends the held updates, with the reason, when the backup fails', async () => {
    const { cookie, site, id } = await ready()
    const s3 = await storage(cookie)
    fakeBackupConnector(site)
    s3.failWith = { status: 403, code: 'AccessDenied' }
    const { batch } = await (await withBackup(cookie, [{ site: id, ...YOAST }])).json<BatchResult>()
    await drain()
    expect(site.updates).toEqual([])
    const progress = await batchOf(cookie, batch)
    expect(progress.items[0]).toMatchObject({ status: 'failed', held: false, error: BACKUP_MESSAGES.updatesHeld })
    expect((await tab(cookie, id)).backups[0]).toMatchObject({ kind: 'update', status: 'failed' })
    const activity = await (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
    expect(activity.find(entry => entry.action === 'Mulai pembaruan' && entry.result === 'gagal')).toMatchObject({ detail: BACKUP_MESSAGES.updatesHeld })
  })

  it('leaves out a site whose backup cannot start, and updates the others', async () => {
    const { cookie, site, id } = await ready()
    await storage(cookie)
    fakeBackupConnector(site)
    const old = fakeSite('old.example.com')
    const ticket = await addSite(cookie, 'Lama')
    await connect(old, ticket, 'old.example.com')
    const { batch, queued, skipped, refused } = await (await withBackup(cookie, [{ site: id, ...YOAST }, { site: ticket.site.id, ...YOAST }])).json<BatchResult & { refused: Refused[] }>()
    expect(queued).toBe(1)
    expect(skipped).toBe(1)
    expect(refused).toEqual([{ site: ticket.site.id, name: 'Lama', error: BACKUP_MESSAGES.unsupported }])
    await drain()
    expect(old.updates).toEqual([])
    expect(site.updates).toHaveLength(1)
    expect((await batchOf(cookie, batch)).items.map(item => item.site)).toEqual([id])
  })

  it('answers 409 with the reason when no site can be backed up', async () => {
    const { cookie, id } = await ready('Zaduna', 'wp.example.com', '0.3.0')
    await storage(cookie)
    const response = await withBackup(cookie, [{ site: id, ...YOAST }])
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: BACKUP_MESSAGES.unsupported })
    expect(await raw("SELECT id FROM sit_jobs WHERE kind = 'update'")).toEqual([])
  })

  it('waits for the backup already running instead of starting another', async () => {
    const { cookie, site, id } = await ready()
    await storage(cookie)
    fakeBackupConnector(site)
    const started = await (await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })).json<Backup>()
    const response = await withBackup(cookie, [{ site: id, ...YOAST }])
    expect(response.status).toBe(202)
    await drain()
    const { backups } = await tab(cookie, id)
    expect(backups.map(backup => backup.id)).toEqual([started.id])
    expect(site.updates).toHaveLength(1)
  })

  it('does not hold updates started without it', async () => {
    const { cookie, site, id } = await ready()
    const { batch } = await (await call('/api/batches', { method: 'POST', cookie, body: { items: [{ site: id, ...YOAST }] } })).json<BatchResult>()
    expect((await batchOf(cookie, batch)).items[0]).toMatchObject({ held: false })
    await drain()
    expect(site.updates).toHaveLength(1)
  })

  it('ends held updates of a site that is paused before its backup is done', async () => {
    const { cookie, site, id } = await ready()
    await storage(cookie)
    fakeBackupConnector(site)
    const { batch } = await (await withBackup(cookie, [{ site: id, ...YOAST }])).json<BatchResult>()
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    await drain()
    expect(site.updates).toEqual([])
    expect((await batchOf(cookie, batch)).items[0]).toMatchObject({ status: 'failed', held: false })
  })
})
