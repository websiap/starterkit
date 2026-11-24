import { MONTH_NAMES, rupiah } from './contract'

// WhatsApp messages go through `wa.me` links that staff open and send themselves; the server sends nothing.

export const waLink = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`

export function receiptMessage(r: { businessName: string; studentName: string; month: number; year: number; amount: number; leftAfter: number; installment: number | null; number: string }, url: string): string {
  const lines = [
    `Terima kasih. Pembayaran SPP ${r.studentName} (${MONTH_NAMES[r.month]} ${r.year}) ${r.installment ? `cicilan ke-${r.installment} ` : ''}sebesar ${rupiah(r.amount)} sudah kami terima.`,
  ]
  if (r.installment && r.leftAfter > 0) lines.push(`Sisa tagihan: ${rupiah(r.leftAfter)}.`)
  lines.push(`No. kwitansi: ${r.number}`, url, `— ${r.businessName}`)
  return lines.join('\n')
}

export function reminderMessage(businessName: string, studentName: string, months: { year: number; month: number; left: number }[]): string {
  const total = months.reduce((sum, month) => sum + month.left, 0)
  const list = months.map(month => `${MONTH_NAMES[month.month]} ${month.year}: ${rupiah(month.left)}`).join('\n')
  return `Yth. orang tua/wali ${studentName}, kami mengingatkan SPP berikut belum lunas:\n${list}\nTotal: ${rupiah(total)}.\nTerima kasih. — ${businessName}`
}
