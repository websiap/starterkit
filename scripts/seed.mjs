// Fills an app without employees with fictional demo data (scripts/demo-data.ts): 13 employees, three shifts, two
// locations, and about three months of attendance, leave, and incidental overtime. It refuses to run when an employee
// exists, so it cannot mix with real data or run twice. How the data gets in: scripts/deliver.mjs.
import { parseArgs } from 'node:util'
import { buildDemo } from './demo-data.ts'
import { deliver, openTarget } from './deliver.mjs'

const HELP = `Pemakaian: bun run seed -- [opsi]

Mengisi aplikasi yang belum punya karyawan dengan data demo fiktif (sekitar tiga bulan sampai hari ini).
Buat akun admin di /setup dulu. Tidak ada foto selfie atau data wajah di dalamnya.

  --url <url>         server dev yang sedang jalan (bawaan http://localhost:5173)
  --username <nama>   admin untuk login ke server dev (bawaan admin)
  --remote            isi aplikasi yang sudah terpasang di Cloudflare (butuh login wrangler)
  --help              tampilkan bantuan ini

  ADMIN_PASSWORD      password admin itu (bawaan password akun dev lokal)
  DEMO_PASSWORD       password awal semua karyawan demo; wajib diisi untuk --remote. Diganti saat login pertama.`

const fail = (message) => { console.error(`\n✗ ${message}`); process.exit(1) }

const options = (() => {
  try {
    return parseArgs({ options: { url: { type: 'string' }, username: { type: 'string' }, remote: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' } } }).values
  } catch (error) { return fail(`${error.message}\n\n${HELP}`) }
})()
if (options.help) { console.log(HELP); process.exit(0) }

const password = process.env.DEMO_PASSWORD ?? (options.remote ? '' : 'Password123!@#')
// Anyone can read the default in this repository, so an app on the internet needs its own.
if (password.length < 12) fail('Isi DEMO_PASSWORD (minimal 12 karakter) untuk password awal karyawan demo.')

try {
  const target = await openTarget({ remote: options.remote, url: options.url, username: options.username, password: process.env.ADMIN_PASSWORD })
  try {
    const status = await target.status()
    if (!status.ready) throw new Error('Buat akun admin di /setup dulu.')
    if (status.employees > 0) throw new Error(`Sudah ada ${status.employees} karyawan di ${target.name}. Seed hanya untuk aplikasi yang belum punya karyawan.`)
    const demo = buildDemo({ now: new Date(), passwordHash: await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 }) })
    console.log(`Mengisi ${target.name} dengan data demo ${demo.from} sampai ${demo.today}…`)
    await deliver(target, demo.batches, (result) => {
      // A demo name that belongs to an existing account would give that account the demo attendance.
      if (result.kind === 'users' && result.skipped > 0) throw new Error('Ada akun yang username-nya sama dengan karyawan demo. Dihentikan sebelum mengisi absensi.')
    })
    console.log(`\n✓ Selesai. Karyawan demo: andi, siti, dewi, rudi, maya, fajar, rina, agus, yoga, bambang, joko, nadia (password awal sama, diganti saat login pertama).
Untuk mencoba check-in sungguhan, ubah titik lokasi di Admin → Lokasi ke tempat Anda.`)
  } finally { await target.close() }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
