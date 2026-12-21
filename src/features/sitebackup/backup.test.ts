// Backups (SPEC section 12), the dashboard's side, against the fake site of sites/test-helpers.ts with a simplified
// connector (`fakeBackupConnector`) and the fake bucket (`fakeS3`): a backup runs as jobs, ends `done` only when the
// bucket holds everything its manifest needs, and `failed` otherwise (TC-36). The connector's side, on a real
// WordPress and a real S3 server, is wordpress/jagawp-connector/tests/backup.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { ActivityEntry } from '@/features/sites/contract'
import { addSite, connect, drain, fakeSite, member, raw, retry } from '@/features/sites/test-helpers'
import { BACKUP_MESSAGES, type Backup, type BackupOverview, type SiteBackups } from './contract'
import { fakeBackupConnector, fakeS3, saveStorage } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

/** A connected site whose connector can back up (0.4.0), and the bucket set up. */
async function ready({ storage = true } = {}) {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.4.0' }
  await retry(cookie, ticket.site.id)
  const s3 = fakeS3()
  const connector = fakeBackupConnector(site)
  if (storage) await saveStorage(cookie)
  return { cookie, site, s3, connector, id: ticket.site.id }
}
const start = (cookie: string, id: number) => call(`/api/sites/${id}/backups`, { method: 'POST', cookie })
const backups = async (cookie: string, id: number) => (await call(`/api/sites/${id}/backups`, { cookie })).json<SiteBackups>()
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()

describe('a backup', () => {
  it('runs as jobs and ends done when the bucket holds everything', async () => {
    const { cookie, s3, connector, id } = await ready()
    const started = await start(cookie, id)
    expect(started.status).toBe(202)
    const backup = await started.json<Backup>()
    expect(backup).toMatchObject({ site_id: id, kind: 'manual', status: 'running' })
    await drain()

    const [done] = (await backups(cookie, id)).backups
    expect(done).toMatchObject({ id: backup.id, status: 'done', step: 'done', files: 2, error: null })
    const site = `sites/${id}/`
    const blobs = await Promise.all(Object.values(connector.files).map(async text => `${site}blobs/${await sha(text)}`))
    expect([...s3.objects.keys()].sort()).toEqual([
      `${site}backups/${backup.id}/db-0001.sql.gz`, `${site}backups/${backup.id}/index.json.gz`, `${site}backups/${backup.id}/manifest.json.gz`, ...blobs,
    ].sort())
    const used = [...s3.objects.values()].reduce((n, data) => n + data.length, 0)
    expect((await backups(cookie, id)).usedBytes).toBe(used)
    expect((await (await call('/api/backup', { cookie })).json<BackupOverview>()).storage.usedBytes).toBe(used)
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Backup situs', result: 'berhasil' })
    // A first backup gets no index; the URLs went only to the site, and nothing that signs is stored.
    expect(connector.calls[0]).toMatchObject({ index: null, urls: [] })
    expect(connector.calls[1]!.urls.every(u => u.url.includes('X-Amz-Signature='))).toBe(true)
    const stored = JSON.stringify(await raw('SELECT payload, result FROM sit_jobs')) + JSON.stringify(await raw('SELECT * FROM sit_activity'))
    expect(stored).not.toContain('X-Amz-Signature')
    expect(stored).not.toContain('test-secret-key')
  })

  it('gives the next backup the latest index, so unchanged content is not sent again', async () => {
    const { cookie, s3, connector, id } = await ready()
    const first = await (await start(cookie, id)).json<Backup>()
    await drain()
    const blobs = () => [...s3.objects.keys()].filter(key => key.includes('/blobs/')).length
    expect(blobs()).toBe(2)
    connector.files['uploads/b.jpg'] = 'gambar b'
    connector.calls.length = 0
    expect((await start(cookie, id)).status).toBe(202)
    await drain()
    expect(connector.calls[0]!.index).toContain(`sites/${id}/backups/${first.id}/index.json.gz`)
    expect(blobs()).toBe(3)
    expect((await backups(cookie, id)).backups.map(b => b.status)).toEqual(['done', 'done'])
  })

  it('TC-36: a backup missing an object is failed', async () => {
    const { cookie, connector, id } = await ready()
    connector.skip = 'blobs/' + await sha('gambar a')
    await start(cookie, id)
    await drain()
    const [backup] = (await backups(cookie, id)).backups
    expect(backup).toMatchObject({ status: 'failed', error: BACKUP_MESSAGES.missing(1) })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Backup situs', result: 'gagal', detail: BACKUP_MESSAGES.missing(1) })
    // A failed backup is not what the next one compares with.
    connector.skip = null
    connector.calls.length = 0
    await start(cookie, id)
    await drain()
    expect(connector.calls[0]!.index).toBeNull()
  })

  it('checks a large bucket page by page', async () => {
    const { cookie, s3, id } = await ready()
    s3.smallPages = true
    await start(cookie, id)
    await drain()
    expect((await backups(cookie, id)).backups[0]!.status).toBe('done')
    // Five objects at two a page: three pages for the check, three more for the retention that follows.
    expect(s3.requests.filter(r => r.method === 'GET' && r.key === '').length).toBe(6)
  })

  it('tries a step with no answer again, three times at most', async () => {
    const { cookie, site, connector, id } = await ready()
    const real = site.handle.backup_step!
    let fails = 1
    site.handle.backup_step = args => {
      if (fails-- > 0) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      return real(args)
    }
    await start(cookie, id)
    await drain()
    expect((await backups(cookie, id)).backups[0]!.status).toBe('done')
    expect(connector.calls.length).toBe(2)

    fails = 10
    await start(cookie, id)
    await drain()
    const [last] = (await backups(cookie, id)).backups
    expect(last).toMatchObject({ status: 'failed', error: expect.stringMatching(/^Waktu habis/) })
  })

  it('fails with the reason when the bucket or the connector misbehaves', async () => {
    const { cookie, s3, site, id } = await ready()
    s3.failWith = { status: 403, code: 'AccessDenied' }
    await start(cookie, id)
    await drain()
    expect((await backups(cookie, id)).backups[0]).toMatchObject({ status: 'failed', error: 'Backup gagal: Penyimpanan menolak unggahan (HTTP 403, AccessDenied).' })

    s3.failWith = null
    site.handle.backup_step = async () => Response.json({ ok: true, phase: 'upload', files: 1, bytes: 1, done: false, complete: [], need: [{ key: '../../other', size: 1, md5: 'a'.repeat(32) }] })
    await start(cookie, id)
    await drain()
    expect((await backups(cookie, id)).backups[0]).toMatchObject({ status: 'failed', error: BACKUP_MESSAGES.badAnswer })
    expect(await raw("SELECT id FROM sit_jobs WHERE status IN ('queued', 'running')")).toEqual([])
  })
})

describe('starting a backup', () => {
  it('needs an admin, the bucket, a connector that can, and no backup running', async () => {
    const { cookie, site, id } = await ready({ storage: false })
    expect((await (await start(cookie, id)).json())).toEqual({ error: BACKUP_MESSAGES.notConfigured })
    await saveStorage(cookie)
    const other = await member(cookie)
    expect((await start(other, id)).status).toBe(404)
    expect((await call(`/api/sites/${id}/backups`, { cookie: other })).status).toBe(404)
    expect((await start(cookie, 999)).status).toBe(404)

    expect((await start(cookie, id)).status).toBe(202)
    expect(await (await start(cookie, id)).json()).toEqual({ error: BACKUP_MESSAGES.running })
    await drain()

    site.state = { ...site.state, connector: '0.3.0' }
    await retry(cookie, id)
    const old = await start(cookie, id)
    expect(old.status).toBe(409)
    expect(await old.json()).toEqual({ error: BACKUP_MESSAGES.unsupported })
    expect((await backups(cookie, id)).supported).toBe(false)
  })

  it('refuses when storage is full', async () => {
    const { cookie, id } = await ready()
    await saveStorage(cookie, { 'sitebackup.limitGb': 1 })
    await raw('INSERT OR REPLACE INTO bak_sites (site_id, used_bytes) VALUES (?, ?)', id, 1024 ** 3)
    expect(await (await start(cookie, id)).json()).toEqual({ error: BACKUP_MESSAGES.full })
  })
})

async function sha(text: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')
}
