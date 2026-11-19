// The printed document (A4) with lines: business and logo, the other party, lines, totals, notes, bank details, footer.
// Pure, so the print window of the app and the public page show the same document, for the selling and the buying
// side. Every value is escaped.
import type { BusinessProfile } from './profile'
import { escapeHtml as e } from './app/print'
import { formatPercent, formatQuantity } from './document-format'
import type { DiscountKind, DocumentLine, DocumentTotalsBlock } from './documents'

/** The other party of a document: the customer or the vendor. */
export type PrintParty = { address: string; npwp: string; phone: string }
export type PrintFormat = { money: (value: number) => string; date: (date: string) => string }

export const PRINT_STYLE = `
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

/** What the printed document shows: the same layout for an invoice, an estimate, a receipt, a credit note, and a bill. */
export type PrintSpec = {
  title: string
  number: string
  /** A word stamped under the number: DRAF, LUNAS. */
  stamp: string
  /** The small label above the party: Ditagihkan kepada, Untuk, Diterima dari, Dari. */
  partyLabel: string
  customerName: string
  /** Label and date pairs under the customer: Tanggal, Jatuh tempo. */
  dates: [string, string][]
  reference: string
  /** What the reference is called (default Referensi; a bill's is the vendor's invoice number). */
  referenceLabel?: string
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
export function documentPrintHtml(spec: PrintSpec, { profile, customer }: { profile: BusinessProfile; customer: PrintParty }, fmt: PrintFormat): string {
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
  return `<style>${PRINT_STYLE}</style><div class="inv">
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
      <div><div class="label">${e(spec.partyLabel)}</div><strong>${e(spec.customerName)}</strong>
        ${customer.address ? `<div class="pre muted">${e(customer.address)}</div>` : ''}
        ${customer.npwp ? `<div class="muted">NPWP ${e(customer.npwp)}</div>` : ''}
        ${customer.phone ? `<div class="muted">${e(customer.phone)}</div>` : ''}</div>
      <dl>${spec.dates.map(([label, value]) => `<dt>${e(label)}</dt><dd>${e(value)}</dd>`).join('')}
        ${spec.reference ? `<dt>${e(spec.referenceLabel ?? 'Referensi')}</dt><dd>${e(spec.reference)}</dd>` : ''}<dt>Mata uang</dt><dd>${e(spec.currency)}</dd></dl>
    </div>
    <table><thead><tr><th style="width:2rem">#</th><th>Uraian</th><th class="n">Jml</th><th class="n">Harga</th><th class="n">Diskon</th><th class="n">Pajak</th><th class="n">Jumlah</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="bottom"><div class="side">${side}</div><div class="totals">${totalRows}</div></div>
    ${profile.footer ? `<footer>${e(profile.footer)}</footer>` : ''}
  </div>`
}
