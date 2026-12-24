import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { deliver, openTarget } from './deliver.mjs'
import { buildPlan, parseDump } from './zaduna.ts'

// One-time import from the old PHP/MySQL app (zaduna-absen) into this app's database.
//   bun scripts/import-zaduna.mjs <dump.sql> --dry-run           only read the dump and print what would be imported
//   bun scripts/import-zaduna.mjs <dump.sql>                     import through the running `bun run dev`, signed in as an admin
//   bun scripts/import-zaduna.mjs <dump.sql> --remote            import into the deployed Cloudflare database
// Local sign-in: --username (default admin), ADMIN_PASSWORD, and --url (default http://localhost:5173).
// Options: --until YYYY-MM-DD (skip rows dated later; default today), --timezone-offset <minutes ahead of UTC; default 420, WIB).
// Photos are not imported. Re-running is safe: rows that already exist are skipped. The dump holds password hashes: keep it outside the repo.
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const file = args.find((arg, i) => !arg.startsWith('--') && !['--until', '--timezone-offset', '--url', '--username'].includes(args[i - 1]))
if (!file) throw new Error('Usage: bun scripts/import-zaduna.mjs <dump.sql> [--dry-run] [--remote] [--until YYYY-MM-DD] [--timezone-offset 420]')
const until = option('--until')
if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('--until must be YYYY-MM-DD.')
const offsetMin = option('--timezone-offset') === undefined ? undefined : Number(option('--timezone-offset'))
if (offsetMin !== undefined && !Number.isInteger(offsetMin)) throw new Error('--timezone-offset must be a whole number of minutes.')

const plan = buildPlan(parseDump(await readFile(resolve(file), 'utf8')), { until, offsetMin })
console.log(plan.report.join('\n'))
if (flag('--dry-run')) { console.log(`\nDry run: nothing was written (${plan.batches.length} batches).`); process.exit(0) }

const target = await openTarget({ remote: flag('--remote'), url: option('--url'), username: option('--username'), password: process.env.ADMIN_PASSWORD })
try {
  await deliver(target, plan.batches)
  console.log('\nSelesai. Akun yang diimpor harus mengganti password saat login pertama (password lama tetap berlaku sekali). Foto tidak diimpor.')
} catch (error) {
  throw new Error(`${error.message} Jalankan impor lagi; baris yang sudah masuk akan dilewati.`)
} finally { await target.close() }
