import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from './test-helpers'

describe('self-hosted fonts', () => {
  it.each(['/app', '/admin', '/login'])('%s HTML does not reference Google Fonts', async (path) => {
    const { cookie } = await bootstrapAdmin()
    const response = await call(path, path === '/login' ? {} : { cookie })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).not.toContain('fonts.gstatic.com')
  })
})
