/** @jsxImportSource react */
// Debounced refund points warning for whole-order and PO-item refund dialogs.
// Never blocks refund submission when loading, failing, or slow; renders nothing when points do not change.
import { useEffect, useState } from 'react'
import type { RefundPreview, RefundPreviewInput } from '../points-contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { refundWarningText } from './points-ui'

export function RefundPointsWarning({ orderNumber, input }: { orderNumber: string; input: RefundPreviewInput | null }) {
  const [text, setText] = useState<string | null>(null)
  const key = input ? JSON.stringify(input) : ''

  useEffect(() => {
    if (!input || !key) { setText(null); return }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/shopkit/orders/${encodeURIComponent(orderNumber)}/refund-preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: key,
          signal: controller.signal,
        })
        if (!res.ok) { setText(null); return }
        const data = await res.json() as RefundPreview
        setText(refundWarningText(data))
      } catch {
        if (!controller.signal.aborted) setText(null)
      }
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [orderNumber, key])

  if (!text) return null
  return <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
    <AlertDescription>{text}</AlertDescription>
  </Alert>
}
