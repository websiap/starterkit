// Fills a throwaway copy of KiosLink with an invented seller, for the screenshots of kioslink.md:
//   bun docs/installer/content/kioslink/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// The shop sells only when an email server is set. The one here ends in .test, an ending that no server on the
// internet can have, so no email leaves the computer. Past days (visits, orders) are written into the copy's own database
// file, and the code for Area Pembeli is read from it. The pictures are drawings, the addresses are example.com, and
// the bank account is made of zeros.
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session(), DAY = 86_400_000
await admin.admin()
const at = '/api/admin/kios'
const { pages: [home], blocks } = await admin.get(`${at}/halaman`)
if (blocks.length) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Admin Contoh' })
await admin.put('/api/admin/settings/mail', { changes: { 'mail.enabled': true, 'mail.host': 'smtp.contoh.test', 'mail.username': 'toko@contoh.test', 'mail.password': 'contoh', 'mail.fromAddress': 'toko@contoh.test' } })
await admin.put(`${at}/pembayaran`, { accounts: [{ id: null, bank: 'Bank Contoh', number: '000-000-0000', name: 'Rina Contoh' }], uniqueCode: true, expiryHours: 24 })

const picture = async name => {
  const form = new FormData()
  form.set('file', new File([readFileSync(new URL(`contoh-${name}.jpg`, import.meta.url))], `${name}.jpg`, { type: 'image/jpeg' }))
  return (await admin.post(`${at}/media`, form)).key
}
const digital = async name => {
  const form = new FormData()
  form.set('file', new File([`${name}\n`.repeat(9000)], name))
  return { kind: 'upload', ...await admin.post(`${at}/file`, form) }
}
const look = { preset: 'senja', bg: '#fff1e6', bg2: '#ffd2b3', button: '#c2541b', buttonText: '#ffffff', text: '#3a2314', background: 'bawah', bgImageKey: '', buttonStyle: 'isi', buttonShape: 'membulat', font: 'sans' }
await admin.put(`${at}/tampilan`, { name: 'Dapur Rina', about: 'Resep rumahan yang gampang ditiru. Buku resep dan lembar kerja ada di sini.', avatarKey: await picture('avatar'), bannerKey: await picture('spanduk'), social: { instagram: 'https://example.com/instagram', youtube: 'https://example.com/youtube', email: 'rina@example.com' }, theme: look })

const block = (type, data) => admin.post(`${at}/blok`, { pageId: home.id, type, data, showFrom: null, showUntil: null })
await block('link', { title: 'Resep gratis minggu ini', url: 'https://example.com/resep', thumbnailKey: '', layout: 'default' })
await block('link', { title: 'Jadwal kelas memasak', url: 'https://example.com/kelas', thumbnailKey: '', layout: 'default' })
const PRODUCTS = [
  { title: 'E-book Dapur Sederhana', price: 59000, comparePrice: 79000, layout: 'default', askPhone: 'off', files: [await digital('Dapur Sederhana.pdf')], showSold: true,
    description: '<p>Buku resep digital berisi <strong>40 masakan rumahan</strong> dengan bahan yang mudah dicari.</p><ul><li>Takaran untuk 4 orang</li><li>Bisa dibuka di HP dan dicetak</li></ul>',
    addons: [{ id: null, name: 'Daftar belanja mingguan', description: 'Lembar siap cetak untuk 4 minggu.', price: 15000, files: [await digital('Daftar Belanja.pdf')] }], questions: [{ label: 'Tingkat memasak Anda', required: false, choices: ['Baru mulai', 'Sudah biasa'] }] },
  { title: 'Lembar Catatan Uang Dapur', price: 25000, layout: 'default', files: [{ kind: 'link', name: 'Buka lembar kerja', url: 'https://example.com/lembar' }], showSold: true, description: 'Lembar kerja untuk mencatat belanja dan sisa uang tiap minggu.' },
  { title: 'Rencana Masak Sepekan', price: 0, layout: 'default', files: [await digital('Rencana Pekan.pdf')], description: 'Lembar rencana masak untuk dicetak. Gratis.' },
  { title: 'Gambar Latar HP', priceType: 'pwyw', minPrice: 0, suggestedPrice: 10000, layout: 'default', files: [await digital('Gambar Latar.zip')], description: 'Tiga gambar latar untuk HP. Bayar semampu Anda.' },
]
const order = [0, 1, 3, 2], made = []
for (const [i, p] of PRODUCTS.entries()) made.push(await admin.post(`${at}/produk`, { pageId: home.id, priceType: 'fixed', askName: 'required', ...p, imageKey: await picture(`produk-${order.indexOf(i) + 1}`) }))
const code = made.map(({ product }) => product.code)
await admin.post(`${at}/voucher`, { name: 'Pembeli pertama', code: 'HALO10', kind: 'percent', value: 10, maxAmount: 10000, minTotal: 20000, quota: 50, startDay: null, endDay: null, productIds: [], shown: true })

/** What a buyer does. Every buyer has an address reserved for documentation, because one address may order only ten times. */
let buyers = 0
const buy = async (name, n, more = {}) => {
  const guest = session(), ip = { 'CF-Connecting-IP': `203.0.113.${++buyers}` }, email = `${name.toLowerCase().replace(/ /g, '.')}@example.com`
  const made = await guest.call('POST', '/api/kios/pesanan', { code: code[n], quantity: 1, email, name, phone: '', answers: [], addons: [], method: 'transfer', consent: true, ...more }, ip)
  const report = () => guest.call('POST', `/api/kios/pesanan/${made.number}/transfer`, { secret: made.secret, sender: name, bank: 'Bank Contoh' }, ip)
  return { ...made, email, guest, ip, report }
}
const folder = join(resolve(process.argv[3]), '.wrangler/state/v3/do/kioslink-KioslinkDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
file.run('PRAGMA busy_timeout = 10000')
const { addons: [{ id: extra }] } = made[0].product

/** Four weeks of paid orders: [days ago, buyer, product, with the add-on]. */
const EARLIER = [[27, 'Sari Contoh', 0], [25, 'Bambang', 1], [22, 'Dewi', 0, true], [19, 'Agus', 0], [17, 'Lestari', 1], [14, 'Joko', 0, true], [12, 'Ratna', 0], [9, 'Hendra', 1], [6, 'Yuni', 0, true], [5, 'Wahyu', 1], [3, 'Nur Aini', 0], [2, 'Tono', 0], [1, 'Maya', 1]]
const people = {}
for (const [days, name, n, more] of EARLIER) {
  const bought = people[name] = await buy(name, n, more ? { addons: [extra] } : {})
  await bought.report()
  await admin.post(`${at}/pesanan/${bought.number}/aksi`, { action: 'confirm' })
  const then = Date.now() - days * DAY, day = new Date(then + 7 * 3_600_000).toISOString().slice(2, 10).replaceAll('-', '')
  bought.number = `KL-${day}-0001`
  file.run('UPDATE kios_orders SET number = ?, created_at = ?, paid_at = ? WHERE secret = ?', [bought.number, then - 3_600_000, then, bought.secret])
}
for (let days = 29; days >= 0; days--) {
  const day = new Date(Date.now() + 7 * 3_600_000 - days * DAY).toISOString().slice(0, 10), views = 34 + (days * 17) % 23 + (29 - days)
  const add = (kind, target, count) => file.run('INSERT OR REPLACE INTO kios_stats_daily (day, kind, target, count) VALUES (?, ?, ?, ?)', [day, kind, target, Math.max(1, Math.round(count))])
  add('page', home.id, views)
  made.forEach(({ product, block }, i) => { add('product', product.id, views * [0.3, 0.16, 0.12, 0.05][i]); add('block', block.id, views * [0.28, 0.14, 0.11, 0.04][i]) })
}

/** The buyer's own area: the code is read from the outbox, because no email is sent. */
const enter = async ({ guest, email, ip }) => {
  await guest.call('POST', '/api/kios/member/kode', { email }, ip)
  const { text } = file.query("SELECT text_body AS text FROM mail_outbox WHERE ref = 'kios:buyer-code' AND to_address = ? ORDER BY id DESC").get(email)
  await guest.call('POST', '/api/kios/member/masuk', { email, code: /\d{6}/.exec(text)[0] }, ip)
}
for (const [name, n, rating, body] of [['Dewi', 0, 5, 'Resepnya jelas dan bahannya ada di warung dekat rumah.'], ['Joko', 0, 5, 'Anak-anak suka sayur beningnya.'], ['Agus', 0, 4, 'Bagus. Semoga ada edisi kue juga.'], ['Bambang', 1, 5, 'Akhirnya tahu uang belanja habis ke mana.']]) {
  await enter(people[name])
  await people[name].guest.call('PUT', `/api/kios/member/ulasan/${code[n]}`, { rating, body, name, hideName: false }, people[name].ip)
}
const { items } = await admin.get(`${at}/ulasan`)
await admin.patch(`${at}/ulasan/${items.find(item => item.body.includes('edisi kue')).id}`, { reply: 'Terima kasih, Agus. Edisi kue sedang saya tulis.' })

/** Today: one paid, two that reported a transfer, one that waits, and a free one. */
await buy('Wulan', 2)
await (await buy('Fajar', 1)).report()
await (await buy('Intan', 0, { addons: [extra] })).report()
const waiting = await buy('Laras Contoh', 0, { addons: [extra] })
file.close()
console.log(JSON.stringify({ code, products: made.map(m => m.product.id), waiting: `/pesanan/${waiting.number}?s=${waiting.secret}`, member: people.Dewi.guest.cookie() }))
