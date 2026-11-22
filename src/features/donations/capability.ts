// The private invoice capability (DESIGN §4.1): the token shape, its hash, and its lifetime. Shared by the
// checkout that mints the first token, the invoice module that verifies it, and the CS tasks that mint a fresh
// link — kept here so none of those modules has to import another.
export const CAPABILITY_TTL = 30 * 24 * 60 * 60 * 1000

/** The token shape the checkout mints: 64 lowercase hex characters. Anything else is refused before it is hashed. */
export const CAPABILITY_TEST = /^[0-9a-f]{64}$/

/** The database keeps only the SHA-256 of a capability token. */
export const hashToken = async (token: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
