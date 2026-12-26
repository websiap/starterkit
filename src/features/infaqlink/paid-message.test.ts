import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PaidMessage } from '@/features/infaqlink/site/components/PaidMessage'
import type { Flow } from '@/features/infaqlink/payments'

const text = (flow: Flow) => renderToStaticMarkup(createElement(PaidMessage, { flow, amount: 25000 })).replace(/<[^>]+>/g, '')

describe('the message after a payment', () => {
  it('names the money that arrived', () => {
    for (const flow of ['qris', 'pop'] as const) expect(text(flow)).toContain('Infaq Anda sebesar Rp25.000 telah diterima.')
  })
  it('claims no money for a voucher', () => {
    expect(text('voucher')).toContain('Kode voucher diterima')
    expect(text('voucher')).toContain('Tidak ada uang infaq yang dibayarkan')
    expect(text('voucher')).not.toMatch(/telah diterima|Rp|Jazakumullahu/)
  })
})
