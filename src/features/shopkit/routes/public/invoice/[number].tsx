import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { orderReadyLabel, preorderLabel, rupiah, whatsappLink } from '@/features/shopkit/format'
import { BUYER_PAYMENT_LABELS, PAYMENT_STATUS_LABELS, SHIPPING_STATUS_LABELS, type StoreInvoice } from '@/features/shopkit/order'
import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isAwaitingPayment, isBalanceClosed, isCodReturned, isMoneyReceived } from '@/features/shopkit/payment'
import { Island, mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import type { InvoiceIsland } from '@/features/shopkit/site/InvoiceActions'

const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

const TONE: Partial<Record<StoreInvoice['paymentStatus'], string>> = {
  unpaid: 'bg-amber-100 text-amber-900', awaiting_shipping_cost: 'bg-amber-100 text-amber-900', confirmable: 'bg-sky-100 text-sky-900',
  paid: 'bg-emerald-100 text-emerald-900', cod: 'bg-emerald-100 text-emerald-900',
}

/**
 * The invoice page, for whoever holds the order's link (`?s=` secret): status, what to pay and where, items, and the
 * address. The island adds Konfirmasi Pembayaran, Batalkan Pesanan, and Minta Refund when the order allows them.
 */
export const GET: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  const db = database(c.env)
  const [invoice, general] = await Promise.all([db.shopkitStoreInvoice(number, c.req.query('s') ?? ''), db.shopkitGeneral()])
  if (!invoice) return storeNotFound(c, `/invoice/${number}`, 'Pesanan tidak ditemukan', 'Periksa lagi alamat halamannya, atau cari pesananmu di Konfirmasi Pembayaran, di bagian bawah halaman ini.')
  const when = (ms: number) => new Intl.DateTimeFormat('id-ID', { timeZone: general.timezone, dateStyle: 'long', timeStyle: 'short' }).format(ms)
  const status = BUYER_PAYMENT_LABELS[invoice.paymentStatus] ?? PAYMENT_STATUS_LABELS[invoice.paymentStatus]
  const waiting = invoice.paymentStatus === 'unpaid'
  const whatsapp = whatsappLink(general.storePhone, `Halo, saya mau tanya pesanan #${invoice.number}.`)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: general.timezone }).format(Date.now())
  const due = dueOf(invoice.total, invoice.balanceUsed ?? 0)
  const usedBalance = invoice.balanceUsed ?? 0
  const island: InvoiceIsland = { number: invoice.number, secret: c.req.query('s') ?? '', can: invoice.can, accounts: invoice.accounts, total: due, name: invoice.name, reviews: invoice.reviews,
    // Staff look at buyers' invoices too: the buyer's browser counts the purchase, not theirs.
    count: sessionToken(c) ? null : invoice.count, today, returned: c.req.query('bayar') !== undefined }
  const report = invoice.payment
  const copy = (value: string, label = 'Salin') => <button type="button" data-copy={value} class="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted">{label}</button>

  return storePage(c, { title: `Invoice #${invoice.number}`, path: `/invoice/${number}`, noindex: true }, <div class="mx-auto max-w-3xl space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-sm text-muted-foreground">Invoice</p>
        <h1 class="text-2xl font-semibold tracking-tight">#{invoice.number}</h1>
        <p class="text-sm text-muted-foreground">{when(invoice.createdAt)}</p>
      </div>
      <div class="flex flex-wrap gap-2 text-xs font-medium">
        <span class={`rounded-full px-2.5 py-1 ${TONE[invoice.paymentStatus] ?? 'bg-muted'}`}>{status}</span>
        <span class="rounded-full bg-muted px-2.5 py-1">{invoice.pickup ? 'Ambil di Toko' : SHIPPING_STATUS_LABELS[invoice.shippingStatus]}</span>
      </div>
    </div>

    {!invoice.emailed && <section class="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/50 p-4 text-sm">
      <p class="min-w-60 flex-1"><strong>Simpan alamat halaman ini.</strong> Toko ini tidak mengirim invoice lewat email, jadi lihat status pesananmu di sini.</p>
      {copy(new URL(`/invoice/${encodeURIComponent(invoice.number)}?s=${island.secret}`, c.req.url).toString(), 'Salin alamat')}
    </section>}

    {invoice.paymentStatus === 'awaiting_shipping_cost' && <section class="rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
      <h2 class="font-semibold">Menunggu ongkos kirim</h2>
      <p class="mt-1 text-sm">Staf toko sedang menghitung ongkos kirim. Setelah itu total dan cara membayar tampil di halaman ini.</p>
    </section>}

    {waiting && due !== null && invoice.paymentMethod === 'online' && <section class="space-y-1 rounded-xl border bg-card p-5">
      <p class="text-sm text-muted-foreground">{usedBalance > 0 ? 'Sisa yang harus dibayar' : 'Total yang harus dibayar'}</p>
      <p class="text-3xl font-semibold tabular-nums">{rupiah(due)}</p>
      {invoice.expiresAt && <p class="text-sm font-medium text-amber-700">Bayar sebelum {when(invoice.expiresAt)}</p>}
      <p class="text-sm text-muted-foreground">{invoice.can.pay ? 'Pilih QRIS, virtual account, atau e-wallet di halaman pembayaran Duitku. Status pesanan berubah sendiri setelah dibayar.' : 'Pembayaran online sedang tidak tersedia. Hubungi toko untuk cara membayar lain.'}</p>
    </section>}

    {waiting && due !== null && invoice.paymentMethod === 'transfer' && <section class="space-y-4 rounded-xl border bg-card p-5">
      <div class="space-y-1">
        <p class="text-sm text-muted-foreground">{usedBalance > 0 ? 'Sisa yang harus ditransfer' : 'Total yang harus ditransfer'}</p>
        <div class="flex flex-wrap items-center gap-3"><p class="text-3xl font-semibold tabular-nums">{rupiah(due)}</p>{copy(String(due), 'Salin jumlah')}</div>
        {invoice.uniqueCode !== 0 && <p class="text-sm text-muted-foreground">Transfer tepat sampai 3 digit terakhir ({invoice.uniqueCode > 0 ? '+' : '−'}{Math.abs(invoice.uniqueCode)} kode unik) supaya pembayaranmu cepat dicek.</p>}
        {invoice.expiresAt && <p class="text-sm font-medium text-amber-700">Bayar sebelum {when(invoice.expiresAt)}</p>}
      </div>
      <ul class="divide-y rounded-lg border">{invoice.accounts.map((account) => <li class="flex flex-wrap items-center justify-between gap-2 p-3">
        <div><p class="text-sm font-semibold">{account.bank}</p><p class="font-mono text-base tracking-wide">{account.number}</p><p class="text-xs text-muted-foreground">a.n. {account.name}</p></div>
        {copy(account.number.replace(/\D/g, ''), 'Salin nomor')}
      </li>)}</ul>
      {invoice.instructions && <p class="whitespace-pre-line text-sm text-muted-foreground">{invoice.instructions}</p>}
    </section>}

    {invoice.paymentStatus === 'confirmable' && report && <section class="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-5 text-sky-950">
      <h2 class="font-semibold">Konfirmasi pembayaran terkirim</h2>
      <p class="text-sm">Toko sedang mengecek transfer {rupiah(report.amount)} dari {report.fromBank} a.n. {report.fromName} ke {report.toBank} {report.toNumber} ({report.transferDate}). Status pesanan berubah setelah pembayaran dikonfirmasi.</p>
      {report.proof && <a href={mediaUrl(report.proof)} target="_blank" rel="noopener" class="inline-block text-sm underline">Lihat bukti transfer</a>}
    </section>}

    {invoice.paymentStatus === 'confirmable' && !report && <section class="rounded-xl border border-sky-200 bg-sky-50 p-5 text-sm text-sky-950">
      <h2 class="text-base font-semibold">Pembayaran sedang dicek</h2>
      <p class="mt-1">Pembayaranmu sudah masuk, tetapi jumlahnya berbeda dari {usedBalance > 0 ? 'sisa bayar pesanan' : 'total pesanan'}. Toko akan mengeceknya.</p>
    </section>}

    {invoice.paymentStatus === 'refund_requested' && <section class="space-y-1 rounded-xl border bg-card p-5">
      <h2 class="font-semibold">Refund diminta</h2>
      <p class="text-sm text-muted-foreground">Alasan: {invoice.refundReason}. Toko akan menghubungimu.</p>
    </section>}

    {invoice.paymentStatus === 'refunded' && invoice.refunded !== null && <section class="space-y-1 rounded-xl border bg-card p-5">
      <h2 class="font-semibold">Pesanan sudah direfund</h2>
      <p class="text-sm text-muted-foreground">Toko mengembalikan {rupiah(invoice.refunded)} untuk pesanan ini{(invoice.refundedBalance ?? 0) > 0 ? ` (saldo ${rupiah(invoice.refundedBalance!)}, uang ${rupiah(invoice.refundedMoney ?? 0)})` : ''}.</p>
    </section>}

    {invoice.shipments.length > 0 && <section class="space-y-3 rounded-xl border bg-card p-5">
      <h2 class="font-semibold">{invoice.shippingStatus === 'delivered' ? 'Pesanan sudah sampai' : 'Pesanan dikirim'}</h2>
      <ul class="space-y-2 text-sm">
        {invoice.shipments.map((s) => <li class="flex flex-wrap items-center justify-between gap-2">
          <span>{s.courier}{s.resi ? <> · <span class="font-mono">{s.resi}</span></> : ''} <span class="text-muted-foreground">({when(s.at)})</span></span>
          {s.resi && <span class="flex flex-wrap items-center gap-2">
            {copy(s.resi, 'Salin resi')}
            {/* No referrer: this page's address holds the order's secret. */}
            {s.track && <a href={s.track.url} target="_blank" rel="noopener noreferrer" {...(s.track.direct ? {} : { 'data-copy': s.resi })}
              aria-label={`Lacak resi ${s.resi}`} class="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90">Lacak</a>}
          </span>}
          {s.track && !s.track.direct && <p class="w-full text-xs text-muted-foreground">Lacak menyalin nomor resi. Tempel di halaman kurir.</p>}
        </li>)}
      </ul>
    </section>}

    {invoice.reviews.length > 0 && <section id="ulasan" class="scroll-mt-28 md:scroll-mt-20 rounded-xl border bg-card">
      <h2 class="border-b p-4 font-semibold">Beri Ulasan</h2>
      <div id="shopkit-reviews"><p class="p-4 text-sm text-muted-foreground">Aktifkan JavaScript untuk menulis ulasan.</p></div>
    </section>}

    {invoice.paymentStatus === 'cancelled' && <section class="rounded-xl border bg-muted/50 p-5 text-sm">Pesanan ini sudah dibatalkan.</section>}

    {(invoice.can.pay || invoice.can.report || invoice.can.cancel || invoice.can.refund) && <Island page="invoice"><span /></Island>}

    {invoice.digital && <section class="rounded-xl border bg-card p-5" id="produk-digital">
      <h2 class="font-semibold">Produk Digital</h2>
      {!invoice.digital.ready
        ? <p class="mt-1 text-sm text-muted-foreground">File dan link produk digital muncul di sini{invoice.digital.emailed && ` dan dikirim ke email ${invoice.email}`} begitu pembayaran diterima.</p>
        : <div class="mt-3 space-y-4">{invoice.digital.products.map((p) => <div class="space-y-2">
          <p class="text-sm font-medium">{p.name}</p>
          {p.files.length > 0 && <ul class="space-y-2">{p.files.map((f) => <li>
            <a href={f.url} class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm hover:bg-muted" {...(f.kind === 'link' ? { target: '_blank', rel: 'noopener noreferrer' } : { download: '' })}>
              <span class="min-w-0 truncate">{f.name}</span>
              <span class="shrink-0 text-xs font-medium text-primary">{f.kind === 'file' ? `Unduh${f.size ? ` (${fileSize(f.size)})` : ''}` : 'Buka link'}</span>
            </a>
          </li>)}</ul>}
          {p.note && <p class="whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm">{p.note}</p>}
        </div>)}
        <p class="text-xs text-muted-foreground">Halaman ini bisa dibuka kapan saja untuk mengunduh lagi. Jangan bagikan tautannya.</p></div>}
    </section>}

    {invoice.paymentStatus === 'cod' && !isCodReturned(invoice.paymentStatus, invoice.shippingStatus) && <section class="rounded-xl border bg-card p-5">
      <h2 class="font-semibold">Bayar di Tempat</h2>
      <p class="mt-1 text-sm text-muted-foreground">Siapkan {rupiah(due ?? 0)} saat {invoice.pickup ? 'mengambil pesanan di toko' : 'pesanan sampai'}.{invoice.codNote && ` ${invoice.codNote}`}</p>
    </section>}

    {invoice.preorder && !['cancelled', 'expired', 'rejected', 'failed', 'refunded'].includes(invoice.paymentStatus) && <section class="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <h2 class="font-semibold">Pre Order · {orderReadyLabel(invoice.preorder)}</h2>
      <p class="mt-1">Pesanan ini berisi produk pre-order. Semua barang dikirim setelah produk pre-order siap.</p>
    </section>}

    <section class="rounded-xl border bg-card">
      <h2 class="border-b p-4 font-semibold">Pesanan</h2>
      <ul class="divide-y">{invoice.items.map((item) => <li class="flex gap-3 p-4 text-sm">
        <span class="size-14 shrink-0 overflow-hidden rounded-md border bg-muted">{item.image && <img src={mediaUrl(item.image)} alt="" class="size-full object-cover" />}</span>
        <div class="min-w-0 flex-1">
          {item.slug ? <a href={`/produk/${item.slug}`} class="font-medium hover:underline">{item.name}</a> : <p class="font-medium">{item.name}</p>}
          <p class="text-xs text-muted-foreground">{[item.bundle && `Paket ${item.bundle}`, item.variant, `${item.qty} × ${rupiah(item.price)}`].filter(Boolean).join(' · ')}</p>
          {item.preorder && <p class="text-xs font-medium text-amber-700 dark:text-amber-400">Pre Order · {preorderLabel(item.preorder)}</p>}
          {item.refund !== null && <p class="text-xs font-medium text-destructive">Dibatalkan toko, direfund {rupiah(item.refund)}</p>}
        </div>
        <p class="tabular-nums">{rupiah(item.subtotal)}</p>
      </li>)}</ul>
      <dl class="space-y-1.5 border-t p-4 text-sm">
        <div class="flex justify-between"><dt class="text-muted-foreground">Subtotal</dt><dd class="tabular-nums">{rupiah(invoice.subtotal)}</dd></div>
        {invoice.shippingStatus !== 'none' && <div class="flex justify-between"><dt class="text-muted-foreground">Ongkos kirim ({invoice.shippingName})</dt><dd class="tabular-nums">{invoice.shippingCost === null ? 'Menunggu' : invoice.shippingCost === 0 ? 'Gratis' : rupiah(invoice.shippingCost)}</dd></div>}
        {invoice.discounts.length > 0 ? invoice.discounts.map((d) => <div class="flex justify-between gap-3"><dt class="text-muted-foreground">{d.shipping ? 'Diskon ongkir' : 'Diskon'}: {d.name}{d.code && ` (${d.code})`}</dt><dd class="tabular-nums text-primary">−{rupiah(d.amount)}</dd></div>)
          : invoice.discount > 0 && <div class="flex justify-between"><dt class="text-muted-foreground">Diskon</dt><dd class="tabular-nums">−{rupiah(invoice.discount)}</dd></div>}
        {invoice.uniqueCode !== 0 && <div class="flex justify-between"><dt class="text-muted-foreground">Kode unik</dt><dd class="tabular-nums">{invoice.uniqueCode > 0 ? '' : '−'}{rupiah(Math.abs(invoice.uniqueCode))}</dd></div>}
        <div class="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd class="tabular-nums">{invoice.total === null ? 'Menunggu ongkir' : rupiah(invoice.total)}</dd></div>
        {usedBalance > 0 && (isBalanceClosed(invoice.paymentStatus, invoice.balanceState, invoice.shippingStatus)
          ? <div class="flex justify-between text-muted-foreground"><dt>Saldo dikembalikan</dt><dd class="tabular-nums">{rupiah(usedBalance)}</dd></div>
          : isMoneyReceived(invoice.paymentStatus)
            ? invoice.balanceFull
              ? <div class="flex justify-between text-primary"><dt>Dibayar penuh dengan saldo</dt><dd class="tabular-nums">{rupiah(usedBalance)}</dd></div>
              : <>
                <div class="flex justify-between text-primary"><dt>Saldo dipakai{invoice.balanceState === 'returned' ? ' (dikembalikan)' : ''}</dt><dd class="tabular-nums">{rupiah(usedBalance)}</dd></div>
                {due !== null && <div class="flex justify-between"><dt>Dibayar lewat {DISPLAY_PAYMENT_METHOD_LABELS[invoice.paymentMethod]}</dt><dd class="tabular-nums">{rupiah(due)}</dd></div>}
              </>
            : isAwaitingPayment(invoice.paymentStatus, invoice.shippingStatus)
              ? <>
                <div class="flex justify-between text-primary"><dt>Saldo dipakai{invoice.balanceState === 'returned' ? ' (dikembalikan)' : ''}</dt><dd class="tabular-nums">−{rupiah(usedBalance)}</dd></div>
                <div class="flex justify-between font-semibold"><dt>Sisa bayar</dt><dd class="tabular-nums">{due === null ? '–' : rupiah(due)}</dd></div>
              </>
              : <div class="flex justify-between text-muted-foreground"><dt>Saldo dipakai</dt><dd class="tabular-nums">{rupiah(usedBalance)}</dd></div>)}
      </dl>
    </section>

    <section class="grid gap-4 sm:grid-cols-2">
      <div class="rounded-xl border bg-card p-4 text-sm">
        <h2 class="mb-2 font-semibold">{invoice.pickup || !invoice.regionLabel ? 'Pemesan' : 'Dikirim ke'}</h2>
        <p class="font-medium">{invoice.name}</p><p>{invoice.phone}</p>
        {!invoice.pickup && invoice.regionLabel && <p class="mt-1 text-muted-foreground">{invoice.address}<br />{invoice.regionLabel}{invoice.postalCode && ` ${invoice.postalCode}`}</p>}
        {invoice.dropshipper && <p class="mt-2 text-xs text-muted-foreground">Dropshipper: {invoice.dropshipper.name} ({invoice.dropshipper.phone})</p>}
      </div>
      <div class="rounded-xl border bg-card p-4 text-sm">
        <h2 class="mb-2 font-semibold">Pengiriman</h2>
        <p>{invoice.shippingName}{invoice.shippingEstimate && <span class="text-muted-foreground"> · {invoice.shippingEstimate}</span>}</p>
        {invoice.note && <p class="mt-2 text-muted-foreground">Catatan: {invoice.note}</p>}
      </div>
    </section>

    <p class="text-sm text-muted-foreground">Simpan tautan halaman ini untuk melihat status pesanan.{whatsapp && <> Ada pertanyaan? <a href={whatsapp} target="_blank" rel="noopener" class="text-primary underline">Hubungi toko lewat WhatsApp</a>.</>}</p>
  </div>, { data: { invoice: island } })
}
