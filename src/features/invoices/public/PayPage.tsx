import type { PublicInvoice } from '@/features/invoices/contract'
import { PublicLayout } from '@/public/layout'

const rupiah = (n: number) => 'Rp' + n.toLocaleString('id-ID')
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

/** Checks the status every 5 seconds while pending and reloads when it changes; shows the time left. */
const script = (id: string, expiresAt: number) => `(()=>{
var end=${expiresAt},left=document.getElementById('pay-left');
function tick(){var s=Math.max(0,Math.round((end-Date.now())/1000));if(left)left.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
tick();setInterval(tick,1000);
setInterval(function(){fetch('/bayar/${id}/status',{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){if(d.status!=='pending')location.reload()}).catch(function(){})},5000);
})()`

/** /bayar/:id — the page a payer opens from a link the merchant sent. */
export function PayPage({ invoice }: { invoice: PublicInvoice }) {
  const pending = invoice.status === 'pending'
  return <PublicLayout>
    <main class="pay">
      <p class="eyebrow">TAGIHAN QRIS</p>
      <h1>{invoice.merchant_name}</h1>
      {invoice.label && <p class="pay-label">{invoice.label}</p>}
      <p class="pay-amount">{rupiah(invoice.amount)}</p>

      {pending && <>
        <p class="pay-status pay-status-pending" role="status">Menunggu pembayaran · sisa waktu <strong id="pay-left">{time.format(invoice.expires_at)}</strong></p>
        <img class="pay-qr" src={`/bayar/${invoice.id}/qr.png`} width="320" height="320" alt={`Kode QRIS ${rupiah(invoice.amount)} untuk ${invoice.merchant_name}`} />
        <ol class="pay-steps">
          <li>Buka aplikasi e-wallet atau m-banking yang mendukung QRIS, lalu scan kode di atas.</li>
          <li>Pastikan nominalnya <strong>{rupiah(invoice.amount)}</strong>, termasuk angka terakhirnya, lalu bayar.</li>
          <li>Halaman ini berubah sendiri saat pembayaran diterima.</li>
        </ol>
        <p class="pay-actions"><a class="button button-outline" href={`/bayar/${invoice.id}/qr.png`} download={`qris-${invoice.id}.png`}>Simpan gambar QR</a></p>
        <p class="pay-hint">Membayar dari HP ini? Simpan gambar QR, lalu pilih "unggah dari galeri" di aplikasi pembayaran. Berlaku sampai {time.format(invoice.expires_at)} WIB.</p>
        <script dangerouslySetInnerHTML={{ __html: script(invoice.id, invoice.expires_at) }} />
      </>}
      {invoice.status === 'paid' && <p class="pay-status pay-status-paid" role="status">Lunas{invoice.paid_at ? ` · ${dateTime.format(invoice.paid_at)} WIB` : ''}. Terima kasih.</p>}
      {invoice.status === 'expired' && <p class="pay-status pay-status-closed" role="status">Tagihan ini sudah kedaluwarsa. Minta tagihan baru ke penjual. Jangan membayar kode lama.</p>}
      {invoice.status === 'cancelled' && <p class="pay-status pay-status-closed" role="status">Tagihan ini dibatalkan penjual. Jangan membayar kode lama.</p>}
      <p class="pay-note">Pembayaran masuk langsung ke penjual.</p>
    </main>
  </PublicLayout>
}
