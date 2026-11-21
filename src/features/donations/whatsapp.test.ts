import { describe, expect, it } from 'vitest'
import { loginName, whatsappNumber } from './whatsapp'
import { call } from '../../../tests/helpers'

describe('whatsappNumber', () => {
  it('reads a number typed the usual ways as the stored digits', () => {
    for (const typed of ['0812-3456-7890', '0812 3456 7890', '+62 812 3456 7890', '62 812-3456-7890', '812 3456 7890', '0062 812 3456 7890', ' (0812) 3456.7890 '])
      expect(whatsappNumber(typed), typed).toBe('6281234567890')
  })

  it('keeps a foreign number given with + or 00', () => {
    expect(whatsappNumber('+60 12-345 6789')).toBe('60123456789')
    expect(whatsappNumber('0060 12 345 6789')).toBe('60123456789')
  })

  it('refuses what is not a number of 8–15 digits', () => {
    for (const typed of ['', 'budi', '0812abc', '+0812345678', '1234567', '+1 234 567 890 123 456', '62-812+34'])
      expect(whatsappNumber(typed), typed).toBeNull()
  })
})

describe('loginName', () => {
  it('turns a number into digits and leaves a legacy username as typed', () => {
    expect(loginName('0812 3456 7890')).toBe('6281234567890')
    expect(loginName('Budi_lama')).toBe('Budi_lama')
  })
})

describe('signing in by WhatsApp number', () => {
  const PASSWORD = 'Admin-password-123!'
  it('creates the first admin from a typed number and accepts it typed another way', async () => {
    const setup = await call('/api/auth/register', { method: 'POST', body: { username: '0812-3456-7890', password: PASSWORD } })
    expect(setup.status).toBe(200)
    expect((await setup.json<{ user: { username: string } }>()).user.username).toBe('6281234567890')
    expect((await call('/api/auth/login', { method: 'POST', body: { username: '+62 812 3456 7890', password: PASSWORD } })).status).toBe(200)
    const wrong = await call('/api/auth/login', { method: 'POST', body: { username: '6281234567890', password: 'Wrong-password-123!' } })
    expect(await wrong.json()).toEqual({ error: 'Nomor WhatsApp atau kata sandi salah.' })
  })
})
