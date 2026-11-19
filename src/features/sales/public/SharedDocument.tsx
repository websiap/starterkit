import { formatNumber } from '@/ui/number'
import { estimatePrintHtml, invoicePrintHtml, invoicePrintTitle } from '@/features/sales/invoice-print'
import type { PublicDocument } from '@/features/sales/contract'

const longDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const STYLE = `
body{margin:0;background:#f4f4f5}
.shared{max-width:210mm;margin:0 auto;padding:16px}
.shared .bar{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin-bottom:12px;font:14px/1.4 system-ui,sans-serif;color:#111}
.shared .bar button{font:inherit;padding:6px 14px;border:1px solid #111;border-radius:6px;background:#111;color:#fff;cursor:pointer}
.shared .sheet{background:#fff;padding:24px;box-shadow:0 1px 4px rgba(0,0,0,.15);overflow-x:auto}
@media (max-width:480px){.shared{padding:8px}.shared .sheet{padding:12px}}
@media print{body{background:#fff}.shared{padding:0;max-width:none}.shared .bar{display:none}.shared .sheet{padding:0;box-shadow:none;overflow:visible}}`

/**
 * The public page of a shared invoice or estimate: the same document as the print view, with what is still to pay
 * above it and a print button. Only the document itself is rendered; its HTML is built (and every value escaped) by
 * `invoicePrintHtml` and `estimatePrintHtml`.
 */
export function SharedDocument({ document }: { document: PublicDocument }) {
  const fmt = { money: (value: number) => formatNumber(value, { decimals: document.decimals }), date: (date: string) => longDate.format(new Date(`${date}T00:00:00Z`)) }
  const { profile, customer } = document
  const body = document.kind === 'invoice' ? invoicePrintHtml({ invoice: document.invoice, profile, customer }, fmt) : estimatePrintHtml({ estimate: document.estimate, profile, customer }, fmt)
  const title = invoicePrintTitle(document.kind === 'invoice' ? document.invoice : document.estimate, profile.name)
  const owed = document.kind === 'invoice' && document.invoice.status !== 'paid' && document.invoice.balance > 0 ? document.invoice : null
  return <>
    {/* The page's own <title> (the site's) comes first in <head>, so the browser would use that: set the document's here. The JSON is made safe for a script. */}
    <script dangerouslySetInnerHTML={{ __html: `document.title=${JSON.stringify(title).replace(/</g, '\\u003c')}` }} />
    <meta name="robots" content="noindex, nofollow" />
    <style dangerouslySetInnerHTML={{ __html: STYLE }} />
    <div class="shared">
      <div class="bar">
        <span>{owed ? <>Sisa tagihan <strong>{fmt.money(owed.balance)}</strong>, jatuh tempo {fmt.date(owed.due_date)}</> : document.kind === 'estimate' ? <>Penawaran berlaku sampai <strong>{fmt.date(document.estimate.expiry_date)}</strong></> : null}</span>
        <button type="button" onclick="window.print()">Cetak atau simpan PDF</button>
      </div>
      <div class="sheet" dangerouslySetInnerHTML={{ __html: body }} />
    </div>
  </>
}
