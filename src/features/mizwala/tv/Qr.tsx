/** @jsxImportSource react */
// A QR code as one SVG path (no HTML injected). Imported statically so it is in the bundle the service worker keeps.
import qrcode from 'qrcode-generator'

export function Qr({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  let path = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`
  return <svg viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label={label} shapeRendering="crispEdges"><rect width={n + 8} height={n + 8} fill="#fff" /><path d={path} fill="#000" /></svg>
}
