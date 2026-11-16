import { describe, expect, it } from 'vitest'
import type { BridgeOverview } from '@/features/gb/overview/contract'
import { enqueueCallback, recordAttempt } from '@/features/gb/callbacks/server'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { external, inMain, setupMerchant } from './testing'

async function member(admin: string, username: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

describe('GET /api/admin/bridge', () => {
  it('is for admins only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await member(admin, 'alice')
    expect((await call('/api/admin/bridge', { cookie: alice })).status).toBe(403)
    expect((await call('/api/admin/bridge')).status).toBe(401)
    expect((await call('/api/admin/bridge', { cookie: admin })).status).toBe(200)
  })

  it('summarizes the merchants, sessions, invoices, and callbacks, and lists what needs attention', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const ready = await setupMerchant(admin, { name: 'Siap' })
    await call(`/api/admin/merchants/${ready.merchant.id}/callback-secret`, { method: 'POST', cookie: admin })
    await setupMerchant(admin, { name: 'Belum siap', outlet: null }) // no callback secret yet
    await call('/api/admin/merchants', { method: 'POST', cookie: admin, body: { name: 'Baru', active: false } })

    const created: { id: string; amount: number }[] = []
    for (const amount of [5000, 7000, 9000]) created.push((await (await external(ready.credentials, 'POST', '/api/v1/external/invoices', { body: { amount } })).json<{ data: { id: string; amount: number } }>()).data)
    await inMain(sql => {
      sql.exec("UPDATE gb_invoices SET status = 'paid', paid_at = 1 WHERE id IN (?, ?)", created[0]!.id, created[1]!.id)
      sql.exec("UPDATE gb_gobiz_sessions SET last_error = 'Mutasi GoBiz gagal dibaca (HTTP 503).', last_polled_at = 6 WHERE id = 1")
      // An old invoice outside the 24-hour window.
      sql.exec(`INSERT INTO gb_invoices (id, merchant_id, outlet_id, base_amount, unique_code, total, qr_payload, status, created_at, expires_at)
        VALUES ('inv-old', ?, 'G123456789', 1000, 10, 1010, 'x', 'paid', 1, 1)`, ready.merchant.id)
      enqueueCallback(sql, ready.merchant.id, null, 'test.ping', {}, 10, 'd-failed')
      for (let i = 0; i < 6; i++) recordAttempt(sql, 'd-failed', 500, 10 + i)
      enqueueCallback(sql, ready.merchant.id, null, 'test.ping', {}, 10, 'd-retrying')
      recordAttempt(sql, 'd-retrying', 500, 20)
    })

    const overview = await (await call('/api/admin/bridge', { cookie: admin })).json<BridgeOverview>()
    expect(overview.merchants).toEqual({ total: 3, ready: 1, inactive: 1 })
    expect(overview.sessions).toEqual({ active: 1, expired: 0 })
    expect(overview.last24h).toEqual({ created: 3, paid: 2, expired: 0, paid_amount: created[0]!.amount + created[1]!.amount })
    expect(overview.pending).toBe(1)
    expect(overview.callbacks).toEqual({ failed: 1, retrying: 1 })
    expect(overview.attention).toEqual(expect.arrayContaining([
      { merchant_id: null, merchant_name: null, reason: 'poll_error', detail: 'Mutasi GoBiz gagal dibaca (HTTP 503).', at: 6 },
      { merchant_id: ready.merchant.id, merchant_name: 'Siap', reason: 'callbacks_failed', detail: '1', at: 10 },
    ]))
    expect(overview.attention).toHaveLength(2)
  })

  it('reports an expired GoBiz session once, for the connection, and counts no merchant as ready', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const ready = await setupMerchant(admin, { name: 'Siap' })
    await call(`/api/admin/merchants/${ready.merchant.id}/callback-secret`, { method: 'POST', cookie: admin })
    await inMain(sql => sql.exec("UPDATE gb_gobiz_sessions SET status = 'expired', last_error = 'Sesi GoBiz berakhir. Login ulang di Koneksi GoBiz.', last_polled_at = 5 WHERE id = 1"))
    const overview = await (await call('/api/admin/bridge', { cookie: admin })).json<BridgeOverview>()
    expect(overview.merchants).toEqual({ total: 1, ready: 0, inactive: 0 })
    expect(overview.sessions).toEqual({ active: 0, expired: 1 })
    expect(overview.attention).toEqual([{ merchant_id: null, merchant_name: null, reason: 'session_expired', detail: 'Sesi GoBiz berakhir. Login ulang di Koneksi GoBiz.', at: 5 }])
  })
})
