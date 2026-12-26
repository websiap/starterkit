// Invented restaurant for the screenshots of resto.md. On a throwaway copy with an empty database only:
//   bun docs/installer/content/resto/contoh-isi.mjs http://localhost:5181
import { key, site } from '../contoh.mjs'

const session = site(process.argv[2])
const admin = session()
await admin.admin()
if ((await admin.get('/api/resto/me')).companies.length) throw new Error('Sudah ada isinya. Pakai database kosong.')

const { company } = await admin.post('/api/resto/setup/company', { name: 'Dapur Contoh' })
const outlets = []
for (const [name, code, address] of [['Cabang Melati', 'MLT', 'Jl. Contoh No. 1'], ['Cabang Kenanga', 'KNG', 'Jl. Contoh No. 2']]) {
  outlets.push((await admin.post(`/api/resto/companies/${company.id}/outlets`, { name, code, address })).outlet.id)
}
const MENU = [
  ['Nasi Goreng Kampung', 'Makanan', 24000], ['Mie Goreng Jawa', 'Makanan', 22000], ['Ayam Bakar Madu', 'Makanan', 32000], ['Soto Ayam', 'Makanan', 20000],
  ['Ikan Bakar Sambal Matah', 'Makanan', 45000], ['Gado-Gado', 'Makanan', 18000], ['Sup Iga', 'Makanan', 48000], ['Nasi Putih', 'Makanan', 6000],
  ['Pisang Goreng', 'Camilan', 14000], ['Tahu Isi', 'Camilan', 12000], ['Kentang Goreng', 'Camilan', 18000],
  ['Es Teh Manis', 'Minuman', 6000, true], ['Es Jeruk', 'Minuman', 9000, true], ['Kopi Susu', 'Minuman', 15000, true], ['Jus Alpukat', 'Minuman', 18000], ['Air Mineral', 'Minuman', 5000, true],
].map(([name, category, price, skipKitchen = false]) => ({ name, category, price, skipKitchen }))

async function outlet(id, tables, orders) {
  const base = `/api/resto/outlets/${id}`
  await admin.post(`${base}/quick-menu`, { items: MENU })
  await admin.post(`${base}/tables/bulk`, { from: 1, to: tables, area: 'Dalam', capacity: 4 })
  await admin.post(`${base}/tables/bulk`, { from: 1, to: 4, prefix: 'T', area: 'Teras', capacity: 2 })
  await admin.put(`${base}/charges`, { taxBps: 1000, rounding: 100, cashierDiscountPct: 10 })
  await admin.post(`${base}/shifts`, { key: key(), openingFloat: 300000 })
  const table = Object.fromEntries((await admin.get(`${base}/tables`)).tables.map(item => [item.label, item.id]))
  const product = Object.fromEntries((await admin.get(`${base}/menu`)).products.map(item => [item.name, item.productId]))
  /** `pay`: a method, or null for an order that is still open and cooking. */
  for (const [where, customerName, lines, pay, done = !!pay] of orders) {
    let bill
    for (const [name, qty, note = ''] of lines) {
      const item = { productId: product[name], qty, note, modifierIds: [] }
      if (bill) await admin.post(`${base}/bills/${bill.id}/items`, item)
      else ({ bill } = await admin.post(`${base}/bills`, { key: key(), serviceType: where ? 'DINE_IN' : 'TAKEAWAY', serviceMode: 'POSTPAID', tableId: where ? table[where] : null, customerName })), await admin.post(`${base}/bills/${bill.id}/items`, item)
    }
    await admin.post(`${base}/bills/${bill.id}/save`)
    ;({ bill } = await admin.get(`${base}/bills/${bill.id}`))
    const cooking = bill.items.filter(item => item.status === 'SENT').map(item => ({ id: item.id, from: 'SENT' }))
    if (done && cooking.length) await admin.post(`${base}/items/advance`, { to: 'READY', items: cooking })
    if (pay) await admin.post(`${base}/bills/${bill.id}/pay`, { key: key(), payments: [{ method: pay, amount: bill.total }], ...(pay === 'CASH' && { cashTendered: Math.ceil(bill.total / 50000) * 50000 }) })
  }
}
await outlet(outlets[0], 8, [
  ['3', 'Bu Contoh', [['Ayam Bakar Madu', 2], ['Nasi Putih', 2], ['Es Teh Manis', 2]], 'CASH'],
  [null, 'Pak Misal', [['Nasi Goreng Kampung', 3], ['Tahu Isi', 1]], 'QRIS'],
  ['5', '', [['Sup Iga', 2], ['Nasi Putih', 2], ['Es Jeruk', 2], ['Pisang Goreng', 1]], 'QRIS'],
  ['T2', '', [['Kopi Susu', 2], ['Kentang Goreng', 1]], 'CASH'],
  [null, 'Rani', [['Soto Ayam', 4], ['Es Teh Manis', 4]], 'TRANSFER'],
  ['1', '', [['Ikan Bakar Sambal Matah', 1], ['Gado-Gado', 1], ['Nasi Putih', 2], ['Air Mineral', 2]], 'DEBIT'],
  ['7', 'Keluarga Contoh', [['Ayam Bakar Madu', 3], ['Mie Goreng Jawa', 2], ['Jus Alpukat', 3]], 'CASH'],
  ['4', '', [['Nasi Goreng Kampung', 2, 'Satu tidak pedas'], ['Es Jeruk', 2]], null],
  ['T1', 'Dewi', [['Mie Goreng Jawa', 1], ['Jus Alpukat', 1, 'Tanpa gula']], null],
  ['2', '', [['Ikan Bakar Sambal Matah', 1], ['Sup Iga', 1, 'Kuah dipisah'], ['Nasi Putih', 2], ['Es Teh Manis', 2]], null],
  [null, 'Bagas', [['Ayam Bakar Madu', 2], ['Tahu Isi', 2]], null],
  ['6', '', [['Gado-Gado', 2], ['Kopi Susu', 1]], null, true],
])
const soldOut = (await admin.get(`/api/resto/outlets/${outlets[0]}/menu`)).products.find(item => item.name === 'Gado-Gado')
await admin.put(`/api/resto/outlets/${outlets[0]}/menu/${soldOut.productId}`, { available: false })
await outlet(outlets[1], 6, [
  ['1', '', [['Soto Ayam', 2], ['Es Teh Manis', 2]], 'CASH'],
  ['4', '', [['Ayam Bakar Madu', 4], ['Nasi Putih', 4], ['Es Jeruk', 4]], 'QRIS'],
  [null, 'Tono', [['Nasi Goreng Kampung', 2]], 'CASH'],
  ['2', '', [['Mie Goreng Jawa', 2], ['Kopi Susu', 2]], null],
])
console.log(JSON.stringify({ company: company.id, outlets }))
