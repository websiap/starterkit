import { beforeEach, describe, expect, it } from 'vitest'
import { parseCheckoutLink } from './checkout-link'
import { bootstrapAdmin, call } from '../../../tests/helpers'

describe('Berdu checkout links', () => {
  it("reads Berdu's format: product, variation pairs, quantity, and coupon", () => {
    expect(parseCheckoutLink('?p[0][id]=P-7gFhC&p[0][v]=0:2,1:2&p[0][c]=1&d=BUKA10')).toEqual({ lines: [{ code: 'P-7gFhC', combo: [2, 2], qty: 1 }], coupon: 'BUKA10' })
    // Encoded brackets, pairs out of order, no `v` (a product without variations), no `c` (one piece).
    expect(parseCheckoutLink('?p%5B1%5D%5Bid%5D=P-bbbbb&p%5B0%5D%5Bid%5D=P-aaaaa&p%5B0%5D%5Bv%5D=1:7,0:3&p%5B0%5D%5Bc%5D=3')).toEqual({
      lines: [{ code: 'P-aaaaa', combo: [3, 7], qty: 3 }, { code: 'P-bbbbb', combo: [], qty: 1 }], coupon: '',
    })
  })

  it('leaves out broken lines and merges repeated ones', () => {
    const { lines } = parseCheckoutLink([
      'p[0][id]=P-aaaaa&p[0][v]=1:2', // group 0 missing
      'p[1][id]=P-aaaaa&p[1][v]=0:x',
      'p[2][c]=2', // no product
      'p[3][id]=P-ccccc&p[3][c]=0',
      'p[4][id]=P-ddddd&p[4][c]=2&p[5][id]=P-ddddd&p[5][c]=5',
      'p[6][id]=P-eeeee&p[6][c]=999999',
    ].join('&'))
    expect(lines).toEqual([{ code: 'P-ddddd', combo: [], qty: 7 }, { code: 'P-eeeee', combo: [], qty: 1000 }])
  })
})

describe('/checkout/new', () => {
  beforeEach(async () => { await bootstrapAdmin() })
  it('serves the page that fills the cart', async () => {
    const response = await call('/checkout/new?p[0][id]=P-7gFhC&p[0][c]=1')
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-page="checkout-link"')
    expect(html).toContain('noindex')
  })
})
