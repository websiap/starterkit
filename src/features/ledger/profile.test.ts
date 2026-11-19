import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { LOGO_MAX_LENGTH, parseLogo, type BusinessProfile } from './profile'

let cookie: string

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
// A 1×1 transparent PNG.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

beforeEach(async () => { cookie = (await bootstrapAdmin()).cookie })

describe('parseLogo', () => {
  it('takes a PNG, JPEG, or WebP data URL, or null', () => {
    expect(parseLogo({ dataUrl: PIXEL })).toEqual({ dataUrl: PIXEL })
    expect(parseLogo({ dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' })).toMatchObject({ dataUrl: expect.any(String) })
    expect(parseLogo({ dataUrl: 'data:image/webp;base64,UklGRg==' })).toMatchObject({ dataUrl: expect.any(String) })
    expect(parseLogo({ dataUrl: null })).toEqual({ dataUrl: null })
  })

  it('refuses SVG, other types, non-base64, anything but a data URL, and a big one', () => {
    for (const bad of ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'data:text/html;base64,PGI+', 'data:image/png;base64,@@@', 'https://example.com/logo.png', '', 42, undefined]) {
      expect(parseLogo({ dataUrl: bad }), String(bad)).toMatchObject({ field: 'dataUrl' })
    }
    expect(parseLogo({ dataUrl: `data:image/png;base64,${'A'.repeat(LOGO_MAX_LENGTH)}` })).toMatchObject({ field: 'dataUrl' })
    expect(parseLogo(null)).toMatchObject({ error: 'Data tidak valid.' })
  })
})

describe('business profile', () => {
  it('is readable by any signed-in account and starts with the business name and nothing else', async () => {
    const member = await accountSession(cookie, 'staf')
    const { status, body } = await send<BusinessProfile>('/api/ledger/profile', 'GET', undefined, member)
    expect(status).toBe(200)
    expect(body).toMatchObject({ address: '', phone: '', email: '', npwp: '', bank: '', footer: '', logo: '' })
    expect(body.name.length).toBeGreaterThan(0)
    expect((await call('/api/ledger/profile')).status).toBe(401)
  })

  it('follows the profile settings, bank details and footer included', async () => {
    const saved = await send('/api/admin/settings/business', 'PUT', { changes: { 'business.address': 'Jl. Merdeka 1\nBandung', 'business.bank': 'BCA 123456 a.n. PT Maju', 'business.footer': 'Terima kasih' } })
    expect(saved.status).toBe(200)
    expect((await send<BusinessProfile>('/api/ledger/profile')).body).toMatchObject({ address: 'Jl. Merdeka 1\nBandung', bank: 'BCA 123456 a.n. PT Maju', footer: 'Terima kasih' })
  })
})

describe('business logo', () => {
  it('is set and removed by admins only, and shows in the profile', async () => {
    const member = await accountSession(cookie, 'staf')
    expect((await send('/api/admin/ledger/logo', 'PUT', { dataUrl: PIXEL }, member)).status).toBe(403)

    const set = await send<BusinessProfile>('/api/admin/ledger/logo', 'PUT', { dataUrl: PIXEL })
    expect(set).toMatchObject({ status: 200, body: { logo: PIXEL } })
    expect((await send<BusinessProfile>('/api/ledger/profile', 'GET', undefined, member)).body.logo).toBe(PIXEL)

    const replaced = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    expect((await send<BusinessProfile>('/api/admin/ledger/logo', 'PUT', { dataUrl: replaced })).body.logo).toBe(replaced)
    expect((await send<BusinessProfile>('/api/admin/ledger/logo', 'PUT', { dataUrl: null })).body.logo).toBe('')
    expect((await send<BusinessProfile>('/api/ledger/profile')).body.logo).toBe('')
  })

  it('refuses a bad image and keeps the old one', async () => {
    await send('/api/admin/ledger/logo', 'PUT', { dataUrl: PIXEL })
    expect(await send('/api/admin/ledger/logo', 'PUT', { dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })).toMatchObject({ status: 400, body: { field: 'dataUrl' } })
    expect((await send<BusinessProfile>('/api/ledger/profile')).body.logo).toBe(PIXEL)
  })
})
