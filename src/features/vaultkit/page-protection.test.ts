import { describe, expect, it } from 'vitest'
import { THEME_SCRIPT_HASH } from '@/server/spa'
import { spaHeaders } from '@/project/filters'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The page that asks for the master password may not be framed, and runs scripts and talks only to its own origin.

describe('headers of the app pages', () => {
  it('forbid framing and the referrer on the vault, the admin pages, and the login', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const [path, session] of [['/app', cookie], ['/app/import', cookie], ['/admin/users', cookie], ['/login', '']] as const) {
      const { status, headers } = await call(path, { cookie: session })
      expect(status, path).toBe(200)
      expect(headers.get('x-frame-options'), path).toBe('DENY')
      expect(headers.get('referrer-policy'), path).toBe('no-referrer')
      expect(headers.get('content-security-policy'), path).toContain("frame-ancestors 'none'")
    }
    expect(await (await call('/app', { cookie })).text()).not.toContain('http-equiv="Content-Security-Policy"')
  })

  it('carry the whole policy in the built app only (Vite needs inline scripts)', () => {
    const policy = Object.fromEntries(spaHeaders(false)['Content-Security-Policy']!.split('; ').map(rule => [rule.split(' ')[0], rule]))
    expect(policy).toMatchObject({
      'default-src': "default-src 'self'", 'script-src': `script-src 'self' ${THEME_SCRIPT_HASH}`, 'connect-src': "connect-src 'self'",
      'object-src': "object-src 'none'", 'base-uri': "base-uri 'none'", 'form-action': "form-action 'self'", 'frame-ancestors': "frame-ancestors 'none'",
    })
    expect(spaHeaders(true)['Content-Security-Policy']).toBe("frame-ancestors 'none'")
  })
})
