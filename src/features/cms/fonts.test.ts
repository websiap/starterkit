import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Note: vitest.config.ts (from the starter) sets `css: { include: [/src\/ui\/style\.css/] }`, so importing
// src/project/theme.css?raw (or via import.meta.glob) inside workerd yields an empty string, and workerd has no host
// filesystem access. Reading the CSS source directly requires widening css.include on the starter's main branch.
// Until then, these checks verify the rendered HTML does not reference Google Fonts.
describe('self-hosted fonts', () => {
  it.each(['/', '/setup'])('%s HTML does not reference Google Fonts', async (path) => {
    const response = await call(path)
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).not.toContain('fonts.gstatic.com')
  })

  it('/login and /admin HTML do not reference Google Fonts', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const [path, opts] of [['/login', {}], ['/admin', { cookie }]] as const) {
      const response = await call(path, opts)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).not.toContain('fonts.googleapis.com')
      expect(html).not.toContain('fonts.gstatic.com')
    }
  })
})
