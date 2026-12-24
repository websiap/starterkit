import { describe, expect, it } from 'vitest'
import { Hono } from 'hono'
import { jsx } from 'hono/jsx'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { renderer } from '@/renderer'
import { applyFilter } from '@/server/filters'
import type { AuthUser } from '@/features/auth/contract'
import { spaPage } from '@/server/spa'
import type { Env } from '@/server/types'
import { accountSession, bootstrapAdmin, call } from './helpers'

/** The project's head.tsx (only in a project), whose `starterStylesheet` may leave the starter's stylesheet out. */
const projectHead = Object.values(import.meta.glob<{ starterStylesheet?: (path: string) => boolean }>('/src/project/head.tsx', { eager: true }))[0]

const location = async (path: string, cookie = '') => (await call(path, { cookie })).headers.get('location')

/** Admin creates a member who has already replaced the temporary password. */
const memberCookie = (admin: string) => accountSession(admin, 'member')

describe('account screens', () => {
  it('shows only setup before the first admin exists', async () => {
    for (const path of ['/login', '/signup', '/password', '/app/notes', '/admin/users']) expect(await location(path)).toBe('/setup')
    expect((await call('/setup')).status).toBe(200)
  })

  it('serves login, hides setup and signup (public signup off), and needs a session for password', async () => {
    await bootstrapAdmin()
    expect((await call('/login')).status).toBe(200)
    expect(await location('/setup')).toBe('/login')
    expect(await location('/signup')).toBe('/login')
    expect(await location('/password')).toBe('/login')
  })

  it('sends logged-in users from login to a safe ?next= or their home (/app, or what auth.homeAfterLogin says)', async () => {
    const { cookie } = await bootstrapAdmin()
    const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
    const home = applyFilter('auth.homeAfterLogin', '/app', user)
    expect(await location('/login', cookie)).toBe(home)
    expect(await location('/login?next=%2Fapp%2Fnotes%3Ftab%3D1', cookie)).toBe('/app/notes?tab=1')
    expect(await location('/login?next=https%3A%2F%2Fevil.test', cookie)).toBe(home)
    expect(await location('/login?next=%2Flogin', cookie)).toBe(home)
    expect((await call('/password', { cookie })).status).toBe(200)
  })
})

describe('SPA areas', () => {
  it('sends anonymous visitors to login with a return path, keeping its query string', async () => {
    await bootstrapAdmin()
    expect(await location('/app/notes')).toBe('/login?next=%2Fapp%2Fnotes')
    expect(await location('/app/notes?tab=1')).toBe('/login?next=%2Fapp%2Fnotes%3Ftab%3D1')
    expect(await location('/admin')).toBe('/login?next=%2Fadmin')
  })

  it('lets admins open both areas and keeps members out of admin', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    expect((await call('/app', { cookie: admin })).status).toBe(200)
    expect((await call('/admin/users', { cookie: admin })).status).toBe(200)
    const member = await memberCookie(admin)
    expect((await call('/app', { cookie: member })).status).toBe(200)
    expect(await location('/admin', member)).toBe('/app')
  })

  it('loads the matching bundle and stylesheet', async () => {
    const { cookie } = await bootstrapAdmin()
    const app = await (await call('/app/notes', { cookie })).text()
    expect(app).toContain('/src/app.tsx')
    expect(app).not.toContain('/src/admin.tsx')
    expect(app).toContain('viewport-fit=cover, interactive-widget=resizes-content')
    // A project's head.tsx may leave the starter's stylesheet out of /app (an area with its own layout and look).
    if (projectHead?.starterStylesheet?.('/app/notes') ?? true) expect(app).toContain('/src/ui/style.css')
    else expect(app).not.toContain('/src/ui/style.css')
    // A public page the starter renders: the home page may belong to a project plugin with its own document.
    const page = await (await call('/tidak-ada')).text()
    if (projectHead?.starterStylesheet?.('/tidak-ada') ?? true) expect(page).toContain('/src/style.css')
    else expect(page).not.toContain('/src/style.css')
    expect(page).not.toContain('<script type="module" src="/src/')
  })
})

describe('spaPage', () => {
  it('gives a page outside the areas the SPA theme and stylesheet (a plugin\'s /activate, say)', async () => {
    const app = new Hono<Env>().use(renderer).get('/activate', c => spaPage(c, jsx('script', { src: '/x.js' }) as unknown as JSX.Element))
    const text = await (await app.request('/activate')).text()
    expect(text).toContain('/src/ui/style.css')
    expect(text).not.toContain('/src/style.css')
    expect(text).toContain("localStorage.getItem('theme')")
  })
})
