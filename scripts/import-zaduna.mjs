import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildPlan, parseDump } from './zaduna.ts'

// One-time import from the old PHP/MySQL app (zaduna-absen) into this app's database.
//   bun scripts/import-zaduna.mjs <dump.sql> --dry-run           only read the dump and print what would be imported
//   bun scripts/import-zaduna.mjs <dump.sql>                     import into the LOCAL database (stop dev/preview first)
//   bun scripts/import-zaduna.mjs <dump.sql> --remote            import into the deployed Cloudflare database
// Options: --until YYYY-MM-DD (skip rows dated later; default today), --timezone-offset <minutes ahead of UTC; default 420, WIB).
// Photos are not imported. Re-running is safe: rows that already exist are skipped. The dump holds password hashes: keep it outside the repo.
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const file = args.find((arg, i) => !arg.startsWith('--') && !['--until', '--timezone-offset'].includes(args[i - 1]))
if (!file) throw new Error('Usage: bun scripts/import-zaduna.mjs <dump.sql> [--dry-run] [--remote] [--until YYYY-MM-DD] [--timezone-offset 420]')
const until = option('--until')
if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('--until must be YYYY-MM-DD.')
const offsetMin = option('--timezone-offset') === undefined ? undefined : Number(option('--timezone-offset'))
if (offsetMin !== undefined && !Number.isInteger(offsetMin)) throw new Error('--timezone-offset must be a whole number of minutes.')

const plan = buildPlan(parseDump(await readFile(resolve(file), 'utf8')), { until, offsetMin })
console.log(plan.report.join('\n'))
if (flag('--dry-run')) { console.log(`\nDry run: nothing was written (${plan.batches.length} batches).`); process.exit(0) }

const remote = flag('--remote')
const root = resolve(import.meta.dir, '..')
// Worker name from wrangler.jsonc (strip // comments before parsing).
const config = JSON.parse((await readFile(join(root, 'wrangler.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''))
const worker = config.name
// The Durable Object class is named after the project (see README), so the bridge reads it instead of assuming a name.
const dbClass = config.durable_objects.bindings.find((binding) => binding.name === 'DB').class_name
if (!remote && !existsSync(join(root, '.dev.vars'))) throw new Error('Create .dev.vars with AUTH_PEPPER first (see .dev.vars.example).')
const dir = await mkdtemp(join(root, '.import-'))
const secret = crypto.randomUUID()
let child
try {
  // A temporary Worker that exposes Db.importLegacy (exported under the class_name) over a secret-guarded URL on 127.0.0.1 for the length of this run. Like auth:recover,
  // nothing about it stays in the app: there is no import route to attack in production.
  await writeFile(join(dir, 'worker.ts'), `${remote ? '' : `export { Db as ${dbClass} } from '../src/server/db'`}
export default { async fetch(request, env) {
 if (request.headers.get('Authorization') !== ${JSON.stringify(secret)}) return new Response(null, {status:403});
 return Response.json(await env.DB.get(env.DB.idFromName('main')).absensiImportLegacy(await request.json()));
}}`)
  if (!remote) await copyFile(join(root, '.dev.vars'), join(dir, '.dev.vars'))
  await writeFile(join(dir, 'wrangler.json'), JSON.stringify({ name: remote ? `${worker}-import` : worker, main: 'worker.ts', compatibility_date: '2025-08-03', durable_objects: { bindings: [{ name: 'DB', class_name: dbClass, ...(remote ? { script_name: worker } : {}) }] }, ...(remote ? {} : { migrations: [{ tag: 'v1', new_sqlite_classes: [dbClass] }] }) }))
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = server.port; await server.stop(true)
  child = Bun.spawn(['bunx', '--no-install', 'wrangler', 'dev', '--config', join(dir, 'wrangler.json'), '--ip', '127.0.0.1', '--port', String(port), ...(remote ? ['--remote'] : ['--persist-to', resolve(process.env.STATE_DIR ?? join(root, '.wrangler/state'))])], { cwd: root, stdout: 'ignore', stderr: 'inherit' })
  let ready = false
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('Import bridge exited.')
    try { await fetch(`http://127.0.0.1:${port}`); ready = true; break } catch { await Bun.sleep(500) }
  }
  if (!ready) throw new Error('Import bridge timed out.')

  const totals = {}
  const problems = []
  for (const [index, batch] of plan.batches.entries()) {
    const response = await fetch(`http://127.0.0.1:${port}`, { method: 'POST', headers: { Authorization: secret, 'Content-Type': 'application/json' }, body: JSON.stringify(batch) })
    const result = await response.json()
    if (!response.ok || result.error) throw new Error(`Batch ${index + 1}/${plan.batches.length} (${batch.kind}) failed: ${result.error ?? response.status}. Run the import again; finished rows are skipped.`)
    const total = (totals[result.kind] ??= { created: 0, skipped: 0 })
    total.created += result.created; total.skipped += result.skipped
    problems.push(...result.problems)
    process.stdout.write(`\r${index + 1}/${plan.batches.length} batches`)
  }
  console.log('\n')
  for (const [kind, total] of Object.entries(totals)) console.log(`${kind}: ${total.created} dibuat, ${total.skipped} dilewati (sudah ada atau tidak valid)`)
  if (problems.length) console.log(`\nCatatan:\n- ${[...new Set(problems)].slice(0, 40).join('\n- ')}`)
  console.log('\nSelesai. Akun yang diimpor harus mengganti password saat login pertama (password lama tetap berlaku sekali). Foto tidak diimpor.')
} finally {
  if (child) { child.kill(); await child.exited }
  await rm(dir, { recursive: true, force: true })
}
