// Dev tool: registers a vault account the way a Bitwarden client would, so the official CLI can sign in to a local
// server before the web vault exists. Usage:
//   bun src/features/vaultkit/scripts/register.ts <base-url> <email> <master-password>
// e.g. bun src/features/vaultkit/scripts/register.ts http://localhost:5173/api/bw me@example.com 'correct horse battery'
// Bitwarden's scheme: master key = PBKDF2-SHA256(password, email, 600k); server hash = PBKDF2(master key, password, 1);
// the 64-byte user key is wrapped (AES-256-CBC + HMAC, EncString type 2) by the HKDF-stretched master key; the RSA
// private key (PKCS#8) is wrapped by the user key.

const [base, emailArg, password] = process.argv.slice(2)
if (!base || !emailArg || !password) {
  console.error('Usage: bun register.ts <base-url> <email> <master-password>')
  process.exit(1)
}
const email = emailArg.trim().toLowerCase()
const ITERATIONS = 600_000
const enc = new TextEncoder()
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

async function pbkdf2(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256))
}

/** HKDF-Expand (RFC 5869) with one block: what Bitwarden calls stretching the master key. */
async function hkdfExpand(prk: Uint8Array<ArrayBuffer>, info: string) {
  const key = await crypto.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new Uint8Array([...enc.encode(info), 1])))
}

async function encString(plain: Uint8Array<ArrayBuffer>, encKey: Uint8Array<ArrayBuffer>, macKey: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const aes = await crypto.subtle.importKey('raw', encKey, 'AES-CBC', false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aes, plain))
  const hmac = await crypto.subtle.importKey('raw', macKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, new Uint8Array([...iv, ...ct])))
  return `2.${b64(iv)}|${b64(ct)}|${b64(mac)}`
}

const masterKey = await pbkdf2(enc.encode(password), enc.encode(email), ITERATIONS)
const masterPasswordHash = b64(await pbkdf2(masterKey, enc.encode(password), 1))
const stretchedEnc = await hkdfExpand(masterKey, 'enc')
const stretchedMac = await hkdfExpand(masterKey, 'mac')

const userKey = crypto.getRandomValues(new Uint8Array(64))
const protectedKey = await encString(userKey, stretchedEnc, stretchedMac)

const pair = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['encrypt', 'decrypt'])
const publicKey = b64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)))
const privateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
const encryptedPrivateKey = await encString(privateKey, userKey.slice(0, 32), userKey.slice(32))

const response = await fetch(`${base.replace(/\/$/, '')}/identity/accounts/register`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, name: email.split('@')[0], masterPasswordHash, key: protectedKey, kdf: 0, kdfIterations: ITERATIONS, keys: { publicKey, encryptedPrivateKey } }),
})
console.log(response.status, await response.text())
process.exit(response.ok ? 0 : 1)

export {}
