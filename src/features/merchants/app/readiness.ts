import type { Merchant } from '@/features/merchants/contract'

export type Step = { label: string; done: boolean; to: string }

/** What a merchant still needs before its website can take payments. */
export function readiness(merchant: Merchant): Step[] {
  const base = `/admin/merchants/${merchant.id}`
  return [
    { label: 'Payload QRIS outlet', done: !!merchant.qris_payload, to: `${base}/outlet` },
    { label: 'Outlet GoBiz terhubung', done: !!merchant.outlet_id && merchant.gobiz_status === 'active', to: `${base}/outlet` },
    { label: 'API key', done: !!merchant.api_key_prefix, to: base },
    { label: 'Callback URL dan secret', done: !!merchant.callback_url && merchant.has_callback_secret, to: base },
  ]
}
