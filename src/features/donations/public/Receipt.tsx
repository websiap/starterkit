import { Script } from 'vite-ssr-components/hono'
import { PublicLayout } from '@/public/layout'
import type { ReceiptConfig } from '@/features/donations/invoice'

/**
 * The public receipt-assertion page at /kuitansi/<invoice> (DESIGN §6): the printable receipt. It asserts only the
 * minimum — the invoice id, its payment status, the amount and the campaign — and never shows donor contact data
 * or anything private. The heading, organisation, address, closing note and QR toggle are the administrator's
 * receipt settings (PLAN phase 7 item 5); labels and layout stay here, so a setting is text, never markup. The QR is
 * drawn client-side (public/kuitansi.ts, the esm.sh loader) and encodes this page's own URL, so anyone scanning a
 * receipt lands here; the private invoice page stays behind its capability. Printing goes through the browser, which
 * also offers "save as PDF" — there is no server-side PDF renderer.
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

export function Receipt({ assertion, receipt }: { assertion: ReceiptAssertion; receipt: ReceiptConfig }) {
  const status = STATUS[assertion.status]
  return <PublicLayout><main class="invoice-page">
    <div class="invoice-root invoice-receipt">
      <div class="invoice-center">
        <h1 class="invoice-title">{receipt.title}</h1>
        {receipt.org && <p class="invoice-sub">{receipt.org}</p>}
        {receipt.address && receipt.address.split('\n').map(line => <p class="invoice-muted">{line}</p>)}
        <span class={`invoice-badge ${status.tone}`}>{status.label}</span>
        <p class="invoice-muted">{assertion.invoice}</p>
      </div>
      <div class="invoice-card">
        <div class="invoice-kvs">
          <div class="invoice-kv"><span>Kampanye</span><b>{assertion.campaign}</b></div>
          <div class="invoice-kv"><span>Jumlah donasi</span><b>{assertion.amount}</b></div>
          <div class="invoice-kv"><span>Dibuat</span><b>{day.format(new Date(assertion.createdAt))}</b></div>
          {assertion.paidAt !== null && <div class="invoice-kv"><span>Diterima</span><b>{day.format(new Date(assertion.paidAt))}</b></div>}
        </div>
        <p class="invoice-note">Halaman ini adalah pernyataan publik tentang donasi ini: nomornya, waktunya, jumlahnya dan kampanyenya — tanpa data pribadi donatur.</p>
        {receipt.note && <p class="invoice-note">{receipt.note}</p>}
      </div>
      <div class="invoice-row-wrap invoice-noprint">
        <button type="button" class="invoice-btn" data-print>Cetak atau simpan PDF</button>
      </div>
      {receipt.showQr && <div class="invoice-card invoice-qr-card">
        <img class="invoice-qr" data-qr alt={`Kode QR kuitansi ${assertion.invoice}`} />
        <p class="invoice-muted">Kode QR membuka pernyataan publik ini — nomornya, waktunya, jumlahnya dan kampanyenya — tanpa data pribadi donatur.</p>
      </div>}
    </div>
    {/* `<` is escaped so a value can never close the tag. */}
    <script id="receipt-config" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ invoice: assertion.invoice }).replace(/</g, '\\u003c') }} />
    <Script src="/src/features/donations/public/kuitansi.ts" />
  </main></PublicLayout>
}
