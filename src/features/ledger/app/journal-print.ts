import type { Journal } from '../contract'
import { escapeHtml as e, printHtml } from './print'

/** Prints a journal voucher: header, lines with totals, and signature boxes. */
export function printJournal(journal: Journal, business: string, format: (value: number) => string, formatDate: (date: string) => string) {
  const debit = journal.lines.reduce((sum, line) => sum + line.debit, 0)
  const credit = journal.lines.reduce((sum, line) => sum + line.credit, 0)
  const rows = journal.lines.map((line) => `<tr><td>${e(line.account_code)}</td><td>${e(line.account_name)}${line.memo ? `<div class="muted">${e(line.memo)}</div>` : ''}</td>
    <td class="num">${line.debit ? e(format(line.debit)) : ''}</td><td class="num">${line.credit ? e(format(line.credit)) : ''}</td></tr>`).join('')
  printHtml(`${journal.number} ${business}`, `
    <header>
      <div><div class="muted">${e(business)}</div><h1>Jurnal Umum ${e(journal.number)}</h1>${journal.status === 'draft' ? '<div class="muted">DRAF, belum diposting</div>' : ''}</div>
      <div style="text-align:right"><div>Tanggal: ${e(formatDate(journal.date))}</div>${journal.reference ? `<div>Referensi: ${e(journal.reference)}</div>` : ''}<div class="muted">Mata uang: ${e(journal.currency_code)}</div></div>
    </header>
    ${journal.memo ? `<p>${e(journal.memo)}</p>` : ''}
    <table><thead><tr><th style="width:7rem">Kode</th><th>Akun</th><th class="num">Debit</th><th class="num">Kredit</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td></td><td>Total</td><td class="num">${e(format(debit))}</td><td class="num">${e(format(credit))}</td></tr></tfoot></table>
    <div class="signs"><div>Dibuat oleh</div><div>Diperiksa oleh</div><div>Disetujui oleh</div></div>`)
}
