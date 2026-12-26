// Fills a throwaway copy of Keepit with invented bookmarks, for the screenshots of keepit.md:
//   bun docs/installer/content/keepit/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// Keepit reads the page of every saved link. So as to read nothing from the internet, the links are at names below
// example.com that do not exist, and what a page would say about itself is written into the copy's own database file.
// The picture is a drawing. The pictures and the PDF are sent the way the phone app sends them, with an API key.
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const admin = site(process.argv[2])(), ACCOUNT = { username: 'admin@example.com', password: 'Password123!@#' }
await admin.post('/api/auth/register', ACCOUNT).catch(() => admin.post('/api/auth/login', ACCOUNT))
if ((await admin.get('/api/keepit/bookmarks')).bookmarks.length) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Rina Contoh' })

const ago = (days, hour = 9) => new Date(Date.now() - days * 86_400_000 - hour * 60_000).toISOString()
const link = (days, host, path, title, description, tags, more = {}) => ({ type: 'link', url: `https://${host}.example.com/${path}`, title, createdAt: ago(days), tags, description, ...more })
const note = (days, title, text, tags, more = {}) => ({ type: 'text', title, text, createdAt: ago(days), tags, ...more })
const { ids } = await admin.post('/api/keepit/import/lists', { lists: ['Dapur', 'Kerja', 'Liburan'].map((name, i) => ({ ref: String(i), name })) })
const items = [
  link(0, 'resep', 'sayur-bening', 'Sayur Bening Bayam untuk Pemula', 'Lima bahan dan lima belas menit. Rahasianya: masukkan bayam paling akhir supaya tetap hijau.', ['resep', 'cepat'], { listIds: [ids[0]], favourite: true }),
  note(1, 'Belanja untuk Sabtu', 'Bayam 2 ikat\nJagung manis 3 buah\nTempe 1 papan\nSantan instan\n\nTanya Ibu dulu: masih ada bawang merah di rumah?', ['belanja'], { listIds: [ids[0]] }),
  link(3, 'kerja', 'rapat-singkat', 'Cara Membuat Rapat Selesai dalam 30 Menit', 'Mulai dari satu pertanyaan yang harus dijawab, lalu bagi waktunya. Contoh susunan acara ada di akhir tulisan.', ['kerja', 'tim'], { listIds: [ids[1]] }),
  link(6, 'jalan', 'kereta-malam', 'Naik Kereta Malam dengan Anak Kecil', 'Barang yang perlu dibawa, kursi yang enak, dan cara mengatur jam tidur anak di perjalanan.', ['liburan', 'anak'], { listIds: [ids[2]] }),
  link(8, 'uang', 'dana-darurat', 'Menyiapkan Dana Darurat Sedikit demi Sedikit', 'Mulai dari jumlah kecil yang tetap. Tulisan ini memberi contoh untuk penghasilan yang tidak tentu.', ['uang']),
  link(11, 'kebun', 'cabai-pot', 'Menanam Cabai di Pot', 'Cukup teras yang kena matahari pagi. Panen pertama sekitar tiga bulan.', ['kebun', 'rumah']),
  note(12, 'Ide kado Ibu', 'Pot tanaman, atau buku resep yang hurufnya besar.', ['keluarga']),
]
const { added } = await admin.post('/api/keepit/import/bookmarks', { bookmarks: items.map(({ description, favourite, ...item }) => item) })
if (added !== items.length) throw new Error(`Hanya ${added} yang masuk.`)

const { key } = await admin.post('/api/keepit/api-keys', { name: 'HP Rina' }), phone = { Authorization: `Bearer ${key}` }
const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
for (const [name, type, data, title, text, tag] of [
  ['rak-dinding.jpg', 'image', readFileSync(new URL('contoh-foto.jpg', import.meta.url)), 'Ide rak dinding untuk dapur', 'Ukuran 60 cm, kira-kira cukup untuk dinding sebelah jendela.', 'rumah'],
  ['panduan-mesin-cuci.pdf', 'pdf', pdf, 'Panduan mesin cuci', 'Garansi sampai Juni 2028.', 'rumah'],
]) {
  const form = new FormData()
  form.set('file', new File([data], name))
  const { assetId } = await admin.call('POST', '/api/assets', form, phone)
  const [{ result }] = await admin.call('POST', '/api/trpc/bookmarks.createBookmark?batch=1', { 0: { json: { type: 'asset', assetType: type, assetId, fileName: name, title, note: text } } }, phone)
  await admin.call('POST', '/api/trpc/bookmarks.updateTags?batch=1', { 0: { json: { bookmarkId: result.data.json.id, attach: [{ tagName: tag }], detach: [] } } }, phone)
}

const folder = join(resolve(process.argv[3]), '.wrangler/state/v3/do/keepit-KeepitDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
file.run('PRAGMA busy_timeout = 10000')
file.run("DELETE FROM kp_jobs WHERE kind IN ('crawl', 'import')")
for (const { type, url, description, createdAt } of items) if (type === 'link') file.run("UPDATE kp_links SET crawl_status = 'success', crawled_at = ?, description = ? WHERE url = ?", [createdAt, description, url])
file.run("UPDATE kp_bookmarks SET favourited = 1 WHERE id = (SELECT bookmark_id FROM kp_links WHERE url LIKE '%sayur-bening')")
file.run("UPDATE kp_bookmarks SET created_at = ? WHERE type = 'asset'", [ago(4)])
file.close()
const { bookmarks } = await admin.get('/api/keepit/bookmarks')
console.log(JSON.stringify({ note: bookmarks.find(item => item.title.startsWith('Belanja')).id, count: bookmarks.length }))
