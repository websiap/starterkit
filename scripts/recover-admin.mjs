import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const remote = process.argv.includes('--remote')
// The name the admin signs in with: ADMIN_EMAIL in a project that signs in by email (ProjectConfig `login`).
const username = process.env.ADMIN_USERNAME ?? process.env.ADMIN_EMAIL
const password = process.env.ADMIN_PASSWORD
if (!username || !password) throw new Error('Set ADMIN_USERNAME (or ADMIN_EMAIL) and ADMIN_PASSWORD. Stop dev/preview first. Add --remote only for deployed Cloudflare data.')
const root = resolve(import.meta.dir, '..')
// Worker name from wrangler.jsonc (strip // comments before parsing).
const config = JSON.parse((await readFile(join(root, 'wrangler.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''))
const worker = config.name
// The Durable Object class is named after the project (see README), so the bridge reads it instead of assuming a name.
const dbClass = config.durable_objects.bindings.find((binding) => binding.name === 'DB').class_name
// The local bridge hosts the Durable Object class itself, so it needs the same AUTH_PEPPER as dev (.dev.vars). The remote one uses the deployed secret.
if (!remote && !existsSync(join(root, '.dev.vars'))) throw new Error('Create .dev.vars with AUTH_PEPPER first (see .dev.vars.example).')
const dir = await mkdtemp(join(root, '.recovery-'))
const secret = crypto.randomUUID()
let child
try {
  // The class is `Db` in the source; src/durable-objects.ts exports it under the project name.
  await writeFile(join(dir, 'worker.ts'), `${remote ? '' : `export { Db as ${dbClass} } from '../src/server/db'`}
export default { async fetch(request, env) {
 if (request.headers.get('Authorization') !== ${JSON.stringify(secret)}) return new Response(null, {status:403});
 const input = await request.json();
 const result = await env.DB.get(env.DB.idFromName('main')).recoverAdmin(input.username,input.password);
 return Response.json(result);
}}`)
  if (!remote) await copyFile(join(root, '.dev.vars'), join(dir, '.dev.vars'))
  await writeFile(join(dir, 'wrangler.json'), JSON.stringify({ name: remote ? `${worker}-recovery` : worker, main: 'worker.ts', compatibility_date: '2025-08-03', durable_objects: { bindings: [{ name: 'DB', class_name: dbClass, ...(remote ? { script_name: worker } : {}) }] }, ...(remote ? {} : { migrations: [{ tag: 'v1', new_sqlite_classes: [dbClass] }] }) }))
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = server.port; await server.stop(true)
  child = Bun.spawn(['bunx', '--no-install', 'wrangler', 'dev', '--config', join(dir, 'wrangler.json'), '--ip', '127.0.0.1', '--port', String(port), ...(remote ? ['--remote'] : ['--persist-to', resolve(process.env.STATE_DIR ?? join(root, '.wrangler/state'))])], { cwd: root, stdout: 'inherit', stderr: 'inherit' })
  let ready = false
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('Recovery bridge exited.')
    try { await fetch(`http://127.0.0.1:${port}`); ready = true; break } catch { await Bun.sleep(500) }
  }
  if (!ready) throw new Error('Recovery bridge timed out.')
  const response = await fetch(`http://127.0.0.1:${port}`, { method: 'POST', headers: { Authorization: secret, 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
  const result = await response.json()
  if (!response.ok || result.error) throw new Error(result.error ?? 'Recovery failed.')
  console.log('Admin recovered; all sessions revoked. Login and change the temporary password.')
} finally {
  if (child) { child.kill(); await child.exited }
  await rm(dir, { recursive: true, force: true })
}
