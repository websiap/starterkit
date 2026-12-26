// The checkout (`/p/:code/checkout`, SPEC 8) and the buyer's order page (`/pesanan/:number?s=`, SPEC 9, 10). Rendered
// on the server in the creator's theme; site/checkout.ts adds the live summary, the order request, and "Sudah Transfer".
import type { ProductView } from '../contract'
import { checkoutProduct, METHOD_LABELS, methodsFor, quote, STATUS_LABELS, type PublicOrder, type ShopState } from '../order'
import { rp } from '../product'
import { formatTime } from '../time'
import { runningVouchers, voucherValue } from '../voucher'
import { initialsOf } from '../theme'
import type { TrackedPurchase, TrackingMode } from '../tracking'
import { FlashBox, json, mediaUrl, productPath } from './Storefront'

export function Back({ href, profile, name }: { href: string; profile: ProductView['profile']; name: string }) {
  return <a class="k-back" href={href}>
    {profile.avatarKey ? <img src={mediaUrl(profile.avatarKey)} alt="" /> : <span aria-hidden="true">{initialsOf(name)}</span>}{name}
  </a>
}

const ASK_LABEL = { name: 'Nama', phone: 'Nomor telepon' }

/** One labelled input; `*` marks a required one. */
function Field({ id, label, required, ...input }: { id: string; label: string; required?: boolean } & Record<string, unknown>) {
  return <div class="k-field"><label for={id}>{label}{required && ' *'}</label><input id={id} name={id} required={required} {...input} /></div>
}

export function CheckoutView({ data, name, now }: { data: ProductView & { product: NonNullable<ProductView['product']> }; name: string; now: number }) {
  const { product, shop, profile } = data
  const checkout = checkoutProduct(product, now)
  const { sale } = checkout
  const vouchers = sale ? [] : runningVouchers(data)
  const soldOut = product.stock === 0
  // Something here can cost money: only then is there anything for a voucher.
  const paid = product.priceType === 'pwyw' || product.price > 0 || product.addons.some((a) => a.price > 0)
  const first = quote(checkout, { quantity: 1, amount: product.priceType === 'pwyw' ? product.suggestedPrice : null, addons: [] })
  const total = first.ok ? first.value.total : 0
  const methods = methodsFor(shop, total)
  const max = Math.min(product.maxPerOrder ?? 100, product.stock ?? 100)
  return <>
    <Back href={productPath(product.code)} profile={profile} name={name} />
    <form class="k-card k-checkout" id="k-checkout" novalidate>
      <h1>Checkout</h1>
      <div class="k-line" id="k-line">
        {product.imageKey ? <img src={mediaUrl(product.imageKey)} alt="" /> : <span class="k-noimage" aria-hidden="true" />}
        <div><b>{product.title}</b><span class="k-muted" id="k-unit">{product.priceType === 'pwyw' ? 'Bayar sesukamu' : checkout.price ? rp(checkout.price) : 'Gratis'}{sale && <s>{rp(sale.normalPrice)}</s>}</span></div>
        {max > 1 && <input id="quantity" name="quantity" type="number" min="1" max={max} value="1" inputmode="numeric" aria-label="Jumlah" class="k-qty" />}
      </div>
      {sale && <FlashBox sale={sale} now={now} />}
      {product.priceType === 'pwyw' && <Field id="amount" label={`Mau bayar berapa?${product.minPrice ? ` (minimal ${rp(product.minPrice)})` : ''}`}
        inputmode="numeric" value={String(product.suggestedPrice)} autocomplete="off" />}
      {checkout.addons.length > 0 && <fieldset class="k-addons" id="k-addons">
        <legend>Add-on{checkout.addonRequired ? ' (pilih minimal satu)' : ' (opsional)'}</legend>
        {checkout.addons.map((a) => <label data-addon={a.id}>
          <input type="checkbox" name="addon" value={a.id} />
          <span class="k-addon-text"><b>{a.name}</b>{a.description && <span class="k-muted">{a.description}</span>}</span>
          <span class="k-addon-price">{a.price ? `+${rp(a.price)}` : 'Gratis'}</span>
        </label>)}
      </fieldset>}
      <h2>Data pembeli</h2>
      <Field id="email" label="Email" required type="email" autocomplete="email" />
      <p class="k-hint">File dan link produk dikirim ke email ini.</p>
      {product.askName !== 'off' && <Field id="name" label={ASK_LABEL.name} required={product.askName === 'required'} autocomplete="name" maxlength="80" />}
      {product.askPhone !== 'off' && <Field id="phone" label={ASK_LABEL.phone} required={product.askPhone === 'required'} type="tel" autocomplete="tel" maxlength="20" />}
      {product.questions.map((q, i) => (q.choices
        ? <div class="k-field"><label for={`q${i}`}>{q.label}{q.required && ' *'}</label>
          <select id={`q${i}`} name={`q${i}`} required={q.required}><option value="">Pilih...</option>{q.choices.map((c) => <option value={c}>{c}</option>)}</select>
        </div>
        : <Field id={`q${i}`} label={q.label} required={q.required} maxlength="500" />))}
      {paid && <div class="k-voucher-box" id="k-voucher-box" hidden={!!sale}>
        <h2>Voucher</h2>
        <div class="k-voucher-row">
          <input id="voucher" placeholder="Kode voucher" aria-label="Kode voucher" autocomplete="off" autocapitalize="characters" maxlength={20} />
          <button type="button" class="k-ghost" id="k-voucher-apply">Pakai</button>
        </div>
        <p class="k-voucher-note" id="k-voucher-note" role="status" hidden />
        {vouchers.length > 0 && <div class="k-voucher-chips">
          {vouchers.map((v) => <button type="button" class="k-chip" data-voucher={v.code}><b>{v.code}</b> {voucherValue(v)}</button>)}
        </div>}
      </div>}
      <h2>Ringkasan</h2>
      <dl class="k-summary" id="k-summary" aria-live="polite">
        <div><dt>Subtotal</dt><dd data-sum="subtotal">{rp(total)}</dd></div>
        <div><dt data-sum="discount-label">Diskon</dt><dd data-sum="discount">-{rp(0)}</dd></div>
        <div data-sum="unique" hidden={!(shop.transfer && shop.uniqueCode && total > 0)}><dt>Kode unik</dt><dd>ditambahkan saat memesan</dd></div>
        <div class="k-total"><dt>Total</dt><dd data-sum="total">{total ? rp(total) : 'Gratis'}</dd></div>
      </dl>
      <fieldset class="k-methods" id="k-methods" hidden={total === 0}>
        <legend>Metode pembayaran</legend>
        {(['online', 'transfer'] as const).filter((m) => (m === 'online' ? shop.online : shop.transfer)).map((m) =>
          <label><input type="radio" name="method" value={m} checked={methods[0] === m} /> {METHOD_LABELS[m]}</label>)}
        {!shop.online && !shop.transfer && <p class="k-error">Belum ada metode pembayaran.</p>}
      </fieldset>
      <p class="k-hint" id="k-free" hidden={total > 0}>Gratis, tidak perlu pembayaran.</p>
      <label class="k-consent"><input type="checkbox" id="consent" name="consent" /> Saya setuju dengan syarat toko dan boleh dihubungi soal pesanan ini.</label>
      <p class="k-error" id="k-error" role="alert" hidden />
      {soldOut ? <p class="k-closed">Stok habis</p>
        : !shop.open ? <p class="k-closed">Toko belum menerima pesanan.</p>
        : <button type="submit" class="k-cta" id="k-buy" data-label={product.buttonLabel}>{product.buttonLabel} - {total ? rp(total) : 'Gratis'}</button>}
    </form>
    {/* For a sale that starts while the page is open (site/checkout.ts). */}
    {product.priceType === 'fixed' && product.price > 0 && <template id="k-flash-new"><p class="k-flash" id="k-flash"><b>Flash Sale</b> <span>Berakhir dalam <span class="k-flash-left" data-left /></span><span data-quota /></p></template>}
    <script type="application/json" id="k-data">{json({ product: checkout, shop, suggested: product.suggestedPrice })}</script>
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}

export const BADGE: Record<PublicOrder['status'], string> = { pending: 'wait', reported: 'wait', paid: 'ok', cancelled: 'off', expired: 'off' }

function Copy({ value, label }: { value: string; label: string }) {
  return <button type="button" class="k-copy" data-copy={value} aria-label={label}>Salin</button>
}

function Steps({ order, secret, zone }: { order: PublicOrder; secret: string; zone: string }) {
  switch (order.status) {
    case 'pending':
      if (order.method === 'transfer' && order.bank) return <>
        <p>Transfer <b>tepat</b> sesuai nominal{order.uniqueCode ? ' (termasuk kode unik)' : ''} ke:</p>
        <div class="k-bank">
          <span>{order.bank.bank} a.n. {order.bank.name}</span>
          <span class="k-row"><b class="k-number">{order.bank.number}</b><Copy value={order.bank.number.replace(/\D/g, '')} label="Salin nomor rekening" /></span>
          <span class="k-row"><b class="k-amount">{rp(order.total)}</b><Copy value={String(order.total)} label="Salin nominal" /></span>
        </div>
        {order.expiresAt && <p class="k-hint">Bayar sebelum {formatTime(order.expiresAt, zone)}.</p>}
        <form class="k-report" id="k-report" data-number={order.number} data-secret={secret} novalidate>
          <div class="k-field"><label for="sender">Nama pengirim</label><input id="sender" name="sender" maxlength={80} autocomplete="name" required /></div>
          <div class="k-field"><label for="bank">Bank pengirim</label><input id="bank" name="bank" maxlength={40} required /></div>
          <p class="k-error" id="k-error" role="alert" hidden />
          <button type="submit" class="k-cta">Sudah Transfer</button>
        </form>
      </>
      return <div class="k-report" id="k-online" data-number={order.number} data-secret={secret}>
        <p>Selesaikan pembayaran (QRIS, virtual account, atau e-wallet) di halaman Duitku.</p>
        {order.expiresAt && <p class="k-hint">Bayar sebelum {formatTime(order.expiresAt, zone)}.</p>}
        <p class="k-error" id="k-error" role="alert" hidden />
        <button type="button" class="k-cta" data-online="pay">Bayar Sekarang</button>
        <button type="button" class="k-link" data-online="check">Sudah bayar? Cek status pembayaran</button>
      </div>
    case 'reported':
      return <p>Laporan transfer diterima. Penjual sedang memeriksanya; email dikirim setelah pembayaran dikonfirmasi.</p>
    case 'paid':
      return <>
        <p>{order.total ? 'Pembayaran diterima.' : 'Pesanan siap.'} File dan link produk ada di Area Pembeli: masuk dengan email <b>{order.email}</b>.</p>
        {order.successMessage && <p class="k-message">{order.successMessage}</p>}
        <a class="k-cta" href="/member">Buka Area Pembeli</a>
      </>
    case 'cancelled':
      return <p>Pesanan ini dibatalkan.</p>
    case 'expired':
      return <p>Batas waktu pembayaran sudah lewat. Jika sudah transfer, hubungi penjual dengan nomor pesanan ini.</p>
  }
}

export function OrderView({ order, secret, zone, profile, name, paid }: { order: PublicOrder; secret: string; zone: string; profile: ProductView['profile']; name: string
  /** A paid order in a store with tracking: what `/terima-kasih` may count (SPEC 20). */
  paid: (TrackedPurchase & { mode: TrackingMode }) | null }) {
  return <>
    <Back href="/" profile={profile} name={name} />
    <section class="k-card k-order">
      <div class="k-order-head">
        <div><h1>Pesanan <span class="k-nowrap">{order.number}</span></h1><p class="k-muted">{formatTime(order.createdAt, zone)}</p></div>
        <span class={`k-badge k-badge-${BADGE[order.status]}`}>{STATUS_LABELS[order.status]}</span>
      </div>
      <ul class="k-items">{order.items.map((i) => <li><span>{i.title} × {i.quantity}</span><span>{rp(i.price * i.quantity)}</span></li>)}
        {order.addons.map((a) => <li><span>Add-on: {a.name}</span><span>{a.price ? rp(a.price) : 'Gratis'}</span></li>)}</ul>
      <dl class="k-summary">
        {order.discount > 0 && <div><dt>Diskon</dt><dd>-{rp(order.discount)}</dd></div>}
        {order.uniqueCode > 0 && <div><dt>Kode unik</dt><dd>{rp(order.uniqueCode)}</dd></div>}
        <div class="k-total"><dt>Total</dt><dd>{order.total ? rp(order.total) : 'Gratis'}</dd></div>
      </dl>
      <Steps order={order} secret={secret} zone={zone} />
    </section>
    {paid && <script type="application/json" id="k-paid">{json(paid)}</script>}
    <p class="k-hint k-center">Simpan tautan halaman ini. Tautan yang sama juga dikirim ke email Anda.</p>
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}
