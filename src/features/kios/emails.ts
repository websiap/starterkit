// Order emails (SPEC 10), queued in the starter's outbox inside the write that changes the order. Runs only inside
// the Durable Object. Buyer mail: order created (with payment instructions, unless free) and paid (Area Pembeli).
// Creator mail, to the address in Pengaturan > Toko or else every active admin with a profile email: a new paid order,
// and a reported transfer.
import { isAddress } from '@/features/mail/contract'
import { enqueueMail } from '@/features/mail/server'
import { getSetting } from '@/features/settings/server'
import { rp } from './product'
import { addonsText, METHOD_LABELS, type PublicOrder } from './order'
import { BUYER_CODE_REF, orderMailRef } from './mail-state'
import { getProfile } from './server'
import { formatTime } from './time'

const storeName = (sql: SqlStorage) => getProfile(sql).name || getSetting(sql, 'site.title') || 'Kioslink'

/** Who gets the shop's notices (SPEC 27); empty: nobody does. */
export function creatorEmails(sql: SqlStorage): string[] {
  const chosen = getSetting(sql, 'kios.noticeEmail')
  if (chosen) return [chosen]
  return sql.exec<{ email: string }>(
    "SELECT DISTINCT lower(profile_email) AS email FROM users WHERE role = 'admin' AND active = 1 AND profile_email <> '' ORDER BY id").toArray()
    .map((r) => r.email).filter(isAddress)
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/**
 * Plain text and a simple HTML twin of the same lines; a line starting with `http` becomes a link. It takes the place
 * of an earlier one about the same thing that still waits to be tried again, so a buyer does not get both later.
 */
function mail(to: string, subject: string, lines: string[], ref: string, sql: SqlStorage) {
  const html = lines.map((line) => (line === '' ? '<br>' : /^https?:\/\//.test(line)
    ? `<p><a href="${escape(line)}">${escape(line)}</a></p>` : `<p>${escape(line)}</p>`)).join('\n')
  sql.exec("DELETE FROM mail_outbox WHERE ref = ? AND to_address = ? AND status = 'pending'", ref, to)
  enqueueMail(sql, { to, subject, text: lines.join('\n'), html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.5">${html}</div>`, ref })
}

/** What was ordered: the product, and its add-ons with their prices (SPEC 18), never their files. */
const itemLines = (order: PublicOrder) => [`Produk: ${order.items.map((i) => `${i.title} × ${i.quantity}`).join(', ')}`,
  ...(order.addons.length ? [`Add-on: ${addonsText(order.addons)}`] : [])]
export const orderUrl = (origin: string, order: { number: string }, secret: string) => `${origin}/pesanan/${order.number}?s=${secret}`

/** "Pesanan dibuat": what was ordered and how to pay. */
export function queueOrderCreated(sql: SqlStorage, order: PublicOrder, secret: string, origin: string) {
  const zone = getSetting(sql, 'kios.timezone')
  const lines = [`Terima kasih, pesanan ${order.number} di ${storeName(sql)} sudah kami terima.`, '', ...itemLines(order), `Total: ${rp(order.total)}`, '']
  if (order.method === 'transfer' && order.bank) {
    lines.push('Transfer tepat sesuai total (termasuk kode unik) ke:', `${order.bank.bank} ${order.bank.number} a.n. ${order.bank.name}`, '')
    lines.push('Setelah transfer, buka halaman pesanan dan tekan "Sudah Transfer":')
  } else lines.push(`Selesaikan pembayaran (${METHOD_LABELS[order.method]}) di halaman pesanan:`)
  lines.push(orderUrl(origin, order, secret))
  if (order.expiresAt) lines.push('', `Bayar sebelum ${formatTime(order.expiresAt, zone)}. Setelah itu pesanan dibatalkan otomatis.`)
  mail(order.email, `Pesanan ${order.number}: menunggu pembayaran`, lines, orderMailRef(order.number, 'created'), sql)
}

/** "Pembayaran diterima": where the buyer finds the files (Area Pembeli). Also the creator's "Kirim ulang email". */
export function queueOrderPaid(sql: SqlStorage, order: PublicOrder, secret: string, origin: string) {
  const lines = [
    order.total ? `Pembayaran pesanan ${order.number} di ${storeName(sql)} sudah diterima.` : `Pesanan ${order.number} di ${storeName(sql)} sudah siap.`, '',
    ...itemLines(order), '',
    `File dan link produk ada di Area Pembeli. Masuk dengan email ${order.email}, lalu masukkan kode yang dikirim ke email ini:`,
    `${origin}/member`, '', 'Detail pesanan:', orderUrl(origin, order, secret),
  ]
  if (order.successMessage) lines.push('', order.successMessage)
  mail(order.email, `Pesanan ${order.number}: siap diakses`, lines, orderMailRef(order.number, 'paid'), sql)
}

/** To the creator: an order was paid (free or online; a transfer the creator confirmed needs no notice). */
export function queueCreatorPaid(sql: SqlStorage, order: PublicOrder, origin: string) {
  for (const to of creatorEmails(sql)) {
    mail(to, `Pesanan baru lunas: ${order.number}`, [`Pesanan ${order.number} lunas.`, '', ...itemLines(order), `Pembeli: ${order.email}`,
      `Total: ${order.total ? rp(order.total) : 'Gratis'}`, '', `${origin}/admin/pesanan?order=${order.number}`], `kios:order:${order.number}:creator-paid`, sql)
  }
}

/** To the creator: the buyer pressed "Sudah Transfer"; the order waits for a check. */
export function queueCreatorReported(sql: SqlStorage, order: PublicOrder, report: { sender: string; bank: string }, origin: string) {
  for (const to of creatorEmails(sql)) {
    mail(to, `Konfirmasi transfer: ${order.number}`, [`Pembeli melaporkan transfer untuk pesanan ${order.number}.`, '',
      `Total: ${rp(order.total)}`, `Pengirim: ${report.sender} (${report.bank})`, '', 'Periksa mutasi rekening, lalu konfirmasi atau tolak:',
      `${origin}/admin/pesanan?order=${order.number}`], `kios:order:${order.number}:creator-reported`, sql)
  }
}

/** The Area Pembeli sign-in code (SPEC 11). Sent only to an email with an order. */
export function queueBuyerCode(sql: SqlStorage, email: string, code: string, minutes: number) {
  mail(email, `Kode masuk Area Pembeli ${storeName(sql)}`, [
    `Kode masuk Area Pembeli Anda: ${code}`, '', `Kode berlaku ${minutes} menit dan hanya bisa dipakai sekali.`,
    'Jika Anda tidak meminta kode ini, abaikan email ini.',
  ], BUYER_CODE_REF, sql)
}
