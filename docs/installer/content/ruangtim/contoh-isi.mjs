// Fills a throwaway copy of Ruang Tim with invented work, for the screenshots of ruangtim.md:
//   bun docs/installer/content/ruangtim/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// It uses the app's own sample company (src/features/ruangtim/sample.ts, as `bun run seed:demo` does). Names in it that a
// real company or meeting could have are first replaced in the copy's file; afterwards the "Data contoh" mark is taken
// off in the copy's own database file. Prints the ids the screenshots need.
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site } from '../contoh.mjs'

const [address, copy] = [process.argv[2], resolve(process.argv[3])]
const session = site(address), PASSWORD = 'Demo-2026!'
const login = async short => { const s = session(); await s.post('/api/auth/login', { username: `${short}@karyabangun.test`, password: PASSWORD }); return s }

const source = join(copy, 'src/features/ruangtim/sample.ts')
let text = readFileSync(source, 'utf8')
for (const [from, to] of [
  ['CV Karya Bangun Nusantara', 'Studio Interior Contoh'], ['PT Sinar Jaya', 'Klien Contoh'], ['Sinar Jaya', 'Klien Contoh'], ['CV Batu Indah', 'Vendor Contoh'],
  ['Kafe Kopi Senja', 'Kafe Contoh'], ['Kopi Senja', 'Kafe Contoh'], ['Gedung Graha Mandiri, Jakarta Selatan', 'Gedung Contoh'], ['Jl. Kenanga 12', 'Jl. Contoh 12'],
  ['https://meet.google.com/abc-defg-hij', 'https://rapat.example.com/tim'], ['https://zoom.us/j/1234567890', 'https://rapat.example.com/klien'],
]) text = text.replaceAll(from, to)
writeFileSync(source, text)
await Bun.sleep(4000) // the dev server loads the changed file

const rina = session()
await rina.post('/api/auth/register', { username: 'rina@karyabangun.test', password: PASSWORD })
await rina.patch('/api/ruangtim/me', { fullName: 'Rina Hartono', status: 'Di kantor Senin–Jumat' })
await rina.post('/api/admin/ruangtim/company', { name: 'Studio Interior Contoh', timeZone: 'Asia/Jakarta' })
await rina.post('/api/admin/ruangtim/sample', { demo: true })

const rooms = await rina.get('/api/ruangtim/rooms'), room = name => rooms.find(item => item.name.includes(name)).id
const sari = room('Bu Sari'), mira = await login('mira')
const { cards } = await mira.get(`/api/ruangtim/rooms/${sari}/board`)
const upload = (who, targetType, targetId, name, type, bytes) => {
  const form = new FormData()
  form.set('targetType', targetType); form.set('targetId', String(targetId)); form.set('file', new File([bytes], name, { type }))
  return who.call('POST', '/api/ruangtim/files', form)
}
const picture = readFileSync(new URL('../keepit/contoh-foto.jpg', import.meta.url))
const card = cards.filter(item => item.completeType !== 'done' && item.comments).sort((a, b) => b.checklist.total - a.checklist.total)[0]
await upload(mira, 'card', card.id, 'ide-rak-dapur.jpg', 'image/jpeg', picture)
await upload(mira, 'room', sari, 'ide-rak-dapur.jpg', 'image/jpeg', picture)
await upload(mira, 'room', sari, 'ukuran-dapur.pdf', 'application/pdf', '%PDF-1.4\n%%EOF')

const folder = join(copy, '.wrangler/state/v3/do/ruangtim-RuangtimDb')
const file = new Database(join(folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))))
file.run('PRAGMA busy_timeout = 10000')
file.run('UPDATE rt_members SET sample = 0')
file.close()
console.log(JSON.stringify({ card: card.id, rooms: Object.fromEntries(rooms.map(item => [item.name, item.id])) }))
