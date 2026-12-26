import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPop, createQris, checkTransaction } from '@/features/infaqlink/duitku'
import { DUITKU_URLS, type DuitkuConfig } from '@/features/infaqlink/config'

const config: DuitkuConfig = { merchantCode: 'TEST01', apiKey: '0123456789abcdef', webhookKeys: ['0123456789abcdef'], paymentMethod: 'SP', mode: 'sandbox', ...DUITKU_URLS.sandbox }
const payment = { merchantOrderId: '20261113000000TEST', amount: 10000, productDetails: 'Donasi 10.000', callbackUrl: 'https://example.org/api/webhook/duitku', returnUrl: 'https://example.org/status/20261113000000TEST', expiryMinutes: 60, email: 'admin@example.org' }

afterEach(() => { vi.restoreAllMocks() })

describe('Duitku protocol boundaries', () => {
  it('sends the POP invoice request and returns only a genuine successful provider reference', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ statusCode: '00', reference: 'POP-REAL-REFERENCE' }))
    expect(await createPop(config, payment, 123456)).toEqual({ ok: true, reference: 'POP-REAL-REFERENCE' })
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe(config.popApiBaseUrl + '/api/merchant/createInvoice')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toMatchObject({ merchantOrderId: payment.merchantOrderId, paymentAmount: 10000, callbackUrl: payment.callbackUrl, returnUrl: payment.returnUrl, expiryPeriod: 60, email: payment.email })
    expect(init?.headers).toMatchObject({ 'x-duitku-timestamp': '123456', 'x-duitku-merchantcode': config.merchantCode })
  })

  it('does not treat a provider success without a reference or QR as a payment', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ statusCode: '00' }))
      .mockResolvedValueOnce(Response.json({ statusCode: '00', reference: 'REF', qrString: '' }))
    expect((await createPop(config, payment)).ok).toBe(false)
    expect((await createQris(config, payment)).ok).toBe(false)
  })

  it('returns a real gateway error for transport failure instead of fabricating payment data', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Provider unavailable'))
    expect(await createQris(config, payment)).toEqual({ ok: false, error: 'Duitku tidak bisa dihubungi. Coba kembali nanti.' })
  })

  it('keeps pending checks pending and refuses unknown provider status codes', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ statusCode: '01', statusMessage: 'Processing', amount: '10000', reference: 'REF' }))
      .mockResolvedValueOnce(Response.json({ statusCode: '99', statusMessage: 'Internal error' }))
    expect(await checkTransaction(config, payment.merchantOrderId)).toMatchObject({ ok: true, statusCode: '01', amount: '10000' })
    expect((await checkTransaction(config, payment.merchantOrderId)).ok).toBe(false)
  })
})
