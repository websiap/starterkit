// The printed invoice (A4): business and logo, customer, lines, totals, notes, bank details, footer. Pure, so the
// print window of the app and the public page (S8) show the same document. Every value is escaped.
import type { BusinessProfile } from '@/features/ledger/profile'
import { escapeHtml as e } from '@/features/ledger/app/print'
import type { DiscountKind } from '@/features/ledger/documents'
import type { CreditNote, DocumentLine, DocumentTotalsBlock, Estimate, Invoice, Receipt } from './contract'
import { formatPercent, formatQuantity } from './format'

export type PrintCustomer = { address: string; npwp: string; phone: string }
export type PrintFormat = { money: (value: number) => string; date: (date: string) => string }

const STYLE = `
.inv{font:12px/1.5 system-ui,sans-serif;color:#111;max-width:190mm;margin:0 auto}
.inv .top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;margin-bottom:20px}
.inv .biz{display:flex;gap:12px;align-items:flex-start}.inv .biz img{max-height:64px;max-width:160px;object-fit:contain}
.inv .biz strong{font-size:15px}.inv .pre{white-space:pre-line}.inv .muted{color:#555}
.inv .title{text-align:right}.inv .title h1{font-size:22px;letter-spacing:.05em;margin:0}.inv .title .no{font-size:14px;font-weight:600}
.inv .stamp{display:inline-block;margin-top:6px;padding:1px 10px;border:1.5px solid #555;border-radius:4px;color:#555;font-weight:700;letter-spacing:.08em}
.inv .meta{display:flex;justify-content:space-between;gap:24px;margin-bottom:16px}
.inv .label{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#555}
.inv dl{margin:0;display:grid;grid-template-columns:auto auto;gap:2px 16px}.inv dt{color:#555}.inv dd{margin:0;text-align:right}
.inv table{width:100%;border-collapse:collapse}.inv th,.inv td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
.inv th{font-weight:600;border-bottom:1.5px solid #111;font-size:11px}.inv .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.inv .bottom{display:flex;justify-content:space-between;gap:32px;margin-top:14px;align-items:flex-start}
.inv .side{flex:1;min-width:0}.inv .side p{margin:0 0 10px}
.inv .totals{width:80mm;flex:none}.inv .totals div{display:flex;justify-content:space-between;gap:16px;padding:2px 0}
.inv .totals .grand{border-top:1.5px solid #111;margin-top:4px;padding-top:6px;font-size:14px;font-weight:700}
.inv .totals .due{font-weight:700}
.inv footer{margin-top:28px;padding-top:8px;border-top:1px solid #ddd;text-align:center;color:#555;font-size:11px}`

/** What the printed document shows: the same layout for an invoice, an estimate, and (S5) a receipt. */
export type PrintSpec = {
  title: string
  number: string
  /** A word stamped under the number: DRAF, LUNAS. */
  stamp: string
  customerName: string
  /** Label and date pairs under the customer: Tanggal, Jatuh tempo. */
  dates: [string, string][]
  reference: string
  currency: string
  lines: readonly DocumentLine[]
  totals: DocumentTotalsBlock
  discountKind: DiscountKind
  discountValue: number
  notes: string
  terms: string
  /** Rows after the total, as `[label, formatted value, class]` (what was paid, what is left). */
  after: [string, string, string][]
  /** Whether the bank details show (an unpaid invoice, an estimate). */
  showBank: boolean
}

/** The document as HTML for a print window or a page: a `<style>` and the document. */
export function documentPrintHtml(spec: PrintSpec, { profile, customer }: { profile: BusinessProfile; customer: PrintCustomer }, fmt: PrintFormat): string {
  const money = (value: number) => e(fmt.money(value))
  const contact = [profile.phone, profile.email].filter(Boolean).join(' · ')
  const rows = spec.lines.map((line, index) => `<tr><td>${index + 1}</td>
    <td>${e(line.item_name ?? line.description)}${line.item_name && line.description && line.description !== line.item_name ? `<div class="muted">${e(line.description)}</div>` : ''}</td>
    <td class="n">${e(formatQuantity(line.quantity))}</td><td class="n">${money(line.unit_price)}</td>
    <td class="n">${line.discount_rate > 0 ? e(formatPercent(line.discount_rate)) : ''}</td><td class="n">${line.tax_rate > 0 ? e(formatPercent(line.tax_rate)) : ''}</td>
    <td class="n">${money(line.amount)}</td></tr>`).join('')
  const totals = spec.totals
  const row = (label: string, value: string, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><span>${e(label)}</span><span class="n">${value}</span></div>`
  const totalRows = [
    row('Subtotal', money(totals.subtotal)),
    totals.discountTotal > 0 ? row(`Diskon${spec.discountKind === 'percent' ? ` (${formatPercent(spec.discountValue)})` : ''}`, `−${money(totals.discountTotal)}`) : '',
    totals.groups.length > 0 ? row('Dasar pengenaan pajak', money(totals.netTotal)) : '',
    ...totals.groups.map((group) => row(`Pajak ${formatPercent(group.rate)}`, money(group.tax))),
    totals.adjustment !== 0 ? row('Penyesuaian', money(totals.adjustment)) : '',
    row('Total', money(totals.total), 'grand'),
    ...spec.after.map(([label, value, cls]) => row(label, e(value), cls)),
  ].join('')
  const side = [
    spec.notes ? `<p><span class="label">Catatan</span><br><span class="pre">${e(spec.notes)}</span></p>` : '',
    spec.terms ? `<p><span class="label">Syarat dan ketentuan</span><br><span class="pre">${e(spec.terms)}</span></p>` : '',
    profile.bank && spec.showBank ? `<p><span class="label">Pembayaran ke</span><br><span class="pre">${e(profile.bank)}</span></p>` : '',
  ].join('')
  return `<style>${STYLE}</style><div class="inv">
    <div class="top">
      <div class="biz">${profile.logo ? `<img src="${e(profile.logo)}" alt="">` : ''}<div>
        <strong>${e(profile.name)}</strong>
        ${profile.address ? `<div class="pre muted">${e(profile.address)}</div>` : ''}
        ${contact ? `<div class="muted">${e(contact)}</div>` : ''}
        ${profile.npwp ? `<div class="muted">NPWP ${e(profile.npwp)}</div>` : ''}
      </div></div>
      <div class="title"><h1>${e(spec.title)}</h1><div class="no">${e(spec.number)}</div>${spec.stamp ? `<div class="stamp">${e(spec.stamp)}</div>` : ''}</div>
    </div>
    <div class="meta">
      <div><div class="label">${e(spec.title === 'KUITANSI' ? 'Diterima dari' : spec.title === 'PENAWARAN' || spec.title === 'NOTA KREDIT' ? 'Untuk' : 'Ditagihkan kepada')}</div><strong>${e(spec.customerName)}</strong>
        ${customer.address ? `<div class="pre muted">${e(customer.address)}</div>` : ''}
        ${customer.npwp ? `<div class="muted">NPWP ${e(customer.npwp)}</div>` : ''}
        ${customer.phone ? `<div class="muted">${e(customer.phone)}</div>` : ''}</div>
      <dl>${spec.dates.map(([label, value]) => `<dt>${e(label)}</dt><dd>${e(value)}</dd>`).join('')}
        ${spec.reference ? `<dt>Referensi</dt><dd>${e(spec.reference)}</dd>` : ''}<dt>Mata uang</dt><dd>${e(spec.currency)}</dd></dl>
    </div>
    <table><thead><tr><th style="width:2rem">#</th><th>Uraian</th><th class="n">Jml</th><th class="n">Harga</th><th class="n">Diskon</th><th class="n">Pajak</th><th class="n">Jumlah</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="bottom"><div class="side">${side}</div><div class="totals">${totalRows}</div></div>
    ${profile.footer ? `<footer>${e(profile.footer)}</footer>` : ''}
  </div>`
}

/** The invoice as HTML for a print window or a page. */
export function invoicePrintHtml({ invoice, profile, customer }: { invoice: Invoice; profile: BusinessProfile; customer: PrintCustomer }, fmt: PrintFormat): string {
  const settled = invoice.paid_total + invoice.credited_total + invoice.written_off_total
  const money = (value: number) => fmt.money(value)
  const after: PrintSpec['after'] = invoice.status !== 'draft' && settled > 0 ? [
    ...(invoice.paid_total > 0 ? [['Dibayar', `−${money(invoice.paid_total)}`, ''] as [string, string, string]] : []),
    ...(invoice.credited_total > 0 ? [['Dikreditkan', `−${money(invoice.credited_total)}`, ''] as [string, string, string]] : []),
    ...(invoice.written_off_total > 0 ? [['Dihapus', `−${money(invoice.written_off_total)}`, ''] as [string, string, string]] : []),
    ['Sisa tagihan', money(invoice.balance), 'due'],
  ] : []
  return documentPrintHtml({
    title: 'FAKTUR', number: invoice.number, stamp: invoice.status === 'draft' ? 'DRAF' : invoice.status === 'paid' ? 'LUNAS' : '', customerName: invoice.contact_name,
    dates: [['Tanggal', fmt.date(invoice.date)], ['Jatuh tempo', fmt.date(invoice.due_date)]], reference: invoice.reference, currency: invoice.currency_code,
    lines: invoice.lines, totals: invoice.totals, discountKind: invoice.discount_kind, discountValue: invoice.discount_value, notes: invoice.notes, terms: invoice.terms,
    after, showBank: invoice.status !== 'paid',
  }, { profile, customer }, fmt)
}

/** The estimate as HTML for a print window or a page. */
export function estimatePrintHtml({ estimate, profile, customer }: { estimate: Estimate; profile: BusinessProfile; customer: PrintCustomer }, fmt: PrintFormat): string {
  return documentPrintHtml({
    title: 'PENAWARAN', number: estimate.number, stamp: estimate.status === 'draft' ? 'DRAF' : '', customerName: estimate.contact_name,
    dates: [['Tanggal', fmt.date(estimate.date)], ['Berlaku sampai', fmt.date(estimate.expiry_date)]], reference: estimate.reference, currency: estimate.currency_code,
    lines: estimate.lines, totals: estimate.totals, discountKind: estimate.discount_kind, discountValue: estimate.discount_value, notes: estimate.notes, terms: estimate.terms,
    after: [], showBank: false,
  }, { profile, customer }, fmt)
}

/** The receipt as HTML for a print window or a page. A receipt without a customer says "Pelanggan umum". */
export function receiptPrintHtml({ receipt, profile, customer }: { receipt: Receipt; profile: BusinessProfile; customer: PrintCustomer }, fmt: PrintFormat): string {
  return documentPrintHtml({
    title: 'KUITANSI', number: receipt.number, stamp: 'LUNAS', customerName: receipt.contact_name ?? 'Pelanggan umum',
    dates: [['Tanggal', fmt.date(receipt.date)], ['Diterima di', receipt.deposit_account_name]], reference: receipt.reference, currency: receipt.currency_code,
    lines: receipt.lines, totals: receipt.totals, discountKind: receipt.discount_kind, discountValue: receipt.discount_value, notes: receipt.notes, terms: receipt.terms,
    after: [], showBank: false,
  }, { profile, customer }, fmt)
}

/** The credit note as HTML for a print window or a page, with what was applied and refunded and what is left. */
export function creditNotePrintHtml({ creditNote, profile, customer }: { creditNote: CreditNote; profile: BusinessProfile; customer: PrintCustomer }, fmt: PrintFormat): string {
  const money = (value: number) => fmt.money(value)
  const after: PrintSpec['after'] = creditNote.applied_total > 0 || creditNote.refunded_total > 0 ? [
    ...(creditNote.applied_total > 0 ? [['Diterapkan ke faktur', `−${money(creditNote.applied_total)}`, ''] as [string, string, string]] : []),
    ...(creditNote.refunded_total > 0 ? [['Dikembalikan', `−${money(creditNote.refunded_total)}`, ''] as [string, string, string]] : []),
    ['Sisa kredit', money(creditNote.balance), 'due'],
  ] : []
  return documentPrintHtml({
    title: 'NOTA KREDIT', number: creditNote.number, stamp: '', customerName: creditNote.contact_name,
    dates: [['Tanggal', fmt.date(creditNote.date)]], reference: creditNote.reference, currency: creditNote.currency_code,
    lines: creditNote.lines, totals: creditNote.totals, discountKind: creditNote.discount_kind, discountValue: creditNote.discount_value, notes: creditNote.notes, terms: creditNote.terms,
    after, showBank: false,
  }, { profile, customer }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const invoicePrintTitle = (document: { number: string; contact_name: string | null }, business: string) => [document.number, document.contact_name, business].filter(Boolean).join(' ')
