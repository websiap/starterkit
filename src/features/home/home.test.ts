import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The starter's public home page (/). Skipped with the plugin when a project disables `home`.
const html = (path: string) => call(path, { headers: { 'Content-Type': 'text/html' } })

describe('home page heading shows site.title', () => {
  it('is APP_NAME until a value is saved, then the saved value, escaped', async () => {
    expect(await (await html('/')).text()).toContain(`<h1>${APP_NAME}</h1>`)
    const { cookie } = await bootstrapAdmin()
    const saved = await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Ruang & <Co>' } } })
    expect(saved.status).toBe(200)
    expect(await (await html('/')).text()).toContain('<h1>Ruang &amp; &lt;Co&gt;</h1>')
  })
})
