import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from './helpers'

describe('core HTTP rules', () => {
  it('rejects cross-origin writes', async () => {
    const response = await call('/api/auth/login', { method: 'POST', body: {}, headers: { Origin: 'http://evil.test' } })
    expect(response.status).toBe(403)
  })

  it('requires JSON for writes', async () => {
    const response = await call('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' } })
    expect(response.status).toBe(415)
  })

  it('limits request body size', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: 'x'.repeat(600 * 1024) } })
    expect(response.status).toBe(413)
  })

  it('returns JSON 401 for protected API without a session', async () => {
    const response = await call('/api/admin/users')
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('returns an HTML 404 for unknown public paths', async () => {
    const response = await call('/does-not-exist')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
  })
})
