import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The job operator's screen (PLAN phase 5 item 1): the queue as a list, the review of unknown and failed work,
// and the manual re-run — where an `unknown` job (its effect may already have happened) needs an explicit
// duplicate-risk acknowledgment, and a plain `failed` one does not. Administrators only.

const PASS = 'Permanent-member-123!'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
}

const queue = async (cookie: string, state = 'open') =>
  call(`/api/admin/pekerjaan?state=${state}`, { cookie }).then(async r => ({ status: r.status, body: await r.json<import('./contract').JobOpsView & { error?: string }>() }))

/** Inserts one job row in the given state, the way a run would have left it. */
const seedJob = async (state: 'failed' | 'unknown' | 'pending', kind = 'unique-allocation.release') => inMain(sql => sql.exec<{ id: number }>(
  `INSERT INTO donations_jobs (kind, dedupe_key, effect, repeatable, state, due_at, attempts, max_attempts, last_error, created_at, updated_at)
   VALUES (?, ?, 'external', 0, ?, ?, 3, 3, 'Gagal dijalankan.', 0, 0) RETURNING id`,
  kind, `op-test-${state}-${Math.random().toString(36).slice(2)}`, state, Date.now()).one().id)

describe('job operations', () => {
  it('shows the queue with counts to an administrator, and hides it from a member', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const plain = await member(admin, '081100000002', 'Budi Anggota')
    await seedJob('failed')
    const view = await queue(admin)
    expect(view.status).toBe(200)
    expect(view.body.paused).toBe(false)
    expect(view.body.counts.failed).toBeGreaterThanOrEqual(1)
    // `open` is the work still ahead; the failed one sits in its own tab.
    expect(view.body.jobs.some(job => job.state === 'failed')).toBe(false)
    expect((await queue(admin, 'failed')).body.jobs.some(job => job.state === 'failed')).toBe(true)
    expect((await queue(plain)).status).toBe(403)
  })

  it('retries a failed job freely, but an unknown one only with the duplicate-risk acknowledgment', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const failedId = await seedJob('failed')
    const retried = await call(`/api/admin/pekerjaan/${failedId}`, { method: 'POST', cookie: admin, body: { action: 'retry' } })
    expect(retried.status).toBe(200)
    const row = await inMain(sql => sql.exec<{ state: string; attempts: number }>('SELECT state, attempts FROM donations_jobs WHERE id = ?', failedId).one())
    expect(row).toMatchObject({ state: 'pending', attempts: 0 })

    const unknownId = await seedJob('unknown')
    const refused = await call(`/api/admin/pekerjaan/${unknownId}`, { method: 'POST', cookie: admin, body: { action: 'retry' } })
    expect(refused.status).toBe(409)
    expect((await refused.json<{ error: string }>()).error).toContain('risiko duplikat')
    const acked = await call(`/api/admin/pekerjaan/${unknownId}`, { method: 'POST', cookie: admin, body: { action: 'retry', ack: true } })
    expect(acked.status).toBe(200)
    const ackedRow = await inMain(sql => sql.exec<{ state: string }>('SELECT state FROM donations_jobs WHERE id = ?', unknownId).one())
    expect(ackedRow).toMatchObject({ state: 'pending' })
    // The audit trail holds both decisions.
    const audits = await inMain(sql => sql.exec<{ action: string }>("SELECT action FROM donations_audit WHERE action = 'job.retried'").toArray())
    expect(audits.length).toBeGreaterThanOrEqual(2)
  })

  it('cancels a pending job, refuses to cancel a running one, and pauses the dispatch', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const pendingId = await seedJob('pending')
    const cancelled = await call(`/api/admin/pekerjaan/${pendingId}`, { method: 'DELETE', cookie: admin })
    expect(cancelled.status).toBe(200)
    expect(await inMain(sql => sql.exec<{ state: string }>('SELECT state FROM donations_jobs WHERE id = ?', pendingId).one()))
      .toMatchObject({ state: 'cancelled' })

    // A leased job keeps running: cancelling it is refused.
    const leasedId = await inMain(sql => sql.exec<{ id: number }>(
      `INSERT INTO donations_jobs (kind, dedupe_key, effect, repeatable, state, due_at, attempts, max_attempts, lease_token, lease_until, created_at, updated_at)
       VALUES ('asset.cleanup', 'op-test-leased', 'internal', 1, 'leased', ?, 1, 5, 't', ?, 0, 0) RETURNING id`,
      Date.now(), Date.now() + 60_000).one().id)
    expect((await call(`/api/admin/pekerjaan/${leasedId}`, { method: 'DELETE', cookie: admin })).status).toBe(409)

    const paused = await call('/api/admin/pekerjaan/dispatch', { method: 'PUT', cookie: admin, body: { paused: true } })
    expect(paused.status).toBe(200)
    expect((await paused.json<import('./contract').JobOpsView>()).paused).toBe(true)
    const resumed = await call('/api/admin/pekerjaan/dispatch', { method: 'PUT', cookie: admin, body: { paused: false } })
    expect((await resumed.json<import('./contract').JobOpsView>()).paused).toBe(false)
  })
})
