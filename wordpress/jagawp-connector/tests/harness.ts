// Shared by the connector's tests against the local WordPress (bun run wp:up): a fake dashboard on this computer
// (reached from Docker as host.docker.internal), enrolment through wp-cli, signed commands, and PASS/FAIL lines.
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { buildCommand, encodeConnectionCode, signCommand, type Command } from '../../../src/features/sites/protocol'

export const AJAX = `http://localhost:${process.env.JAGAWP_WP_PORT ?? 8091}/wp-admin/admin-ajax.php?action=jagawp`
export const SITE = 42
export const TOKEN = 'b'.repeat(64)
const WP = fileURLToPath(new URL('../../dev/wp.sh', import.meta.url))

// A fake dashboard: accepts TOKEN once per code, records what the connector sent, and serves `served.zip` as the
// connector's zip (`served.redirect` answers a redirect instead).
export const enrolments: Record<string, unknown>[] = []
export const served = { zip: Buffer.alloc(0), redirect: false, downloads: 0 }
/** What `/api/article-image/<id>` answers to a connector that sends the token: the image of an article on its way (SPEC section 15). */
export const images = new Map<number, { token: string; data: Buffer; type?: string }>()
export const dashboard = createServer((request, response) => {
  const image = /^\/api\/article-image\/(\d+)$/.exec(request.url ?? '')
  if (request.method === 'GET' && image) {
    const found = images.get(Number(image[1]))
    if (!found || request.headers['x-jagawp-token'] !== found.token) return response.writeHead(404, { 'content-type': 'application/json' }).end('{}')
    return response.writeHead(200, { 'content-type': found.type ?? 'image/jpeg' }).end(found.data)
  }
  if (request.method === 'GET' && request.url === '/connector/jagawp-connector.zip') {
    served.downloads++
    if (served.redirect) return response.writeHead(302, { location: 'https://example.org/other.zip' }).end()
    return response.writeHead(200, { 'content-type': 'application/zip' }).end(served.zip)
  }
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

export async function keyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer).toString('base64')
  return { publicKey, privateKey: pair.privateKey }
}

// Async, so the fake dashboard can answer while wp-cli waits for it.
export async function enrol(publicKey: string, token = TOKEN) {
  const code = encodeConnectionCode({ dashboard: `http://host.docker.internal:${port}`, site: SITE, publicKey, token })
  const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>(resolve =>
    execFile('bash', [WP, 'cli', 'eval-file', 'wp-content/plugins/jagawp-connector/tests/enroll.php', code], (_, stdout, stderr) => resolve({ stdout, stderr })))
  try {
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as { ok: boolean; error: string | null; connection: { site: number; key: string; user: string } | null }
  } catch {
    throw new Error(`wp-cli: ${stdout}\n${stderr}`)
  }
}

/** Puts the worktree's connector back on the local WordPress (after a test installed another over it). */
export async function syncConnector() {
  await new Promise<void>((resolve, reject) => execFile('bash', [WP, 'sync'], error => error ? reject(error) : resolve()))
}

export async function wp(...args: string[]) {
  return new Promise<string>((resolve, reject) =>
    execFile('bash', [WP, 'cli', ...args], (error, stdout, stderr) => error ? reject(new Error(`wp-cli ${args[0]} ${args[1] ?? ''}: ${stderr.split('\n').filter(line => line && !line.includes(' Container ')).slice(0, 3).join(' ')}`)) : resolve(stdout.trim())))
}

export async function send(key: CryptoKey, command: Command, tamper?: (signed: { payload: string; sig: string }) => void) {
  const signed = await signCommand(key, command)
  tamper?.(signed)
  const response = await fetch(AJAX, { method: 'POST', redirect: 'manual', body: new URLSearchParams(signed) })
  return { status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null }
}

const COMPOSE = fileURLToPath(new URL('../../dev/compose.yaml', import.meta.url))
/**
 * Runs PHP inside the running WordPress container and answers the JSON it prints: many times faster than a wp-cli container each
 * time. `load` false leaves WordPress out, for a site in maintenance.
 */
export const php = <T>(code: string, load = true) => new Promise<T>((resolve, reject) => {
  const child = execFile('docker', ['compose', '-f', COMPOSE, 'exec', '-T', '-u', '33:33', 'wordpress', 'php'], (error, stdout, stderr) => {
    try { if (error) throw error; resolve(JSON.parse(stdout.trim() || 'null') as T) } catch { reject(new Error(`php: ${stdout.slice(0, 300)} ${stderr.slice(0, 300)}`)) }
  })
  child.stdin!.end(load ? `<?php require '/var/www/html/wp-load.php'; global $wpdb; ${code}` : `<?php ${code}`)
})

type Answer = { status: number; body: Record<string, unknown> | null }
/** A command the connector took and could not do, with this code. */
export const failedWith = (result: Answer, code: string) => result.status === 422 && result.body?.code === code

let failed = 0
export function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
export const refused = (result: { status: number; body: Record<string, unknown> | null }, reason: string) =>
  result.status === 403 && result.body?.reason === reason


/** Runs the checks, counts an error as a failure, closes the fake dashboard, and exits with the result. */
export async function run(checks: () => Promise<void>): Promise<never> {
  try {
    await checks()
  } catch (error) {
    check('the run ends without an error', false, error instanceof Error ? error.message : String(error))
  }
  dashboard.close()
  console.log(failed ? `${failed} failed` : 'all passed')
  process.exit(failed ? 1 : 0)
}
