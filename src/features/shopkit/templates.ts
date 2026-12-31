// Email and WhatsApp templates (pure): `{{ variable }}` filling, and the order variables under Berdu's names so a
// template written for Berdu can be pasted in. Unknown names stay as typed, so a typo shows in the message.
import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isBalanceClosed } from './payment'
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
    amount_due: order.total === null ? waiting : rupiah(dueOf(order.total, order.balanceUsed ?? 0)!),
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

const ORDER_PRICE_VAR = /\{\{\s*order_price\s*\}\}/i
const AMOUNT_DUE_VAR = /\{\{\s*amount_due\s*\}\}/i
const BALANCE_PROMPT_KEYS = new Set(['order_expiring', 'order_unpaid', 'staff_payment_report'])
const BALANCE_SUMMARY_KEYS = new Set(['order_invoice', 'order_paid', 'order_expiring', 'order_unpaid', 'staff_new_order', 'staff_payment_report', 'staff_online_paid'])

/**
 * Renders an order email or WhatsApp body while keeping `{{ order_price }}` as the full order total.
 * - When no balance was used: identical to `renderTemplate`.
 * - When the template already places `{{ amount_due }}`: untouched (the shop controls the layout).
 * - When balance was used and the template only mentions `{{ order_price }}` (or is a payment-summary email):
 *   adds `Saldo dipakai` and `Sisa bayar` (or `Saldo dikembalikan` / full-balance wording) so buyers, couriers,
 *   and staff are never asked to pay the full total.
 */
export function renderOrderTemplate(
  template: string,
  vars: TemplateVariables,
  order: Pick<AdminOrder, 'paymentStatus' | 'balanceUsed' | 'balanceState' | 'balanceFull' | 'total'>,
  key?: string,
): string {
  const used = order.balanceUsed ?? 0
  if (used <= 0 || AMOUNT_DUE_VAR.test(template)) return renderTemplate(template, vars)
  const closed = isBalanceClosed(order.paymentStatus, order.balanceState)
  const wantsNote = ORDER_PRICE_VAR.test(template) || (key !== undefined && BALANCE_SUMMARY_KEYS.has(key))
  if (!wantsNote) return renderTemplate(template, vars)

  let body = template
  let replacedInline = false
  if (!closed && !order.balanceFull && (key === undefined || BALANCE_PROMPT_KEYS.has(key))) {
    const before = body
    body = body.replace(
      /sebesar\s+\{\{\s*order_price\s*\}\}/gi,
      'sebesar {{ amount_due }} (total {{ order_price }}, saldo dipakai {{ balance_used }})',
    )
    if (key === 'staff_payment_report') {
      body = body.replace(
        /\(\{\{\s*order_price\s*\}\}\)/gi,
        '({{ amount_due }}, total {{ order_price }}, saldo dipakai {{ balance_used }})',
      )
    }
    replacedInline = body !== before
  }

  const lines = closed
    ? [`Saldo dikembalikan: ${vars.balance_used}`]
    : order.balanceFull
      ? [`Saldo dipakai: ${vars.balance_used} (dibayar penuh dengan saldo)`, `Sisa bayar: ${vars.amount_due}`]
      : [`Saldo dipakai${order.balanceState === 'returned' ? ' (dikembalikan)' : ''}: ${vars.balance_used}`, `Sisa bayar: ${vars.amount_due}`]
  const note = lines.join('\n')

  if (!replacedInline) {
    const totalLine = /^([ \t]*Total:[ \t]*\{\{\s*order_price\s*\}\}[ \t]*)$/mi
    if (totalLine.test(body)) {
      body = body.replace(totalLine, `$1\n${note}`)
    } else if (/\{\{\s*order_price\s*\}\}/i.test(body) || (key !== undefined && BALANCE_SUMMARY_KEYS.has(key))) {
      const signOff = /\n\nSalam,\n\{\{\s*store_name\s*\}\}\s*$/i
      if (signOff.test(body)) body = body.replace(signOff, (m) => `\n\n${note}${m}`)
      else body = `${body}\n\n${note}`
    }
  }
  return renderTemplate(body, vars)
}
