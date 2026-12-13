import { beforeEach, describe, expect, it } from 'vitest'
import { columnName, crc32, toCsv } from './table-file'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const download = (path: string) => call(`/api/admin/shopkit/export/${path}`, { cookie: admin })
const csvRows = async (path: string) => {
  const res = await download(path)
  expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
  const text = await res.text()
  expect(text.startsWith('﻿')).toBe(true)
  return text.slice(1).trimEnd().split('\r\n').map((line) => line.split(';'))
}

describe('table files', () => {
  it('writes CSV safely and names columns', () => {
    expect(toCsv({ header: ['A', 'B'], rows: [['=1+1', 'x;y'], [null, 5], ['say "hi"', '-3']] }))
      .toBe('﻿A;B\r\n\'=1+1;"x;y"\r\n;5\r\n"say ""hi""";\'-3\r\n')
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926)
  })
})

describe('export', () => {
  it('downloads products in the import shapes, orders, and customers', async () => {
    const { order, product } = await readyStore(admin, 7)
    const placed = await order(2)

    const products = await csvRows('products')
    expect(products[0]!.slice(0, 8)).toEqual(['Nama', 'Harga', 'Harga Coret', 'Kode Stok (SKU)', 'Stok', 'Deskripsi', 'Berat', 'Tags'])
    expect(products[1]!.slice(0, 7)).toEqual(['Kaos', '50000', '', '', '5', '', '500g'])
    expect(await csvRows('prices')).toEqual([['ID', 'Nama', 'Opsi 1', 'Opsi 2', 'Opsi 3', 'Harga', 'Harga Coret', 'Jumlah Minimal', 'Reseller', 'Harga Modal'],
      [product.code, 'Kaos', '', '', '', '50000', '', '1', '', '']])
    expect((await csvRows('stocks'))[1]).toEqual([product.code, 'Kaos', '', '', '', '5', ''])
    expect((await csvRows('weights'))[1]).toEqual([product.code, 'Kaos', '', '', '', '500g'])

    const orders = await csvRows('orders?tab=unpaid')
    expect(orders).toHaveLength(2)
    expect(orders[1]!.slice(0, 6)).toEqual([placed.number, expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), 'Belum Dibayar', 'Belum Dikirim', 'Transfer Bank', 'Budi'])
    expect(orders[1]![orders[0]!.indexOf('Barang')]).toBe('2 × Kaos')
    expect(await csvRows('orders?tab=paid')).toHaveLength(1)
    expect(await csvRows('orders?from=2020-01-01&to=2020-01-31')).toHaveLength(1)

    const customers = await csvRows('customers')
    expect(customers[0]).toEqual(['Nama Depan', 'Nama Belakang', 'Telepon', 'Email', 'Tags'])
    expect(customers.some((row) => row[3] === 'budi@example.com')).toBe(true)

    const xlsx = await download('stocks?format=xlsx')
    expect(xlsx.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(xlsx.headers.get('Content-Disposition')).toMatch(/^attachment; filename="update-stok-\d{4}-\d{2}-\d{2}\.xlsx"$/)
    const bytes = new Uint8Array(await xlsx.arrayBuffer())
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4B, 0x03, 0x04])
    expect(new TextDecoder().decode(bytes)).toContain(`<t xml:space="preserve">${product.code}</t>`)

    expect((await download('nope')).status).toBe(404)
    expect((await call('/api/admin/shopkit/export/customers')).status).toBe(401)
  })
})
