import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { PROJECT_PUBLIC } from '@/public/project'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The starter's public header and footer, on a page every project has (the 404 page). Skipped when the project
// replaces them (`Layout` in src/project/public.tsx): the project tests its own. What every project shares is in
// site.test.ts.
const html = (path: string) => call(path, { headers: { 'Content-Type': 'text/html' } })

describe.skipIf(!!PROJECT_PUBLIC.Layout)('starter layout shows site.title', () => {
  it('uses APP_NAME in the header and footer until a value is saved', async () => {
    const text = await (await html('/tidak-ada')).text()
    expect(text).toContain(`<a class="brand" href="/">${APP_NAME}</a>`)
    expect(text).toContain(`© ${APP_NAME}`)
  })

  it('shows a saved value, escaped', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Ruang & <Co>' } } })
    expect(saved.status).toBe(200)
    const text = await (await html('/tidak-ada')).text()
    expect(text).toContain('<a class="brand" href="/">Ruang &amp; &lt;Co&gt;</a>')
    expect(text).toContain('© Ruang &amp; &lt;Co&gt;')
  })
})

describe.skipIf(!!PROJECT_PUBLIC.NotFound)('starter 404 page', () => {
  it('answers 404 with the starter message', async () => {
    const response = await html('/tidak-ada')
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('Halaman tidak ditemukan.')
  })
})
