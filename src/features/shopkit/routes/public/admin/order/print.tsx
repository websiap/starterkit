import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isAwaitingPayment, isBalanceClosed, isCodReturned, isMoneyReceived } from '@/features/shopkit/payment'
import type { Handler } from 'hono'
import type { Child } from 'hono/jsx'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { rupiah, signedRupiah } from '@/features/shopkit/format'
import { ADMIN_PAYMENT_LABELS, isPrintKind, PRINT_LABELS, PRINT_MAX, SHIPPING_STATUS_LABELS, type AdminOrder, type PrintKind } from '@/features/shopkit/order'
import type { PrintData } from '@/features/shopkit/order-admin'
import { can, type Access } from '@/features/shopkit/permissions'
import { NO_ACCESS } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

// Print pages for staff (outside the /admin SPA, like usecase/ulaslink's QR sheet): `?type=invoice|slip|thermal`
// and one `n=` per order number. Plain CSS so the printout never depends on the app's stylesheet. Opening a page
// changes nothing; the SPA sets the print marks before it opens one (`auto=1` then opens the print dialog).
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const { user } = await db.authStatus(sessionToken(c))
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path + new URL(c.req.url).search)}`)
  if (user.role !== 'admin') return c.redirect('/app')
  if (!can(await db.shopkitStaffAccess(user.id) as Access, 'order.view')) return c.html(<Page title="Tidak punya akses" kind="invoice" auto={false}><p class="empty">{NO_ACCESS}</p></Page>, 403)
  const type = c.req.query('type')
  const numbers = (c.req.queries('n') ?? []).filter((n) => n.length <= 40).slice(0, PRINT_MAX)
  const data = isPrintKind(type) && numbers.length ? await db.shopkitPrintData(numbers) : null
  if (!data || !isPrintKind(type) || !data.orders.length) return c.html(<Page title="Tidak ditemukan" kind="invoice" auto={false}><p class="empty">Order tidak ditemukan.</p></Page>, 404)
  const Doc = { invoice: Invoice, slip: Slip, thermal: Thermal }[type]
  return c.html(<Page title={`${PRINT_LABELS[type]} ${data.orders.length === 1 ? data.orders[0]!.number : `(${data.orders.length} order)`}`} kind={type} auto={c.req.query('auto') === '1'}>
    {data.orders.map((order) => <Doc order={order} data={data} />)}
  </Page>)
}

const CSS = `
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;background:#eee}
.bar{position:sticky;top:0;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:10px 16px;background:#fff;border-bottom:1px solid #ddd}
.bar button{font:inherit;font-weight:600;padding:8px 18px;border:0;border-radius:8px;background:#1f6f4a;color:#fff;cursor:pointer}
.doc{background:#fff;margin:16px auto;padding:28px 32px;max-width:210mm;page-break-after:always;break-after:page}
.doc:last-child{page-break-after:auto;break-after:auto}
h1,h2,h3,p{margin:0}.muted{color:#555}.small{font-size:12px}.row{display:flex;justify-content:space-between;gap:24px}
.head{display:flex;justify-content:space-between;gap:24px;padding-bottom:16px;border-bottom:2px solid #111;margin-bottom:16px}
.title{font-size:22px;font-weight:700;letter-spacing:.04em}.mono{font-family:ui-monospace,Menlo,monospace}
table{width:100%;border-collapse:collapse;margin:16px 0}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid #ddd;vertical-align:top}
th{font-size:12px;text-transform:uppercase;color:#555}td.n,th.n{text-align:right;white-space:nowrap}
.totals{margin-left:auto;width:280px}.totals div{display:flex;justify-content:space-between;padding:2px 0}.totals .grand{font-weight:700;font-size:16px;border-top:2px solid #111;margin-top:4px;padding-top:6px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}.label{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#555;margin-bottom:2px}
.slip{max-width:148mm}.to{font-size:18px;line-height:1.35;border:2px solid #111;border-radius:6px;padding:12px 14px;margin:12px 0}.to strong{font-size:20px}
.thermal{max-width:80mm;padding:10px;font:12px/1.35 ui-monospace,Menlo,monospace}.thermal .c{text-align:center}.thermal hr{border:0;border-top:1px dashed #111;margin:6px 0}
.empty{padding:40px;text-align:center}
@media print{body{background:#fff}.bar{display:none}.doc{margin:0;max-width:none;padding:0}.thermal{max-width:none}}
`
const PAGE: Record<PrintKind, string> = { invoice: '@page{size:A4;margin:14mm}', slip: '@page{size:A6;margin:6mm}', thermal: '@page{size:80mm auto;margin:3mm}' }

function Page({ title, kind, auto, children }: { title: string; kind: PrintKind; auto: boolean; children: Child }) {
  return <html lang="id"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="robots" content="noindex" />
    <title>{title}</title><style dangerouslySetInnerHTML={{ __html: CSS + PAGE[kind] }} /></head>
    <body>
      <div class="bar"><strong>{title}</strong><button type="button" onclick="window.print()">Cetak</button></div>
      {children}
      {auto && <script dangerouslySetInnerHTML={{ __html: 'addEventListener("load",function(){setTimeout(function(){print()},300)})' }} />}
    </body></html>
}

const when = (ms: number, timeZone: string) => new Intl.DateTimeFormat('id-ID', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(ms)
const itemLabel = (i: AdminOrder['items'][number]) => <>{i.name}{i.variant && <span class="muted"> · {i.variant}</span>}{i.sku && <span class="muted small"> · SKU {i.sku}</span>}{i.bundle && <span class="muted small"> · Paket {i.bundle}</span>}{i.refund && <strong> (dibatalkan toko)</strong>}</>
const totalLines = (o: AdminOrder): [string, string][] => [
  ['Subtotal', rupiah(o.subtotal)],
  ...(o.discount ? [['Diskon', `−${rupiah(o.discount)}`] as [string, string]] : []),
  [o.shipping.pickup ? 'Ambil di Toko' : `Ongkir (${o.shipping.name})`, o.shipping.cost === null ? 'Menunggu' : rupiah(o.shipping.cost)],
  ...(o.uniqueCode ? [['Kode unik', signedRupiah(o.uniqueCode)] as [string, string]] : []),
]
const refundOf = (o: AdminOrder) => o.items.reduce((sum, i) => sum + (i.refund?.amount ?? 0), 0)
const StoreLines = ({ store }: { store: PrintData['store'] }) => <>
  {store.address && <p>{store.address}</p>}
  {(store.region || store.postalCode) && <p>{[store.region, store.postalCode].filter(Boolean).join(' ')}</p>}
  {store.phone && <p>{store.phone}</p>}
</>
const Address = ({ o }: { o: AdminOrder }) => o.address
  ? <><p>{o.address.line}</p><p>{o.address.region}{o.address.postalCode && ` ${o.address.postalCode}`}</p></>
  : <p>{o.shippingStatus === 'none' ? 'Produk digital, tanpa pengiriman' : 'Ambil di Toko'}</p>

function Invoice({ order: o, data }: { order: AdminOrder; data: PrintData }) {
  const unpaid = o.paymentMethod === 'transfer' && ['unpaid', 'confirmable'].includes(o.paymentStatus)
  const usedBalance = o.balanceUsed ?? 0
  const due = dueOf(o.total, usedBalance)
  const awaiting = isAwaitingPayment(o.paymentStatus, o.shippingStatus)
  const moneyIn = isMoneyReceived(o.paymentStatus)
  const closedBalance = isBalanceClosed(o.paymentStatus, o.balanceState, o.shippingStatus)
  return <section class="doc">
    <div class="head">
      <div><h2>{data.store.name}</h2><div class="muted small"><StoreLines store={data.store} /></div></div>
      <div style="text-align:right"><p class="title">INVOICE</p><p class="mono">#{o.number}</p><p class="muted small">{when(o.createdAt, data.store.timezone)}</p>
        <p class="small">{ADMIN_PAYMENT_LABELS[o.paymentStatus]} · {SHIPPING_STATUS_LABELS[o.shippingStatus]}</p></div>
    </div>
    <div class="cols">
      <div><p class="label">Kepada</p><p><strong>{o.buyer.name}</strong></p><p>{o.buyer.phone}</p><p class="muted">{o.buyer.email}</p></div>
      <div><p class="label">Dikirim ke</p><Address o={o} />{o.dropshipper && <p class="muted small">Dropshipper: {o.dropshipper.name} · {o.dropshipper.phone}</p>}</div>
    </div>
    <table><thead><tr><th>Produk</th><th class="n">Harga</th><th class="n">Qty</th><th class="n">Subtotal</th></tr></thead>
      <tbody>{o.items.map((i) => <tr><td>{itemLabel(i)}</td><td class="n">{rupiah(i.price)}</td><td class="n">{i.qty}</td><td class="n">{rupiah(i.subtotal)}</td></tr>)}</tbody></table>
    <div class="totals">
      {totalLines(o).map(([label, value]) => <div><span class="muted">{label}</span><span>{value}</span></div>)}
      <div class="grand"><span>Total</span><span>{o.total === null ? 'Menunggu ongkir' : rupiah(o.total)}</span></div>
      {usedBalance > 0 && (closedBalance
        ? <div><span class="muted">Saldo dikembalikan</span><span>{rupiah(usedBalance)}</span></div>
        : moneyIn
          ? o.balanceFull
            ? <div><span>Dibayar penuh dengan saldo</span><span>{rupiah(usedBalance)}</span></div>
            : <>
              <div><span class="muted">Saldo dipakai{o.balanceState === 'returned' ? ' (dikembalikan)' : ''}</span><span>{rupiah(usedBalance)}</span></div>
              {due !== null && <div><span>Dibayar lewat {DISPLAY_PAYMENT_METHOD_LABELS[o.paymentMethod]}</span><span>{rupiah(due)}</span></div>}
            </>
          : awaiting
            ? <>
              <div><span class="muted">Saldo dipakai{o.balanceState === 'returned' ? ' (dikembalikan)' : ''}</span><span>−{rupiah(usedBalance)}</span></div>
              <div><strong>Sisa bayar</strong><strong>{due === null ? '–' : rupiah(due)}</strong></div>
            </>
            : <div><span class="muted">Saldo dipakai</span><span>{rupiah(usedBalance)}</span></div>)}
      {refundOf(o) > 0 && <div><span>Refund produk</span><span>−{rupiah(refundOf(o))}</span></div>}
    </div>
    <div class="cols" style="margin-top:20px">
      <div><p class="label">Pembayaran</p><p>{DISPLAY_PAYMENT_METHOD_LABELS[o.paymentMethod]}</p>
        {unpaid && usedBalance > 0 && due !== null && <p class="small"><strong>Sisa yang harus ditransfer: {rupiah(due)}</strong></p>}
        {o.paymentStatus === 'cod' && !isCodReturned(o.paymentStatus, o.shippingStatus) && usedBalance > 0 && due !== null && <p class="small"><strong>Tagih COD: {rupiah(due)}</strong></p>}
        {unpaid && data.accounts.map((a) => <p class="small">{a.bank} <span class="mono">{a.number}</span> a.n. {a.name}</p>)}</div>
      <div>{o.note && <><p class="label">Catatan pembeli</p><p>{o.note}</p></>}</div>
    </div>
    <p class="muted small" style="margin-top:24px">Terima kasih telah berbelanja di {data.store.name}.</p>
  </section>
}

function Slip({ order: o, data }: { order: AdminOrder; data: PrintData }) {
  const courier = o.shipments.length ? [...new Set(o.shipments.map((s) => s.courier))].join(', ') : o.shipping.pickup ? 'Ambil di Toko' : o.shipping.name
  const resi = o.shipments.map((s) => s.resi).filter(Boolean)
  return <section class="doc slip">
    <div class="row"><p class="mono"><strong>#{o.number}</strong></p><p>{courier}{resi.length > 0 && <> · <span class="mono">{resi.join(', ')}</span></>}</p></div>
    <div class="to"><p class="label">Kepada</p><p><strong>{o.buyer.name}</strong></p><p>{o.buyer.phone}</p><Address o={o} /></div>
    <p class="label">Dari</p>
    {o.dropshipper ? <p>{o.dropshipper.name} · {o.dropshipper.phone}</p> : <><p><strong>{data.store.name}</strong></p><div class="small"><StoreLines store={data.store} /></div></>}
    <table><thead><tr><th class="n">Qty</th><th>Barang</th></tr></thead>
      <tbody>{o.items.filter((i) => !i.refund).map((i) => <tr><td class="n">{i.qty} ×</td><td>{itemLabel(i)}</td></tr>)}</tbody></table>
    <p class="small muted">Berat {Math.round(o.shipping.grams / 10) / 100} kg</p>
    {o.note && <p class="small" style="margin-top:6px">Catatan: {o.note}</p>}
  </section>
}

function Thermal({ order: o, data }: { order: AdminOrder; data: PrintData }) {
  const usedBalance = o.balanceUsed ?? 0
  const due = dueOf(o.total, usedBalance)
  const awaiting = isAwaitingPayment(o.paymentStatus, o.shippingStatus)
  const moneyIn = isMoneyReceived(o.paymentStatus)
  const closedBalance = isBalanceClosed(o.paymentStatus, o.balanceState, o.shippingStatus)
  return <section class="doc thermal">
    <p class="c"><strong>{data.store.name}</strong></p>
    {data.store.phone && <p class="c">{data.store.phone}</p>}
    <hr /><p>#{o.number}</p><p>{when(o.createdAt, data.store.timezone)}</p><p>{o.buyer.name} · {o.buyer.phone}</p><hr />
    {o.items.map((i) => <div><p>{i.name}{i.variant && ` (${i.variant})`}{i.refund && ' [dibatalkan toko]'}</p><div class="row"><span>{i.qty} × {rupiah(i.price)}</span><span>{rupiah(i.subtotal)}</span></div></div>)}
    <hr />
    {totalLines(o).map(([label, value]) => <div class="row"><span>{label}</span><span>{value}</span></div>)}
    <div class="row"><strong>Total</strong><strong>{o.total === null ? '-' : rupiah(o.total)}</strong></div>
    {usedBalance > 0 && (closedBalance
      ? <div class="row"><span>Saldo dikembalikan</span><span>{rupiah(usedBalance)}</span></div>
      : moneyIn
        ? o.balanceFull
          ? <div class="row"><span>Dibayar penuh saldo</span><span>{rupiah(usedBalance)}</span></div>
          : <>
            <div class="row"><span>Saldo dipakai{o.balanceState === 'returned' ? ' (dikembalikan)' : ''}</span><span>{rupiah(usedBalance)}</span></div>
            {due !== null && <div class="row"><span>Dibayar lewat {DISPLAY_PAYMENT_METHOD_LABELS[o.paymentMethod]}</span><span>{rupiah(due)}</span></div>}
          </>
        : awaiting
          ? <>
            <div class="row"><span>Saldo dipakai{o.balanceState === 'returned' ? ' (dikembalikan)' : ''}</span><span>−{rupiah(usedBalance)}</span></div>
            <div class="row"><strong>Sisa bayar</strong><strong>{due === null ? '-' : rupiah(due)}</strong></div>
          </>
          : <div class="row"><span>Saldo dipakai</span><span>{rupiah(usedBalance)}</span></div>)}
    {refundOf(o) > 0 && <div class="row"><span>Refund produk</span><span>−{rupiah(refundOf(o))}</span></div>}
    <hr /><p>{DISPLAY_PAYMENT_METHOD_LABELS[o.paymentMethod]} · {ADMIN_PAYMENT_LABELS[o.paymentStatus]}</p>
    {o.paymentStatus === 'cod' && !isCodReturned(o.paymentStatus, o.shippingStatus) && usedBalance > 0 && due !== null && <p><strong>Tagih COD: {rupiah(due)}</strong></p>}
    <p class="c" style="margin-top:6px">Terima kasih</p>
  </section>
}
