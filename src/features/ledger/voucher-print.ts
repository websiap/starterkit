// The printed cash-out voucher (A4): business and logo, who was paid, from which account, what it was for, the total, and
// signature boxes. Pure, like `document-print.ts`; used by payments made and expenses. Every value is escaped.
import { escapeHtml as e } from './app/print'
import { PRINT_STYLE, type PrintFormat, type PrintParty } from './document-print'
import type { BusinessProfile } from './profile'

export type VoucherSpec = {
  title: string
  number: string
  /** The small label above the party: Dibayarkan kepada. */
  partyLabel: string
  /** Empty when nobody is named (an expense without a payee). */
  partyName: string
  /** Label and value pairs under the party: Tanggal. */
  dates: [string, string][]
  reference: string
  /** Where the money came from: Dibayar dari, the account. */
  sourceLabel: string
  sourceName: string
  rowsHeader: string
  /** What the payment was for, with an optional small line under each. */
  rows: readonly { label: string; sub?: string; amount: number }[]
  totalLabel: string
  total: number
  currency: string
  notes: string
  /** The boxes to sign, left to right. */
  signatures: readonly string[]
}

const STYLE = `${PRINT_STYLE}
.inv .sign{display:flex;gap:32px;margin-top:56px}.inv .sign div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center;font-size:11px}`

/** The voucher as HTML for a print window: a `<style>` and the document. */
export function voucherPrintHtml(spec: VoucherSpec, { profile, party }: { profile: BusinessProfile; party: PrintParty }, fmt: PrintFormat): string {
  const money = (value: number) => e(fmt.money(value))
  const contact = [profile.phone, profile.email].filter(Boolean).join(' · ')
  const rows = spec.rows.map((row, index) => `<tr><td>${index + 1}</td><td>${e(row.label)}${row.sub ? `<div class="muted">${e(row.sub)}</div>` : ''}</td><td class="n">${money(row.amount)}</td></tr>`).join('')
  return `<style>${STYLE}</style><div class="inv">
    <div class="top">
      <div class="biz">${profile.logo ? `<img src="${e(profile.logo)}" alt="">` : ''}<div>
        <strong>${e(profile.name)}</strong>
        ${profile.address ? `<div class="pre muted">${e(profile.address)}</div>` : ''}
        ${contact ? `<div class="muted">${e(contact)}</div>` : ''}
        ${profile.npwp ? `<div class="muted">NPWP ${e(profile.npwp)}</div>` : ''}
      </div></div>
      <div class="title"><h1>${e(spec.title)}</h1><div class="no">${e(spec.number)}</div></div>
    </div>
    <div class="meta">
      <div>${spec.partyName ? `<div class="label">${e(spec.partyLabel)}</div><strong>${e(spec.partyName)}</strong>
        ${party.address ? `<div class="pre muted">${e(party.address)}</div>` : ''}
        ${party.npwp ? `<div class="muted">NPWP ${e(party.npwp)}</div>` : ''}
        ${party.phone ? `<div class="muted">${e(party.phone)}</div>` : ''}` : ''}
        <div class="label" style="margin-top:10px">${e(spec.sourceLabel)}</div><strong>${e(spec.sourceName)}</strong></div>
      <dl>${spec.dates.map(([label, value]) => `<dt>${e(label)}</dt><dd>${e(value)}</dd>`).join('')}
        ${spec.reference ? `<dt>Referensi</dt><dd>${e(spec.reference)}</dd>` : ''}<dt>Mata uang</dt><dd>${e(spec.currency)}</dd></dl>
    </div>
    <table><thead><tr><th style="width:2rem">#</th><th>${e(spec.rowsHeader)}</th><th class="n">Jumlah</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="bottom"><div class="side">${spec.notes ? `<p><span class="label">Catatan</span><br><span class="pre">${e(spec.notes)}</span></p>` : ''}</div>
      <div class="totals"><div class="grand"><span>${e(spec.totalLabel)}</span><span class="n">${money(spec.total)}</span></div></div></div>
    <div class="sign">${spec.signatures.map((label) => `<div>${e(label)}</div>`).join('')}</div>
    ${profile.footer ? `<footer>${e(profile.footer)}</footer>` : ''}
  </div>`
}
