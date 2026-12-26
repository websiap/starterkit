import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEGACY_BRAND } from '@/features/infaqlink/brand'
import { createLink, updateLink } from '@/features/infaqlink/links'
import { applyCallback } from '@/features/infaqlink/payments'
import { checkHosts, linkHost } from '@/features/infaqlink/targets'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { fakeDuitku, inDb, paid, pay, setBrand } from './testing'

const HOME = 'https://www.dakwah.id'
type Target = { state: string; url?: string; param?: string | null }
const viaApi = async (query: string) => (await (await call(`/api/infaq?${query}`)).json<{ target: Target }>()).target
const forLink = (link: string) => viaApi(`link=${encodeURIComponent(link)}`)
const material = (id: string, url: string, active = true) => inDb(sql => { createLink(sql, { id, title: `Materi ${id}`, url }); if (!active) updateLink(sql, id, { active }) })
const status = async (id: string) => (await call(`/api/payment-status/${id}`)).json<{ status: string; link: string }>()

afterEach(() => { vi.restoreAllMocks() })

describe('an address from outside (?link=)', () => {
  beforeEach(() => setBrand({ homeUrl: HOME, donorEmail: 'bendahara@example.org' }))

  it('keeps old links to the home site working, with and without www', async () => {
    for (const link of [`${HOME}/a.pdf`, 'https://dakwah.id/a.pdf', 'http://www.dakwah.id/a?x=1&y=2#z', 'https://WWW.Dakwah.ID/a.pdf', 'https://www.dakwah.id:443/a', `${HOME}/a b.pdf`])
      expect(await forLink(link), link).toMatchObject({ state: 'open', param: link, url: link })
    await setBrand({ homeUrl: 'https://dakwah.id' })
    expect(await forLink(`${HOME}/a.pdf`)).toMatchObject({ url: `${HOME}/a.pdf` })
  })

  it.each([
    'https://evil.example/', 'https://www.dakwah.id@evil.example/', 'https://www.dakwah.id:x@evil.example/', 'https://@www.dakwah.id/', 'https://user@www.dakwah.id/',
    'https://www.dakwah.id:8443/', 'https://www.dakwah.id./', 'https://www.dakwah.id.evil.example/', 'https://evil.example/www.dakwah.id', 'https://sub.dakwah.id/',
    'https://evil.example\\@www.dakwah.id/', 'https:\\\\evil.example', '//evil.example', '//www.dakwah.id', '/\\evil.example', 'https:evil.example', 'https:/evil.example', 'https:///evil.example',
    'https://evil.example\t.www.dakwah.id/', 'ht\ntps://evil.example', 'https://dаkwah.id/', 'https://xn--dkwah-3ve.id/', 'https://evil.example?https://www.dakwah.id', 'https://evil.example#@www.dakwah.id/',
    'javascript:alert(1)', 'data:text/html,x', 'www.dakwah.id/a', '',
  ])('goes home for %j, on the page, in the API, and in a payment', async link => {
    expect(await forLink(link)).toMatchObject({ state: 'open', param: null, url: HOME })
    const page = await (await call(`/?link=${encodeURIComponent(link)}`)).text()
    const data = JSON.parse(/<script id="infaq-data"[^>]*>(.*?)<\/script>/s.exec(page)![1]!) as { target: Target }
    expect(data.target).toMatchObject({ param: null, url: HOME })
    await fakeDuitku()
    const t = await paid({ link })
    expect(t).toMatchObject({ target_url: HOME, link_id: null })
    expect((await status(t.id)).link).toBe(HOME)
  })

  it('reads one parameter when there are two', async () => {
    const good = encodeURIComponent(`${HOME}/a`), evil = encodeURIComponent('https://evil.example/')
    expect(await viaApi(`link=${good}&link=${evil}`)).toMatchObject({ url: `${HOME}/a` })
    expect(await viaApi(`link=${evil}&link=${good}`)).toMatchObject({ url: HOME })
  })

  it('allows the address of an active material, exactly, and refuses an archived one', async () => {
    await material('OPEN', 'https://drive.example/file/1')
    await material('SHUT', 'https://drive.example/file/2', false)
    await material('SHUT-HOME', `${HOME}/tutup.pdf`, false)
    expect(await forLink('https://drive.example/file/1')).toMatchObject({ url: 'https://drive.example/file/1' })
    for (const link of ['https://drive.example/file/3', 'https://drive.example/file/2', `${HOME}/tutup.pdf`]) expect(await forLink(link), link).toMatchObject({ param: null, url: HOME })
    await fakeDuitku()
    expect(await paid({ link: 'https://drive.example/file/1' })).toMatchObject({ link_id: 'OPEN', target_url: 'https://drive.example/file/1' })
    expect(await paid({ link: `${HOME}/tutup.pdf` })).toMatchObject({ link_id: null, target_url: HOME })
  })

  it('allows the hosts the admin listed, and only the admin lists them', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await forLink('https://arsip.example.org/x')).toMatchObject({ param: null })
    expect((await call('/api/admin/pengaturan/situs', { method: 'POST', body: { hosts: 'evil.example' } })).status).toBe(401)
    const saved = await call('/api/admin/pengaturan/situs', { method: 'POST', cookie, body: { hosts: 'https://Arsip.example.org/folder/\n\n contoh.id \ncontoh.id' } })
    expect(await saved.json()).toEqual({ ok: true, hosts: ['arsip.example.org', 'contoh.id'] })
    expect(await (await call('/api/admin/pengaturan', { cookie })).json()).toMatchObject({ hosts: ['arsip.example.org', 'contoh.id'] })
    for (const link of ['https://arsip.example.org/x', 'https://www.contoh.id/x']) expect(await forLink(link), link).toMatchObject({ url: link })
    for (const link of ['https://lain.arsip.example.org/x', 'https://example.org/x', 'https://arsip.example.org:444/x']) expect(await forLink(link), link).toMatchObject({ param: null })
    expect((await call('/api/admin/pengaturan/situs', { method: 'POST', cookie, body: { hosts: '*.contoh.id' } })).status).toBe(400)
  })

  it('does not lead away from the status page of a payment stored by 0.1.0 with a foreign address', async () => {
    const { cookie } = await bootstrapAdmin()
    const now = Date.now()
    const row = (id: string, target_url: string) => ({ id, target_url, amount: 5000, flow: 'qris', status: 'paid', created_at: now, expires_at: now, paid_at: now, updated_at: now })
    await call('/api/admin/import', { method: 'POST', cookie, body: { transactions: [row('OLD1', 'https://evil.example/'), row('OLD2', `${HOME}/a.pdf`)] } })
    expect((await status('OLD1')).link).toBe(HOME)
    expect((await status('OLD2')).link).toBe(`${HOME}/a.pdf`)
  })

  it('stores nothing and offers nothing when the site has no home address', async () => {
    await setBrand({ homeUrl: '', donorEmail: 'bendahara@example.org' })
    await fakeDuitku()
    expect(await forLink('https://evil.example/')).toMatchObject({ param: null, url: '' })
    expect((await status((await paid({ link: 'https://evil.example/' })).id)).link).toBe('')
  })
})

describe('host names', () => {
  it('compares without www, but keeps ports, subdomains, and short names apart', () => {
    expect(linkHost('https://www.contoh.id/x')).toBe('contoh.id')
    expect(linkHost('https://www.id/x')).toBe('www.id')
    expect(linkHost('http://localhost:5182/x')).toBe('localhost:5182')
    expect(linkHost('https://münchen.example/')).toBe('xn--mnchen-3ya.example')
  })
  it('refuses lines that are not a site', () => {
    for (const bad of ['*.contoh.id', 'contoh', 'a@contoh.id', 'contoh.id\\x', 'dua kata.id', 'javascript:alert(1)']) expect(() => checkHosts(bad), bad).toThrow('bukan nama situs')
    expect(checkHosts('')).toEqual([])
  })
})

describe('an archived material', () => {
  const URL_ = 'https://drive.example/khutbah.pdf'
  const archive = (active: boolean, cookie: string) => call('/api/admin/materi/KHUTBAH', { method: 'PATCH', cookie, body: { active } })
  beforeEach(() => material('KHUTBAH', URL_))

  it('is closed for readers, its address is not given away, and it opens again', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await (await call('/l/KHUTBAH')).text()).toContain(URL_)
    await archive(false, cookie)
    const page = await call('/l/KHUTBAH')
    expect(page.status).toBe(404)
    const html = await page.text()
    expect(html).toContain('"state":"closed"')
    expect(html).not.toContain(URL_)
    for (const path of ['/api/links/KHUTBAH', '/api/infaq?id=KHUTBAH', '/api/links']) expect(await (await call(path)).text(), path).not.toContain(URL_)
    await archive(true, cookie)
    expect(await viaApi('id=KHUTBAH')).toMatchObject({ state: 'open', url: URL_ })
  })

  it('takes no payment and no voucher', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/voucher', { method: 'POST', cookie, body: { code: 'TIM-IT', maxUses: 1 } })
    await archive(false, cookie)
    const duitku = await fakeDuitku()
    for (const body of [{ flow: 'qris' }, { flow: 'pop' }, { flow: 'voucher', voucherCode: 'TIM-IT' }]) {
      const response = await pay({ ...body, linkId: 'KHUTBAH', link: URL_ })
      expect(response.status).toBe(410)
      expect(await response.text()).toContain('sudah ditutup')
    }
    expect(duitku).not.toHaveBeenCalled()
    expect(await inDb(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM transactions').one().n)).toBe(0)
  })

  it('stays reachable for who paid, also when the money arrives after the archiving', async () => {
    const { cookie } = await bootstrapAdmin()
    await fakeDuitku()
    const before = await paid({ linkId: 'KHUTBAH' }), late = await paid({ linkId: 'KHUTBAH' })
    const settle = (id: string) => inDb(sql => { applyCallback(sql, { merchantOrderId: id, amount: '10000', resultCode: '00', raw: {} }) })
    await settle(before.id)
    await archive(false, cookie)
    expect(await status(before.id)).toMatchObject({ status: 'paid', link: URL_ })
    expect(await status(late.id)).toMatchObject({ status: 'pending', link: '' })
    await settle(late.id)
    expect(await status(late.id)).toMatchObject({ status: 'paid', link: URL_ })
  })

  it('the material decides the address, not what the browser sends with its id', async () => {
    await setBrand({ homeUrl: LEGACY_BRAND.homeUrl })
    await fakeDuitku()
    expect(await paid({ linkId: 'KHUTBAH', link: 'https://evil.example/' })).toMatchObject({ link_id: 'KHUTBAH', target_url: URL_ })
    expect(await paid({ linkId: 'UNKNOWN', link: 'https://evil.example/' })).toMatchObject({ link_id: null, target_url: LEGACY_BRAND.homeUrl })
  })
})
