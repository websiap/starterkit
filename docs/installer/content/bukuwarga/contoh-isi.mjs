// Fills a throwaway copy of BukuWarga with one invented RT, for the screenshots of bukuwarga.md:
//   bun docs/installer/content/bukuwarga/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// The app starts dues in the current month only, so the start is moved back five months in the copy's own database
// file: the pictures show an RT that has used the app for half a year. The phone numbers start with 0800, which no
// mobile phone has; the proofs of transfer are drawings.
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session()
await admin.admin()
const api = (method, path, body) => admin.call(method, `/api/bukuwarga${path}`, body)
if ((await api('GET', '/houses')).total) throw new Error('Sudah ada isinya. Pakai database kosong.')

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
const addDays = (date, by) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10)
const month = by => { const at = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 + by; return `${Math.floor(at / 12)}-${String(at % 12 + 1).padStart(2, '0')}` }
const weekday = date => new Date(date).getUTCDay()

await admin.put('/api/admin/settings/bukuwarga', { changes: { 'bukuwarga.name': 'RT 07 Contoh Asri', 'bukuwarga.address': 'Perumahan Contoh Asri, Kota Contoh', 'bukuwarga.account': 'Bank Contoh 000-000-0000 a.n. Kas RT 07' } })
await admin.put('/api/admin/settings/bukuwarga-letters', { changes: { 'bukuwarga.ketua': 'Hendra Contoh', 'bukuwarga.letterhead': 'RUKUN TETANGGA 07 CONTOH ASRI\nPerumahan Contoh Asri, Kota Contoh' } })

const HEADS = ['Hendra Contoh', 'Sulastri', 'Agus Misal', 'Rahmat', 'Yuni Astuti', 'Bambang', 'Dewi Lestari', 'Joko Umpama', 'Nur Aini', 'Slamet', 'Tuti', 'Wahyu', 'Ratna', 'Eko Contoh', 'Mulyono', 'Sari']
const number = i => `${i < 8 ? 'A' : 'B'}-${String(i % 8 + 1).padStart(2, '0')}`
await api('POST', '/houses/import', { commit: true, records: HEADS.map((headName, i) => ({ number: number(i), rt: '07', headName, phone: `0800-0000-${String(i + 1).padStart(4, '0')}`, status: i === 11 ? 'kosong' : 'dihuni', billedFrom: month(-5), openingArrears: i === 7 ? '100000' : '' })) })
const house = Object.fromEntries((await api('GET', '/houses?size=50')).items.map(row => [row.number, row]))
await api('PUT', `/houses/${house['A-02'].id}`, { ...house['A-02'], residents: [{ name: 'Sulastri', relation: 'Kepala keluarga', phone: '' }, { name: 'Bima', relation: 'Anak', phone: '' }] })

const type = await api('POST', '/dues/types', { name: 'Iuran bulanan', kind: 'monthly', startMonth: month(0), amount: 50000, vacantAmount: 20000 })
const folder = join(resolve(process.argv[3]), '.wrangler/state/v3/do/bukuwarga-BukuwargaDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
file.run('UPDATE bukuwarga_dues_types SET start_month = ? WHERE id = ?', [month(-5), type.id])
file.run('UPDATE bukuwarga_dues_rates SET from_month = ? WHERE type_id = ?', [month(-5), type.id])
file.close()
// Any change of the dues makes the app read them again.
await api('POST', '/dues/types', { name: 'Iuran tahun baru', kind: 'once', dueDate: addDays(today, 5), amount: 75000, vacantAmount: 0 })
await api('POST', `/houses/${house['B-07'].id}/exemptions`, { typeId: type.id, from: month(-2), to: null, amount: 0, reason: 'Keputusan rapat warga' })

await api('POST', '/cash/opening', { date: `${month(-5)}-01`, amount: 2450000, method: 'tunai' })
// How many of the six months each house has paid.
const PAID = [6, 6, 4, 6, 6, 5, 6, 2, 6, 6, 5, 6, 6, 3, 2, 6]
const lastDay = Number(today.slice(8, 10))
for (let step = 0; step < 6; step++) for (const [i, paid] of PAID.entries()) {
  if (step >= paid) continue
  const day = Math.min(3 + i % 9, step === 5 ? lastDay : 28), at = month(step - 5), cost = i === 11 ? 20000 : 50000
  await api('POST', '/payments', { houseId: house[number(i)].id, date: `${at}-${String(day).padStart(2, '0')}`, method: i % 3 ? 'tunai' : 'transfer', total: cost, lines: [{ typeId: type.id, month: at, amount: cost }] })
}
const categories = (await api('GET', '/cash/categories')).items
const category = async (name, direction) => (categories.find(row => row.name === name && row.direction === direction) ?? await api('POST', '/cash/categories', { name, direction })).id
const security = await category('Keamanan', 'out'), clean = await category('Kebersihan', 'out'), lamp = await category('Listrik dan lampu', 'out'), gift = await category('Sumbangan', 'in')
for (let step = 0; step < 6; step++) {
  const at = month(step - 5), day = n => `${at}-${String(step === 5 ? Math.min(n, lastDay) : n).padStart(2, '0')}`
  await api('POST', '/cash/entries', { date: day(12), direction: 'out', categoryId: security, amount: 300000, method: 'tunai', note: 'Honor petugas keamanan' })
  await api('POST', '/cash/entries', { date: day(15), direction: 'out', categoryId: clean, amount: 200000, method: 'tunai', note: 'Angkut sampah' })
  if (step % 2) await api('POST', '/cash/entries', { date: day(18), direction: 'out', categoryId: lamp, amount: 85000, method: 'tunai', note: 'Ganti lampu jalan depan blok B' })
}
await api('POST', '/cash/entries', { date: addDays(today, -4), direction: 'in', categoryId: gift, amount: 250000, method: 'transfer', note: 'Sumbangan untuk kerja bakti' })
for (let step = -5; step < -1; step++) await api('POST', `/reports/${month(step)}/close`, {})

await api('POST', '/announcements', { title: 'Kerja bakti hari Minggu', body: "Assalamu'alaikum.\n\nKita kerja bakti membersihkan selokan pada hari Minggu pukul 07.00, berkumpul di pos ronda. Mohon membawa alat kebersihan masing-masing.\n\nTerima kasih.", published: true })
await api('POST', '/events', { title: 'Kerja bakti', date: addDays(today, (7 - weekday(today)) % 7 || 7), time: '07:00', place: 'Pos ronda', person: 'Pak Rahmat', repeat: 'monthly', until: null })
await api('POST', '/events', { title: 'Rapat warga', date: addDays(today, 8), time: '19:30', place: 'Balai warga', person: 'Pak Hendra', repeat: 'none', until: null })

for (const [name, offset, members] of [['Kelompok Melati', 0, ['A-01', 'A-03', 'A-04', 'B-02']], ['Kelompok Kenanga', 2, ['A-06', 'A-08', 'B-04', 'B-06']], ['Kelompok Anggrek', 4, ['A-05', 'B-01', 'B-07', 'B-08']]]) {
  const day = weekday(addDays(today, offset))
  const { id } = await api('POST', '/ronda', { name, weekday: day, members: members.map(at => ({ houseId: house[at].id, personName: house[at].headName })) })
  const group = (await api('GET', '/ronda')).groups.find(row => row.id === id)
  for (let week = 1; week <= 3; week++) await api('PUT', `/ronda/${id}/attendance`, { date: addDays(today, offset - 7 * week), items: group.members.map((member, i) => ({ memberId: member.id, status: (i + week) % 5 === 0 ? 'izin' : 'hadir' })) })
}

/** What residents send from their own page. */
const { token } = await api('GET', '/link')
async function resident(at) {
  const one = session()
  await one.post(`/api/bukuwarga/w/${token}/open`, { code: house[at].code })
  return one
}
for (const [at, months] of [['A-06', [0]], ['A-03', [-1, 0]]]) {
  const form = new FormData(), photo = readFileSync(new URL(`contoh-bukti-${months.length}.png`, import.meta.url))
  form.set('photo', new File([photo], 'bukti.png', { type: 'image/png' }))
  form.set('data', JSON.stringify({ items: months.map(by => ({ typeId: type.id, month: month(by) })), total: 50000 * months.length, transferDate: addDays(today, -1) }))
  await (await resident(at)).post(`/api/bukuwarga/w/${token}/proofs`, form)
}
await (await resident('A-02')).post(`/api/bukuwarga/w/${token}/letters`, { residentName: 'Bima', purpose: 'Membuat KTP baru', details: '' })
const letters = (await api('GET', '/letters')).items
await api('POST', `/letters/${letters[0].id}/approve`, {})
await (await resident('B-01')).post(`/api/bukuwarga/w/${token}/letters`, { residentName: 'Nur Aini', purpose: 'Mengurus surat keterangan usaha', details: 'Warung di rumah' })
console.log(JSON.stringify({ token, letter: letters[0].id, code: house['A-06'].code, houses: Object.keys(house).length }))
