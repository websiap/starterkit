import { PublicLayout } from '@/public/layout'

/**
 * The public receipt-assertion page at /kuitansi/<invoice> (DESIGN §6): what the printable receipt's QR points at.
 * It asserts only the minimum — the invoice id, its payment status, the amount and the campaign — and never shows
 * donor contact data or anything private. Anyone scanning a receipt can check the assertion here; the private
 * invoice page stays behind its capability.
 */
export type ReceiptAssertion = {
  invoice: string
  status: 'pending' | 'expired' | 'paid' | 'reversed'
  amount: string
  currency: 'IDR' | 'MYR'
  campaign: string
  createdAt: number
  paidAt: number | null
}

const STATUS: Record<ReceiptAssertion['status'], { label: string; tone: string }> = {
  pending: { label: 'Menunggu pembayaran', tone: 'invoice-badge-warning' },
  expired: { label: 'Kedaluwarsa', tone: 'invoice-badge-outline' },
  paid: { label: 'Lunas', tone: 'invoice-badge-paid' },
  reversed: { label: 'Dibatalkan', tone: 'invoice-badge-outline' },
}

const day = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })

export function Receipt({ assertion }: { assertion: ReceiptAssertion }) {
  const status = STATUS[assertion.status]
  return <PublicLayout><main class="invoice-page">
    <div class="invoice-root invoice-receipt">
      <div class="invoice-center">
        <span class={`invoice-badge ${status.tone}`}>{status.label}</span>
        <h1 class="invoice-title">{assertion.invoice}</h1>
      </div>
      <div class="invoice-card">
        <div class="invoice-kvs">
          <div class="invoice-kv"><span>Kampanye</span><b>{assertion.campaign}</b></div>
          <div class="invoice-kv"><span>Jumlah donasi</span><b>{assertion.amount}</b></div>
          <div class="invoice-kv"><span>Dibuat</span><b>{day.format(new Date(assertion.createdAt))}</b></div>
          {assertion.paidAt !== null && <div class="invoice-kv"><span>Diterima</span><b>{day.format(new Date(assertion.paidAt))}</b></div>}
        </div>
        <p class="invoice-note">Halaman ini adalah pernyataan publik tentang donasi ini: nomornya, waktunya, jumlahnya dan kampanyenya — tanpa data pribadi donatur.</p>
      </div>
    </div>
  </main></PublicLayout>
}
