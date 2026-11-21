// Seeds demo data into a running Worker (local or deployed) through its HTTP API: `bun run seed -- --help`.
// The data itself is made in src/features/demo/seed.ts; this file only signs in and sends the requests.
import { parseArgs } from 'node:util'
import { seedDemo, type Send } from '../src/features/demo/seed'
import { BUSINESSES, type BusinessKey } from '../src/features/demo/catalog'

const HELP = `Usage: bun run seed -- [options]

Fills an empty database (books not set up yet) with a made-up business: contacts, items, opening balances,
then every day of the period in order: invoices, cash sales, quotes, payments, bills, expenses, returns,
stock counts, VAT, depreciation, bank transfers, reconciliations, and last month's bank statement.

  --business <key>   dagang (trading, default), jasa (services), or manufaktur (manufacturing)
  --url <url>        the Worker (default http://localhost:5173)
  --months <n>       whole months before the current one (default 12)
  --today <date>     the last day with data, YYYY-MM-DD (default: today in Asia/Jakarta)
  --seed <n>         the same seed and today give the same data (default 1)
  --username <name>  the admin to sign in as, or to create on a new database (default pemilik)

The password comes from SEED_PASSWORD. On http://localhost it defaults to uji-coba-lokal-123.
A new database's first account is created when none exists yet; when the Worker has a SETUP_CODE
secret, give it in SEED_SETUP_CODE.`

const { values } = parseArgs({
  options: {
    business: { type: 'string', default: 'dagang' },
    url: { type: 'string', default: 'http://localhost:5173' },
    months: { type: 'string', default: '12' },
    today: { type: 'string' },
    seed: { type: 'string', default: '1' },
    username: { type: 'string', default: 'pemilik' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) { console.log(HELP); process.exit(0) }

const fail = (message: string): never => { console.error(message); process.exit(1) }
const business = values.business as BusinessKey
if (!(business in BUSINESSES)) fail(`--business must be one of: ${Object.keys(BUSINESSES).join(', ')}`)
const months = Number(values.months)
if (!Number.isInteger(months) || months < 1 || months > 36) fail('--months must be 1 to 36')
const seed = Number(values.seed)
if (!Number.isInteger(seed)) fail('--seed must be a whole number')
const today = values.today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail('--today must be YYYY-MM-DD')

const base = new URL(values.url)
const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1'
const password = process.env.SEED_PASSWORD ?? (local ? 'uji-coba-lokal-123' : fail('Set SEED_PASSWORD (the admin password) to seed a remote Worker.'))

let cookie = ''
const send: Send = async (path, method = 'GET', body) => {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { Origin: base.origin, Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const session = response.headers.getSetCookie().map((line) => line.split(';')[0]!).filter((pair) => !pair.endsWith('='))
  if (session.length) cookie = session.join('; ')
  const text = await response.text()
  let parsed: unknown = text
  try { parsed = JSON.parse(text) } catch { /* not JSON: keep the text for the error */ }
  return { status: response.status, body: parsed }
}

const status = await send('/api/auth/me')
if (status.status !== 200) fail(`${base.origin} did not answer /api/auth/me (${status.status}). Is the Worker running?`)
const fresh = (status.body as { setup?: boolean }).setup === true
const signIn = fresh
  ? await send('/api/auth/register', 'POST', { username: values.username, password, setupCode: process.env.SEED_SETUP_CODE })
  : await send('/api/auth/login', 'POST', { username: values.username, password })
if (signIn.status !== 200) fail(`${fresh ? 'Creating' : 'Signing in as'} ${values.username} failed (${signIn.status}): ${(signIn.body as { error?: string }).error ?? ''}`)
console.log(`${fresh ? 'Created and signed in as' : 'Signed in as'} ${values.username} on ${base.origin}.`)

const started = Date.now()
try {
  const summary = await seedDemo(send, { business, months, today, seed, log: (message) => console.log(message) })
  console.log(`\n${BUSINESSES[business].name}, ${summary.from} to ${summary.to}, ${summary.requests} requests in ${Math.round((Date.now() - started) / 1000)} s:`)
  for (const [what, n] of Object.entries(summary.counts)) console.log(`  ${what}: ${n}`)
} catch (error) {
  fail(`\nSeed stopped: ${error instanceof Error ? error.message : String(error)}`)
}
