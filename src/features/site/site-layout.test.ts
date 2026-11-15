import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The starter's own public layout and home page. A project with its own layout or home page replaces this file
// (see src/features/site/site.test.ts for what every project shares).
const html = (path: string) => call(path, { headers: { 'Content-Type': 'text/html' } })

describe('starter layout shows site.title', () => {
  it('uses APP_NAME in the header, footer, and heading until a value is saved', async () => {
    const text = await (await html('/')).text()
    expect(text).toContain(`<a class="brand" href="/">${APP_NAME}</a>`)
    expect(text).toContain(`© ${APP_NAME}`)
    expect(text).toContain(`<h1>${APP_NAME}</h1>`)
  })

  it('shows a saved value, escaped', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Ruang & <Co>' } } })
    expect(saved.status).toBe(200)
    const text = await (await html('/')).text()
    expect(text).toContain('<a class="brand" href="/">Ruang &amp; &lt;Co&gt;</a>')
    expect(text).toContain('© Ruang &amp; &lt;Co&gt;')
    expect(text).toContain('<h1>Ruang &amp; &lt;Co&gt;</h1>')
  })
})
