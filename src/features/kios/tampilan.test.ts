import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { MESSAGES, type Profile } from './contract'
import { PROFILE_MESSAGES } from './profile'
import { forgetStorefront } from './public-cache'
import { DEFAULT_THEME, PRESETS, THEME_MESSAGES, themeStyle, type Theme } from './theme'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// TC-23: saved appearance shows on the storefront; a colour or preset outside the allowed values is refused.
let admin = ''
beforeEach(async () => { forgetStorefront(); admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/kios/tampilan'
const KEY = (n: string) => `m-${n.repeat(16)}.webp`
const profile = (changes: Record<string, unknown> = {}, theme: Partial<Theme> | Record<string, unknown> = {}) =>
  ({ name: 'Dina Pratiwi', about: 'Resep hemat.', avatarKey: '', bannerKey: '', social: {}, ...changes, theme: { ...DEFAULT_THEME, ...theme } })
const save = (body: unknown, cookie = admin) => call(API, { method: 'PUT', cookie, body })
const html = async (path = '/') => (await call(path, { headers: { 'Content-Type': 'text/html' } })).text()
const refused = async (body: unknown) => { const r = await save(body); expect(r.status).toBe(422); return (await r.json<{ error: string }>()).error }

describe('appearance (TC-23)', () => {
  it('starts with the default theme', async () => {
    const read = await (await call(API, { cookie: admin })).json<Profile>()
    expect(read).toEqual({ name: '', about: '', avatarKey: '', bannerKey: '', social: [], theme: DEFAULT_THEME })
  })

  it('saves the profile, social links, and theme, and the storefront shows them', async () => {
    const theme = { ...PRESETS.malam.colors, preset: 'malam', background: 'atas', buttonStyle: 'tegas', buttonShape: 'pil', font: 'serif' }
    const response = await save(profile({ avatarKey: KEY('ab'), social: { youtube: 'https://youtube.com/@dina', instagram: ' https://instagram.com/dina ', email: 'dina@contoh.id', tiktok: '' } }, theme))
    expect(response.status).toBe(200)
    const saved = await response.json<Profile>()
    // Kept in the fixed order of the networks, empty ones left out.
    expect(saved.social).toEqual([{ kind: 'instagram', url: 'https://instagram.com/dina' }, { kind: 'youtube', url: 'https://youtube.com/@dina' }, { kind: 'email', url: 'dina@contoh.id' }])
    expect(saved.theme).toMatchObject(theme)
    const page = await html()
    expect(page).toContain('<html lang="id" class="k-btn-tegas"')
    expect(page).toContain(`style="${themeStyle(saved.theme).replace(/'/g, '&#39;').replace(/"/g, '&quot;')}"`)
    expect(page).toContain('--k-bg:#15181d')
    expect(page).toContain('--k-bg-angle:0deg')
    expect(page).toContain('--k-radius:999px')
    expect(page).toContain('Kios Serif')
    expect(page).toContain('<h1>Dina Pratiwi</h1>')
    expect(page).toContain(`src="/media/${KEY('ab')}"`)
    expect(page).toContain('href="https://instagram.com/dina"')
    expect(page).toContain('href="mailto:dina@contoh.id"')
    expect(page).toContain('aria-label="YouTube"')
    // The 404 page wears the theme too.
    expect(await html('/h/tidak-ada')).toContain('class="k-btn-tegas"')
  })

  it('shows a background image and a flat background', async () => {
    await save(profile({}, { background: 'gambar', bgImageKey: KEY('cd') }))
    expect(await html()).toContain(`--k-bg-image:url(&quot;/media/${KEY('cd')}&quot;)`)
    forgetStorefront()
    await save(profile({}, { background: 'polos', bg: '#ffffff', bg2: '#000000', preset: 'custom' }))
    expect(await html()).toContain('--k-bg:#ffffff;--k-bg2:#ffffff')
  })

  it('refuses a colour, preset, or option outside the allowed values', async () => {
    for (const color of ['red', '#fff', '#12345g', 'url(x)', '#ffffff;x', ''])
      expect(await refused(profile({}, { button: color })), color).toBe(THEME_MESSAGES.color)
    for (const preset of ['pelangi', '', 'toString', '__proto__'])
      expect(await refused(profile({}, { preset })), preset).toBe(THEME_MESSAGES.preset)
    for (const option of [{ background: 'video' }, { buttonStyle: 'special' }, { buttonShape: 'bulat' }, { font: 'comic' }, { font: 'constructor' }])
      expect(await refused(profile({}, option)), JSON.stringify(option)).toBe(THEME_MESSAGES.option)
    expect(await refused(profile({}, { background: 'gambar', bgImageKey: '' }))).toBe(THEME_MESSAGES.bgImage)
    expect(await refused(profile({}, { bgImageKey: '../x.png' }))).toBe(THEME_MESSAGES.bgImage)
    expect(await refused({ ...profile(), theme: undefined })).toBe(THEME_MESSAGES.color)
  })

  it('refuses a long name or about, a bad link, and an unknown network', async () => {
    expect(await refused(profile({ name: 'x'.repeat(81) }))).toBe(PROFILE_MESSAGES.name)
    expect(await refused(profile({ about: 'x'.repeat(301) }))).toBe(PROFILE_MESSAGES.about)
    expect(await refused(profile({ social: { instagram: 'instagram.com/dina' } }))).toBe(MESSAGES.url)
    expect(await refused(profile({ social: { website: 'javascript:alert(1)' } }))).toBe(MESSAGES.url)
    expect(await refused(profile({ social: { email: 'dina' } }))).toBe(PROFILE_MESSAGES.email)
    expect(await refused(profile({ social: { myspace: 'https://myspace.com/x' } }))).toBe(PROFILE_MESSAGES.social)
    expect(await refused(profile({ avatarKey: 'd-' + 'ab'.repeat(16) }))).toBe(PROFILE_MESSAGES.image)
  })

  it('deletes replaced images that nothing else uses', async () => {
    for (const key of [KEY('a1'), KEY('b2')]) await env.FILES.put(key, new Uint8Array([1]))
    await save(profile({ avatarKey: KEY('a1'), bannerKey: KEY('b2') }))
    await save(profile({ avatarKey: KEY('a1') }))
    await new Promise((resolve) => setTimeout(resolve, 50)) // deleted after the answer (waitUntil)
    expect(await env.FILES.head(KEY('b2'))).toBeNull()
    expect(await env.FILES.head(KEY('a1'))).not.toBeNull()
  })

  it('is for admins only (TC-20)', async () => {
    expect((await call(API)).status).toBe(401)
    expect((await save(profile(), '')).status).toBe(401)
    const member = await accountSession(admin, 'anggota')
    expect((await call(API, { cookie: member })).status).toBe(403)
    expect((await save(profile(), member)).status).toBe(403)
  })
})
