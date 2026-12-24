import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// Delivers import batches (src/features/legacy/contract.ts) to a database: used by `bun run seed` and import-zaduna.mjs.
//   local   through the running `bun run dev`, as an admin (POST /api/admin/import, which only exists in development)
//   remote  through a temporary Worker on 127.0.0.1, guarded by a secret, that calls the deployed Durable Object with your
//           Cloudflare login. Nothing about it stays in the app: a deployed app has no import route to attack.

const LOCAL_HOSTS = ['localhost', '127.0.0.1']

/** `status()` tells whether the app is set up and how many employees it has; `send(batch)` applies one batch. Always `close()`. */
export const openTarget = ({ remote, ...local }) => (remote ? openRemote() : openLocal(local))

async function openLocal({ url = 'http://localhost:5173', username = 'admin', password = 'Password123!@#' }) {
  const base = new URL(url)
  if (!LOCAL_HOSTS.includes(base.hostname)) throw new Error('--url hanya untuk server dev di komputer ini. Untuk aplikasi yang sudah terpasang pakai --remote.')
  let cookie = ''
  const call = async (method, path, body, allow = []) => {
    let response
    try {
      response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', Origin: base.origin, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
    } catch { throw new Error(`Tidak ada server di ${base.origin}. Jalankan \`bun run dev\` dulu, atau beri alamatnya dengan --url.`) }
    const data = await response.json().catch(() => null)
    if (!response.ok && !allow.includes(response.status)) throw new Error(`${method} ${path} → ${response.status}: ${data?.error ?? 'jawaban tidak dikenal'}`)
    return { response, data }
  }
  const { response, data } = await call('POST', '/api/auth/login', { username, password }, [401])
  if (!response.ok) throw new Error(`Login sebagai "${username}" gagal. Beri akun admin dengan --username dan ADMIN_PASSWORD.`)
  if (data.user?.role !== 'admin') throw new Error(`Akun "${username}" bukan admin.`)
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  return {
    name: base.origin,
    status: async () => ({ ready: true, employees: (await call('GET', '/api/admin/employees?size=1')).data.total }),
    send: async (batch) => (await call('POST', '/api/admin/import', batch)).data,
    close: async () => { await call('POST', '/api/auth/logout', {}).catch(() => {}) },
  }
}

async function openRemote() {
  const root = resolve(import.meta.dir, '..')
  // Worker name from wrangler.jsonc (strip // comments before parsing).
  const config = JSON.parse((await readFile(join(root, 'wrangler.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''))
  // The Durable Object class is named after the project (see README), so the bridge reads it instead of assuming a name.
  const dbClass = config.durable_objects.bindings.find((binding) => binding.name === 'DB').class_name
  const dir = await mkdtemp(join(root, '.import-'))
  const secret = crypto.randomUUID()
  let child
  const close = async () => {
    if (child) { child.kill(); await child.exited }
    await rm(dir, { recursive: true, force: true })
  }
  try {
    await writeFile(join(dir, 'worker.ts'), `export default { async fetch(request, env) {
 if (request.headers.get('Authorization') !== ${JSON.stringify(secret)}) return new Response(null, {status:403});
 const db = env.DB.get(env.DB.idFromName('main'));
 if (request.method === 'GET') return Response.json({ ready: !(await db.authStatus(null)).setup, employees: (await db.absensiListEmployees('?size=1')).total });
 return Response.json(await db.absensiImportLegacy(await request.json()));
}}`)
    await writeFile(join(dir, 'wrangler.json'), JSON.stringify({ name: `${config.name}-import`, main: 'worker.ts', compatibility_date: '2025-08-03', durable_objects: { bindings: [{ name: 'DB', class_name: dbClass, script_name: config.name }] } }))
    const server = Bun.serve({ port: 0, fetch: () => new Response() })
    const port = server.port; await server.stop(true)
    child = Bun.spawn(['bunx', '--no-install', 'wrangler', 'dev', '--config', join(dir, 'wrangler.json'), '--ip', '127.0.0.1', '--port', String(port), '--remote'], { cwd: root, stdout: 'ignore', stderr: 'inherit' })
    let ready = false
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null) throw new Error('Import bridge exited.')
      try { await fetch(`http://127.0.0.1:${port}`); ready = true; break } catch { await Bun.sleep(500) }
    }
    if (!ready) throw new Error('Import bridge timed out.')
    const call = async (body) => {
      const response = await fetch(`http://127.0.0.1:${port}`, { method: body ? 'POST' : 'GET', headers: { Authorization: secret, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result || result.error) throw new Error(result?.error ?? `Import bridge answered ${response.status}.`)
      return result
    }
    return { name: `Worker ${config.name} di Cloudflare`, status: () => call(), send: call, close }
  } catch (error) { await close(); throw error }
}

/** Sends every batch and prints the totals and notes. `check(result)` may stop the run after a batch by throwing. */
export async function deliver(target, batches, check = () => {}) {
  const totals = {}
  const problems = []
  for (const [index, batch] of batches.entries()) {
    let result
    try { result = await target.send(batch) } catch (error) { throw new Error(`Batch ${index + 1}/${batches.length} (${batch.kind}) gagal: ${error.message}`) }
    const total = (totals[result.kind] ??= { created: 0, skipped: 0 })
    total.created += result.created; total.skipped += result.skipped
    problems.push(...result.problems)
    check(result)
    process.stdout.write(`\r${index + 1}/${batches.length} batch`)
  }
  console.log('\n')
  for (const [kind, total] of Object.entries(totals)) console.log(`${kind}: ${total.created} dibuat, ${total.skipped} dilewati (sudah ada atau tidak valid)`)
  if (problems.length) console.log(`\nCatatan:\n- ${[...new Set(problems)].slice(0, 40).join('\n- ')}`)
}
