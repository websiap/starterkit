// Cloudflare API tokens at rest (docs/cf-manager/SPEC.md "Tokens and accounts"): AES-GCM under CF_TOKEN_KEY.
// Runs only inside the Durable Object: a decrypted token never leaves it.

const keys = new Map<string, Promise<CryptoKey>>()

function key(hex: string): Promise<CryptoKey> {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('CF_TOKEN_KEY must be 64 hex characters')
  let found = keys.get(hex)
  if (!found) {
    const raw = new Uint8Array(32)
    for (let i = 0; i < 32; i++) raw[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    found = crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    keys.set(hex, found)
  }
  return found
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

export type Sealed = { ciphertext: string; iv: string }

export async function sealToken(env: Cloudflare.Env, token: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env.CF_TOKEN_KEY), new TextEncoder().encode(token))
  return { ciphertext: toBase64(new Uint8Array(data)), iv: toBase64(iv) }
}

export async function openToken(env: Cloudflare.Env, sealed: Sealed): Promise<string> {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(sealed.iv) }, await key(env.CF_TOKEN_KEY), fromBase64(sealed.ciphertext))
  return new TextDecoder().decode(data)
}
