// Email and WhatsApp templates (pure): `{{ variable }}` filling, and the order variables under Berdu's names so a
// template written for Berdu can be pasted in. Unknown names stay as typed, so a typo shows in the message.
import { amountToPayOf, DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isAwaitingPayment, isBalanceClosed, isMoneyReceived } from './payment'
import { formatNumber, preorderLabel, rupiah } from './format'
import type { PreOrder } from './contract'
import { PAYMENT_STATUS_LABELS, SHIPPING_STATUS_LABELS, type AdminOrder } from './order'

export type TemplateVariables = Record<string, string>
const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Fills `{{ name }}` (spaces optional, case ignored) from `vars`. With `html`, values are escaped and their line
 * breaks become `<br>`; the template's own markup is kept.
 */
export function renderTemplate(template: string, vars: TemplateVariables, { html = false } = {}): string {
  return template.replace(VARIABLE, (whole, name: string) => {
    const value = vars[name.toLowerCase()]
    if (value === undefined) return whole
    return html ? escapeHtml(value).replace(/\r?\n/g, '<br>') : value
  })
}


/** `origin` makes links absolute; `staffName` is the staff member acting, or '' for a message the shop sends itself. */
export type TemplateContext = { origin: string; timeZone: string; staffName: string
  /** The store takes reviews: `review_link` is filled. */
  reviews?: boolean }

const line = (item: { qty: number; name: string; variant: string; preorder: PreOrder | null; refund?: unknown }) =>
  `${item.qty} x ${item.name}${item.variant ? ` (${item.variant})` : ''}${item.preorder ? ` [Pre Order: ${preorderLabel(item.preorder)}]` : ''}${item.refund ? ' [dibatalkan toko]' : ''}`

/** Every order variable, as text. */
export function orderVariables(order: AdminOrder, ctx: TemplateContext): TemplateVariables {
  const created = new Date(order.createdAt)
  const date = new Intl.DateTimeFormat('id-ID', { timeZone: ctx.timeZone, day: 'numeric', month: 'long', year: 'numeric' }).format(created)
  const time = new Intl.DateTimeFormat('id-ID', { timeZone: ctx.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(created)
  const link = `${ctx.origin}${order.invoiceUrl}`
  const waiting = 'Menunggu ongkir'
  const productDiscount = order.discounts.filter((d) => !d.shipping).reduce((sum, d) => sum + d.amount, 0)
  const shippingDiscount = order.discounts.filter((d) => d.shipping).reduce((sum, d) => sum + d.amount, 0)
  // Region labels read "Kecamatan, Kota, Provinsi".
  const [district = '', city = '', province = ''] = order.address ? order.address.region.split(', ') : []
  const [first = '', ...rest] = order.buyer.name.trim().split(/\s+/)
  const latest = order.shipments.at(-1)
  const vars: TemplateVariables = {
    customer_name: order.buyer.name, customer_email: order.buyer.email, phone: order.buyer.phone,
    order_id: order.number, order_date: date, order_time: time, order_link: link,
    // The payment confirmation form is on the invoice page.
    confirm_payment_link: link,
    review_link: ctx.reviews ? `${link}#ulasan` : '',
    order_price: order.total === null ? waiting : rupiah(order.total),
    balance_used: rupiah(order.balanceUsed ?? 0),
    amount_due: (() => {
      const toPay = amountToPayOf(order.paymentStatus, order.total, order.balanceUsed ?? 0, order.balanceState ?? 'none', order.shippingStatus)
      if (toPay !== null) return rupiah(toPay)
      return order.total === null ? waiting : 'Rp0'
    })(),
    payment_method: DISPLAY_PAYMENT_METHOD_LABELS[order.paymentMethod], payment_status: PAYMENT_STATUS_LABELS[order.paymentStatus],
    processing_fee: rupiah(order.uniqueCode),
    products: order.items.map(line).join('\n'),
    products_with_total: order.items.map((i) => `${line(i)} = ${rupiah(i.price * i.qty)}`).join('\n'),
    products_total: rupiah(order.subtotal), products_minus_discounts: rupiah(order.subtotal - productDiscount),
    discounts: order.discounts.map((d) => `${d.name}${d.code ? ` (${d.code})` : ''}: −${rupiah(d.amount)}`).join('\n'),
    discounts_total: rupiah(order.discounts.length ? productDiscount + shippingDiscount : order.discount),
    discount_shipping_total: rupiah(shippingDiscount),
    shipping_cost: order.shipping.cost === null ? waiting : rupiah(order.shipping.cost),
    shipping_method: order.shipping.name, shipping_status: SHIPPING_STATUS_LABELS[order.shippingStatus],
    shipping_firstname: first, shipping_lastname: rest.join(' '), shipping_phone: order.buyer.phone,
    shipping_province: province, shipping_city: city, shipping_district: district,
    shipping_address: order.address?.line ?? '', shipping_zipcode: order.address?.postalCode ?? '',
    tracking_code: latest?.resi ?? '', tracking_code_courier: latest?.courier ?? '', tracking_link: latest?.track?.url ?? '',
    customer_notes: order.note, staff_name: ctx.staffName,
    refund_total: order.refund?.amount != null ? rupiah(order.refund.amount) : '', refund_reason: order.refund?.note ?? '',
    // Filled by the Produk Digital email (see digital.ts), which knows the download links.
    digital_products: '',
    weight: `${formatNumber(Math.round(order.shipping.grams / 10) / 100)} kg`,
  }
  order.items.forEach((item, i) => {
    const n = i + 1
    vars[`product_${n}`] = line(item)
    vars[`product_${n}_name`] = item.name
    vars[`product_${n}_variation`] = item.variant
    vars[`product_${n}_count`] = String(item.qty)
    vars[`product_${n}_price`] = rupiah(item.price)
    vars[`product_${n}_total`] = rupiah(item.price * item.qty)
  })
  order.discounts.forEach((d, i) => {
    vars[`discount_${i + 1}_name`] = d.name
    vars[`discount_${i + 1}_total`] = rupiah(d.amount)
  })
  return vars
}

const ORDER_PRICE_VAR = /\{\{\s*order_price\s*\}\}/gi
const TOTAL_LINE_RE = /^([ \t]*Total:[ \t]*\{\{\s*order_price\s*\}\}[ \t]*)$/i
const AMOUNT_DUE_VAR = /\{\{\s*amount_due\s*\}\}/i
const BALANCE_SUMMARY_KEYS = new Set(['order_invoice', 'order_paid', 'order_expiring', 'order_unpaid', 'staff_new_order', 'staff_payment_report', 'staff_online_paid'])

/**
 * Renders an order email or WhatsApp text while keeping `{{ order_price }}` as the full order total in `Total:` lines
 * and in `orderVariables`.
 * - When no balance was used: identical to `renderTemplate`.
 * - When the template already places `{{ amount_due }}`: untouched (the shop controls the layout).
 * - While waiting for money (part-balance, known total): every `{{ order_price }}` outside a `Total:` line becomes
 *   `Sisa bayar (total ..., saldo dipakai ...)` for the first occurrence and `Sisa bayar` for later ones (in bodies
 *   and subjects alike, for both buyers and staff). A `Total:` line stays and gets the two split lines below it.
 * - Once money arrived (`paid`, `refund_requested`, `refund_rejected`): never prints `Sisa bayar`; appends the payment
 *   split (`Saldo dipakai` and `Dibayar lewat <method>` or `dibayar penuh dengan saldo`).
 * - Once closed with balance returned: prints `Saldo dikembalikan` and no `Sisa bayar`.
 */
export function renderOrderTemplate(
  template: string,
  vars: TemplateVariables,
  order: Pick<AdminOrder, 'paymentStatus' | 'shippingStatus' | 'balanceUsed' | 'balanceState' | 'balanceFull' | 'total' | 'refund'>,
  key?: string,
  opts: { isSubject?: boolean } = {},
): string {
  const used = order.balanceUsed ?? 0
  const refundBal = order.refund?.balance ?? 0
  const refundMoney = order.refund?.money ?? 0
  if (key === 'order_refunded' && refundBal > 0 && !opts.isSubject) {
    const base = renderTemplate(template, vars)
    const splitNote = `Kembali ke saldo: ${rupiah(refundBal)}\nDitransfer/uang: ${rupiah(refundMoney)}`
    const signOff = /\n\nSalam,\n[^\n]+\s*$/i
    return signOff.test(base) ? base.replace(signOff, (m) => `\n\n${splitNote}${m}`) : `${base}\n\n${splitNote}`
  }
  if (used <= 0 || AMOUNT_DUE_VAR.test(template)) return renderTemplate(template, vars)
  const awaiting = isAwaitingPayment(order.paymentStatus, order.shippingStatus)
  const moneyIn = isMoneyReceived(order.paymentStatus)
  const closed = isBalanceClosed(order.paymentStatus, order.balanceState, order.shippingStatus)
  const wantsNote = /\{\{\s*order_price\s*\}\}/i.test(template) || (!opts.isSubject && key !== undefined && BALANCE_SUMMARY_KEYS.has(key))
  if (!wantsNote) return renderTemplate(template, vars)

  // Waiting for money (non-full balance with known total): rewrite every {{ order_price }} outside a Total: line.
  if (awaiting && !order.balanceFull && order.total !== null) {
    let replacedFirst = false
    const lines = template.split('\n')
    const out: string[] = []
    for (const line of lines) {
      if (!opts.isSubject && TOTAL_LINE_RE.test(line)) {
        out.push(line)
        out.push(`Saldo dipakai${order.balanceState === 'returned' ? ' (dikembalikan)' : ''}: ${vars.balance_used}`)
        out.push(`Sisa bayar: ${vars.amount_due}`)
      } else {
        out.push(line.replace(ORDER_PRICE_VAR, () => {
          if (!replacedFirst) {
            replacedFirst = true
            return `${vars.amount_due} (total ${vars.order_price}, saldo dipakai ${vars.balance_used})`
          }
          return vars.amount_due ?? ''
        }))
      }
    }
    return renderTemplate(out.join('\n'), vars)
  }

  if (opts.isSubject) return renderTemplate(template, vars)

  // Paid / refund_requested / refund_rejected: show how it was paid, never "Sisa bayar".
  let note: string
  if (closed) {
    note = `Saldo dikembalikan: ${vars.balance_used}`
  } else if (moneyIn) {
    const cash = order.total === null ? null : dueOf(order.total, used)
    note = order.balanceFull
      ? `Saldo dipakai: ${vars.balance_used} (dibayar penuh dengan saldo)`
      : `Saldo dipakai${order.balanceState === 'returned' ? ' (dikembalikan)' : ''}: ${vars.balance_used}\nDibayar lewat ${vars.payment_method}: ${cash === null ? '' : rupiah(cash)}`
  } else if (order.balanceFull) {
    note = `Saldo dipakai: ${vars.balance_used} (dibayar penuh dengan saldo)`
  } else {
    note = `Saldo dipakai${order.balanceState === 'returned' ? ' (dikembalikan)' : ''}: ${vars.balance_used}`
  }

  let body = template
  const totalLine = /^([ \t]*Total:[ \t]*\{\{\s*order_price\s*\}\}[ \t]*)$/mi
  if (totalLine.test(body)) {
    body = body.replace(totalLine, `$1\n${note}`)
  } else if (/\{\{\s*order_price\s*\}\}/i.test(body) || (key !== undefined && BALANCE_SUMMARY_KEYS.has(key))) {
    const signOff = /\n\nSalam,\n\{\{\s*store_name\s*\}\}\s*$/i
    if (signOff.test(body)) body = body.replace(signOff, (m) => `\n\n${note}${m}`)
    else body = `${body}\n\n${note}`
  }
  return renderTemplate(body, vars)
}
