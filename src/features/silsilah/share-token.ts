// Share link tokens: 24 random bytes as base64url (32 characters). Only the SHA-256 of a token is stored.
const TOKEN = /^[A-Za-z0-9_-]{32}$/

export const newToken = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_')
}

/** The hash to look a token up by, or null when it cannot be one of ours (so the database is not asked). */
export async function tokenHash(token: string | undefined): Promise<string | null> {
  if (!token || !TOKEN.test(token)) return null
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
