// Fills a throwaway copy of PintasLink with invented links and a month of invented visits, for the screenshots of
// pintaslink.md:
//   bun docs/installer/content/pintaslink/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// The links are made through the app. The visits of earlier days cannot be, so they are written into the copy's own
// database file, the way the app keeps a finished day. Every address is example.com, which leads to no real site.
import { Database } from 'bun:sqlite'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const admin = site(process.argv[2])()
await admin.admin()
if ((await admin.get('/api/pintaslink/links')).total) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Admin Contoh' })
await admin.put('/api/admin/settings/pintaslink', { changes: { 'pintaslink.baseUrl': 'https://go.example.com' } })

/** [code, title, destination, tags, visits a day, part of them through the QR code] */
const LINKS = [
  ['wifi-kafe', 'Kata sandi WiFi kafe', 'https://kafe.example.com/info/wifi', ['kafe'], 9, 0.9],
  ['daftar-ulang', 'Formulir daftar ulang', 'https://sekolah.example.com/formulir/daftar-ulang-2027', ['sekolah'], 14, 0.25],
  ['undangan', 'Undangan syukuran', 'https://acara.example.com/undangan/syukuran-keluarga', ['acara'], 7, 0.1],
  ['katalog', 'Katalog akhir tahun', 'https://toko.example.com/katalog/akhir-tahun?halaman=1', ['toko', 'promo'], 26, 0.35],
  ['lokasi', 'Peta menuju toko', 'https://toko.example.com/cara-ke-toko', ['toko'], 11, 0.5],
  ['menu', 'Menu kafe', 'https://kafe.example.com/menu/makanan-dan-minuman', ['kafe'], 34, 0.85],
]
const ids = {}
for (const [code, title, destination, tags] of LINKS) ids[code] = (await admin.post('/api/pintaslink/links', { code, title, destination, tags })).id
await admin.patch(`/api/pintaslink/links/${ids.menu}`, { qr: { fg: '#14532d', bg: '#ffffff', margin: 4, ecc: 'M' } })
await admin.patch(`/api/pintaslink/links/${ids.katalog}`, { qr: { fg: '#1e3a8a', bg: '#ffffff', margin: 4, ecc: 'M' } })

const SHARES = {
  country: { ID: 94, MY: 4, SG: 2 },
  city: { Jakarta: 34, Surabaya: 21, Bandung: 17, Semarang: 12, Yogyakarta: 9, '': 7 },
  device: { Android: 63, iPhone: 21, Windows: 12, Mac: 4 },
  browser: { Chrome: 58, Safari: 19, Instagram: 14, 'Samsung Internet': 9 },
  referrer: { '': 66, 'instagram.com': 19, 'facebook.com': 9, 'google.com': 6 },
}
/** `n` split by the shares, without losing one. */
const split = (n, shares) => { let left = n, weight = 100; return Object.entries(shares).map(([value, share]) => { const part = Math.round(left * share / weight); left -= part; weight -= share; return [value, part] }).filter(([, part]) => part) }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
const day = by => new Date(Date.parse(today) + by * 86_400_000).toISOString().slice(0, 10)
const folder = join(resolve(process.argv[3]), '.wrangler/state/v3/do/pintaslink-PintaslinkDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
file.transaction(() => {
  for (let by = -34; by < 0; by++) for (const [i, [code, , , , perDay, qr]] of LINKS.entries()) {
    const weekend = [0, 6].includes(new Date(Date.parse(day(by))).getUTCDay())
    const visits = Math.max(1, Math.round(perDay * (0.7 + (by + 34) / 70) * (weekend ? 1.35 : 1) * (0.85 + ((by * 7 + i * 5) % 10 + 10) % 10 / 33)))
    const scans = Math.round(visits * qr)
    file.run('INSERT INTO pintaslink_daily (link_id, day, clicks, scans, visitors) VALUES (?, ?, ?, ?, ?)', [ids[code], day(by), visits - scans, scans, Math.ceil(visits * 0.8)])
    for (const [dimension, shares] of Object.entries(SHARES)) for (const [value, part] of split(visits, shares)) file.run('INSERT INTO pintaslink_breakdown (link_id, day, dimension, value, visits) VALUES (?, ?, ?, ?, ?)', [ids[code], day(by), dimension, value, part])
  }
  file.run('UPDATE pintaslink_rollup SET last_day = ? WHERE id = 1', [day(-1)])
  file.run('UPDATE pintaslink_links SET created_at = ?', [new Date(Date.now() - 35 * 86_400_000).toISOString()])
})()
file.close()
console.log(JSON.stringify(ids))
