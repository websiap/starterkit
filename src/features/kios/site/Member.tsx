// Area Pembeli (`/member`, SPEC 11), rendered on the server in the creator's theme. Signed out: email, then the
// emailed code (site/checkout.ts sends both). Signed in: "Pembelian Saya", paid orders' files and links first.
import type { ProductView } from '../contract'
import type { BuyerArea, BuyerFile, BuyerOrder } from '../buyer'
import { STATUS_LABELS } from '../order'
import { rp } from '../product'
import { HIDDEN_NAME, REVIEW_LIMITS, type ReviewInput } from '../review'
import { formatTime } from '../time'
import { Back, BADGE } from './Order'

type Profile = ProductView['profile']

const size = (bytes: number | null) => bytes === null ? '' : bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

export function MemberSignIn({ profile, name }: { profile: Profile; name: string }) {
  return <>
    <Back href="/" profile={profile} name={name} />
    <section class="k-card k-member">
      <h1>Area Pembeli</h1>
      <p class="k-muted">Masuk dengan email yang Anda pakai saat membeli. Kami kirim kode 6 angka ke email itu.</p>
      <form class="k-member-form" id="k-member-email" novalidate>
        <div class="k-field"><label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" inputmode="email" maxlength={254} required /></div>
        <button type="submit" class="k-cta">Kirim kode</button>
      </form>
      <form class="k-member-form" id="k-member-code" novalidate hidden>
        <p class="k-notice" id="k-member-sent" role="status" />
        <div class="k-field"><label for="code">Kode 6 angka</label>
          <input id="code" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]*" maxlength={6} required /></div>
        <button type="submit" class="k-cta">Masuk</button>
        <button type="button" class="k-link" id="k-member-again">Ganti email atau kirim ulang kode</button>
      </form>
      <p class="k-error" id="k-error" role="alert" hidden />
    </section>
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}

function Files({ files, path }: { files: BuyerFile[]; path: string }) {
  return <ul class="k-files">{files.map((f) => <li>
    {f.kind === 'upload'
      ? <a class="k-file" href={`${path}/${f.id}`} download><span>{f.name}</span><small>Unduh{f.size !== null && ` · ${size(f.size)}`}</small></a>
      : <a class="k-file" href={f.url!} target="_blank" rel="noopener noreferrer"><span>{f.name}</span><small>Buka link</small></a>}
  </li>)}</ul>
}

/** "Beri Ulasan" or "Ubah Ulasan" of one bought product (SPEC 19); site/checkout.ts sends it. */
function ReviewForm({ code, review, buyer }: { code: string; review: ReviewInput | null; buyer: string }) {
  return <details class="k-review">
    <summary>{review ? `Ubah Ulasan (${review.rating} bintang)` : 'Beri Ulasan'}</summary>
    <form data-review={code} novalidate>
      <fieldset class="k-stars"><legend>Bintang</legend>
        <div>{[1, 2, 3, 4, 5].map((n) => <label><input type="radio" name="rating" value={n} checked={review?.rating === n} /><span class="sr-only">{n} bintang</span><span aria-hidden="true">★</span></label>)}</div></fieldset>
      <label class="k-field"><span>Ulasan (opsional)</span><textarea name="body" rows={4} maxlength={REVIEW_LIMITS.body}>{review?.body}</textarea></label>
      <label class="k-field"><span>Nama tampilan</span><input name="name" maxlength={REVIEW_LIMITS.name} autocomplete="nickname" value={review?.name || buyer.slice(0, REVIEW_LIMITS.name)} /></label>
      <label class="k-consent"><input type="checkbox" name="hideName" checked={review?.name === ''} /> Sembunyikan nama. Tampil sebagai "{HIDDEN_NAME}".</label>
      <p class="k-error" role="alert" hidden />
      <button type="submit" class="k-cta">{review ? 'Simpan perubahan' : 'Kirim ulasan'}</button>
      {review && <button type="button" class="k-link" data-delete>Hapus ulasan</button>}
    </form>
  </details>
}

function Paid({ order, zone }: { order: BuyerOrder; zone: string }) {
  return <article class="k-card k-purchase">
    <div class="k-order-head">
      <div><h2 class="k-purchase-title">{order.products.map((p) => p.title).join(', ')}</h2>
        <p class="k-muted"><a href={order.url} class="k-nowrap">{order.number}</a> · {formatTime(order.paidAt ?? order.createdAt, zone)}</p></div>
      <span class={`k-badge k-badge-${BADGE[order.status]}`}>{STATUS_LABELS[order.status]}</span>
    </div>
    {order.products.map((p) => <div class="k-purchase-product">
      {order.products.length > 1 && <h3>{p.title}{p.quantity > 1 && ` × ${p.quantity}`}</h3>}
      {p.successMessage && <p class="k-success">{p.successMessage}</p>}
      <Files files={p.files} path="/member/unduh" />
      {p.addons.map((a) => <div class="k-addon-bought">
        <h3>Add-on: {a.name}</h3>
        {a.description && <p class="k-success">{a.description}</p>}
        {a.files.length > 0 && <Files files={a.files} path="/member/unduh/add-on" />}
      </div>)}
      {p.reviewCode && <ReviewForm code={p.reviewCode} review={p.review} buyer={order.name} />}
    </div>)}
  </article>
}

export function MemberArea({ area, zone, profile, name }: { area: BuyerArea; zone: string; profile: Profile; name: string }) {
  return <>
    <Back href="/" profile={profile} name={name} />
    <section class="k-member-head">
      <h1>Pembelian Saya</h1>
      <p class="k-muted">Masuk sebagai <strong>{area.email}</strong></p>
      <button type="button" class="k-link" id="k-member-logout">Keluar</button>
    </section>
    {area.unpaid.length > 0 && <section class="k-card k-unpaid">
      <h2 class="k-unpaid-title">Menunggu pembayaran</h2>
      <ul class="k-items">{area.unpaid.map((o) => <li>
        <a href={o.url}><span class="k-nowrap">{o.number}</span> · {o.products.map((p) => p.title).join(', ')}</a>
        <span>{rp(o.total)}</span>
      </li>)}</ul>
    </section>}
    {area.paid.map((o) => <Paid order={o} zone={zone} />)}
    {area.paid.length === 0 && <p class="k-card k-none">Belum ada pembelian yang lunas. Produk muncul di sini setelah pembayaran diterima.</p>}
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}
