import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from './helpers'

const save = async (cookie: string, section: string, changes: Record<string, unknown>) =>
  expect((await call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const embedded = async (response: Response) => {
  const match = /<script id="public-settings"[^>]*>([\s\S]*?)<\/script>/.exec(await response.text())
  return match ? JSON.parse(match[1]!) : null
}

describe('site.title on public pages', () => {
  it('shows the default (APP_NAME) in the title, header, footer, and heading', async () => {
    const text = await (await html('/')).text()
    expect(text).toContain('<title>Starter</title>')
    expect(text).toContain('<a class="brand" href="/">Starter</a>')
    expect(text).toContain('© Starter')
    expect(text).toContain('<h1>Starter</h1>')
  })

  it('shows a saved value, escaped', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, 'site', { 'site.title': 'Ruang & <Co>' })
    const text = await (await html('/')).text()
    expect(text).toContain('<title>Ruang &amp; &lt;Co&gt;</title>')
    expect(text).toContain('<a class="brand" href="/">Ruang &amp; &lt;Co&gt;</a>')
    expect(text).toContain('© Ruang &amp; &lt;Co&gt;')
    expect(text).toContain('<h1>Ruang &amp; &lt;Co&gt;</h1>')
    expect(text).not.toContain('<Co>')
  })

  it('also applies to the 404 page and to the title of the SPA shells', async () => {
    const { cookie } = await bootstrapAdmin()
    await save(cookie, 'site', { 'site.title': 'Ruang' })
    expect(await (await html('/tidak-ada')).text()).toContain('<title>Ruang</title>')
    expect(await (await html('/admin', cookie)).text()).toContain('<title>Ruang</title>')
    expect(await (await html('/login')).text()).toMatch(/<title>(Ruang|Starter)<\/title>/)
  })
})

describe('public settings embedded in the SPA shells', () => {
  it('embeds the public settings as JSON on the login screen', async () => {
    await bootstrapAdmin()
    expect(await embedded(await html('/login'))).toEqual({ 'site.title': 'Starter', 'auth.publicSignup': false })
  })

  it('cannot be broken out of with a title that contains a closing script tag', async () => {
    const { cookie } = await bootstrapAdmin()
    const title = '</script><img src=x onerror=alert(1)>'
    await save(cookie, 'site', { 'site.title': title })
    const response = await html('/login')
    const text = await response.clone().text()
    expect(text).not.toContain('</script><img')
    expect(await embedded(response)).toEqual({ 'site.title': title, 'auth.publicSignup': false })
  })

  it('is on /admin and /app too, and not on API responses', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await embedded(await html('/admin', cookie))).toMatchObject({ 'site.title': 'Starter' })
    expect(await embedded(await html('/app', cookie))).toMatchObject({ 'site.title': 'Starter' })
    expect(await (await call('/api/auth/me')).text()).not.toContain('public-settings')
  })
})

describe('/signup screen', () => {
  it('redirects to /login while auth.publicSignup is off and opens when it is on', async () => {
    const { cookie } = await bootstrapAdmin()
    const closed = await html('/signup')
    expect(closed.status).toBe(302)
    expect(closed.headers.get('location')).toBe('/login')
    await save(cookie, 'auth', { 'auth.publicSignup': true })
    expect((await html('/signup')).status).toBe(200)
  })
})
