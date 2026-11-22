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
const password = process.env.CF_IMPORT_PASSWORD ?? prompt('Kata sandi (terlihat saat diketik; atau isi CF_IMPORT_PASSWORD):') ?? ''
const headers = { 'Content-Type': 'application/json', Origin: base }
const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ username, password }), redirect: 'manual' })
if (!login.ok) throw new Error(`login gagal: ${login.status} ${await login.text()}`)
const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? ''

const response = await fetch(`${base}/api/admin/cf/import`, { method: 'POST', headers: { ...headers, Cookie: cookie }, body: JSON.stringify({ rows }) })
if (!response.ok) throw new Error(`impor gagal: ${response.status} ${await response.text()}`)
/** @type {import('../contract').ImportReport} */
const report = await response.json()
const word = { added: 'ditambahkan', present: 'sudah ada', invalid: 'ditolak', none: 'tidak disimpan' }
for (const r of report) console.log(`- ${r.label}: ${word[r.outcome]}${r.accounts ? `, ${r.accounts} akun` : ''}${r.message ? ` (${r.message})` : ''}`)
console.log('Selesai. Token hasil impor ditandai "pernah plaintext" di halaman Akun & token.')
