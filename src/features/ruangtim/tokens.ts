// Random tokens for links, stored only as SHA-256 hashes. Runs in the Durable Object and the Worker.
const encoder = new TextEncoder()

export const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')

export const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))

/** A new link token (64 hex characters) and the hash stored for it. */
export async function newToken() {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)))
  return { raw, hash: await digest(raw) }
}

/** The hash of a token from a link, or null when it cannot be one of ours. */
export const tokenHash = (value: unknown): Promise<string | null> =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? digest(value) : Promise.resolve(null)

// No 0/O, 1/l/I: a temporary password is read aloud or typed from a phone screen.
const READABLE = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A temporary password of 12 readable characters (about 70 bits). */
export function temporaryPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  // 256 is not a multiple of the alphabet's size; the bias is negligible for a password that must be changed at once.
  return [...bytes].map(byte => READABLE[byte % READABLE.length]).join('')
}
