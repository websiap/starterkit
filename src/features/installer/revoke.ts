import type { DeletedAccount } from './contract'

/** `revocation_endpoint` in https://dash.cloudflare.com/.well-known/openid-configuration (read 2026-12-24). */
export const REVOKE_URL = 'https://dash.cloudflare.com/oauth2/revoke'

/** Asks Cloudflare to withdraw OAuth permissions; says 'done' only when it accepted every one. */
export async function withdraw(clientId: string | undefined, tokens: string[]): Promise<DeletedAccount['withdrawn']> {
  if (!tokens.length) return 'none'
  if (!clientId) return 'failed'
  const accepted = await Promise.all(tokens.map(token => fetch(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token, token_type_hint: 'access_token', client_id: clientId }),
    signal: AbortSignal.timeout(10_000), redirect: 'manual',
  }).then(response => response.ok, () => false)))
  return accepted.every(Boolean) ? 'done' : 'failed'
}
