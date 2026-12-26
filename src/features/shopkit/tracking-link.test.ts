import { beforeEach, describe, expect, it } from 'vitest'
import type { AdminOrder, OrderCreated, StoreInvoice } from './order'
import { readyStore } from './order.sample'
import { orderVariables } from './templates'
import type { Courier } from './shipping'
import { KNOWN_COURIERS, trackingLink } from './tracking-link'
import { bootstrapAdmin, call } from '../../../tests/helpers'

describe('trackingLink', () => {
  // Every courier's own site was opened with this made-up number on 2026-12-27; `null`: its site does not read a number
  // from the address, so the link opens the page where the buyer types it.
  const NUMBER = 'CONTOH 12/3&4', E = 'CONTOH%2012%2F3%264'
  it.each([
    ['JNE', ['JNE REG', 'jne yes', 'JNE Trucking'], 'https://www.jne.co.id/tracking-package', false],
    ['J&T', ['J&T EZ', 'j & t express', 'JNT', 'J&T Express'], `https://www.jet.co.id/track?bills=${E}`, true],
    ['SiCepat', ['SiCepat REG', 'Si Cepat Best', 'SICEPAT'], 'https://www.sicepat.com/checkAwb', false],
    ['AnterAja', ['Anteraja Reguler', 'Anter Aja'], `https://anteraja.id/id/tracking/${E}`, true],
    ['Pos Indonesia', ['Pos Reguler', 'POS', 'PT Pos Indonesia'], `https://www.posindonesia.co.id/id/tracking/${E}`, true],
    ['TIKI', ['Tiki ONS'], `https://www.tiki.id/id/track/${E}`, true],
    ['Ninja', ['Ninja Xpress', 'Ninja Van Standard'], `https://www.ninjaxpress.co/id-id/tracking?id=${E}`, true],
    ['Lion Parcel', ['Lion Parcel REGPACK', 'Lion'], `https://lionparcel.com/track/stt?q=${E}`, true],
    ['SPX', ['SPX Standard', 'Shopee Express', 'Shopee Xpress Hemat'], `https://spx.co.id/track?${E}`, true],
    ['ID Express', ['IDExpress', 'ID Express Standard'], `https://idexpress.com/lacak-paket?waybillNo=${E}`, true],
    ['Wahana', ['Wahana Tarif Normal'], 'https://www.wahana.com/#lacakkiriman', false],
  ])('%s, with and without a service', (name, spellings, url, direct) => {
    for (const courier of [name, ` ${name.toLowerCase()} `, ...spellings]) expect(trackingLink(courier, NUMBER, []), courier).toEqual({ url, direct })
  })

  it('knows no other courier, and no link without a resi', () => {
    // J&T Cargo is another company with its own site.
    for (const courier of ['Kurir Toko', 'Gojek', 'J&T Cargo', 'JNT Cargo', 'Posko', 'Jnexpress', 'Ambil di Pos', '']) expect(trackingLink(courier, 'X1', []), courier).toBeNull()
    expect(trackingLink('JNE', ' ', [])).toBeNull()
    expect(KNOWN_COURIERS).toHaveLength(11)
  })

  it('an own courier’s address wins, for a shipment with that courier’s name', () => {
    const own = [{ name: 'JNE Toko', url: 'https://contoh.id/lacak?resi={{ tracking_code }}&n={{tracking_code}}' }, { name: 'JNE', url: 'https://contoh.id/jne' }]
    expect(trackingLink('jne  toko', 'A/1', own)).toEqual({ url: 'https://contoh.id/lacak?resi=A%2F1&n=A%2F1', direct: true })
    expect(trackingLink('JNE', 'A/1', own)).toEqual({ url: 'https://contoh.id/jne', direct: false })
    expect(trackingLink('JNE REG', 'A/1', own)).toEqual({ url: 'https://www.jne.co.id/tracking-package', direct: false })
    // `$&` in a number is text, not a replacement pattern.
    expect(trackingLink('JNE Toko', '$&', own)!.url).toBe('https://contoh.id/lacak?resi=%24%26&n=%24%26')
  })
})

describe('Lacak on orders', () => {
  let admin = ''
  beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
  const C = '/api/admin/shopkit/couriers'
  const post = (o: OrderCreated, path: string, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/${path}`, { method: 'POST', cookie: admin, body })
  const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()

  it('keeps a courier’s Alamat lacak, and refuses one that is not https', async () => {
    const { courier } = await readyStore(admin)
    expect(courier.trackingUrl).toBe('')
    const save = (trackingUrl: unknown) => call(`${C}/${courier.id}`, { method: 'PUT', cookie: admin, body: { ...courier, trackingUrl } })
    for (const bad of ['http://contoh.id/x', 'javascript:alert(1)', 'contoh.id', 'https://', `https://contoh.id/${'x'.repeat(300)}`, 5]) {
      const response = await save(bad)
      expect(response.status, String(bad)).toBe(422)
      expect((await response.json<{ errors: Record<string, string> }>()).errors.trackingUrl).toBe(typeof bad === 'string' && bad.length > 300 ? 'Alamat lacak paling banyak 300 karakter.' : 'Alamat lacak harus diawali https://.')
    }
    expect((await save(' https://contoh.id/lacak?resi={{ tracking_code }} ')).status).toBe(200)
    expect((await (await call(`${C}/${courier.id}`, { cookie: admin })).json<Courier>()).trackingUrl).toBe('https://contoh.id/lacak?resi={{ tracking_code }}')
  })

  it('two shipments and a return have their own links for buyer and staff', async () => {
    const { courier, order } = await readyStore(admin)
    await call(`${C}/${courier.id}`, { method: 'PUT', cookie: admin, body: { ...courier, trackingUrl: 'https://contoh.id/lacak?resi={{ tracking_code }}' } })
    const placed = await order(3)
    await post(placed, 'payment', { action: 'paid' })
    const vars = async () => orderVariables(await detail(placed), { origin: 'https://toko.example', timeZone: 'Asia/Jakarta', staffName: '' })
    expect((await vars()).tracking_link).toBe('')
    await post(placed, 'shipping', { action: 'ship', courier: 'J&T EZ', resi: 'CONTOH1', items: [{ position: 0, qty: 1 }] })
    expect((await vars()).tracking_link).toBe('https://www.jet.co.id/track?bills=CONTOH1')
    await post(placed, 'shipping', { action: 'ship', courier: 'Kurir Kota', resi: 'KK 2', items: [{ position: 0, qty: 1 }] })
    const links = [{ url: 'https://www.jet.co.id/track?bills=CONTOH1', direct: true }, { url: 'https://contoh.id/lacak?resi=KK%202', direct: true }]
    expect((await detail(placed)).shipments.map((s) => s.track)).toEqual(links)
    expect((await (await call(`/api/shopkit/invoice/${placed.number}?s=${placed.secret}`)).json<StoreInvoice>()).shipments.map((s) => s.track)).toEqual(links)
    const html = await (await call(`/invoice/${placed.number}?s=${placed.secret}`)).text()
    for (const { url } of links) expect(html).toContain(`<a href="${url}" target="_blank" rel="noopener noreferrer"`)
    expect((await vars()).tracking_link).toBe(links[1]!.url)

    // Shipped without a resi: nothing to follow.
    await post(placed, 'shipping', { action: 'ship', courier: 'JNE', resi: '', items: null })
    expect((await detail(placed)).shipments[2]!.track).toBeNull()
    expect((await vars()).tracking_link).toBe('')

    await post(placed, 'shipping', { action: 'return', courier: 'JNE', resi: 'R1', note: '', items: [{ position: 0, qty: 1 }] })
    expect((await detail(placed)).return!.track).toEqual({ url: 'https://www.jne.co.id/tracking-package', direct: false })
  })

  it('a courier whose site takes no number: the page, with the number copied', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await post(placed, 'payment', { action: 'paid' })
    await post(placed, 'shipping', { action: 'ship', courier: 'JNE REG', resi: 'CONTOH1', items: null })
    const html = await (await call(`/invoice/${placed.number}?s=${placed.secret}`)).text()
    expect(html).toContain('<a href="https://www.jne.co.id/tracking-package" target="_blank" rel="noopener noreferrer" data-copy="CONTOH1"')
    expect(html).toContain('Lacak menyalin nomor resi. Tempel di halaman kurir.')
  })
})
