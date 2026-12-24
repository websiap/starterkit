import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { PROJECT_PUBLIC_SETTINGS, SIGNUP_EDITABLE, bootstrapAdmin, call } from '../../../tests/helpers'

// Layout and home page markup is tested in site-layout.test.ts; this file holds what every project shares.
const save = async (cookie: string, section: string, changes: Record<string, unknown>) =>
  expect((await call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const embedded = async (response: Response) => {
  const match = /<script id="public-settings"[^>]*>([\s\S]*?)<\/script>/.exec(await response.text())
  return match ? JSON.parse(match[1]!) : null
}

describe('site.title in the page title', () => {
  // On a page the starter renders (the 404 page): the home page may belong to a project plugin with its own title.
  it('is APP_NAME until a value is saved', async () => {
    expect(await (await html('/tidak-ada')).text()).toContain(`<title>${APP_NAME}</title>`)
  })

  it('shows a saved value, escaped', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, 'site', { 'site.title': 'Ruang & <Co>' })
    const text = await (await html('/tidak-ada')).text()
    expect(text).toContain('<title>Ruang &amp; &lt;Co&gt;</title>')
    expect(text).not.toContain('<Co>')
  })

  it('also applies to the 404 page and to the SPA shells', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, 'site', { 'site.title': 'Warung' })
    expect(await (await html('/tidak-ada')).text()).toContain('<title>Warung</title>')
    expect(await (await html('/admin', cookie)).text()).toContain('<title>Warung</title>')
    expect(await (await html('/login')).text()).toContain('<title>Warung</title>')
  })
})

describe('public settings embedded in the SPA shells', () => {
  it('embeds the public settings as JSON on the login screen', async () => {
    await bootstrapAdmin()
    expect(await embedded(await html('/login'))).toEqual({ ...PROJECT_PUBLIC_SETTINGS, 'site.title': APP_NAME, 'auth.publicSignup': false })
  })

  it('cannot be broken out of with a title that contains a closing script tag', async () => {
    const { cookie } = await bootstrapAdmin()
    const title = '</script><img src=x onerror=alert(1)>'
    await save(cookie, 'site', { 'site.title': title })
    const response = await html('/login')
    const text = await response.clone().text()
    expect(text).not.toContain('</script><img')
    expect(await embedded(response)).toEqual({ ...PROJECT_PUBLIC_SETTINGS, 'site.title': title, 'auth.publicSignup': false })
  })

  it('is on /admin and /app too, and not on API responses', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await embedded(await html('/admin', cookie))).toMatchObject({ 'site.title': APP_NAME })
    expect(await embedded(await html('/app/notes', cookie))).toMatchObject({ 'site.title': APP_NAME })
    expect(await (await call('/api/auth/me')).text()).not.toContain('public-settings')
  })
})

describe('/signup screen', () => {
  it('redirects to /login while auth.publicSignup is off', async () => {
    await bootstrapAdmin()
    const closed = await html('/signup')
    expect(closed.status).toBe(302)
    expect(closed.headers.get('location')).toBe('/login')
  })

  it.skipIf(!SIGNUP_EDITABLE)('opens when auth.publicSignup is on', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, 'auth', { 'auth.publicSignup': true })
    expect((await html('/signup')).status).toBe(200)
  })
})
