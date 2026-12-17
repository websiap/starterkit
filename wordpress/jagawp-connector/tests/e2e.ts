// The connector on the local WordPress (bun run wp:up), driven by the dashboard's own protocol code.
// Covers TC-05 (refusals change nothing), TC-06 (WebCrypto signatures verify in PHP), and the connector's side of
// enrolment and TC-07 (after a reconnection the old key no longer works). Run: bun run connector:test
// It leaves the local site disconnected.
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { buildCommand, encodeConnectionCode, signCommand, type Command } from '../../../src/features/sites/protocol'

const AJAX = `http://localhost:${process.env.JAGAWP_WP_PORT ?? 8091}/wp-admin/admin-ajax.php?action=jagawp`
const SITE = 42
const TOKEN = 'b'.repeat(64)
const WP = fileURLToPath(new URL('../../dev/wp.sh', import.meta.url))

// A fake dashboard: accepts TOKEN once per code, records what the connector sent.
const enrolments: Record<string, unknown>[] = []
const dashboard = createServer((request, response) => {
  let text = ''
  request.on('data', chunk => { text += chunk })
  request.on('end', () => {
    const body = JSON.parse(text || '{}') as Record<string, unknown>
    const answer = (status: number, json: unknown) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
    if (request.url !== '/api/connector/enroll') return answer(404, {})
    if (body.token !== TOKEN || body.site !== SITE) return answer(400, { error: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' })
    enrolments.push(body)
    answer(200, { ok: true })
  })
})
await new Promise<void>(resolve => dashboard.listen(0, '0.0.0.0', resolve))
const port = (dashboard.address() as AddressInfo).port

async function keyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer).toString('base64')
  return { publicKey, privateKey: pair.privateKey }
}

// Async, so the fake dashboard can answer while wp-cli waits for it.
async function enrol(publicKey: string, token = TOKEN) {
  const code = encodeConnectionCode({ dashboard: `http://host.docker.internal:${port}`, site: SITE, publicKey, token })
  const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>(resolve =>
    execFile('bash', [WP, 'cli', 'eval-file', 'wp-content/plugins/jagawp-connector/tests/enroll.php', code], (_, stdout, stderr) => resolve({ stdout, stderr })))
  try {
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as { ok: boolean; error: string | null; connection: { site: number; key: string; user: string } | null }
  } catch {
    throw new Error(`wp-cli: ${stdout}\n${stderr}`)
  }
}

async function send(key: CryptoKey, command: Command, tamper?: (signed: { payload: string; sig: string }) => void) {
  const signed = await signCommand(key, command)
  tamper?.(signed)
  const response = await fetch(AJAX, { method: 'POST', redirect: 'manual', body: new URLSearchParams(signed) })
  return { status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null }
}

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const refused = (result: { status: number; body: Record<string, unknown> | null }, reason: string) =>
  result.status === 403 && result.body?.reason === reason

try {
  const first = await keyPair()
  const ping = () => buildCommand(SITE, 'ping')

  // Enrolment.
  const wrong = await enrol(first.publicKey, 'c'.repeat(64))
  check('a refused code shows the dashboard’s message and stores nothing', !wrong.ok && wrong.error === 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' && wrong.connection === null, wrong)
  check('not connected: commands are refused', refused(await send(first.privateKey, ping()), 'not_connected'))
  const enrolled = await enrol(first.publicKey)
  check('enrolment stores the key and the administrator', enrolled.ok && enrolled.connection?.key === first.publicKey && enrolled.connection?.user === 'admin', enrolled)
  const sent = enrolments.at(-1) ?? {}
  check('enrolment sends the site’s addresses', String(sent.home_url).startsWith('http://localhost') && String(sent.ajax_url).endsWith('/wp-admin/admin-ajax.php') && sent.user === 'admin', sent)

  // TC-05 and TC-06.
  const once = ping()
  const ok = await send(first.privateKey, once)
  check('a signed ping answers with versions', ok.status === 200 && ok.body?.ok === true && typeof ok.body.wp === 'string' && ok.body.connector === '0.1.0', ok)
  const state = await send(first.privateKey, buildCommand(SITE, 'state', { refresh: true }))
  const body = state.body as { plugins?: { file: string; active: boolean }[]; themes?: { active: boolean }[]; admins?: string[]; file_mods?: boolean; translations?: number } | null
  check('state lists plugins, themes, administrators, and file changes', state.status === 200
    && !!body?.plugins?.some(p => p.file === 'jagawp-connector/jagawp-connector.php' && p.active)
    && body.themes?.filter(t => t.active).length === 1 && !!body.admins?.includes('admin')
    && body.file_mods === true && typeof body.translations === 'number', state)
  check('a repeated id is refused', refused(await send(first.privateKey, once), 'replay'))
  check('a wrong signature is refused', refused(await send(first.privateKey, ping(), s => { s.payload = s.payload.replace('"ping"', '"forget"') }), 'signature'))
  check('another site’s id is refused', refused(await send(first.privateKey, { ...ping(), site: SITE + 1 }), 'site'))
  check('an expired command is refused', refused(await send(first.privateKey, { ...ping(), exp: Math.floor(Date.now() / 1000) - 1 }), 'expired'))
  check('an unknown action is refused', refused(await send(first.privateKey, buildCommand(SITE, 'eval', { code: 'phpinfo();' })), 'action'))
  check('a missing signature is refused', (await fetch(AJAX, { method: 'POST', body: new URLSearchParams({ payload: '{}' }) })).status === 403)
  const stranger = await keyPair()
  check('a forget signed by another key is refused', refused(await send(stranger.privateKey, buildCommand(SITE, 'forget')), 'signature'))
  check('…and changes nothing', (await send(first.privateKey, ping())).status === 200)

  // TC-07, connector side: a new code replaces the key.
  const second = await keyPair()
  check('reconnecting with a new code', (await enrol(second.publicKey)).ok)
  check('the old key no longer works', refused(await send(first.privateKey, ping()), 'signature'))
  check('the new key works', (await send(second.privateKey, ping())).status === 200)

  // Forget.
  check('forget answers ok', (await send(second.privateKey, buildCommand(SITE, 'forget'))).status === 200)
  check('after forget, commands are refused', refused(await send(second.privateKey, ping()), 'not_connected'))
} finally {
  dashboard.close()
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
