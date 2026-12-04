import { rupiah } from './contract'

// WhatsApp messages go through `wa.me` links that staff open and send themselves; the server sends nothing (as bimbel).

export const waLink = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`

export function receiptMessage(r: { schoolName: string; studentName: string; number: string; total: number; voided: boolean }, url: string): string {
  const what = r.total > 0 ? `Pembayaran ${r.studentName} sebesar ${rupiah(r.total)} sudah kami terima.` : `Transaksi ${r.studentName} sudah kami catat.`
  return [`Terima kasih. ${what}`, `No. kuitansi: ${r.number}`, url, `— ${r.schoolName}`].join('\n')
}
