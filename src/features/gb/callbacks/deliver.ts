import { hmacSha256Hex, unseal } from '@/features/gb/crypto'
import { CALLBACK_TIMEOUT_MS } from './contract'
import type { DueCallback } from './server'

/**
 * Sends one callback and returns the HTTP status, or 0 when there was no response (network error,
 * timeout, redirect refused, or no callback URL/secret yet). Redirects are not followed, so a signed
 * body never goes to an address the merchant did not configure.
 */
export async function deliverCallback(dataKey: string, due: DueCallback): Promise<number> {
  if (!due.callback_url || !due.callback_secret_sealed) return 0
  try {
    const signature = 'sha256=' + await hmacSha256Hex(await unseal(dataKey, due.callback_secret_sealed), due.payload)
    const response = await fetch(due.callback_url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(CALLBACK_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'qris-bridge',
        'X-Kriskris-Event': due.event,
        'X-Kriskris-Delivery': due.delivery_id,
        'X-Kriskris-Signature': signature,
      },
      body: due.payload,
    })
    await response.body?.cancel()
    return response.status >= 300 && response.status < 400 ? 0 : response.status
  } catch {
    return 0
  }
}
