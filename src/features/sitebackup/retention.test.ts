// Backups (SPEC section 12): retention keeps each site's last N and deletes only what none of them uses (TC-38),
// deleting a backup, schedules, and backups in the client report. Same fakes as backup.test.ts.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { ActivityEntry } from '@/features/sites/contract'
import { addSite, connect, drain, fakeSite, main, member, raw, retry } from '@/features/sites/test-helpers'
import { BACKUP_MESSAGES, nextBackupRun, parseScheduleInput, type Backup, type BackupSchedule, type SiteBackups } from './contract'
import { fakeBackupConnector, fakeS3, saveStorage } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

async function ready() {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.4.0' }
  await retry(cookie, ticket.site.id)
  const s3 = fakeS3()
  const connector = fakeBackupConnector(site)
  await saveStorage(cookie)
  return { cookie, site, s3, connector, id: ticket.site.id }
}
const backups = async (cookie: string, id: number) => (await call(`/api/sites/${id}/backups`, { cookie })).json<SiteBackups>()
async function backup(cookie: string, id: number) {
  const response = await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })
  expect(response.status).toBe(202)
  const started = await response.json<Backup>()
  await drain()
  return started
}
const sha = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')
const keys = (s3: { objects: Map<string, unknown> }) => [...s3.objects.keys()]

describe('retention', () => {
  it('TC-38: keeps the last N and deletes only what none of them uses', async () => {
    const { cookie, s3, connector, id } = await ready()
    await saveStorage(cookie, { 'sitebackup.keep': 2 })
    const site = `sites/${id}/`
    const first = await backup(cookie, id)
    // Each later backup drops one old file and adds a new one; one file stays in all of them.
    connector.files = { 'uploads/a.jpg': 'gambar a', 'uploads/b.jpg': 'gambar b' }
    const second = await backup(cookie, id)
    connector.files = { 'uploads/a.jpg': 'gambar a', 'uploads/c.jpg': 'gambar c' }
    const third = await backup(cookie, id)

    expect((await backups(cookie, id)).backups.map(b => b.id)).toEqual([third.id, second.id])
    expect(keys(s3).some(k => k.includes(first.id))).toBe(false)
    expect(keys(s3).filter(k => k.includes(second.id))).toHaveLength(3)
    // `x.php` was only in the first backup; `b` is still in the second; `a` in all.
    expect(s3.objects.has(`${site}blobs/${await sha('<?php // x')}`)).toBe(false)
    for (const text of ['gambar a', 'gambar b', 'gambar c']) expect(s3.objects.has(`${site}blobs/${await sha(text)}`)).toBe(true)
    const used = [...s3.objects.values()].reduce((n, data) => n + data.length, 0)
    expect((await backups(cookie, id)).usedBytes).toBe(used)
    // The latest index no longer lists what was deleted, so the next backup would upload it again.
    const index = JSON.parse(await new Response(new Response(s3.objects.get(`${site}backups/${third.id}/index.json.gz`)).body!.pipeThrough(new DecompressionStream('gzip'))).text())
    expect(Object.keys(index.items).sort()).toEqual((await Promise.all(['gambar a', 'gambar b', 'gambar c'].map(sha))).sort())
  })

  it('removes what a failed backup left, and keeps its row', async () => {
    const { cookie, s3, connector, id } = await ready()
    connector.files['uploads/orphan.jpg'] = 'hanya di backup gagal'
    connector.skip = 'blobs/' + await sha('gambar a')
    const failed = await backup(cookie, id)
    const orphan = await sha('hanya di backup gagal')
    expect(keys(s3).some(k => k.includes(orphan))).toBe(true)
    connector.skip = null
    delete connector.files['uploads/orphan.jpg']
    await backup(cookie, id)
    expect(keys(s3).some(k => k.includes(failed.id))).toBe(false)
    expect(s3.objects.has(`sites/${id}/blobs/${await sha('hanya di backup gagal')}`)).toBe(false)
    expect((await backups(cookie, id)).backups.map(b => b.status)).toEqual(['done', 'failed'])
  })

  it('deletes nothing when a kept backup\'s list cannot be read', async () => {
    const { cookie, s3, connector, id } = await ready()
    const first = await backup(cookie, id)
    connector.files['uploads/b.jpg'] = 'gambar b'
    s3.objects.delete(`sites/${id}/backups/${first.id}/manifest.json.gz`)
    const before = keys(s3).length
    await backup(cookie, id)
    // The second backup added its files; retention stopped before deleting anything.
    expect(keys(s3).length).toBeGreaterThan(before)
    expect(keys(s3).some(k => k.includes(`${first.id}/index.json.gz`))).toBe(true)
    const [prune] = await raw<{ status: string; result: string }>("SELECT status, result FROM sit_jobs WHERE kind = 'backup_prune' ORDER BY id DESC LIMIT 1")
    expect(prune).toMatchObject({ status: 'failed' })
    expect(prune!.result).toContain('tidak terbaca')
  })
})

describe('deleting a backup', () => {
  it('removes it and its files, never one that runs, and only for an admin', async () => {
    const { cookie, s3, connector, id } = await ready()
    const first = await backup(cookie, id)
    connector.files['uploads/b.jpg'] = 'gambar b'
    const second = await backup(cookie, id)
    const other = await member(cookie)
    expect((await call(`/api/backups/${second.id}`, { method: 'DELETE', cookie: other })).status).toBe(404)
    expect((await call('/api/backups/nope', { method: 'DELETE', cookie })).status).toBe(404)

    // Not while a backup of the site runs.
    expect((await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })).status).toBe(202)
    const busy = await call(`/api/backups/${first.id}`, { method: 'DELETE', cookie })
    expect(busy.status).toBe(409)
    expect(await busy.json()).toEqual({ error: BACKUP_MESSAGES.running })
    await drain()

    const removed = await call(`/api/backups/${second.id}`, { method: 'DELETE', cookie })
    expect(removed.status).toBe(200)
    // Retention is queued: a new backup waits for it.
    expect(await (await call(`/api/sites/${id}/backups`, { method: 'POST', cookie })).json()).toEqual({ error: BACKUP_MESSAGES.pruning })
    await drain()
    expect(keys(s3).some(k => k.includes(second.id))).toBe(false)
    // `b` is in the third backup (started above) too, so it stays.
    expect(s3.objects.has(`sites/${id}/blobs/${await sha('gambar b')}`)).toBe(true)
    const log = await (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
    expect(log.some(entry => entry.action === 'Hapus backup')).toBe(true)
  })
})

describe('schedules', () => {
  it('works out the next run on the zone\'s clock', () => {
    const at = Date.parse('2026-12-21T10:00:00Z') // 17:00 in Jakarta, a Monday
    expect(new Date(nextBackupRun(at, { schedule: 'daily', weekday: null, hour: 2, time_zone: 'Asia/Jakarta' })!).toISOString()).toBe('2026-12-21T19:00:00.000Z')
    expect(new Date(nextBackupRun(at, { schedule: 'daily', weekday: null, hour: 18, time_zone: 'Asia/Jakarta' })!).toISOString()).toBe('2026-12-21T11:00:00.000Z')
    expect(new Date(nextBackupRun(at, { schedule: 'weekly', weekday: 0, hour: 3, time_zone: 'Asia/Jakarta' })!).toISOString()).toBe('2026-12-26T20:00:00.000Z')
    expect(nextBackupRun(at, { schedule: 'off', weekday: null, hour: null, time_zone: null })).toBeNull()
    expect(parseScheduleInput({ schedule: 'weekly', hour: 3, time_zone: 'Asia/Jakarta' })).toBeNull()
    expect(parseScheduleInput({ schedule: 'daily', hour: 24, time_zone: 'Asia/Jakarta' })).toBeNull()
    expect(parseScheduleInput({ schedule: 'daily', hour: 1, time_zone: 'Mars/Base' })).toBeNull()
  })

  it('starts a backup when it is due, then sets the next time', async () => {
    const { cookie, connector, id } = await ready()
    const set = await call(`/api/sites/${id}/backup-schedule`, { method: 'PUT', cookie, body: { schedule: 'daily', hour: 2, time_zone: 'Asia/Jakarta' } })
    expect(set.status).toBe(200)
    const schedule = await set.json<BackupSchedule>()
    expect(schedule).toMatchObject({ schedule: 'daily', hour: 2, weekday: null })
    expect(Date.parse(schedule.next_at!)).toBeGreaterThan(Date.now())
    expect((await call(`/api/sites/${id}/backup-schedule`, { method: 'PUT', cookie, body: { schedule: 'hourly' } })).status).toBe(400)

    await raw("UPDATE bak_sites SET next_at = '2000-01-01T00:00:00.000Z' WHERE site_id = ?", id)
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    await drain()
    const [scheduled] = (await backups(cookie, id)).backups
    expect(scheduled).toMatchObject({ kind: 'scheduled', status: 'done' })
    expect(connector.calls.length).toBeGreaterThan(0)
    expect(Date.parse((await backups(cookie, id)).schedule.next_at!)).toBeGreaterThan(Date.now())

    // One that cannot start is logged, and waits for its next time.
    await saveStorage(cookie, { 'sitebackup.limitGb': 1 })
    await raw('UPDATE bak_sites SET used_bytes = ?, next_at = ? WHERE site_id = ?', 1024 ** 3, '2000-01-01T00:00:00.000Z', id)
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    const log = await (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
    expect(log[0]).toMatchObject({ action: 'Backup situs', result: 'gagal', detail: `Backup terjadwal tidak dimulai: ${BACKUP_MESSAGES.full}` })
    expect(Date.parse((await backups(cookie, id)).schedule.next_at!)).toBeGreaterThan(Date.now())

    const off = await call(`/api/sites/${id}/backup-schedule`, { method: 'PUT', cookie, body: { schedule: 'off' } })
    expect(await off.json()).toMatchObject({ schedule: 'off', next_at: null })
  })
})

describe('client report', () => {
  it('counts the month\'s finished backups per site', async () => {
    const { cookie, id } = await ready()
    await backup(cookie, id)
    const client = await (await call('/api/clients', { method: 'POST', cookie, body: { name: 'Klinik', email: '', notes: '' } })).json<{ id: number }>()
    await call(`/api/sites/${id}`, { method: 'PATCH', cookie, body: { client_id: client.id } })
    const now = new Date()
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
    const made = await call('/api/reports', { method: 'POST', cookie, body: { client: client.id, month, time_zone: 'UTC', note: '' } })
    expect(made.status).toBe(201)
    const [row] = await raw<{ data: string }>('SELECT data FROM rep_reports')
    const data = JSON.parse(row!.data)
    expect(data.totals.backups).toBe(1)
    expect(data.sites[0].backups).toMatchObject({ done: 1, last_at: expect.any(String) })
  })
})
