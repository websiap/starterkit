import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'

describe('infaqlink self-hosted fonts', () => {
  it.each(['/', '/links', '/l/missing-link', '/status/20261113000000TEST'])(
    '%s HTML does not reference fonts.googleapis.com or fonts.gstatic.com',
    async (path) => {
      const response = await call(path)
      expect([200, 404]).toContain(response.status)
      const html = await response.text()
      expect(html).not.toContain('fonts.googleapis.com')
      expect(html).not.toContain('fonts.gstatic.com')
    },
  )
})
