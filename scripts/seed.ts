// Fills an empty bimbel database with fictional demo data through the Worker's HTTP API (local or deployed), signed in
// as the central admin: two branches with a branch admin each, four programs, eight teachers, about forty students, a weekly
// schedule, invoices for three months with some paid in full and some in part, a discount, two balances and two leaves, cash entries, students on session
// packages and on a fee per visit with their lessons, and a fortnight of teacher
// attendance. It refuses to run when a branch already exists, so it cannot run twice. The data is made in
// src/features/bimbel/seed.ts; this file only signs in and sends the requests.
//
//   bun run seed -- --url http://localhost:5173 --username admin
//
// The password of the central admin comes from SEED_PASSWORD (default for localhost: Password123!@#); the accounts it
// creates get the same password and must change it at their first sign-in.
import { parseArgs } from 'node:util'
import { SeedError, seedDemo, type Send } from '../src/features/bimbel/seed'

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://localhost:5173' }, username: { type: 'string', default: 'admin' }, help: { type: 'boolean', short: 'h' } } })
if (values.help) { console.log('Pemakaian: bun run seed -- [--url http://localhost:5173] [--username admin]\nPassword dari SEED_PASSWORD (bawaan di localhost: Password123!@#).'); process.exit(0) }

const base = new URL(values.url!)
const local = ['localhost', '127.0.0.1'].includes(base.hostname)
const password = process.env.SEED_PASSWORD ?? (local ? 'Password123!@#' : '')
const fail = (message: string): never => { console.error(`\n✗ ${message}`); process.exit(1) }
if (!password) fail('Isi SEED_PASSWORD untuk Worker yang bukan localhost.')

let cookie = ''
const send: Send = async (method, path, body, allow = []) => {
  const response = await fetch(new URL(path, base), { method, headers: { 'Content-Type': 'application/json', Origin: base.origin, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok && !allow.includes(response.status)) throw new SeedError(`${method} ${path} → ${response.status}: ${data?.error ?? text}`)
  if (path === '/api/auth/login') cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  return { ...data, __status: response.status }
}

try {
  const login = await send<{ user?: { role: string } }>('POST', '/api/auth/login', { username: values.username, password }, [401])
  if (!login.user) fail('Login gagal. Periksa --username dan SEED_PASSWORD.')
  if (login.user!.role !== 'admin') fail('Akun ini bukan admin.')
  await seedDemo(send, password, console.log)
  console.log(`\n✓ Selesai. Masuk sebagai ${values.username}, admin-sby, admin-mlg, g-001 atau g-002 (kata sandi sama; akun baru wajib menggantinya).`)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
