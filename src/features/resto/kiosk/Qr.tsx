/** @jsxImportSource react */
import qrcode from 'qrcode-generator'

/** Crisp SVG QR code (no innerHTML). */
export function Qr({ value, label, className }: { value: string; label: string; className?: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  let path = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`
  return <svg viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label={label} shapeRendering="crispEdges" className={className}>
    <rect width={n + 8} height={n + 8} fill="#fff" />
    <path d={path} fill="#000" />
  </svg>
}
