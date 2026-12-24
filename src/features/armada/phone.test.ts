import { describe, expect, it } from 'vitest'
import { PASSWORD, call, cookieOf } from '../../../tests/helpers'
import { loginName, phoneNumber } from './phone'
import { office } from './test-kit'

describe('phone numbers as the login (SPEC 2)', () => {
  it('turns every common way of typing into the stored digits, and leaves names alone', () => {
    for (const typed of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890', '812 3456 7890', '0062 812 3456 7890']) expect(phoneNumber(typed)).toBe('6281234567890')
    expect(phoneNumber('+60 12-345 6789')).toBe('60123456789')
    expect(phoneNumber('0812')).toBeNull()
    expect(loginName('admin')).toBe('admin')
  })

  it('TC-01: one account however the number is typed; signup stays closed', async () => {
    const o = await office()
    expect((await o.post('/api/admin/users', { username: '0812-3456-7890', password: PASSWORD, role: 'member', display_name: 'Rina' })).ok).toBe(true)
    expect((await o.post('/api/admin/users', { username: '+62 812 3456 7890', password: PASSWORD, role: 'member' })).status).toBe(409)
    for (const username of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890']) {
      const response = await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } })
      expect(response.status).toBe(200)
      expect(cookieOf(response)).not.toBe('')
    }
    expect((await call('/api/auth/register', { method: 'POST', body: { username: '081300000000', password: PASSWORD } })).ok).toBe(false)
    expect((await call('/api/auth/login', { method: 'POST', body: { username: '081300000000', password: PASSWORD } })).status).toBe(401)
    expect((await o.put('/api/admin/settings/auth', { 'auth.publicSignup': true })).ok).toBe(false)
  })
})
