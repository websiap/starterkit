// Adds to the app's own demo data what the screenshots of absensi.md need. On a throwaway copy:
//   bun run seed -- --url http://localhost:5182      (in the copy: 13 invented employees, three months)
//   bun docs/installer/content/absensi/contoh-isi.mjs http://localhost:5182 <folder of the copy>
// Run both early on a work day for the employee's screens (Siti Rahmawati, password below, not checked in yet), and
// this one again after 9:20 WIB: it adds the check-ins of the morning, for the dashboard.
// The faces are drawings (contoh-wajah-*.jpg), never a person.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { site } from '../contoh.mjs'

const session = site(process.argv[2])
const { buildDemo } = await import(resolve(process.argv[3], 'scripts/demo-data.ts'))
const DEMO = 'Password123!@#', OWN = 'Contoh-Absensi-1'
const face = n => 'data:image/jpeg;base64,' + readFileSync(new URL(`contoh-wajah-${n}.jpg`, import.meta.url)).toString('base64')

/** Signs in as a demo employee, who has to choose a password of their own first. */
async function employee(username) {
  const one = session()
  try { await one.post('/api/auth/login', { username, password: OWN }) } catch {
    await one.post('/api/auth/login', { username, password: DEMO })
    await one.post('/api/auth/password', { currentPassword: DEMO, newPassword: OWN })
    await one.post('/api/auth/login', { username, password: OWN })
  }
  return one
}
const siti = await employee('siti'), nadia = await employee('nadia')
const today = await nadia.get('/api/attendance/today')
if (!today.record && !today.waiting.check_in) {
  await nadia.post('/api/attendance/check-in', { latitude: -6.23, longitude: 106.85, accuracy: 15, photo: face(3), outside: { reason: 'duty', note: 'Mengantar berkas ke kantor klien' } })
  await siti.post('/api/problems', { problem: 'camera', at: null, note: 'Kamera HP tidak mau terbuka', message: 'Kamera tidak bisa dibuka.', device: 'Android · Chrome', attempts: 3 })
}

const admin = session()
await admin.admin()
const demo = buildDemo({ now: new Date(), passwordHash: '' })
const rows = demo.batches.filter(batch => batch.kind === 'attendance').flatMap(batch => batch.rows).filter(row => row.date === demo.today && row.username !== 'nadia')
if (rows.length) console.log(JSON.stringify(await admin.post('/api/admin/import', { kind: 'attendance', rows })))
