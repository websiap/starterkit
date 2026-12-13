/** @jsxImportSource react */
import { useMemo } from 'react'
import type { QrStyle } from '@/features/pintaslink/contract'
import { qrContent, qrSvg } from '@/features/pintaslink/qr'

/** A link's QR code, drawn in the browser. */
export function QrImage({ base, code, style, className }: { base: string; code: string; style: QrStyle; className?: string }) {
  const src = useMemo(() => `data:image/svg+xml,${encodeURIComponent(qrSvg(qrContent(base, code), style))}`, [base, code, style])
  return <img src={src} alt={`QR untuk /${code}`} className={className} />
}
