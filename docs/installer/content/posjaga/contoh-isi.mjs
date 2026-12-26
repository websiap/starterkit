// Fills a throwaway copy of PosJaga with invented guards, guests, and incidents, for the screenshots of posjaga.md:
//   bun docs/installer/content/posjaga/contoh-isi.mjs http://localhost:5181 <folder of the copy>
// Everything goes through the app's own API, as an officer's phone sends it. The picture is a drawing, the recording a
// tone, and the location a point in the sea. First sign-in PINs are temporary, so each officer sets the PIN used here.
import { Database } from 'bun:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site, key } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session(), PIN = '904173'
await admin.admin()
if ((await admin.get('/api/admin/posjaga/reports')).total) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/admin/settings/posjaga', { changes: { 'posjaga.institution': 'Pondok Contoh' } })

const officer = async (username, display_name) => {
  const made = await admin.post('/api/admin/users', { username, display_name, role: 'member', password: '718264' })
  const s = session()
  await s.post('/api/auth/login', { username, password: '718264' })
  await s.post('/api/auth/password', { currentPassword: '718264', newPassword: PIN })
  await s.post('/api/auth/login', { username, password: PIN })
  return { s, id: (await s.get('/api/auth/me')).user?.id ?? made.id }
}
const sync = async ({ s, id }, ops) => {
  const { results } = await s.post('/api/posjaga/sync', { user_id: id, ops: ops.map(([type, payload]) => ({ op_id: key(), type, payload })) })
  const failed = results.find(item => !item.ok)
  if (failed) throw new Error(failed.error)
}
const now = Math.floor(Date.now() / 1000), HOUR = 3600, SEA = { lat: -5.5, lng: 110.5 }
const SLOTS = [['pagi', 'Pagi', '06:00', '14:00'], ['siang', 'Siang', '14:00', '22:00'], ['malam', 'Malam', '22:00', '06:00']].map(([id, name, starts, ends]) => ({ id, name, starts, ends }))
/** When the shift running now started; run this script at least 90 minutes after 06:00, 14:00, or 22:00. */
const running = [...Array(9).keys()].map(hours => { const d = new Date((now - hours * HOUR) * 1000); d.setMinutes(0, 0, 0); return d }).find(d => [6, 14, 22].includes(d.getHours())).getTime() / 1000
if (now - running < 1.5 * HOUR) throw new Error('Jalankan 90 menit setelah jam ganti shift.')
const slotAt = at => SLOTS[{ 6: 0, 14: 1, 22: 2 }[new Date(at * 1000).getHours()]]
const local = at => { const d = new Date(at * 1000), two = n => String(n).padStart(2, '0'); return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` } }
const activity = (at, name, note = '') => ({ id: key(), key: name, ...local(at), result: note ? 'finding' : 'safe', note })
const good = { surroundings: 0, gate: 0, fence: 0, lighting: 0, post: 0, equipment: 0 }
const photo = readFileSync(new URL('contoh-foto.jpg', import.meta.url)), tone = readFileSync(new URL('contoh-suara.webm', import.meta.url))
const send = ({ s, id }, shift_id, kind, owner_type, owner_id) => {
  const form = new FormData()
  for (const [name, value] of Object.entries({ user_id: id, shift_id, kind, owner_type, owner_id })) form.set(name, String(value))
  form.set('file', new File([kind === 'photo' ? photo : tone], 'file'))
  if (kind === 'photo') form.set('thumb', new File([photo], 'thumb'))
  return s.call('PUT', `/api/posjaga/files/${key()}`, form)
}

const budi = await officer('budi', 'Budi Contoh'), agus = await officer('agus', 'Agus Contoh'), wawan = await officer('wawan', 'Wawan Contoh')
/** One finished shift, `back` shifts before the running one. */
const finished = async (who, back, guests, { a = good, e = { none: true }, found = '' } = {}) => {
  const id = key(), start = running - back * 8 * HOUR
  await sync(who, [
    ['shift.start', { id, slot: slotAt(start), started_at: start, ...SEA }],
    ['section.save', { shift_id: id, section: 'a', value: a }],
    ['section.save', { shift_id: id, section: 'b', value: [activity(start + HOUR, 'patrol'), activity(start + HOUR, 'gate'), activity(start + 4 * HOUR, 'monitoring', found)] }],
    ['section.save', { shift_id: id, section: 'e', value: e }],
    ...guests.flatMap(([type, name, people, overnight, note, stays]) => {
      const visit = key()
      return [
        ['guest.arrive', { id: visit, shift_id: id, type, name, people, overnight, arrived_at: start + 2 * HOUR, note }],
        ...(stays ? [] : [['guest.exit', { id: key(), visit_id: visit, shift_id: id, people, exited_at: start + 3 * HOUR, note: '' }]]),
      ]
    }),
  ])
  return { id, start, close: () => sync(who, [['shift.submit', { shift_id: id, submitted_at: start + 8 * HOUR - 300, ...SEA }]]) }
}
await (await finished(agus, 6, [['guardian', 'Keluarga Contoh A', 3, false, 'Menjenguk anak'], ['external', 'Teknisi Contoh', 1, false, 'Servis pompa air']])).close()
await (await finished(wawan, 5, [['guardian', 'Keluarga Contoh B', 2, false, '']], { a: { ...good, lighting: 1 }, e: { none: false, damage: 'Lampu dekat gudang mati', found: '', reportedTo: 'Bagian sarana' }, found: 'Lampu dekat gudang mati' })).close()
await (await finished(budi, 3, [['external', 'Pengantar Galon Contoh', 2, false, 'Antar air minum'], ['guardian', 'Keluarga Contoh C', 4, true, 'Menginap di wisma tamu', true]])).close()
const last = await finished(agus, 1, [['guardian', 'Keluarga Contoh D', 5, false, ''], ['external', 'Kurir Contoh', 1, false, 'Antar paket kitab']], { a: { ...good, fence: 1 }, e: { none: false, damage: 'Pagar belakang renggang', found: '', reportedTo: 'Ketua keamanan' } })
const fence = key()
await sync(agus, [['incident.record', { id: fence, shift_id: last.id, occurred_at: last.start + 5 * HOUR, place: 'Pagar belakang', description: 'Kawat pagar renggang sekitar setengah meter. Tidak ada barang yang hilang.', ...SEA, update: { id: key(), status: 'handled', note: 'Ditutup papan sementara.', changed_at: last.start + 5.5 * HOUR } }]])
await send(agus, last.id, 'photo', 'incident', fence)
await send(agus, last.id, 'audio', 'incident', fence)
await last.close()

const shift = key(), start = running + 240, supplier = key()
await sync(budi, [
  ['shift.start', { id: shift, slot: slotAt(running), started_at: start, ...SEA }],
  ['section.save', { shift_id: shift, section: 'a', value: good }],
  ['section.save', { shift_id: shift, section: 'b', value: [activity(start + 1200, 'patrol'), activity(start + 1200, 'gate')] }],
  ['guest.arrive', { id: supplier, shift_id: shift, type: 'external', name: 'Katering Contoh', people: 3, overnight: false, arrived_at: start + 2400, note: 'Antar makan untuk acara' }],
  ['guest.arrive', { id: key(), shift_id: shift, type: 'guardian', name: 'Keluarga Contoh E', people: 4, overnight: true, arrived_at: start + 3000, note: '' }],
  ['guest.exit', { id: key(), visit_id: supplier, shift_id: shift, people: 1, exited_at: start + 4800, note: '' }],
])
const file = new Database(join(...(folder => [folder, readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name))])(join(resolve(process.argv[3]), '.wrangler/state/v3/do/posjaga-PosjagaDb'))))
file.run('PRAGMA busy_timeout = 10000')
file.run('UPDATE pj_shifts SET received_at = submitted_at WHERE submitted_at IS NOT NULL') // or each report says that it arrived late
const report = file.query("SELECT id FROM pj_shifts WHERE status = 'submitted' ORDER BY started_at DESC LIMIT 1").get().id
console.log(JSON.stringify({ report, shift, incident: fence, photos: file.query('SELECT id, kind FROM pj_files').all() }))
