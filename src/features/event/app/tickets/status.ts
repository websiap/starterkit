// What the organizer sees about a ticket at a glance: its price label and its sales status.
import type { TicketType } from '../../contract'
import { rupiah } from '../money'

export function priceLabel(ticket: Pick<TicketType, 'price_type' | 'price' | 'min_donation' | 'tiers'>): string {
  if (ticket.price_type === 'free') return 'Gratis'
  if (ticket.price_type === 'donation') return ticket.min_donation ? `Donasi, min. ${rupiah(ticket.min_donation)}` : 'Donasi bebas'
  if (ticket.price_type === 'tiered') {
    const prices = ticket.tiers.filter((tier) => !tier.hidden).map((tier) => tier.price)
    return prices.length ? `Mulai ${rupiah(Math.min(...prices))}` : 'Harga belum diatur'
  }
  return rupiah(ticket.price)
}

export type TicketStatus = { label: string; tone: 'success' | 'warning' | 'secondary' | 'outline'; hint?: string }

/** One status, the first that applies: Dijeda, Tersembunyi, Khusus promo, Habis, Terjadwal, Berakhir, Dijual. */
export function ticketStatus(ticket: TicketType, now = Date.now()): TicketStatus {
  if (ticket.paused) return { label: 'Dijeda', tone: 'warning', hint: 'Penjualan dihentikan sementara.' }
  if (ticket.hidden) return { label: 'Tersembunyi', tone: 'outline', hint: 'Tidak tampil di halaman acara.' }
  if (ticket.requires_promo) return { label: 'Khusus promo', tone: 'outline', hint: 'Tampil hanya dengan kode promo yang membukanya.' }
  if (ticket.quantity !== null && ticket.quantity_scope === 'total' && ticket.sold >= ticket.quantity) return { label: 'Habis', tone: 'secondary' }
  if (ticket.sale_starts_at && Date.parse(ticket.sale_starts_at) > now) return { label: 'Terjadwal', tone: 'warning' }
  if (ticket.sale_ends_at && Date.parse(ticket.sale_ends_at) < now) return { label: 'Berakhir', tone: 'secondary' }
  return { label: 'Dijual', tone: 'success' }
}

/** "12 terjual · 38 sisa", "12 terjual · tanpa batas", "maks. 50 per tanggal". */
export function stockLabel(ticket: TicketType): string {
  if (ticket.quantity === null) return `${ticket.sold} terjual · tanpa batas`
  if (ticket.quantity_scope === 'per_date') return `${ticket.sold} terjual · maks. ${ticket.quantity} per tanggal`
  return `${ticket.sold} terjual · ${Math.max(0, ticket.quantity - ticket.sold)} sisa`
}
