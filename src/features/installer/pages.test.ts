import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'

describe('installer pages', () => {
  it('sends the OAuth redirect on to the installer page in /app with its query', async () => {
    const response = await call('/oauth/callback?code=abc&state=xyz')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/app/pasang?code=abc&state=xyz')
  })

  it('asks a visitor to sign in before the installer page', async () => {
    const response = await call('/app/pasang')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toMatch(/^\/(login|setup)/)
  })
})
