// Worker-side crypto for the vault API: the server-side hash of the client's master-password hash, refresh-token
// hashes, and HS256 access tokens. Bitwarden clients decode the access token, so it must be a JWT.

const encoder = new TextEncoder()
const PBKDF2_ITERATIONS = 100_000 // the Workers cap

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), ch => ch.charCodeAt(0))
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (text: string) => unb64(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4))

async function pbkdf2(secret: string, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256))
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** `<salt b64>$<digest b64>` of the master-password hash a client sent. */
export async function hashPassword(clientHash: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `${b64(salt)}$${b64(await pbkdf2(clientHash, salt))}`
}

/** Pays the same cost when the account is missing (`stored` null), so timing does not reveal accounts. */
export async function verifyPassword(clientHash: string, stored: string | null): Promise<boolean> {
  const [salt, digest] = (stored ?? `${b64(new Uint8Array(16))}$`).split('$') as [string, string]
  const actual = await pbkdf2(clientHash, unb64(salt))
  return stored !== null && equal(actual, unb64(digest))
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(48)))

/** The JWT signing key, derived from AUTH_PEPPER so the vault needs no secret of its own. */
async function jwtKey(pepper: string) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(pepper), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode('vaultkit-jwt') },
    base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'])
}

export type AccessClaims = { sub: string; email: string; name: string; sstamp: string }

export const ACCESS_TOKEN_SECONDS = 3600

export async function signAccessToken(pepper: string, claims: AccessClaims, issuer: string): Promise<string> {
  const iat = Math.floor(Date.now() / 1000)
  const payload = { ...claims, iss: issuer, iat, nbf: iat, exp: iat + ACCESS_TOKEN_SECONDS, premium: true, email_verified: true, amr: ['Application'], scope: ['api', 'offline_access'] }
  const data = `${b64url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))}.${b64url(encoder.encode(JSON.stringify(payload)))}`
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await jwtKey(pepper), encoder.encode(data)))
  return `${data}.${b64url(signature)}`
}

/** The claims of a valid, unexpired token, or null. */
export async function verifyAccessToken(pepper: string, token: string): Promise<AccessClaims | null> {
  const [header, payload, signature] = token.split('.')
  if (!header || !payload || !signature) return null
  try {
    const ok = await crypto.subtle.verify('HMAC', await jwtKey(pepper), unb64url(signature), encoder.encode(`${header}.${payload}`))
    if (!ok) return null
    const claims = JSON.parse(new TextDecoder().decode(unb64url(payload))) as AccessClaims & { exp?: number }
    if (typeof claims.exp !== 'number' || claims.exp < Date.now() / 1000 || typeof claims.sub !== 'string') return null
    return claims
  } catch {
    return null
  }
}
