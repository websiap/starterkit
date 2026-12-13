import { beforeEach, describe, expect, it } from 'vitest'
import type { AdminOrder } from './order'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const page = (query: string, cookie = admin) => call(`/admin/order/print?${query}`, { cookie })
const detail = async (number: string) => (await call(`/api/admin/shopkit/orders/${number}`, { cookie: admin })).json<AdminOrder>()

describe('print pages', () => {
  it('need a staff session', async () => {
    const response = await call('/admin/order/print?type=invoice&n=TB-1')
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toContain('/login')
  })

  it('print an invoice, a packing slip, and a thermal invoice for one or many orders', async () => {
    const store = await readyStore(admin, 20)
    const first = await store.order(2)
    const second = await store.order(1)
    await call(`/api/admin/shopkit/orders/${first.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })
    await call(`/api/admin/shopkit/orders/${first.number}/shipping`, { method: 'POST', cookie: admin, body: { action: 'ship', courier: 'JNE', resi: 'RESI777', items: null } })

    const invoice = await page(`type=invoice&n=${first.number}&n=${second.number}&n=TB-000`)
    expect(invoice.status).toBe(200)
    expect(invoice.headers.get('Content-Type')).toContain('text/html')
    const html = await invoice.text()
    for (const text of [first.number, second.number, 'Budi', 'Kaos', 'Rp100.000', 'Terbayar', 'Belum Dibayar']) expect(html).toContain(text)

    const slip = await (await page(`type=slip&n=${first.number}`)).text()
    for (const text of ['Jl. Mawar 1', 'Karang Pilang', '60221', 'JNE', 'RESI777', '2 ×']) expect(slip).toContain(text)
    expect(slip).not.toContain('Rp100.000')

    const thermal = await (await page(`type=thermal&n=${second.number}`)).text()
    expect(thermal).toContain(second.number)

    expect((await page('type=poster&n=' + first.number)).status).toBe(404)
    expect((await page('type=invoice&n=TB-000')).status).toBe(404)
    expect((await detail(first.number)).printed).toEqual({ invoice: false, slip: false, thermal: false })
  })

  it('keeps print marks that staff set and clear', async () => {
    const store = await readyStore(admin, 20)
    const placed = await store.order(1)
    const mark = (body: unknown) => call('/api/admin/shopkit/orders/print-marks', { method: 'POST', cookie: admin, body })
    expect((await mark({ numbers: [placed.number], kind: 'slip', printed: true })).status).toBe(200)
    expect((await detail(placed.number)).printed).toEqual({ invoice: false, slip: true, thermal: false })
    expect((await mark({ numbers: [placed.number], kind: 'slip', printed: false })).status).toBe(200)
    expect((await detail(placed.number)).printed.slip).toBe(false)
    expect((await mark({ numbers: [placed.number], kind: 'label', printed: true })).status).toBe(400)
    expect((await mark({ numbers: [], kind: 'slip', printed: true })).status).toBe(400)
  })
})
