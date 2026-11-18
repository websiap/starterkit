/** @jsxImportSource react */
import { useState } from 'react'
import { Building2, Landmark, Loader2, QrCode } from 'lucide-react'
import { renderSVG } from 'uqr'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { PAYMENT_METHOD_LABELS, type PaymentMethod, type PublicOrder } from '../contract'
import { formatTime, rupiah } from '../format'
import { api, orderApi, orderUrl } from './api'

const ICONS: Record<PaymentMethod, typeof QrCode> = { qris: QrCode, pop: Building2, transfer: Landmark }
const HINTS: Record<PaymentMethod, string> = {
  qris: 'Pindai dengan aplikasi bank atau e-wallet apa pun. Lunas otomatis.',
  pop: 'Virtual account bank, OVO, DANA, ShopeePay, dan lainnya lewat Duitku.',
  transfer: 'Transfer ke rekening penyelenggara, lalu tunggu konfirmasi.',
}

declare global {
  interface Window { checkout?: { process(reference: string, options: Record<string, (result?: unknown) => void>): void } }
}

/** Step 3: choose how to pay, then pay. The page updates by itself when the payment lands (useOrderUpdates). */
export function PaymentStep({ order, code, token, onOrder }: { order: PublicOrder; code: string; token: string; onOrder: (order: PublicOrder) => void }) {
  const [busy, setBusy] = useState<PaymentMethod | null>(null)
  const [error, setError] = useState('')
  const current = order.status === 'awaiting_payment' ? order.payment.current : null

  async function choose(method: PaymentMethod) {
    setBusy(method); setError('')
    try {
      const next = await api<PublicOrder>(orderApi(code, token, '/bayar'), 'POST', { method })
      if (next.status === 'awaiting_transfer') return location.assign(orderUrl(code, token))
      onOrder(next)
      if (method === 'pop' && next.payment.current) openPop(next.payment.current.pop_script, next.payment.current.reference)
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(null) }
  }

  function openPop(script: string, reference: string) {
    const run = () => window.checkout?.process(reference, { successEvent: () => {}, pendingEvent: () => {}, errorEvent: () => setError('Pembayaran gagal. Coba lagi atau pilih metode lain.'), closeEvent: () => {} })
    if (window.checkout) return run()
    const tag = document.createElement('script')
    tag.src = script
    tag.onload = run
    tag.onerror = () => setError('Halaman pembayaran Duitku tidak bisa dimuat. Coba lagi.')
    document.head.appendChild(tag)
  }

  return <section className="space-y-4 rounded-xl border bg-background p-5">
    <div><h2 className="font-semibold">Pembayaran</h2><p className="text-sm text-muted-foreground">Total {rupiah(order.total)}</p></div>

    {current?.method === 'qris' && <div className="space-y-3 rounded-lg border p-4 text-center">
      <div className="mx-auto w-60 rounded-lg bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label="Kode QRIS" dangerouslySetInnerHTML={{ __html: renderSVG(current.qr_string, { border: 2, ecc: 'M' }) }} />
      <p className="text-lg font-semibold">{rupiah(order.total)}</p>
      <p className="text-sm text-muted-foreground">Pindai dengan aplikasi bank atau e-wallet. Bayar sebelum pukul {formatTime(current.expires_at, order.event.timezone)}.</p>
      <p className="inline-flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />Menunggu pembayaran… halaman ini berpindah sendiri setelah lunas.</p>
    </div>}
    {current?.method === 'pop' && <div className="space-y-3 rounded-lg border p-4 text-center">
      <p className="text-sm text-muted-foreground">Selesaikan pembayaran di jendela Duitku. Halaman ini berpindah sendiri setelah lunas.</p>
      <Button onClick={() => openPop(current.pop_script, current.reference)}>Buka lagi halaman pembayaran</Button>
      <p className="inline-flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />Menunggu pembayaran…</p>
    </div>}

    <div className="space-y-2">
      {current && <p className="text-sm font-medium">Ganti metode</p>}
      {order.payment.methods.filter((m) => !current || m !== 'transfer').map((method) => {
        const Icon = ICONS[method]
        return <button key={method} type="button" disabled={busy !== null || current?.method === method} onClick={() => void choose(method)}
          className={cn('flex w-full items-start gap-3 rounded-lg border p-3 text-left hover:bg-accent disabled:opacity-60', current?.method === method && 'border-primary bg-primary/5')}>
          <Icon className="mt-0.5 size-5 shrink-0" />
          <span><span className="block font-medium">{PAYMENT_METHOD_LABELS[method]}</span><span className="block text-sm text-muted-foreground">{HINTS[method]}</span></span>
          {busy === method && <Loader2 className="ml-auto size-4 animate-spin" />}
        </button>
      })}
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
  </section>
}
