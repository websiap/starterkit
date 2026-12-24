// Cloudflare Turnstile on posts of accounts that are not approved yet, checked in the Worker before the write (the
// Durable Object's write methods make no network calls). Copied from `usecase/shopkit`. The page only has the site key;
// the token is verified with the secret, and Cloudflare's test secrets answer without a network call.

const TEST_PASS = '1x0000000000000000000000000000000AA'
const TEST_FAIL = '2x0000000000000000000000000000000AA'
const TEST_SPENT = '3x0000000000000000000000000000000AA'

export async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
  if (!token || token.length > 4096) return false
  if (secret === TEST_PASS) return true
  if (secret === TEST_FAIL || secret === TEST_SPENT) return false
  const form = new FormData()
  form.set('secret', secret)
  form.set('response', token)
  if (ip) form.set('remoteip', ip)
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form }).catch(() => null)
  if (!response?.ok) return false
  const body = await response.json<{ success?: boolean }>().catch(() => ({}) as { success?: boolean })
  return body.success === true
}
