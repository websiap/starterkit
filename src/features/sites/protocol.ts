// What the dashboard and the connector (wordpress/jagawp-connector/) agree on. Both are tested against the same vectors
// (wordpress/jagawp-connector/tests/vectors.json), so a change here needs the same change in the connector's PHP.

export const PROTOCOL_VERSION = 1
/** How long a signed command is valid. The connector refuses one that expires more than 10 minutes ahead. */
export const COMMAND_TTL_SECONDS = 300
const CODE_PREFIX = 'jagawp1.'

/** What the connection code carries (SPEC section 4): dashboard address, site id, public key, one-time token. */
export type ConnectionCode = { dashboard: string; site: number; publicKey: string; token: string }

export type Command = { v: number; site: number; action: string; args: Record<string, unknown>; id: string; exp: number }

/** The form fields posted to the site's `admin-ajax.php?action=jagawp`. */
export type SignedCommand = { payload: string; sig: string }

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const base64url = (text: string) => base64(new TextEncoder().encode(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function encodeConnectionCode(code: ConnectionCode): string {
  return CODE_PREFIX + base64url(JSON.stringify({ v: PROTOCOL_VERSION, d: code.dashboard, s: code.site, k: code.publicKey, t: code.token }))
}

/** `now` in milliseconds. The id is random, so the connector can refuse a command it has seen. */
export function buildCommand(site: number, action: string, args: Record<string, unknown> = {}, now = Date.now()): Command {
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
  return { v: PROTOCOL_VERSION, site, action, args, id, exp: Math.floor(now / 1000) + COMMAND_TTL_SECONDS }
}

/** Signs the exact payload string the connector will verify. `key` comes from `signingKey` in keys.ts. */
export async function signCommand(key: CryptoKey, command: Command): Promise<SignedCommand> {
  const payload = JSON.stringify(command)
  const sig = await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(payload))
  return { payload, sig: base64(new Uint8Array(sig)) }
}
