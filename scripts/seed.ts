// Fills an empty school-payment database with fictional demo data through the Worker's HTTP API (local or deployed),
// signed in as the bendahara (an admin account). It refuses to run when an academic year already exists, so it cannot
// run twice. The data is made in src/features/schoolpay/seed.ts; this file only signs in and sends the requests.
//
//   bun run seed -- --url http://localhost:5173 --username admin
//
// The password comes from SEED_PASSWORD (default for localhost: Password123!@#); the cashier account it creates gets
// the same password and must change it at its first sign-in.
import { parseArgs } from 'node:util'
import { SeedError, seedDemo, type Send } from '../src/features/schoolpay/seed'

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
  if (login.user!.role !== 'admin') fail('Akun ini bukan admin (bendahara).')
  await seedDemo(send, password, console.log)
  console.log(`\n✓ Selesai. Masuk sebagai ${values.username} (bendahara) atau kasir1, atau wali 0812 0000 0001 (kata sandi sama; kasir1 dan wali wajib menggantinya).`)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
