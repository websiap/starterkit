import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { OrderSummary } from './order'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

// Cloudflare's test keys: the site key always shows a passing widget; secret 1x…AA always passes, 2x…AA always fails.
// verifyTurnstile answers them without a network call (workerd cannot reach Cloudflare in tests).
const SITE = '1x00000000000000000000AA'
const PASS = '1x0000000000000000000000000000000AA'
const FAIL = '2x0000000000000000000000000000000AA'
const captcha = (changes: Record<string, string | null>) => call('/api/admin/settings/shopkit-captcha', { method: 'PUT', cookie: admin, body: { changes } })

describe('Captcha Checkout (Turnstile)', () => {
  it('needs a passing token once a secret is set, and writes nothing without one', async () => {
    const { courier, product } = await readyStore(admin, 10)
    const checkout = (extra: Record<string, unknown>, ip: string) => call('/api/shopkit/checkout', { method: 'POST', ip, body: {
      ...BUYER, lines: [{ code: product.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 60_000, ...extra,
    } })
    const orders = async () => (await (await call('/api/admin/shopkit/orders', { cookie: admin })).json<ListPage<OrderSummary>>()).total

    expect((await checkout({}, '203.0.113.70')).status).toBe(201) // off by default
    expect((await call('/checkout')).status).toBe(200)

    expect((await captcha({ 'shopkit.turnstileSiteKey': SITE, 'shopkit.turnstileSecret': PASS })).status).toBe(200)
    expect(await (await call('/checkout')).text()).toContain(SITE)
    const settings = await (await call('/api/admin/settings', { cookie: admin })).text()
    expect(settings).not.toContain(PASS)

    const missing = await checkout({}, '203.0.113.71')
    expect(missing.status).toBe(400)
    expect(await missing.json()).toMatchObject({ turnstile: true })
    expect(await orders()).toBe(1)
    expect((await checkout({ turnstile: 'token-dari-halaman' }, '203.0.113.72')).status).toBe(201)

    expect((await captcha({ 'shopkit.turnstileSecret': FAIL })).status).toBe(200)
    expect((await checkout({ turnstile: 'token-dari-halaman' }, '203.0.113.73')).status).toBe(400)
    expect(await orders()).toBe(2)

    // Clearing the site key clears the secret too: checkout is open again.
    expect((await captcha({ 'shopkit.turnstileSiteKey': null })).status).toBe(200)
    expect((await checkout({}, '203.0.113.74')).status).toBe(201)
  })
})
