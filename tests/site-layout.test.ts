import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call } from './helpers'

// Ruang CMS's own public layout. It replaces the starter's tests/site-layout.test.ts of the same name
// (see tests/site.test.ts for what every project shares).
const html = (path: string) => call(path, { headers: { 'Content-Type': 'text/html' } })
const brand = (name: string) => `<a class="brand" href="/">${name}<span>.</span></a>`

describe('Ruang layout shows site.title as its brand', () => {
  it('uses APP_NAME in lowercase with the accent dot, in the header and the footer, until a value is saved', async () => {
    const text = await (await html('/')).text()
    expect(text.split(brand(APP_NAME.toLowerCase()))).toHaveLength(3)
  })

  it('follows a saved value, escaped', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Warung Kopi & <Co>' } } })
    expect(saved.status).toBe(200)
    const text = await (await html('/')).text()
    expect(text.split(brand('warung kopi &amp; &lt;co&gt;'))).toHaveLength(3)
    expect(text).not.toContain('<co>')
  })
})
