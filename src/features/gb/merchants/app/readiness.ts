import type { Merchant } from '@/features/gb/merchants/contract'

export type Step = { label: string; done: boolean; to: string }

/**
 * What a merchant still needs before its website can take payments. `connected` is the bridge's shared GoBiz
 * connection (login, outlet and QRIS payload; see `setupReady`), which every merchant uses.
 */
export function readiness(merchant: Merchant, connected: boolean): Step[] {
  const base = `/admin/merchants/${merchant.id}`
  return [
    { label: 'Koneksi GoBiz dan QRIS', done: connected, to: '/admin/connection' },
    { label: 'API key', done: !!merchant.api_key_prefix, to: base },
    { label: 'Callback URL dan secret', done: !!merchant.callback_url && merchant.has_callback_secret, to: base },
  ]
}
