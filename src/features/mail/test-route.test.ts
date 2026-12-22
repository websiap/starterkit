import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'

describe('POST /api/admin/mail/test', () => {
  it('needs a signed-in admin', async () => {
    const response = await call('/api/admin/mail/test', { method: 'POST', body: { to: 'a@b.id' } })
    expect(response.status).toBe(401)
  })

  it('checks the address, then the saved settings', async () => {
    const { cookie } = await bootstrapAdmin()
    const bad = await call('/api/admin/mail/test', { method: 'POST', cookie, body: { to: 'bukan-email' } })
    expect(bad.status).toBe(400)
    const unset = await call('/api/admin/mail/test', { method: 'POST', cookie, body: { to: 'a@b.id' } })
    expect(unset.status).toBe(422)
    expect(await unset.json()).toEqual({ error: 'Pengiriman email belum diaktifkan.' })
  })
})
