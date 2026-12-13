import { beforeEach, describe, expect, it } from 'vitest'
import type { OrderWhatsapp, WhatsappTemplate } from './whatsapp'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/whatsapp-templates'
const list = async () => (await call(API, { cookie: admin })).json<WhatsappTemplate[]>()

describe('Template WhatsApp', () => {
  it('starts with default templates; adds, edits, and deletes', async () => {
    const defaults = await list()
    expect(defaults.map((t) => t.name)).toEqual(['Konfirmasi Pesanan', 'Info Pembayaran', 'Info Pengiriman', 'Terima Kasih'])
    expect((await call(API, { method: 'POST', cookie: admin, body: { name: '', body: 'x' } })).status).toBe(422)
    const added = await (await call(API, { method: 'POST', cookie: admin, body: { name: 'Promo', body: 'Halo {{ customer_name }}' } })).json<WhatsappTemplate>()
    expect(added).toMatchObject({ name: 'Promo', body: 'Halo {{ customer_name }}' })
    expect((await list()).at(-1)!.name).toBe('Promo')
    expect((await call(`${API}/${added.id}`, { method: 'PUT', cookie: admin, body: { name: 'Promo Akhir Tahun', body: 'Diskon!' } })).status).toBe(200)
    expect((await list()).at(-1)).toMatchObject({ name: 'Promo Akhir Tahun', body: 'Diskon!' })
    expect((await call(`${API}/${added.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${added.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await list()).length).toBe(4)
    expect((await call(API)).status).toBe(401)
  })

  it("fills each template for an order, for the buyer and the dropshipper", async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await call(API, { method: 'POST', cookie: admin, body: { name: 'Cek', body: '{{ customer_name }} #{{ order_id }} {{ order_link }} oleh {{ staff_name }} {{ salah }}' } })
    const response = await call(`/api/admin/shopkit/orders/${placed.number}/whatsapp`, { cookie: admin })
    expect(response.status).toBe(200)
    const wa = await response.json<OrderWhatsapp>()
    expect(wa.buyer).toEqual({ name: 'Budi', phone: '0812 3456 7890' })
    expect(wa.dropshipper).toBeNull()
    expect(wa.messages.at(-1)).toMatchObject({ name: 'Cek', text: `Budi #${placed.number} ${ORIGIN}/invoice/${placed.number}?s=${placed.secret} oleh owner {{ salah }}` })
    expect(wa.messages[0]!.text).toContain(placed.number)
    expect((await call('/api/admin/shopkit/orders/TB-0/whatsapp', { cookie: admin })).status).toBe(404)
  })
})
