/** @jsxImportSource react */
// Shared debounced refund preview (points warning + server-computed balance/money split).
// Never blocks refund submission when loading, failing, or slow.
import { useEffect, useState } from 'react'
import { pointsOn, pointsOpen, usePointsState } from '../access-client'
import { rupiah } from '../format'
import type { RefundPreview, RefundPreviewInput } from '../points-contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { refundWarningText } from './points-ui'

export type RefundPreviewState =
  | { status: 'idle'; data: null }
  | { status: 'loading'; data: null }
  | { status: 'error'; data: null }
  | { status: 'ready'; data: RefundPreview }

export function useRefundPreview(orderNumber: string, input: RefundPreviewInput | null): RefundPreviewState {
  const [state, setState] = useState<RefundPreviewState>({ status: 'idle', data: null })
  const key = input ? JSON.stringify(input) : ''

  useEffect(() => {
    if (!orderNumber || !input || !key) { setState({ status: 'idle', data: null }); return }
    setState({ status: 'loading', data: null })
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/shopkit/orders/${encodeURIComponent(orderNumber)}/refund-preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: key,
          signal: controller.signal,
        })
        if (!res.ok) {
          setState({ status: 'error', data: null })
          return
        }
        const data = await res.json() as RefundPreview
        setState({ status: 'ready', data })
      } catch {
        if (!controller.signal.aborted) setState({ status: 'error', data: null })
      }
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [orderNumber, key])

  return state
}

/** Shows how the refund splits between balance and money using the server's `refundPreview` response. */
export function RefundSplitNote({ balanceUsed, balanceState, preview }: {
  balanceUsed: number
  balanceState: 'none' | 'held' | 'returned'
  preview: RefundPreviewState
}) {
  if (balanceUsed <= 0) return null
  if (preview.status === 'idle' || preview.status === 'loading') {
    return <p className="text-xs text-muted-foreground" role="status">Memeriksa pembagian saldo dan uang…</p>
  }
  if (preview.status === 'error') {
    return <p className="text-xs text-amber-700 dark:text-amber-400" role="status">Pembagian saldo dan uang tidak bisa diperiksa. Refund tetap bisa dilanjutkan.</p>
  }
  const { toBalance, toMoney, customerDeleted } = preview.data
  if (balanceState === 'held' && customerDeleted) {
    return <p className="text-xs text-muted-foreground">Akun pelanggan sudah dihapus. Seluruh refund ({rupiah(toMoney)}) harus ditransfer sendiri oleh toko.</p>
  }
  if (toBalance > 0) {
    return <p className="text-xs text-muted-foreground">Kembali ke saldo: <strong>{rupiah(toBalance)}</strong>. Harus ditransfer sendiri oleh toko: <strong>{rupiah(toMoney)}</strong>.</p>
  }
  return <p className="text-xs text-muted-foreground">Seluruh refund ({rupiah(toMoney)}) harus ditransfer sendiri oleh toko.</p>
}

export function RefundPointsWarning({ preview }: { preview: RefundPreviewState }) {
  usePointsState()
  const active = pointsOn() || pointsOpen()
  if (preview.status === 'idle') return null
  if (preview.status === 'loading') {
    return active ? <p className="text-xs text-muted-foreground" role="status">Memeriksa poin pelanggan…</p> : null
  }
  if (preview.status === 'error') {
    return active ? <p className="text-xs text-amber-700 dark:text-amber-400" role="status">Poin pelanggan tidak bisa diperiksa. Refund tetap bisa dilanjutkan.</p> : null
  }
  const text = refundWarningText(preview.data)
  if (!text) return null
  return <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
    <AlertDescription>{text}</AlertDescription>
  </Alert>
}
