import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const remote = process.argv.includes('--remote')
const username = process.env.CMS_USERNAME
const password = process.env.CMS_PASSWORD
if (!username || !password) throw new Error('Set CMS_USERNAME and CMS_PASSWORD. Stop dev/preview first. Add --remote only for deployed Cloudflare data.')
const root = resolve(import.meta.dir, '..')
// The local bridge hosts Db itself, so it needs the same AUTH_PEPPER as dev (.dev.vars). Remote Db uses the deployed secret.
if (!remote && !existsSync(join(root, '.dev.vars'))) throw new Error('Create .dev.vars with AUTH_PEPPER first (see .dev.vars.example).')
const dir = await mkdtemp(join(root, '.recovery-'))
const secret = crypto.randomUUID()
let child
try {
  await writeFile(join(dir, 'worker.ts'), `${remote ? '' : "export { Db } from '../src/server/db'"}
export default { async fetch(request, env) {
 if (request.headers.get('Authorization') !== ${JSON.stringify(secret)}) return new Response(null, {status:403});
 const input = await request.json();
 const result = await env.DB.get(env.DB.idFromName('main')).recoverAdmin(input.username,input.password);
 return Response.json(result);
}}`)
  if (!remote) await copyFile(join(root, '.dev.vars'), join(dir, '.dev.vars'))
  await writeFile(join(dir, 'wrangler.json'), JSON.stringify({ name: remote ? 'ruang-cms-recovery' : 'ruang-cms', main: 'worker.ts', compatibility_date: '2025-08-03', durable_objects: { bindings: [{ name: 'DB', class_name: 'Db', ...(remote ? { script_name: 'ruang-cms' } : {}) }] }, ...(remote ? {} : { migrations: [{ tag: 'v1', new_sqlite_classes: ['Db'] }] }) }))
  const server = Bun.serve({ port: 0, fetch: () => new Response() })
  const port = server.port; await server.stop(true)
  child = Bun.spawn(['bunx', '--no-install', 'wrangler', 'dev', '--config', join(dir, 'wrangler.json'), '--ip', '127.0.0.1', '--port', String(port), ...(remote ? ['--remote'] : ['--persist-to', resolve(process.env.CMS_STATE_DIR ?? join(root, '.wrangler/state'))])], { cwd: root, stdout: 'inherit', stderr: 'inherit' })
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
