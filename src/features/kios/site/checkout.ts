// The storefront's only script beyond product search: the checkout's live summary and order request (SPEC 8), the
// order page's copy buttons, "Sudah Transfer", and "Bayar Sekarang" (SPEC 9), and Area Pembeli's sign-in (SPEC 11) and reviews (SPEC 19). Totals shown here come from the same rules the server
// applies (order.ts); the server computes them again and decides.
import { checkCheckout, methodsFor, quote, readCheckout, type CheckoutProduct, type ShopState } from '../order'
import { rp } from '../product'
import { CHOICE_KEY, COUNTED_KEY, mayTrack, PURCHASE_KEY, readChoice, type TrackedPurchase, type TrackingMode } from '../tracking'
import { countdown } from './flash'
import { normalizeCode, VOUCHER_MESSAGES, type VoucherTerms } from '../voucher'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null

async function post(url: string, body: unknown, method = 'POST'): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; error: string; value?: Record<string, unknown> }> {
  try {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const value = await r.json().catch(() => ({})) as Record<string, unknown>
    return r.ok ? { ok: true, value } : { ok: false, error: typeof value.error === 'string' ? value.error : 'Terjadi kesalahan. Coba lagi.', value }
  } catch {
    return { ok: false, error: 'Koneksi terputus. Periksa internet, lalu coba lagi.' }
  }
}

function showError(message: string) {
  const box = $('k-error')
  if (!box) return
  box.textContent = message
  box.hidden = !message
  if (message) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

function checkout(form: HTMLFormElement) {
  const data = JSON.parse($('k-data')!.textContent!) as { product: CheckoutProduct; shop: ShopState }
  const { shop } = data
  let { product } = data
  const button = $<HTMLButtonElement>('k-buy')
  const voucherInput = $<HTMLInputElement>('voucher'), voucherNote = $('k-voucher-note')
  /** The voucher the server accepted for this product; the order write checks it again. */
  let applied: VoucherTerms | null = null
  const value = (id: string) => $<HTMLInputElement>(id)?.value ?? ''
  const input = () => readCheckout({
    quantity: value('quantity') || '1', amount: product.priceType === 'pwyw' ? value('amount').replace(/\D/g, '') : null,
    addons: [...form.querySelectorAll<HTMLInputElement>('input[name="addon"]:checked')].map((box) => Number(box.value)),
    email: value('email'), name: value('name'), phone: value('phone'), answers: product.questions.map((_, i) => value(`q${i}`)),
    method: form.querySelector<HTMLInputElement>('input[name="method"]:checked')?.value ?? '', consent: $<HTMLInputElement>('consent')?.checked === true,
    voucher: applied?.code ?? '',
  })
  let stopCountdown = () => {}
  const set = (key: string, text: string) => { const el = form.querySelector(`[data-sum="${key}"]`); if (el) el.textContent = text }

  function note(text: string, error = false) {
    if (!voucherNote) return
    voucherNote.textContent = text
    voucherNote.hidden = !text
    voucherNote.classList.toggle('k-voucher-error', error)
  }

  function summary() {
    const q = quote(product, input(), applied)
    if (!q.ok) { if (button) button.textContent = button.dataset.label!; return }
    const { subtotal, discount, total } = q.value
    set('subtotal', rp(subtotal)); set('discount', `-${rp(discount)}`); set('total', total ? rp(total) : 'Gratis')
    set('discount-label', applied ? `Diskon (${applied.code})` : 'Diskon')
    if (applied) {
      if (subtotal < applied.minTotal) note(`${VOUCHER_MESSAGES.minimum(applied.minTotal)} Voucher ${applied.code} belum dipakai.`, true)
      else note(`Voucher ${applied.code} dipakai: hemat ${rp(discount)}.`)
    }
    const methods = methodsFor(shop, total)
    for (const radio of form.querySelectorAll<HTMLInputElement>('input[name="method"]')) {
      radio.disabled = !methods.includes(radio.value as 'online' | 'transfer')
      if (radio.disabled) radio.checked = false
    }
    if (methods.length && !form.querySelector('input[name="method"]:checked')) form.querySelector<HTMLInputElement>(`input[value="${methods[0]}"]`)!.checked = true
    $('k-methods')!.hidden = total === 0
    $('k-free')!.hidden = total > 0
    const unique = form.querySelector<HTMLElement>('[data-sum="unique"]')
    if (unique) unique.hidden = !(total > 0 && shop.uniqueCode && form.querySelector<HTMLInputElement>('input[name="method"]:checked')?.value === 'transfer')
    if (button) button.textContent = `${button.dataset.label} - ${total ? rp(total) : 'Gratis'}`
  }

  /** Shows a product whose price changed (SPEC 17) without losing what the buyer typed. Vouchers do not go with a flash sale. */
  function sell(next: CheckoutProduct) {
    product = next
    stopCountdown()
    const { sale } = product
    const unit = $('k-unit')
    if (unit && product.priceType === 'fixed') {
      unit.textContent = product.price ? rp(product.price) : 'Gratis'
      if (sale) unit.insertAdjacentElement('beforeend', Object.assign(document.createElement('s'), { textContent: rp(sale.normalPrice) }))
    }
    // Add-ons may have changed with the price: their prices follow, and one no longer sold goes.
    for (const row of form.querySelectorAll<HTMLElement>('[data-addon]')) {
      const addon = product.addons.find((a) => a.id === Number(row.dataset.addon))
      if (!addon) row.remove()
      else row.querySelector('.k-addon-price')!.textContent = addon.price ? `+${rp(addon.price)}` : 'Gratis'
    }
    $('k-flash')?.remove()
    if (sale) {
      const flash = $<HTMLTemplateElement>('k-flash-new')!.content.firstElementChild!.cloneNode(true) as HTMLElement
      flash.dataset.ends = String(sale.endsAt)
      const left = flash.querySelector('[data-quota]')!
      if (sale.left === null) left.remove()
      else left.textContent = `Sisa ${sale.left} dengan harga flash sale`
      $('k-line')!.insertAdjacentElement('afterend', flash)
    }
    const box = $('k-voucher-box')
    if (box) box.hidden = !!sale
    if (sale) { applied = null; note(''); if (voucherInput) voucherInput.value = '' }
    summary()
    watchSale()
  }

  /** At the countdown's end the selling price is back; the server still decides the price of the order. */
  function watchSale() {
    const { sale } = product, flash = $('k-flash')
    if (sale && flash) stopCountdown = countdown(flash, () => { sell({ ...product, price: sale.normalPrice, sale: null }); showError('Flash sale sudah berakhir. Harga kembali normal.') })
  }

  /** "Pakai": asks the server whether the code fits this product; an empty code removes the voucher. True when applied. */
  async function applyVoucher(code: string): Promise<boolean> {
    code = normalizeCode(code)
    if (voucherInput) voucherInput.value = code
    if (!code) { applied = null; note(''); summary(); return true }
    const apply = $<HTMLButtonElement>('k-voucher-apply')
    if (apply) apply.disabled = true
    const result = await post('/api/kios/voucher', { product: product.code, code })
    if (apply) apply.disabled = false
    applied = result.ok ? result.value as VoucherTerms : null
    if (!result.ok) note(result.error, true)
    summary()
    return result.ok
  }

  $('k-voucher-apply')?.addEventListener('click', () => void applyVoucher(voucherInput?.value ?? ''))
  voucherInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void applyVoucher(voucherInput.value) } })
  form.querySelectorAll<HTMLButtonElement>('[data-voucher]').forEach((chip) => chip.addEventListener('click', () => void applyVoucher(chip.dataset.voucher!)))

  form.addEventListener('input', (e) => {
    // A changed code is not applied until "Pakai".
    if (e.target === voucherInput) { if (applied && normalizeCode(voucherInput!.value) !== applied.code) { applied = null; note('') } }
    summary(); showError('')
  })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!button || button.disabled) return
    // A code typed but not applied yet is applied first, so the buyer never pays without the discount they typed.
    const typed = normalizeCode(voucherInput?.value ?? '')
    if (typed !== (applied?.code ?? '') && !(await applyVoucher(typed))) return showError(voucherNote?.textContent || VOUCHER_MESSAGES.missing)
    const data = input()
    const checked = checkCheckout(product, shop, data, applied)
    if (!checked.ok) return showError(checked.error)
    button.disabled = true
    const label = button.textContent
    button.textContent = 'Memproses...'
    const result = await post('/api/kios/pesanan', { code: product.code, ...data, expectedTotal: checked.value.total })
    if (result.ok) {
      const { number, secret } = result.value as { number: string; secret: string }
      const page = `/pesanan/${number}?s=${secret}`
      // An online order goes straight to Duitku; if its page cannot open now, the order page offers it again.
      const online = checked.value.method === 'online' ? await post(`/api/kios/pesanan/${number}/online`, { secret }) : null
      location.href = online?.ok ? String(online.value.url) : page
      return
    }
    button.disabled = false
    button.textContent = label
    if (result.value?.product) sell(result.value.product as CheckoutProduct)
    showError(result.error)
  })
  summary()
  watchSale()
}

function report(form: HTMLFormElement) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const sender = $<HTMLInputElement>('sender')!.value.trim(), bank = $<HTMLInputElement>('bank')!.value.trim()
    if (!sender || !bank) return showError('Nama pengirim dan bank wajib diisi.')
    button.disabled = true
    const result = await post(`/api/kios/pesanan/${form.dataset.number}/transfer`, { secret: form.dataset.secret, sender, bank })
    if (result.ok) { location.reload(); return }
    button.disabled = false
    showError(result.error)
  })
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.dataset.copy!).catch(() => undefined)
    button.textContent = 'Tersalin'
    setTimeout(() => { button.textContent = 'Salin' }, 1500)
  })
}

/** The order page of an online order: "Bayar Sekarang", and a status check (also on the buyer's return from Duitku). */
function online(box: HTMLElement) {
  const body = { secret: box.dataset.secret }
  const url = `/api/kios/pesanan/${box.dataset.number}/online`
  const check = async (quiet: boolean) => {
    const result = await post(url, { ...body, check: true })
    if (result.ok && result.value.settled) return location.replace(location.pathname + `?s=${box.dataset.secret}`)
    if (!quiet) showError(result.ok ? 'Pembayaran belum diterima. Jika baru saja membayar, tunggu sebentar lalu cek lagi.' : result.error)
  }
  box.addEventListener('click', async (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-online]')
    if (!button || button.disabled) return
    button.disabled = true
    if (button.dataset.online === 'pay') {
      const result = await post(url, body)
      if (result.ok) { location.href = String(result.value.url); return }
      showError(result.error)
    } else await check(false)
    button.disabled = false
  })
  if (new URLSearchParams(location.search).get('bayar') === '1') void check(true)
}

const onlineBox = $('k-online')
if (onlineBox) online(onlineBox)
const checkoutForm = $<HTMLFormElement>('k-checkout')
if (checkoutForm) checkout(checkoutForm)
const reportForm = $<HTMLFormElement>('k-report')
if (reportForm) report(reportForm)

/** Area Pembeli: the email form asks for a code, the code form signs in; "Keluar" ends the session (SPEC 11). */
function member(emailForm: HTMLFormElement) {
  const codeForm = $<HTMLFormElement>('k-member-code')!
  const email = $<HTMLInputElement>('email')!, code = $<HTMLInputElement>('code')!
  const busy = (form: HTMLFormElement, on: boolean) => form.querySelectorAll('button').forEach((b) => { b.disabled = on })
  emailForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    if (!email.checkValidity() || !email.value.trim()) return showError('Email tidak valid.')
    busy(emailForm, true)
    const result = await post('/api/kios/member/kode', { email: email.value })
    busy(emailForm, false)
    if (!result.ok) return showError(result.error)
    $('k-member-sent')!.textContent = `${String(result.value.message)} Periksa juga folder spam.`
    emailForm.hidden = true
    codeForm.hidden = false
    code.value = ''
    code.focus()
  })
  codeForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    busy(codeForm, true)
    const result = await post('/api/kios/member/masuk', { email: email.value, code: code.value })
    if (result.ok) return location.reload()
    busy(codeForm, false)
    showError(result.error)
  })
  $('k-member-again')!.addEventListener('click', () => {
    showError('')
    codeForm.hidden = true
    emailForm.hidden = false
    email.focus()
  })
}

/**
 * A paid order is counted on `/terima-kasih`, never here: this page's address holds the order's secret, and it runs no
 * tag (SPEC 20). Opened once per order and browser, and only when the visitor's choice allows tracking.
 */
function countPurchase(box: HTMLElement) {
  try {
    const { mode, ...purchase } = JSON.parse(box.textContent!) as TrackedPurchase & { mode: TrackingMode }
    const counted = JSON.parse(localStorage.getItem(COUNTED_KEY) ?? '[]') as string[]
    if (self !== top || counted.includes(purchase.id) || !mayTrack(readChoice(localStorage.getItem(CHOICE_KEY), Date.now()), mode)) return
    localStorage.setItem(COUNTED_KEY, JSON.stringify([...counted, purchase.id].slice(-50)))
    sessionStorage.setItem(PURCHASE_KEY, JSON.stringify(purchase))
    // After `load`: a navigation before it replaces this page in the history, and "Kembali ke pesanan" goes back to it.
    const go = () => setTimeout(() => location.assign('/terima-kasih'), 0)
    if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true })
  } catch { /* no storage: nothing is counted */ }
}
const paidBox = $('k-paid')
if (paidBox) countPurchase(paidBox)

/** Area Pembeli's review forms (SPEC 19). The page is read again after each change. */
function review(form: HTMLFormElement) {
  const box = form.querySelector<HTMLElement>('.k-error')!, url = `/api/kios/member/ulasan/${form.dataset.review}`
  const send = async (method: 'PUT' | 'DELETE', body: unknown) => {
    const buttons = form.querySelectorAll('button')
    buttons.forEach((b) => { b.disabled = true })
    const result = await post(url, body, method)
    if (result.ok) return location.reload()
    buttons.forEach((b) => { b.disabled = false })
    box.textContent = result.error
    box.hidden = false
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const data = new FormData(form)
    void send('PUT', { rating: Number(data.get('rating')), body: data.get('body'), name: data.get('name'), hideName: data.has('hideName') })
  })
  form.addEventListener('input', () => { box.hidden = true })
  // The second press deletes: the first one asks.
  const remove = form.querySelector<HTMLButtonElement>('[data-delete]')
  remove?.addEventListener('click', () => {
    if (remove.dataset.sure) return void send('DELETE', {})
    remove.dataset.sure = '1'
    remove.textContent = 'Ketuk lagi untuk menghapus ulasan'
  })
}
document.querySelectorAll<HTMLFormElement>('form[data-review]').forEach(review)

const memberForm = $<HTMLFormElement>('k-member-email')
if (memberForm) member(memberForm)
$('k-member-logout')?.addEventListener('click', async () => {
  await post('/api/kios/member/keluar', {})
  location.reload()
})
