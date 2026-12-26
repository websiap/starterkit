import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { DEFAULT_BRAND, LEGACY_BRAND, brandTodo } from '@/features/infaqlink/brand'
import { putSetting } from '@/features/infaqlink/config'
import * as infaq from '@/features/infaqlink/server'
import type { Sql } from '@/features/infaqlink/sql'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { fakeDuitku, inDb, paid, pay, setBrand } from './testing'

const BASE = 'infaqlink_0003_brand_base'
const LEGACY_ASSETS = { logoUrl: '/infaqlink-logo.png', faviconUrl: '/dakwah-favicon.ico', touchIconUrl: '/dakwah-touch-icon.png' }
const SEED = { nameMain: 'Al-Huda', nameAccent: '', homeUrl: 'https://alhuda.example' }

/** A 0.1.0 database (an account, and what `fill` adds), then the update. */
async function updated(fill: (sql: Sql) => void = () => {}, account = true) {
  await inDb(async (sql, state) => {
    await state.storage.deleteAll()
    applyMigrations(state.storage, migrations.filter(m => m.name !== BASE))
    if (account) sql.exec("INSERT INTO users (username, password_hash, role) VALUES ('takmir', 'x', 'admin')")
    fill(sql)
    applyMigrations(state.storage)
  })
}
const brandOf = (BRAND?: string) => inDb((_, state) => infaq.brand(state, { ...env, ...(BRAND ? { BRAND } : {}) } as Cloudflare.Env))
const todoOf = (BRAND?: string) => inDb((_, state) => infaq.infaqSettings(state, { ...env, ...(BRAND ? { BRAND } : {}) } as Cloudflare.Env).todo)

afterEach(() => { vi.restoreAllMocks() })

describe('a new install', () => {
  it('carries nobody else’s name, address, email, or icon', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await brandOf()).toMatchObject({ ...DEFAULT_BRAND, homeUrl: '', donorEmail: '' })
    for (const path of ['/', '/links', '/api/infaq']) expect(await (await call(path)).text(), path).not.toMatch(/dakwah|infaq\.id|infaqlink-logo/i)
    for (const path of ['/favicon.ico', '/apple-touch-icon.png', '/api/brand/logo']) expect((await call(path)).headers.get('location'), path).toBe('/infaq-icon.png')
    for (const path of ['pengaturan', 'dashboard']) expect(await (await call(`/api/admin/${path}`, { cookie })).json(), path).toMatchObject({ todo: ['name', 'donorEmail'] })
  })

  it('takes what BRAND gives over the neutral defaults', async () => {
    expect(await brandOf(JSON.stringify(SEED))).toMatchObject({ ...DEFAULT_BRAND, ...SEED })
    expect(await todoOf(JSON.stringify(SEED))).toEqual(['donorEmail'])
  })

  it('sends Duitku no email of somebody else: other methods wait for the admin’s, QRIS sends none', async () => {
    const { cookie } = await bootstrapAdmin()
    const duitku = await fakeDuitku()
    const refused = await pay({ flow: 'pop' })
    expect(refused.status).toBe(503)
    expect(await refused.text()).toContain('pilih QRIS')
    expect(duitku).not.toHaveBeenCalled()
    await paid({ flow: 'qris' })
    expect(String(duitku.mock.calls[0]![1]!.body)).not.toContain('email')
    const saved = await call('/api/admin/pengaturan/brand', { method: 'POST', cookie, body: { ...DEFAULT_BRAND, nameMain: 'Al-Huda', donorEmail: 'bendahara@alhuda.example' } })
    expect(saved.status).toBe(200)
    await paid({ flow: 'pop' })
    expect(JSON.parse(String(duitku.mock.calls[1]![1]!.body))).toMatchObject({ email: 'bendahara@alhuda.example' })
    expect(await todoOf()).toEqual([])
  })

  it('does not show the admin’s email to readers', async () => {
    await setBrand({ donorEmail: 'bendahara@alhuda.example' })
    for (const path of ['/', '/api/infaq']) expect(await (await call(path)).text(), path).not.toContain('bendahara@')
  })
})

describe('a 0.1.0 install after the update', () => {
  it('without a saved brand: looks and pays as before, and is told what to fill in', async () => {
    await updated()
    expect(await brandOf()).toMatchObject({ ...LEGACY_BRAND, ...LEGACY_ASSETS })
    expect((await call('/favicon.ico')).headers.get('location')).toBe('/dakwah-favicon.ico')
    expect((await call('/api/brand/logo')).headers.get('location')).toBe('/infaqlink-logo.png')
    expect(await todoOf()).toEqual(['name', 'homeUrl', 'donorEmail'])
    const duitku = await fakeDuitku()
    await paid({ flow: 'pop' })
    expect(JSON.parse(String(duitku.mock.calls[0]![1]!.body))).toMatchObject({ email: 'donatur@infaq.id' })
  })

  it('with a saved brand, whole or in part: the old defaults fill the gaps', async () => {
    const whole = { ...LEGACY_BRAND, ...SEED, donorEmail: 'bendahara@alhuda.example' }
    await updated(sql => putSetting(sql, 'brand', JSON.stringify(whole)))
    expect(await brandOf()).toMatchObject({ ...whole, ...LEGACY_ASSETS })
    expect(await todoOf()).toEqual([])
    await updated(sql => putSetting(sql, 'brand', JSON.stringify({ nameMain: 'Al-Huda', nameAccent: '' })))
    expect(await brandOf()).toMatchObject({ ...LEGACY_BRAND, nameMain: 'Al-Huda', nameAccent: '' })
    expect(await todoOf()).toEqual(['homeUrl', 'donorEmail'])
  })

  it('with BRAND set: BRAND over the old defaults', async () => {
    await updated()
    expect(await brandOf(JSON.stringify(SEED))).toMatchObject({ ...LEGACY_BRAND, ...SEED, ...LEGACY_ASSETS })
    expect(await todoOf(JSON.stringify(SEED))).toEqual(['donorEmail'])
  })

  it('counts as old with payments or materials only, and as new when nobody ever used it', async () => {
    const at = Date.now()
    await updated(sql => sql.exec("INSERT INTO transactions (id, amount, flow, status, created_at, expires_at, updated_at) VALUES ('T', 5000, 'qris', 'paid', ?, ?, ?)", at, at, at), false)
    expect((await brandOf()).name).toBe('dakwah.id')
    await updated(sql => sql.exec("INSERT INTO links (id, title, url, created_at, updated_at) VALUES ('L', 'x', 'https://a.example', ?, ?)", at, at), false)
    expect((await brandOf()).name).toBe('dakwah.id')
    await updated(() => {}, false)
    expect((await brandOf()).name).toBe('Infaq')
  })
})

describe('brandTodo', () => {
  it('leaves dakwah.id itself alone once it has its own email', () => {
    expect(brandTodo({ ...LEGACY_BRAND, donorEmail: 'redaksi@dakwah.id' })).toEqual([])
  })
})
