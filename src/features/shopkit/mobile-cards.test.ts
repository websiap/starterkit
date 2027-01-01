import { describe, expect, it } from 'vitest'
import orderList from './admin/OrderList.tsx?raw'
import productList from './admin/ProductList.tsx?raw'
import customerList from './admin/CustomerList.tsx?raw'
import discountList from './admin/DiscountList.tsx?raw'
import inventory from './admin/Inventory.tsx?raw'
import stockHistory from './admin/StockHistory.tsx?raw'
import poList from './admin/PoList.tsx?raw'
import emailLog from './admin/EmailLog.tsx?raw'

const TABLES = [
  ['OrderList', orderList],
  ['ProductList', productList],
  ['CustomerList', customerList],
  ['DiscountList', discountList],
  ['Inventory', inventory],
  ['StockHistory', stockHistory],
  ['PoList', poList],
  ['EmailLog', emailLog],
] as const

describe('shopkit admin DataTable mobileCards', () => {
  it('enables mobileCards on all 8 wide admin lists', () => {
    for (const [name, source] of TABLES) {
      expect(source, `${name} should opt into DataTable mobileCards`).toContain('mobileCards')
    }
  })

  it('gives OrderList select checkbox header a readable cardLabel', () => {
    expect(orderList).toContain("id: 'select'")
    expect(orderList).toContain("cardLabel: 'Pilih semua di halaman ini'")
  })

  it('guards Inventory custom card stock buttons with the same product.stock permission as desktop actions', () => {
    const cardIdx = inventory.indexOf('mobileCards=')
    expect(cardIdx).toBeGreaterThan(-1)
    const actionsIdx = inventory.indexOf('actions=', cardIdx)
    expect(actionsIdx).toBeGreaterThan(cardIdx)
    const cardBlock = inventory.slice(cardIdx, actionsIdx)
    const actionsBlock = inventory.slice(actionsIdx)
    expect(cardBlock).toContain("allowed('product.stock')")
    expect(actionsBlock).toContain("allowed('product.stock')")
    expect(cardBlock).not.toContain('cardHidden')
  })

  it('uses responsive sm:truncate and sm:whitespace-nowrap in cells instead of unconditional truncation', () => {
    for (const [name, source] of TABLES) {
      const bareTruncate = source.match(/(?<!sm:)truncate\b/g) ?? []
      expect(bareTruncate, `${name} has unconditional truncate`).toEqual([])
      const bareNowrap = source.match(/(?<!sm:)whitespace-nowrap\b/g) ?? []
      expect(bareNowrap, `${name} has unconditional whitespace-nowrap`).toEqual([])
    }
  })
})
