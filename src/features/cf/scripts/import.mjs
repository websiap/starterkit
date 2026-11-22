// One-off import of the old apps' tokens (docs/cf-manager/SPEC.md "Migration from the old apps"). Run with
// `bun run cf-import [base-url]` (Bun, for `prompt`): reads the old D1 through wrangler (your `wrangler login`), signs in to cf-manager as
// the admin, and posts the rows to /api/admin/cf/import. Token values are never printed.
// Env: CF_IMPORT_USER, CF_IMPORT_PASSWORD (asked when missing), CF_IMPORT_DB (default cf-tunnel-manager-db).
import { spawnSync } from 'node:child_process'

const base = (process.argv[2] ?? 'https://cf-manager.fadlee.my.id').replace(/\/+$/, '')
const db = process.env.CF_IMPORT_DB ?? 'cf-tunnel-manager-db'

const read = spawnSync('bunx', ['wrangler', 'd1', 'execute', db, '--remote', '--json', '--command', 'SELECT name, account_id, api_token FROM accounts'], { stdio: ['inherit', 'pipe', 'inherit'] })
if (read.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${read.status})`)
/** @type {{ name: string, account_id: string, api_token: string }[]} */
const rows = JSON.parse(read.stdout.toString())[0]?.results ?? []
console.log(`${rows.length} baris akun di D1 ${db}, ${new Set(rows.map((r) => r.api_token)).size} token berbeda.`)
if (!rows.length) process.exit(0)

const username = process.env.CF_IMPORT_USER ?? prompt('Nama pengguna admin cf-manager:') ?? ''
const password = process.env.CF_IMPORT_PASSWORD ?? await hidden('Kata sandi:')
const headers = { 'Content-Type': 'application/json', Origin: base }
const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ username, password }), redirect: 'manual' })
if (!login.ok) throw new Error(`login gagal: ${login.status} ${await login.text()}`)
const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? ''

// One request per token: checking a token takes several Cloudflare calls, and a Worker request may make only a limited
// number of them (50 on the Free plan). Sending all tokens at once failed after the eighth.
const word = { added: 'ditambahkan', present: 'sudah ada', invalid: 'ditolak', none: 'tidak disimpan' }
const groups = Map.groupBy(rows, (r) => r.api_token)
for (const group of groups.values()) {
  const response = await fetch(`${base}/api/admin/cf/import`, { method: 'POST', headers: { ...headers, Cookie: cookie }, body: JSON.stringify({ rows: group }) })
  if (!response.ok) { console.log(`- ${group[0].name}: impor gagal (${response.status} ${await response.text()})`); continue }
  /** @type {import('../contract').ImportReport} */
  const report = await response.json()
  for (const r of report) console.log(`- ${r.label}: ${word[r.outcome]}${r.accounts ? `, ${r.accounts} akun` : ''}${r.message ? ` (${r.message})` : ''}`)
}
console.log('Selesai. Token hasil impor ditandai "pernah plaintext" di halaman Akun & token.')

/** Reads a line from the terminal without echoing it. */
function hidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin
    process.stdout.write(question + ' ')
    stdin.setRawMode(true)
    stdin.resume()
    let value = ''
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\u0003') process.exit(130)
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); resolve(value); return
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1)
        else value += ch
      }
    }
    stdin.on('data', onData)
  })
}
