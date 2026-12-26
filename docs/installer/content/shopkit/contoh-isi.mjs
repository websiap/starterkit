// Fills a throwaway copy of Shopkit with an invented shop, for the screenshots of shopkit.md:
//   bun docs/installer/content/shopkit/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// The app gets its list of regions from an outside site. So as to ask that site for nothing, three invented
// districts are written into the copy's own database file. The products and the proof of transfer are drawings, the
// addresses are example.com, and the phone numbers start with 0800, which no mobile phone has.
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session()
await admin.admin()
const at = '/api/admin/shopkit'
const general = await admin.get(`${at}/general`)
if (general.storeDistrict) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Admin Contoh' })

const folder = join(resolve(process.argv[3]), '.wrangler/state/v3/do/shopkit-ShopkitDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
const REGIONS = [['91', 1, 'Provinsi Contoh', null, 'Provinsi Contoh'], ['91.01', 2, 'Kota Contoh', '91', 'Kota Contoh, Provinsi Contoh'],
  ...['Mawar', 'Melati', 'Kenanga'].map((name, i) => [`91.01.0${i + 1}`, 3, name, '91.01', `${name}, Kota Contoh, Provinsi Contoh`])]
for (const row of REGIONS) file.run('INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES (?, ?, ?, ?, ?, ?)', [...row, row[4].toLowerCase().replace(/[^a-z ]/g, '')])
for (const n of [1, 2, 3]) file.run('INSERT INTO shopkit_postal_codes (district, code) VALUES (?, ?)', [`91.01.0${n}`, `0000${n}`])
file.close()

await admin.put(`${at}/general`, { ...general, storeName: 'Toko Contoh', storeAddress: 'Jl. Contoh No. 1', storeDistrict: '91.01.01', storePostalCode: '00001', storePhone: '0800-0000-0001', allowBackorder: false, invoicePrefix: 'TC-' })
const payment = { bankTransfer: true, instructions: 'Transfer sesuai total sampai angka terakhir.', uniqueCode: 'add', uniqueCodeMax: 999, accounts: [{ id: null, bank: 'Bank Contoh', name: 'Toko Contoh', number: '000-000-0000' }], cod: true, codNote: 'Hanya untuk Kota Contoh.', online: false }
/** One code only, so that the total is the amount on the drawn proof. */
const { accounts } = await admin.put(`${at}/payment`, { ...payment, uniqueCodeMax: 1 })
const courier = await admin.post(`${at}/couriers`, { name: 'Kurir Contoh', mode: 'checkout', note: '', image: null, hidden: false, rates: [{ region: '91.01', kind: 'flat', price: 12000, estimate: '1-2 hari' }, { region: '', kind: 'per_kg', price: 28000, estimate: '3-5 hari' }] })
await admin.post(`${at}/couriers`, { name: 'Kargo Contoh', mode: 'staff', note: 'Ongkir kami hitung setelah pesanan masuk.', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 0, estimate: '' }] })

const PRODUCTS = [
  ['Gelas Keramik Senja', 'Rumah', 65000, 79000, 38000, 24, 450, 'Gelas keramik 300 ml yang dibuat dengan tangan. Tiap gelas sedikit berbeda.\n\n- Aman untuk minuman panas\n- Cuci dengan tangan supaya warnanya awet'],
  ['Tas Belanja Kanvas', 'Aksesori', 48000, null, 26000, 40, 250, 'Tas kanvas tebal untuk belanja harian. Muat sampai 8 kg.'],
  ['Lilin Aroma Lavender', 'Rumah', 55000, null, 29000, 8, 300, 'Lilin dalam gelas, menyala sekitar 30 jam.'],
  ['Kaos Polos Katun', 'Pakaian', 89000, 99000, 52000, 12, 200, 'Kaos katun yang adem untuk dipakai sehari-hari. Pilih ukuran dan warnanya.'],
  ['Buku Catatan A5', 'Alat Tulis', 35000, null, 18000, 60, 280, 'Buku catatan 160 halaman dengan sampul tebal dan karet pengikat.'],
  ['Topi Kasual', 'Aksesori', 72000, null, 41000, 0, 150, 'Topi kasual dengan tali yang bisa diatur.'],
]
const category = {}, code = []
for (const name of ['Rumah', 'Pakaian', 'Aksesori', 'Alat Tulis']) category[name] = await admin.post(`${at}/categories`, { name })
for (const [i, [name, group, price, compareAt, cost, stock, grams, description]] of PRODUCTS.entries()) {
  const picture = `contoh-produk-${i + 1}.jpg`, form = new FormData()
  form.set('file', new File([readFileSync(new URL(picture, import.meta.url))], picture, { type: 'image/jpeg' }))
  const { key } = await admin.post(`${at}/media`, form), shirt = name.startsWith('Kaos')
  const groups = shirt ? [{ name: 'Ukuran', options: ['M', 'L', 'XL'].map((size, n) => ({ ref: n + 1, name: size })) }, { name: 'Warna', options: [{ ref: 1, name: 'Biru' }, { ref: 2, name: 'Putih' }] }] : []
  const any = groups.map(() => null)
  code.push((await admin.post(`${at}/products`, {
    name, description, visibility: 'public', categoryId: category[group].id, tags: [], images: [key], minQty: 1, maxQty: null, trackStock: true, allowBackorder: false, length: null, width: null, height: null,
    varyPrice: false, varyStock: shirt, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '', seoHidden: false, groups, resellerRules: [],
    priceRules: [{ opts: any, minQty: 1, price, compareAt, cost }], weightRules: [{ opts: any, grams }],
    stockRules: shirt ? [1, 2, 3].flatMap(size => [1, 2].map(color => ({ opts: [size, color], sku: `KP-${size}${color}`, stock: 4 + size * color }))) : [{ opts: [], sku: `TC-0${i + 1}`, stock }],
  })).code)
}
const noLimits = { maxAmount: null, freeProduct: null, minTotal: null, minQty: null, payment: null, customerIds: [], groupIds: [], productIds: [], catalogIds: [], categoryIds: [], startsAt: null, endsAt: null, maxUses: null, maxPerCustomer: null, tags: [], notes: '' }
await admin.post(`${at}/discounts`, { ...noLimits, name: 'Belanja pertama', type: 'percent', value: 10, code: 'HALO10', maxAmount: 25000, minTotal: 100000 })

const PROOF = 89000 + 65000 + 12000 + 1

/** What a buyer does in the shop: [product, options, how many]. */
let buyers = 0
const buyer = async (name, items, method, more = {}) => {
  const guest = session(), lines = items.map(([n, combo, qty]) => ({ code: code[n], combo, qty })), district = `91.01.0${buyers % 3 + 1}`
  const { cart: { subtotal } } = await guest.post('/api/shopkit/checkout/preview', { lines, district })
  const order = await guest.post('/api/shopkit/checkout', { email: `${name.toLowerCase().replace(/ /g, '.')}@example.com`, name, phone: `0800-0000-0${String(110 + buyers++)}`, district, address: `Jl. Contoh No. ${buyers + 1}`, postalCode: `0000${district.slice(-1)}`, dropshipper: null, note: '', newsletter: false, lines, shipping: `courier:${courier.id}`, payment: method, expectedTotal: subtotal + 12000, ...more })
  return { ...order, guest }
}
const report = async ({ number, secret, guest }, name, amount, proof) => {
  const form = new FormData(), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  for (const [key, value] of Object.entries({ secret, transferDate: today, accountId: accounts[0].id, fromBank: 'Bank Contoh', fromName: name, amount })) form.set(key, String(value))
  if (proof) form.set('file', new File([readFileSync(new URL('contoh-bukti.png', import.meta.url))], 'contoh-bukti.png', { type: 'image/png' }))
  await guest.post(`/api/shopkit/invoice/${number}/payment`, form)
}

/** Three weeks of earlier orders, written down by the shop with their own date: [days ago, name, items, sent]. */
const EARLIER = [[20, 'Siti Aminah', [[0, [], 2]]], [18, 'Bambang', [[4, [], 5]]], [17, 'Dewi', [[3, [2, 1], 1], [1, [], 1]]], [15, 'Joko', [[1, [], 3]]], [13, 'Ratna', [[2, [], 2], [0, [], 1]]], [12, 'Agus', [[4, [], 2]]], [10, 'Lestari', [[3, [1, 2], 2]]],
  [8, 'Nur Aini', [[0, [], 4]]], [7, 'Siti Aminah', [[2, [], 1], [4, [], 3]]], [5, 'Hendra', [[3, [3, 1], 2], [1, [], 1]]], [4, 'Yuni', [[0, [], 2], [2, [], 1]]], [3, 'Wahyu', [[4, [], 4]]], [2, 'Dewi', [[0, [], 1], [3, [2, 2], 1]]], [1, 'Bambang', [[1, [], 2], [4, [], 2]]]]
for (const [i, [days, name, items]] of EARLIER.entries()) {
  const email = `${name.toLowerCase().replace(/ /g, '.')}@example.com`, phone = `0800-0000-0${String(200 + i)}`
  const draft = await admin.post(`${at}/drafts`, { items: items.map(([n, combo, qty]) => ({ code: code[n], combo, qty, price: null })), customer: null, name, phone, email, pickup: false, district: '91.01.02', address: `Jl. Contoh No. ${20 + i}`, postalCode: '00002', grams: null, shippingName: 'Kurir Contoh', shippingCost: 12000, shippingEstimate: '1-2 hari', courierId: courier.id, payment: 'transfer', dropshipper: null, expireAfter: 'default', orderDate: Date.now() - days * 86_400_000, staffNote: '' })
  const { number } = await admin.post(`${at}/drafts/${draft.number}/finalize`, { email, phone, reduceStock: false, sendEmail: false })
  await admin.post(`${at}/orders/${number}/payment`, { action: 'paid' })
  if (days < 2) continue
  await admin.post(`${at}/orders/${number}/shipping`, { action: 'ship', courier: 'Kurir Contoh', resi: `CONTOH${String(1000 + i)}`, items: null })
  if (days > 4) await admin.post(`${at}/orders/${number}/shipping`, { action: 'delivered' })
}

/** Today: one with a proof to check, one that waits, one that pays the courier, and one a buyer sees after checkout. */
const proof = await buyer('Rahmat', [[3, [2, 1], 1], [0, [], 1]], 'transfer')
await report(proof, 'Rahmat', PROOF, true)
await admin.put(`${at}/payment`, { ...payment, accounts })
const waiting = await buyer('Hendra', [[2, [], 1], [4, [], 2]], 'transfer')
await buyer('Yuni', [[1, [], 2]], 'cod')
const last = await buyer('Dewi Lestari', [[3, [2, 1], 1], [0, [], 2]], 'transfer')
console.log(JSON.stringify({ code, proof: { number: proof.number, url: proof.url }, waiting: waiting.url, last: last.url, courier: courier.id, slug: 'kaos-polos-katun' }))
