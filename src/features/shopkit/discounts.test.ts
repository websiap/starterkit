import { describe, expect, it } from 'vitest'
import { applyDiscounts, couponChoices, type Discount, type DiscountContext } from './discounts'

const NOW = Date.UTC(2026, 11, 13, 5)
let ids = 0
const discount = (patch: Partial<Discount>): Discount => ({
  id: ++ids, name: 'Diskon', type: 'amount', value: 10_000, maxAmount: null, freeProduct: null,
  minTotal: null, minQty: null, payment: null, customerIds: [], groupIds: [], productIds: [], catalogIds: [], categoryIds: [],
  startsAt: null, endsAt: null, code: '', maxUses: null, maxPerCustomer: null, stackable: true, active: true, ...patch,
})
// Kaos 2 × 50.000 (category 7, catalog 3) and Topi 1 × 45.000.
const ctx = (patch: Partial<DiscountContext> = {}): DiscountContext => ({
  lines: [{ productId: 1, categoryId: 7, catalogIds: [3], price: 50_000, qty: 2 }, { productId: 2, categoryId: null, catalogIds: [], price: 45_000, qty: 1 }],
  shippingCost: 20_000, payment: 'transfer', customerId: null, groupId: null, now: NOW, used: {}, ...patch,
})
const run = (discounts: Discount[], context = ctx(), coupon = '') => applyDiscounts(discounts, context, coupon)

describe('discount types', () => {
  it('Potongan Harga takes an amount off the products, never more than they cost', () => {
    expect(run([discount({ value: 15_000 })])).toMatchObject({ products: 15_000, shipping: 0 })
    expect(run([discount({ value: 999_000 })]).products).toBe(145_000)
  })

  it('% Diskon Produk takes a share of the products, up to its maximum', () => {
    expect(run([discount({ type: 'percent', value: 10 })]).products).toBe(14_500)
    expect(run([discount({ type: 'percent', value: 10, maxAmount: 5_000 })]).products).toBe(5_000)
  })

  it('Potongan Harga per Produk takes an amount off every unit', () => {
    expect(run([discount({ type: 'per_item', value: 5_000 })]).products).toBe(15_000)
    expect(run([discount({ type: 'per_item', value: 60_000 })]).products).toBe(145_000) // at most each unit's price
  })

  it('Dapat produk gratis gives a product and costs nothing itself', () => {
    const result = run([discount({ type: 'free_product', value: 0, freeProduct: { code: 'P-Gratis', combo: [], qty: 1 } })])
    expect(result).toMatchObject({ products: 0, shipping: 0, free: [{ code: 'P-Gratis', combo: [], qty: 1 }] })
    expect(result.applied).toHaveLength(1)
  })

  it('Gratis Ongkir, Potongan Ongkir, and % Ongkir work on the shipping cost only', () => {
    expect(run([discount({ type: 'free_shipping', value: 0 })])).toMatchObject({ products: 0, shipping: 20_000 })
    expect(run([discount({ type: 'free_shipping', value: 0, maxAmount: 15_000 })]).shipping).toBe(15_000)
    expect(run([discount({ type: 'shipping_amount', value: 25_000 })]).shipping).toBe(20_000)
    expect(run([discount({ type: 'shipping_percent', value: 50 })]).shipping).toBe(10_000)
    expect(run([discount({ type: 'free_shipping', value: 0 })], ctx({ shippingCost: null })).shipping).toBe(0) // cost not known yet
  })
})

describe('conditions', () => {
  it('Produk Terpilih limits the discount to those products (by product, katalog, or kategori)', () => {
    expect(run([discount({ type: 'percent', value: 10, productIds: [2] })]).products).toBe(4_500)
    expect(run([discount({ type: 'percent', value: 10, catalogIds: [3] })]).products).toBe(10_000)
    expect(run([discount({ type: 'per_item', value: 1_000, categoryIds: [7] })]).products).toBe(2_000)
    expect(run([discount({ productIds: [99] })]).applied).toEqual([])
  })

  it('Total Pembelian, Kuantitas, Metode Pembayaran, and Pelanggan Terpilih', () => {
    expect(run([discount({ minTotal: 145_000 })]).applied).toHaveLength(1)
    expect(run([discount({ minTotal: 145_001 })]).applied).toHaveLength(0)
    expect(run([discount({ minQty: 3 })]).applied).toHaveLength(1)
    expect(run([discount({ minQty: 3, productIds: [1] })]).applied).toHaveLength(0) // only 2 of the chosen product
    expect(run([discount({ payment: 'cod' })]).applied).toHaveLength(0)
    expect(run([discount({ customerIds: [5] })], ctx({ customerId: 5 })).applied).toHaveLength(1)
    expect(run([discount({ customerIds: [5], groupIds: [2] })], ctx({ customerId: 6, groupId: 2 })).applied).toHaveLength(1)
    expect(run([discount({ customerIds: [5] })]).applied).toHaveLength(0) // a guest
  })

  it('Jadwal, Aktif, and the usage limits', () => {
    expect(run([discount({ startsAt: NOW + 1 })]).applied).toHaveLength(0)
    expect(run([discount({ endsAt: NOW - 1 })]).applied).toHaveLength(0)
    expect(run([discount({ startsAt: NOW - 1, endsAt: NOW + 1 })]).applied).toHaveLength(1)
    expect(run([discount({ active: false })]).applied).toHaveLength(0)
    const limited = discount({ maxUses: 3, maxPerCustomer: 1 })
    expect(run([limited], ctx({ used: { [limited.id]: { total: 3, customer: 0 } } })).applied).toHaveLength(0)
    expect(run([limited], ctx({ customerId: 5, used: { [limited.id]: { total: 1, customer: 1 } } })).applied).toHaveLength(0)
    expect(run([limited], ctx({ customerId: 5, used: { [limited.id]: { total: 1, customer: 0 } } })).applied).toHaveLength(1)
  })
})

describe('coupons and stacking', () => {
  const coupon = () => discount({ name: 'Buka Toko', code: 'BUKA10', type: 'percent', value: 10 })

  it('a coupon applies only when typed (any case), and says why it does not', () => {
    const c = coupon()
    expect(run([c]).applied).toEqual([])
    expect(run([c], ctx(), 'buka10')).toMatchObject({ products: 14_500, coupon: { code: 'BUKA10', error: null } })
    expect(run([c], ctx(), 'SALAH').coupon).toEqual({ code: 'SALAH', error: 'Kode kupon tidak ditemukan.' })
    const late = discount({ code: 'LAMA', endsAt: NOW - 1 })
    expect(run([late], ctx(), 'lama').coupon?.error).toBe('Kupon ini sudah tidak berlaku.')
    const big = discount({ code: 'BESAR', minTotal: 500_000 })
    expect(run([big], ctx(), 'BESAR').coupon?.error).toBe('Kupon ini berlaku untuk pembelian minimal Rp500.000.')
  })

  it('automatic discounts stack with the coupon; a discount that does not stack stands alone', () => {
    const auto = discount({ name: 'Otomatis', value: 5_000 })
    expect(run([auto, coupon()], ctx(), 'BUKA10')).toMatchObject({ products: 19_500 })
    const alone = discount({ name: 'Sendiri', code: 'SOLO', value: 30_000, stackable: false })
    expect(run([auto, alone], ctx(), 'SOLO')).toMatchObject({ products: 30_000, applied: [{ name: 'Sendiri' }] })
    // Without a coupon, the better of: every stackable automatic discount, or one that does not stack.
    const bigAlone = discount({ name: 'Besar', value: 20_000, stackable: false })
    expect(run([auto, discount({ value: 4_000 }), bigAlone])).toMatchObject({ products: 20_000, applied: [{ name: 'Besar' }] })
    expect(run([auto, discount({ value: 16_000 }), bigAlone]).products).toBe(21_000)
  })

  it('product discounts together never pass the products total', () => {
    expect(run([discount({ value: 100_000 }), discount({ value: 100_000 })]).products).toBe(145_000)
  })

  it('lists the coupons whose conditions this cart meets', () => {
    const fits = coupon()
    const tooBig = discount({ code: 'BESAR', minTotal: 500_000 })
    expect(couponChoices([fits, tooBig, discount({})], ctx()).map((d) => d.code)).toEqual(['BUKA10'])
  })
})
