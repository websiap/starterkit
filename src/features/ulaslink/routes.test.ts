import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// The pieces of UlasLink that rest on the starter's project options: its users page in place of the starter's
// (`replace`), the activation page outside the SPAs (spaPage), sign-in by email, and its own public look.
describe('UlasLink routes', () => {
  it('serves the owners API instead of the starter users API, whose per-account route is off', async () => {
    const { cookie, user } = await bootstrapAdmin('admin')
    expect(await (await call('/api/admin/users', { cookie })).json()).toEqual([])
    expect((await call(`/api/admin/users/${user.id}`, { method: 'PUT', cookie, body: { active: false } })).status).toBe(404)
    expect((await call(`/api/admin/users/${user.id}`, { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('serves /activate with the SPA theme, and only setup before the first admin', async () => {
    expect((await call('/activate?token=x')).headers.get('location')).toBe('/setup')
    await bootstrapAdmin('admin')
    const text = await (await call('/activate?token=x')).text()
    expect(text).toContain('/src/features/ulaslink/activate.tsx')
    expect(text).toContain('/src/ui/style.css')
    expect(text).not.toContain('/src/project/public.css')
  })

  it('signs owners in by email and names them by it; the admin lands on /admin', async () => {
    const { cookie: admin } = await bootstrapAdmin('admin')
    const owner = await accountSession(admin, 'pemilik')
    const me = await (await call('/api/auth/me', { cookie: owner })).json<{ user: { username: string; role: string } }>()
    expect(me.user).toMatchObject({ username: 'pemilik@example.test', role: 'member' })
    expect((await call('/login', { cookie: admin })).headers.get('location')).toBe('/admin')
    expect((await call('/login', { cookie: owner })).headers.get('location')).toBe('/app')
  })

  it('serves the printable card of a business and the sheet of blank QR codes outside the SPAs', async () => {
    const { cookie: admin } = await bootstrapAdmin('admin')
    const owner = await accountSession(admin, 'pemilik')
    expect((await call('/admin/qr/batch')).headers.get('location')).toBe('/login?next=%2Fadmin%2Fqr%2Fbatch')
    expect((await call('/admin/qr/batch', { cookie: owner })).headers.get('location')).toBe('/app')
    const sheet = await (await call('/admin/qr/batch?count=6', { cookie: admin })).text()
    expect(sheet.match(/<svg/g)).toHaveLength(6)
    const created = await call('/api/businesses', { method: 'POST', cookie: owner, body: { name: 'Kopi Sore', googleReviewUrl: 'https://g.page/r/kopi/review', whatsappContact: '081234567890' } })
    expect(created.status).toBe(201)
    const { id } = await created.json<{ id: string }>()
    const card = await call(`/app/businesses/${id}/print`, { cookie: owner })
    expect(card.status).toBe(200)
    expect(await card.text()).toContain('<h1>Kopi Sore</h1>')
    expect((await call(`/app/businesses/${id}/print`, { cookie: admin })).status).toBe(200)
  })

  it('renders public pages with its own stylesheet, and serves robots.txt and the sitemap', async () => {
    const home = await (await call('/')).text()
    expect(home).toContain('/src/project/public.css')
    expect(home).not.toContain('/src/style.css')
    expect(await (await call('/robots.txt')).text()).toContain('Sitemap: http://example.com/sitemap.xml')
    expect(await (await call('/sitemap.xml')).text()).toContain('<loc>http://example.com/faq</loc>')
  })
})
