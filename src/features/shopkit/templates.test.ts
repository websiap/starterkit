import { describe, expect, it } from 'vitest'
import type { AdminOrder } from './order'
import { orderVariables, renderOrderTemplate, renderTemplate, type TemplateContext } from './templates'

describe('renderTemplate', () => {
  it('fills {{ variable }} with or without spaces and leaves unknown names as typed', () => {
    const vars = { customer_name: 'Rina', order_id: 'TB-1' }
    expect(renderTemplate('Halo {{ customer_name }}, order {{order_id}} / {{  order_id  }}.', vars)).toBe('Halo Rina, order TB-1 / TB-1.')
    expect(renderTemplate('{{ unknown }} {{customer_name', vars)).toBe('{{ unknown }} {{customer_name')
    expect(renderTemplate('{{ CUSTOMER_NAME }}', vars)).toBe('Rina')
  })

  it('escapes values for HTML when asked, never the template itself', () => {
    expect(renderTemplate('<b>{{ customer_name }}</b>', { customer_name: 'A & <B>' }, { html: true })).toBe('<b>A &amp; &lt;B&gt;</b>')
    expect(renderTemplate('<p>{{ products }}</p>', { products: '1 x Kaos\n2 x Topi' }, { html: true })).toBe('<p>1 x Kaos<br>2 x Topi</p>')
  })
})

const order = (patch: Partial<AdminOrder> = {}): AdminOrder => ({
  number: 'TB-261213000006', invoiceUrl: '/invoice/TB-261213000006?s=abc', createdAt: Date.UTC(2026, 11, 13, 4, 24), expiresAt: null, paidAt: null,
  paymentStatus: 'unpaid', shippingStatus: 'unshipped', stockStatus: 'reduced', paymentMethod: 'transfer',
  buyer: { name: 'Rina Wati Sari', email: 'rina@example.com', phone: '0816 7777 8888', newsletter: false }, customer: null, dropshipper: null,
  address: { district: '35.78.01', line: 'Jl. Kenanga 8', region: 'Karang Pilang, Kota Surabaya, Jawa Timur', postalCode: '60221' },
  shipping: { name: 'Kurir Toko', estimate: '1 hari', cost: 10_000, grams: 1_250, pickup: false },
  note: 'Bungkus rapi', staffNote: '', refundReason: null,
  items: [
    { position: 0, shipped: 0, productCode: 'P-1', name: 'Kaos', variant: 'M, Hitam', sku: '', image: null, qty: 2, price: 50_000, compareAt: null, cost: null, grams: 1000, subtotal: 100_000 },
    { position: 1, shipped: 0, productCode: 'P-2', name: 'Stiker', variant: '', sku: '', image: null, qty: 1, price: 0, compareAt: null, cost: null, grams: 250, subtotal: 0 },
  ],
  subtotal: 100_000, discount: 20_000,
  discounts: [{ name: 'Buka Toko', code: 'BUKA10', amount: 10_000, shipping: false }, { name: 'Gratis Ongkir', code: '', amount: 10_000, shipping: true }],
  uniqueCode: 111, total: 90_111, profit: { total: 0, missingCost: 2 }, payments: [], shipments: [], events: [],
  printed: { invoice: false, slip: false, thermal: false }, ...patch,
} as AdminOrder)
const ctx: TemplateContext = { origin: 'https://toko.example', timeZone: 'Asia/Jakarta', staffName: 'Andi' }

describe('orderVariables', () => {
  it("gives Berdu's order variables", () => {
    const v = orderVariables(order(), ctx)
    expect(v).toMatchObject({
      customer_name: 'Rina Wati Sari', customer_email: 'rina@example.com', phone: '0816 7777 8888',
      order_id: 'TB-261213000006', order_date: '13 Desember 2026', order_time: '11.24',
      order_link: 'https://toko.example/invoice/TB-261213000006?s=abc', confirm_payment_link: 'https://toko.example/invoice/TB-261213000006?s=abc',
      order_price: 'Rp90.111', payment_method: 'Transfer Bank', payment_status: 'Belum Dibayar', processing_fee: 'Rp111',
      products: '2 x Kaos (M, Hitam)\n1 x Stiker', products_with_total: '2 x Kaos (M, Hitam) = Rp100.000\n1 x Stiker = Rp0',
      products_total: 'Rp100.000', products_minus_discounts: 'Rp90.000',
      product_1: '2 x Kaos (M, Hitam)', product_1_name: 'Kaos', product_1_variation: 'M, Hitam', product_1_count: '2', product_1_price: 'Rp50.000', product_1_total: 'Rp100.000',
      product_2_name: 'Stiker', product_2_variation: '',
      discounts: 'Buka Toko (BUKA10): −Rp10.000\nGratis Ongkir: −Rp10.000', discounts_total: 'Rp20.000',
      discount_1_name: 'Buka Toko', discount_1_total: 'Rp10.000', discount_2_name: 'Gratis Ongkir', discount_shipping_total: 'Rp10.000',
      shipping_cost: 'Rp10.000', shipping_method: 'Kurir Toko', shipping_status: 'Belum Dikirim',
      shipping_firstname: 'Rina', shipping_lastname: 'Wati Sari', shipping_phone: '0816 7777 8888',
      shipping_province: 'Jawa Timur', shipping_city: 'Kota Surabaya', shipping_district: 'Karang Pilang', shipping_address: 'Jl. Kenanga 8', shipping_zipcode: '60221',
      tracking_code: '', tracking_code_courier: '', customer_notes: 'Bungkus rapi', staff_name: 'Andi', weight: '1,25 kg',
    })
    expect(v.product_3_name).toBeUndefined()
  })

  it('covers pickup, an unknown shipping cost, Bayar di Tempat, and the latest resi', () => {
    const v = orderVariables(order({
      paymentMethod: 'cod', paymentStatus: 'cod', total: null, uniqueCode: 0, address: null, discounts: [], discount: 0,
      shipping: { name: 'Ambil di Toko', estimate: '', cost: null, grams: 500, pickup: true }, shippingStatus: 'shipped',
      shipments: [
        { id: 1, courier: 'JNE REG', resi: 'JNE001', track: { url: 'https://contoh.id/1', direct: true }, items: [], actor: null, at: 1 },
        { id: 2, courier: 'J&T', resi: 'JT002', track: { url: 'https://contoh.id/2', direct: true }, items: [], actor: null, at: 2 },
      ],
    }), { ...ctx, staffName: '' })
    expect(v).toMatchObject({
      order_price: 'Menunggu ongkir', shipping_cost: 'Menunggu ongkir', payment_method: 'Bayar di Tempat', processing_fee: 'Rp0',
      shipping_province: '', shipping_address: '', discounts: '', discounts_total: 'Rp0', products_minus_discounts: 'Rp100.000',
      tracking_code: 'JT002', tracking_code_courier: 'J&T', tracking_link: 'https://contoh.id/2', weight: '0,5 kg', staff_name: '',
    })
  })

  it('adds balance_used and amount_due while keeping order_price as the full total', () => {
    const partial = order({ total: 60_000, balanceUsed: 20_000, balanceState: 'held', balanceFull: false, amountDue: 40_000 })
    const vars = orderVariables(partial, ctx)
    expect(vars.order_price).toBe('Rp60.000')
    expect(vars.balance_used).toBe('Rp20.000')
    expect(vars.amount_due).toBe('Rp40.000')

    // Balance off / unused stays identical to renderTemplate
    const noBal = order({ total: 60_000, balanceUsed: 0, balanceState: 'none' })
    const tpl = 'Total: {{ order_price }}\n\nSalam,\n{{ store_name }}'
    expect(renderOrderTemplate(tpl, orderVariables(noBal, ctx), noBal, 'order_invoice')).toBe(renderTemplate(tpl, orderVariables(noBal, ctx)))

    // Shop-edited template with {{ amount_due }} is left untouched
    const optIn = 'Bayar {{ amount_due }} saja.'
    expect(renderOrderTemplate(optIn, vars, partial, 'order_unpaid')).toBe('Bayar Rp40.000 saja.')

    // Shop-edited template with {{ order_price }} only rewrites outside Total: line while waiting
    expect(renderOrderTemplate('Transfer {{ order_price }} ya.', vars, partial, 'order_unpaid')).toBe('Transfer Rp40.000 (total Rp60.000, saldo dipakai Rp20.000) ya.')
  })
})
