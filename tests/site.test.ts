import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call } from './helpers'

const save = async (cookie: string, section: string, changes: Record<string, unknown>) =>
  expect((await call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const embedded = async (response: Response) => {
  const match = /<script id="public-settings"[^>]*>([\s\S]*?)<\/script>/.exec(await response.text())
  return match ? JSON.parse(match[1]!) : null
}

describe('site.title in the page title', () => {
  it('is APP_NAME until a value is saved', async () => {
    expect(await (await html('/')).text()).toContain(`<title>${APP_NAME}</title>`)
  })

  it('also applies to the 404 page and to the SPA shells', async () => {
    const { cookie } = await bootstrapAdmin('admin-site@example.test')
    expect(await (await html('/tidak-ada')).text()).toContain(`<title>${APP_NAME}</title>`)
    expect(await (await html('/admin', cookie)).text()).toContain(`<title>${APP_NAME}</title>`)
    expect(await (await html('/login')).text()).toContain(`<title>${APP_NAME}</title>`)
  })
})

describe('public settings embedded in the SPA shells', () => {
  it('embeds the public settings as JSON on the login screen', async () => {
    await bootstrapAdmin('admin-site2@example.test')
    expect(await embedded(await html('/login'))).toEqual({ 'site.title': APP_NAME, 'ulaslink.googleMapsApiKey': '' })
  })

  it('is on /admin and /app too, and not on API responses', async () => {
    const { cookie } = await bootstrapAdmin('admin-site3@example.test')
    expect(await embedded(await html('/admin', cookie))).toMatchObject({ 'site.title': APP_NAME })
    expect(await embedded(await html('/app', cookie))).toMatchObject({ 'site.title': APP_NAME })
    expect(await (await call('/api/auth/me')).text()).not.toContain('public-settings')
  })
})
