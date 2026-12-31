/** @jsxImportSource react */
// Debounced refund points warning for whole-order and PO-item refund dialogs.
// Never blocks refund submission when loading, failing, or slow; renders nothing when points do not change.
import { useEffect, useState } from 'react'
import { pointsOn, pointsOpen, usePointsState } from '../access-client'
import type { RefundPreview, RefundPreviewInput } from '../points-contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { refundWarningText } from './points-ui'

type WarningState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'text'; text: string }

export function RefundPointsWarning({ orderNumber, input }: { orderNumber: string; input: RefundPreviewInput | null }) {
  usePointsState()
  const active = pointsOn() || pointsOpen()
  const [state, setState] = useState<WarningState>({ kind: 'idle' })
  const key = input ? JSON.stringify(input) : ''

  useEffect(() => {
    if (!input || !key) { setState({ kind: 'idle' }); return }
    if (active) setState({ kind: 'loading' })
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
          setState(active ? { kind: 'error' } : { kind: 'idle' })
          return
        }
        const data = await res.json() as RefundPreview
        const text = refundWarningText(data)
        setState(text ? { kind: 'text', text } : { kind: 'idle' })
      } catch {
        if (!controller.signal.aborted) setState(active ? { kind: 'error' } : { kind: 'idle' })
      }
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [orderNumber, key, active])

  if (state.kind === 'idle') return null
  if (state.kind === 'loading') return <p className="text-xs text-muted-foreground" role="status">Memeriksa poin pelanggan…</p>
  if (state.kind === 'error') return <p className="text-xs text-amber-700 dark:text-amber-400" role="status">Poin pelanggan tidak bisa diperiksa. Refund tetap bisa dilanjutkan.</p>
  return <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
    <AlertDescription>{state.text}</AlertDescription>
  </Alert>
}
