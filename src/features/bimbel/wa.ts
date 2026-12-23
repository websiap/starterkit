import { fullDate } from './app/labels'
import { invoiceText, receiptRows, rupiah, type ReceiptView } from './contract'

// WhatsApp messages go through `wa.me` links that staff open and send themselves; the server sends nothing.

export const waLink = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`

export function receiptMessage(r: Pick<ReceiptView, 'businessName' | 'studentName' | 'amount' | 'lines' | 'saved' | 'codeIncome' | 'leftAfter' | 'number'>, url: string): string {
  return [
    `Terima kasih. Pembayaran ${r.studentName} sebesar ${rupiah(r.amount)} sudah kami terima:`,
    ...receiptRows(r).map(row => `- ${row.description}: ${rupiah(row.amount)}${row.detail && ` (${row.detail})`}`),
    ...(r.leftAfter > 0 ? [`Sisa tagihan: ${rupiah(r.leftAfter)}.`] : []),
    `No. kwitansi: ${r.number}`, url, `— ${r.businessName}`,
  ].join('\n')
}

/** Where to transfer to, and the exact amount when it was sent with a code. */
export type TransferTo = { account: string; code?: number | null; payable?: number }

export function reminderMessage(businessName: string, studentName: string, invoices: { dueOn: string; owed: number; lines: { description: string }[] }[], to?: TransferTo): string {
  const list = invoices.map(invoice => `- ${invoiceText(invoice)}: ${rupiah(invoice.owed)}, jatuh tempo ${fullDate(invoice.dueOn)}`)
  const total = invoices.reduce((sum, invoice) => sum + invoice.owed, 0)
  const how = !to?.account ? [] : to.code
    ? ['', `Transfer TEPAT ${rupiah(to.payable!)} (sudah termasuk kode unik ${to.code}) ke:`, to.account, 'Nominal yang tepat membantu kami mengenali pembayaran Bapak/Ibu.', '']
    : ['', 'Transfer ke:', to.account, '']
  return [`Yth. orang tua/wali ${studentName}, kami mengingatkan tagihan berikut belum lunas:`, ...list, `Total: ${rupiah(total)}.`, ...how, `Terima kasih. — ${businessName}`].join('\n')
}
