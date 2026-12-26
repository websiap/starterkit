import { beforeEach, describe, expect, it } from 'vitest'
import { buildCheckoutLink, campaignSearch, parseCheckoutLink } from './checkout-link'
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

describe('buildCheckoutLink', () => {
  const back = (link: string) => parseCheckoutLink(new URL(link).search)
  it("makes a link in Berdu's format that parseCheckoutLink reads back", () => {
    const lines = [{ code: 'P-7gFhC', combo: [], qty: 1 }, { code: 'P-aaaaa', combo: [2], qty: 3 }, { code: 'P-bbbbb', combo: [1, 12], qty: 1000 }, { code: 'P-bbbbb', combo: [4, 5, 60], qty: 2 }]
    const link = buildCheckoutLink('https://toko.example', lines, ' BUKA10 ')
    expect(decodeURIComponent(link)).toBe('https://toko.example/checkout/new?p[0][id]=P-7gFhC&p[0][c]=1&p[1][id]=P-aaaaa&p[1][v]=0:2&p[1][c]=3'
      + '&p[2][id]=P-bbbbb&p[2][v]=0:1,1:12&p[2][c]=1000&p[3][id]=P-bbbbb&p[3][v]=0:4,1:5,2:60&p[3][c]=2&d=BUKA10')
    // Chat apps end a link at a space or a bracket: there are none.
    expect(link).toMatch(/^[\w:/.?=&%,-]+$/)
    expect(back(link)).toEqual({ lines, coupon: 'BUKA10' })
  })

  it('carries 50 lines, and a coupon with any character', () => {
    const lines = Array.from({ length: 50 }, (_, i) => ({ code: `P-${String(i).padStart(5, 'x')}`, combo: [i + 1, i + 2, i + 3], qty: i + 1 }))
    for (const coupon of ['', 'A&B=C #1+2%?é', 'x'.repeat(40)]) expect(back(buildCheckoutLink('https://toko.example', lines, coupon))).toEqual({ lines, coupon })
  })
})

describe('campaignSearch', () => {
  it('keeps where the buyer came from, and nothing else of the link', () => {
    const link = buildCheckoutLink('https://toko.example', [{ code: 'P-7gFhC', combo: [], qty: 1 }], 'BUKA10')
    expect(campaignSearch(`${new URL(link).search}&utm_source=ig&utm_campaign=lebaran%20%26%20thr&gclid=g1&fbclid=f1&ttclid=t1&other=1`))
      .toBe('?utm_source=ig&utm_campaign=lebaran+%26+thr&gclid=g1&fbclid=f1&ttclid=t1')
    expect(campaignSearch(new URL(link).search)).toBe('')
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
