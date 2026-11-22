// The private invoice page (the prototype's pub-invoice.html). A client entry on /invoice/<invoice>: it exchanges
// the URL fragment's capability token for the invoice-scoped cookie (the fragment never reaches a server log),
// then renders the donation's state — waiting, paid, expired, reversed, or refused — from the view API and polls
// while the donation is still waiting, so the page turns to "lunas" by itself after the settlement. Everything
// here is presentation: the server re-checks the capability, the session and the donation's state on every call.
import type { InvoiceView } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'

type Config = { invoice: string }

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Canonical stored amounts over HTTP; the page shows the grouped display form (money.ts's one formatter). */
const rp = (value: string, currency: 'IDR' | 'MYR') => displayAmount(BigInt(value), currency)

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>',
  spinner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="invoice-spin" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
}

let config: Config
let token: string | null = null
let pollTimer = 0

const kv = (label: string, value: string, strong = false) =>
  `<div class="invoice-kv${strong ? ' invoice-kv-strong' : ''}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`

const summary = (view: InvoiceView) =>
  `<div class="invoice-card invoice-kvs">` +
  kv('Invoice', view.invoice) + kv('Kampanye', view.campaign.title) + kv('Donasi', rp(view.principal, view.currency)) +
  (view.uniqueCode === null ? '' : kv('Kode unik', String(view.uniqueCode))) +
  (view.bank ? kv('Bank', view.bank.label) + kv('Nomor rekening', view.bank.number) + kv('Atas nama', view.bank.holder) : '') +
  kv('Total transfer', rp(view.payable, view.currency), true) + `</div>`

const help = (view: InvoiceView | null) => {
  const text = view ? `Halo, saya menanyakan donasi ${view.invoice}` : 'Halo, saya butuh bantuan donasi'
  return `<p class="invoice-help invoice-noprint">Butuh bantuan? ` +
    (view?.support
      ? `<a class="invoice-help-link" href="https://wa.me/${view.support}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Hubungi CS lewat WhatsApp</a>`
      : 'Hubungi kami.') + `</p>`
}

const head = (badge: string, title: string, sub: string) =>
  `<div class="invoice-center"><span class="invoice-badge">${badge}</span><h1 class="invoice-title">${esc(title)}</h1><p class="invoice-sub">${esc(sub)}</p></div>`

/** The "Simpan tautan" card (DESIGN §6: the checkout result shows the link and tells the donor to keep it). */
const saveLink = (view: InvoiceView) => {
  const link = () => `${location.origin}/invoice/${view.invoice}${token ? `#${token}` : ''}`
  const expiry = view.capabilityExpiresAt === null ? '' : ` Tautan berlaku sampai ${when.format(new Date(view.capabilityExpiresAt))}.`
  const share = view.view === 'capability'
    ? `<button type="button" class="invoice-btn" data-share>${ICONS.share}Bagikan ke diri sendiri</button>`
    : view.view !== 'staff'
      ? `<button type="button" class="invoice-btn" data-revoke>Cabut tautan</button>`
      : ''
  return `<div class="invoice-card invoice-save invoice-noprint">${ICONS.link.replace('<svg', '<svg class="invoice-save-icon"')}
    <div class="invoice-save-body">
      <p><b>Simpan tautan halaman ini.</b> Tautan ini pribadi dan membuka invoice ini saja.${expiry} Bila hilang, minta tautan baru ke CS kami.</p>
      <div class="invoice-row-wrap">
        <button type="button" class="invoice-btn" data-copy-link>${ICONS.copy}Salin tautan</button>${share}
      </div>
    </div></div>`
}

/** The donor's evidence card: a transfer proof upload, or a plain "sudah transfer" report. Neither settles. */
const evidence = (view: InvoiceView) => `
  <div class="invoice-card invoice-noprint">
    <p class="invoice-card-title">Sudah transfer?</p>
    <p class="invoice-muted">Unggah bukti agar tim kami lebih cepat mengecek, atau laporkan transfer Anda. Donasi tercatat lunas setelah uangnya masuk dan dicocokkan oleh tim kami.</p>
    <label class="invoice-label" for="invoice-file">Bukti transfer (JPG, PNG, WebP atau PDF)</label>
    <input class="invoice-input" id="invoice-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf">
    <label class="invoice-label" for="invoice-note">Catatan</label>
    <textarea class="invoice-input invoice-area" id="invoice-note" maxlength="500" placeholder="Misalnya: transfer 12 Mar pk 09.00 dari BCA a.n. Hadi"></textarea>
    <p class="invoice-msg" data-msg hidden></p>
    <button type="button" class="invoice-primary" data-report>Kirim konfirmasi transfer</button>
  </div>`

const proofList = (view: InvoiceView) => view.proofs.length === 0 ? '' : `
  <div class="invoice-card">
    <p class="invoice-card-title">Bukti & laporan Anda</p>
    <div class="invoice-proofs">${view.proofs.map(proof => `
      <div class="invoice-proof">${proof.hasFile && proof.path ? `<a href="${esc(proof.path)}" target="_blank" rel="noopener">Bukti transfer</a>` : '<span>Laporan transfer</span>'}
        <small>${when.format(new Date(proof.createdAt))}${proof.note ? ` · ${esc(proof.note)}` : ''}</small></div>`).join('')}
    </div>
  </div>`

/** The waiting state: the transfer details, the evidence card, the saved link and the summary. */
function waiting(view: InvoiceView): string {
  const shown = rp(view.payable, view.currency)
  // The unique code is the payable's last digits: the prototype highlights them inside the total.
  const tail = view.uniqueCode !== null ? /(\d{1,3})$/.exec(shown) : null
  const deadline = view.allocationExpiresAt ? `Kode unik ditahan untuk Anda sampai ${when.format(new Date(view.allocationExpiresAt))}.` : ''
  return head('<span class="invoice-badge invoice-badge-warning">Menunggu pembayaran</span>',
    view.uniqueCode !== null ? 'Transfer tepat sampai 3 digit terakhir' : 'Transfer sesuai jumlah di bawah',
    deadline || 'Bayar ke rekening di bawah, lalu tim kami mencocokkan donasi Anda.') + `
  <div class="invoice-card invoice-pay">
    <p class="invoice-muted">Jumlah transfer</p>
    <p class="invoice-amount">${tail ? esc(shown.slice(0, tail.index)) : ''}${tail ? `<span class="invoice-code">${esc(tail[1])}</span>` : esc(shown)}</p>
    <button type="button" class="invoice-btn" data-copy="${esc(view.payable)}">${ICONS.copy}Salin jumlah</button>
    ${view.bank ? `<div class="invoice-kvs invoice-bank">
      ${kv('Bank', view.bank.label)}
      <div class="invoice-kv"><span>Nomor rekening</span><b>${esc(view.bank.number)}
        <button type="button" class="invoice-copy-inline" data-copy="${esc(view.bank.number)}" aria-label="Salin nomor rekening">${ICONS.copy}</button></b></div>
      ${kv('Atas nama', view.bank.holder)}</div>` : ''}
    <p class="invoice-waiting">${ICONS.spinner}Halaman ini berubah sendiri setelah pembayaran diterima.</p>
  </div>
  ${evidence(view)}
  ${proofList(view)}
  ${saveLink(view)}
  ${summary(view)}
  ${help(view)}`
}

/** The paid state: the receipt with its minimally public QR (DESIGN §6), printable from the browser. */
function paid(view: InvoiceView): string {
  return head('<span class="invoice-check" aria-hidden="true">' + ICONS.check + '</span>',
    'Terima kasih, donasi Anda diterima',
    view.paidAt ? `Diterima ${when.format(new Date(view.paidAt))}` : '') + `
  ${summary(view)}
  <div class="invoice-row-wrap invoice-noprint">
    <button type="button" class="invoice-btn" data-print>${ICONS.printer}Cetak kwitansi</button>
    <a class="invoice-btn" href="/k/${esc(view.campaign.slug)}">${ICONS.share}Ajak teman berdonasi</a>
  </div>
  <div class="invoice-card invoice-qr-card">
    <img class="invoice-qr" data-qr alt="Kode QR kuitansi ${esc(view.invoice)}">
    <p class="invoice-muted">Kode QR di kwitansi membuka pernyataan publik donasi ini — nomornya, waktunya, jumlahnya dan kampanyenya — tanpa data pribadi Anda.</p>
  </div>
  ${help(view)}`
}

const expired = (view: InvoiceView) =>
  head('<span class="invoice-badge">Batas waktu lewat</span>', 'Batas waktu pembayaran sudah lewat',
    'Belum ada pembayaran yang kami terima. Bila Anda sudah transfer, hubungi CS: uangnya tetap tercatat setelah dicek.') +
  summary(view) + help(view)

const reversed = (view: InvoiceView) =>
  head('<span class="invoice-badge">Dibatalkan</span>', 'Donasi ini dibatalkan',
    'Hubungi CS bila Anda merasa sudah membayar donasi ini.') + summary(view) + help(view)

const refused = (message: string) =>
  head('<span class="invoice-badge">Tautan tidak valid</span>', 'Halaman ini tidak bisa dibuka', message) + help(null)

/** Draws the QR of the public receipt assertion into the paid state's image (user decision: the `qrcode` package,
 *  loaded by dynamic import only here, like the browser XLSX writer). */
async function drawQr(view: InvoiceView) {
  const img = document.querySelector<HTMLImageElement>('[data-qr]')
  if (!img) return
  try {
    const { toDataURL } = await import('qrcode')
    img.src = await toDataURL(`${location.origin}/kuitansi/${view.invoice}`, { margin: 1, width: 160 })
  } catch { img.alt = 'Kode QR tidak bisa dibuat' }
}

function render(view: InvoiceView) {
  current = view
  const root = document.getElementById('invoice-root')!
  const body = view.status === 'pending' ? waiting(view)
    : view.status === 'paid' ? paid(view)
    : view.status === 'expired' ? expired(view)
    : reversed(view)
  root.innerHTML = `<div class="invoice-view">${body}</div>`
  const qrImg = root.querySelector('[data-qr]')
  if (qrImg) void drawQr(view)
  // The page follows the settlement by itself while the donation is still waiting (the prototype's waiting note).
  window.clearTimeout(pollTimer)
  if (view.status === 'pending') pollTimer = window.setTimeout(() => void load(), 15_000)
}

const renderRefused = (message: string) => {
  window.clearTimeout(pollTimer)
  document.getElementById('invoice-root')!.innerHTML = `<div class="invoice-view">${refused(message)}</div>`
}

async function load() {
  const response = await fetch(`/api/donasi/invoice/${config.invoice}`, { headers: { Accept: 'application/json' } })
  if (!response.ok) {
    renderRefused(response.status === 429 ? 'Terlalu banyak percobaan. Coba lagi nanti.' : 'Tautannya salah, sudah kedaluwarsa, atau sudah dicabut.')
    return
  }
  render((await response.json<{ view: InvoiceView }>()).view)
}

/** Sends the donor's evidence: the chosen file as a proof upload, otherwise the note as a report. */
async function report() {
  const msg = document.querySelector<HTMLElement>('[data-msg]')!
  const button = document.querySelector<HTMLButtonElement>('[data-report]')!
  const file = (document.getElementById('invoice-file') as HTMLInputElement | null)?.files?.[0]
  const note = (document.getElementById('invoice-note') as HTMLTextAreaElement | null)?.value.trim() ?? ''
  msg.hidden = true
  if (!file && note.length < 3) { msg.textContent = 'Pilih berkas bukti atau tulis kapan Anda membayar.'; msg.hidden = false; return }
  button.disabled = true
  try {
    const response = file
      ? await fetch(`/api/donasi/invoice/${config.invoice}/bukti`, { method: 'POST', body: (() => { const form = new FormData(); form.append('file', file); form.append('note', note); return form })() })
      : await fetch(`/api/donasi/invoice/${config.invoice}/lapor`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) })
    const body = await response.json<{ ok?: boolean; error?: string }>()
    if (!response.ok || !body.ok) { msg.textContent = body.error ?? 'Gagal terkirim. Coba lagi.'; msg.hidden = false; button.disabled = false; return }
    await load()
  } catch {
    msg.textContent = 'Koneksi gagal. Periksa jaringan Anda dan kirim lagi.'
    msg.hidden = false
    button.disabled = false
  }
}

const copy = async (value: string) => {
  try { await navigator.clipboard.writeText(value) } catch { /* a refused clipboard is not worth a banner */ }
}

async function share(view: InvoiceView) {
  const link = `${location.origin}/invoice/${view.invoice}${token ? `#${token}` : ''}`
  if (navigator.share) { try { await navigator.share({ title: `Invoice ${view.invoice}`, url: link }) } catch { /* cancelled */ } return }
  await copy(link)
}

async function revoke() {
  if (!window.confirm('Cabut tautan invoice ini? Tautan lama tidak akan bisa membuka halaman ini lagi.')) return
  const response = await fetch(`/api/donasi/invoice/${config.invoice}/cabut`, { method: 'POST' })
  if (response.ok) await load()
}

const boot = async () => {
  const root = document.getElementById('invoice-root')
  const configTag = document.getElementById('invoice-config')
  if (!root || !configTag) return
  try { config = JSON.parse(configTag.textContent!) as Config } catch { return }

  // The exchange: the fragment carries the capability token; the cookie replaces it and the fragment is removed,
  // so the token cannot leak through a later share, referrer or history entry.
  const fragment = location.hash.slice(1)
  if (fragment) {
    const exchanged = await fetch('/api/donasi/invoice/tukar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: fragment }),
    }).then(response => response.json<{ ok?: boolean; invoice?: string; error?: string }>().catch(() => null))
      .catch(() => null)
    history.replaceState(null, '', location.pathname + location.search)
    if (exchanged?.invoice) {
      token = fragment
      sessionStorage.setItem(`invoice-token:${exchanged.invoice}`, fragment)
      await load()
      return
    }
    renderRefused(exchanged?.error ?? 'Tautannya salah, sudah kedaluwarsa, atau sudah dicabut.')
    return
  }
  token = sessionStorage.getItem(`invoice-token:${config.invoice}`)
  await load()
}

const delegate = (event: Event) => {
  const target = (event.target as HTMLElement).closest('[data-copy],[data-copy-link],[data-share],[data-revoke],[data-report],[data-print]') as HTMLElement | null
  if (!target) return
  if (target.dataset.copy) void copy(target.dataset.copy)
  else if (target.dataset.copyLink !== undefined) void copy(`${location.origin}/invoice/${config.invoice}${token ? `#${token}` : ''}`)
  else if (target.dataset.share !== undefined) void shareCurrent()
  else if (target.dataset.revoke !== undefined) void revoke()
  else if (target.dataset.report !== undefined) void report()
  else if (target.dataset.print !== undefined) window.print()
}

// The view the actions act on: kept from the last render for the delegated actions.
let current: InvoiceView | null = null
const shareCurrent = () => { if (current) void share(current) }

boot()
document.addEventListener('click', delegate)
