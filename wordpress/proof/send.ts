// Phase 0 proof: signs commands with WebCrypto Ed25519 (the API the Worker will use) and sends them to the proof plugin.
//   bun wordpress/proof/send.ts keygen <site-id>                 make a key pair; prints the code to paste in Tools > Jagawp Proof
//   bun wordpress/proof/send.ts send <site-id> <ajax-url> <action> [--refresh]
//   bun wordpress/proof/send.ts suite <site-id> <ajax-url>      ping and state, then every refusal case
// The private key is kept outside the repository, in ~/.config/jagawp-proof/<site-id>.json (mode 600).
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const dir = join(homedir(), '.config', 'jagawp-proof')
const keyFile = (site: string) => join(dir, `${site}.json`)
const b64 = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64')
const randomId = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex')

async function keygen(site: string) {
  if (!/^[a-z0-9-]{1,64}$/.test(site)) throw new Error('site id: a-z, 0-9, -')
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publicKey = b64(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privateKey = b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(keyFile(site), JSON.stringify({ site, publicKey, privateKey }), { mode: 0o600 })
  await chmod(keyFile(site), 0o600)
  console.log(`${site}:${publicKey}`)
}

async function loadKey(site: string) {
  const { privateKey } = JSON.parse(await readFile(keyFile(site), 'utf8')) as { privateKey: string }
  return crypto.subtle.importKey('pkcs8', Buffer.from(privateKey, 'base64'), { name: 'Ed25519' }, false, ['sign'])
}

type Command = { v: number; site: string; action: string; args: Record<string, unknown>; id: string; exp: number }

async function post(ajaxUrl: string, key: CryptoKey, command: Command, tamper?: (signed: { payload: string; sig: string }) => void) {
  const payload = JSON.stringify(command)
  const signed = { payload, sig: b64(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(payload))) }
  tamper?.(signed)
  const url = new URL(ajaxUrl)
  url.searchParams.set('action', 'jagawp')
  const started = performance.now()
  // Like the Worker: no redirects followed, a fixed time limit.
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(120_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Jagawp/0 (proof)' },
    body: new URLSearchParams(signed),
  })
  const text = await response.text()
  return { status: response.status, ms: Math.round(performance.now() - started), body: text.length > 4000 ? `${text.slice(0, 4000)}…` : text }
}

const command = (site: string, action: string, args: Record<string, unknown> = {}): Command =>
  ({ v: 1, site, action, args, id: randomId(), exp: Math.floor(Date.now() / 1000) + 300 })

async function suite(site: string, ajaxUrl: string) {
  const key = await loadKey(site)
  const replayed = command(site, 'ping')
  const cases: [string, number, () => ReturnType<typeof post>][] = [
    ['ping', 200, () => post(ajaxUrl, key, replayed)],
    ['state', 200, () => post(ajaxUrl, key, command(site, 'state'))],
    ['repeated id', 403, () => post(ajaxUrl, key, replayed)],
    ['wrong signature', 403, () => post(ajaxUrl, key, command(site, 'ping'), (s) => { s.payload = s.payload.replace('"ping"', '"state"') })],
    ['other site', 403, () => post(ajaxUrl, key, command(`${site}-x`, 'ping'))],
    ['expired', 403, () => post(ajaxUrl, key, { ...command(site, 'ping'), exp: Math.floor(Date.now() / 1000) - 1 })],
    ['unknown action', 403, () => post(ajaxUrl, key, command(site, 'eval'))],
  ]
  let failed = 0
  for (const [name, expected, run] of cases) {
    const result = await run()
    const ok = result.status === expected
    if (!ok) failed++
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${result.status} in ${result.ms} ms ${result.body.slice(0, 300)}`)
  }
  process.exit(failed ? 1 : 0)
}

const [mode, site, ajaxUrl, action] = process.argv.slice(2)
if (mode === 'keygen' && site) await keygen(site)
else if (mode === 'send' && site && ajaxUrl && action) {
  console.log(await post(ajaxUrl, await loadKey(site), command(site, action, process.argv.includes('--refresh') ? { refresh: true } : {})))
} else if (mode === 'suite' && site && ajaxUrl) await suite(site, ajaxUrl)
else {
  console.error('Usage: send.ts keygen <site-id> | send <site-id> <ajax-url> <action> [--refresh] | suite <site-id> <ajax-url>')
  process.exit(1)
}
