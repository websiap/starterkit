// Pure display & transition helpers for Paket B Stage 1 admin screens.
import { dateLabel, formatNumber, rupiah } from '../format'
import type { PointEntryKind } from '../ledger'
import type { CountPreview, CustomerDeleteInfo, RefundPreview } from '../points-contract'
import { addDays } from '../report'
import type { RedemptionStatus, RewardRequires } from '../rewards'

export const POINT_ENTRY_KIND_LABELS: Record<PointEntryKind, string> = {
  order: 'Order',
  staff: 'Diubah staf',
  expire: 'Hangus',
  carry: 'Pindah periode',
  redeem: 'Tukar hadiah',
  redeem_return: 'Poin dikembalikan',
}

/** Label for a point ledger row (reads "Diubah jadi saldo" when linked to a balance entry). */
export function pointEntryKindLabel(entry: { kind: PointEntryKind | string; balanceEntryId?: number | null }, customerFacing = false): string {
  if (entry.balanceEntryId != null) return 'Diubah jadi saldo'
  if (customerFacing) {
    if (entry.kind === 'order') return 'Pesanan'
    if (entry.kind === 'staff') return 'Diubah toko'
  }
  return POINT_ENTRY_KIND_LABELS[entry.kind as PointEntryKind] ?? entry.kind
}

/** Computed example explaining what 1 point equals in balance rupiah and % of spend. */
export function pointValueExampleText(per: number, pointValue: number): { text: string; warn: boolean } {
  const safePer = Math.max(1, per)
  const pct = (pointValue / safePer) * 100
  const formattedPct = Number.isInteger(pct)
    ? String(pct)
    : pct.toLocaleString('id-ID', { maximumFractionDigits: pct < 1 ? 2 : 1 })
  return {
    text: `Belanja ${rupiah(safePer)} = 1 poin = saldo ${rupiah(pointValue)} (${formattedPct}%)`,
    warn: pointValue >= safePer,
  }
}

export const REDEMPTION_STATUS_LABELS: Record<RedemptionStatus, string> = {
  waiting: 'Menunggu',
  approved: 'Disetujui',
  done: 'Selesai',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
}

export const REDEMPTION_FILTER_TABS: { value: '' | RedemptionStatus; label: string }[] = [
  { value: '', label: 'Semua' },
  { value: 'waiting', label: 'Menunggu' },
  { value: 'approved', label: 'Disetujui' },
  { value: 'done', label: 'Selesai' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'cancelled', label: 'Dibatalkan' },
]

export const REQUIRES_LABELS: Record<RewardRequires, string> = {
  none: 'Tanpa data tambahan',
  bank: 'Rekening bank',
  address: 'Alamat pengiriman',
}

export const REDEMPTION_ACTIONS_FOR: Record<RedemptionStatus, ('approve' | 'done' | 'reject')[]> = {
  waiting: ['approve', 'reject'],
  approved: ['done', 'reject'],
  done: [],
  rejected: [],
  cancelled: [],
}

/** Label of a point period shown in tables and dropdowns. */
export function periodLabel(period: { firstDay: string; lastDay: string | null; usableUntil: string | null }): string {
  if (period.usableUntil === null) return `Sejak ${dateLabel(period.firstDay)} (tidak hangus)`
  const year = period.firstDay.slice(0, 4)
  return `Periode ${year} (berlaku s.d. ${dateLabel(period.usableUntil)})`
}

/** Hint shown next to fields that apply from the next period when the running period already has ledger entries. */
export function nextPeriodHint(period: { hasEntries: boolean; lastDay: string | null } | null): string | null {
  if (!period?.hasEntries) return null
  if (!period.lastDay) return 'Periode ini sudah punya catatan poin. Perubahan berlaku mulai periode baru setelah Anda menyimpan.'
  const nextStart = addDays(period.lastDay, 1)
  return `Periode ini sudah punya catatan poin. Perubahan berlaku mulai periode berikutnya (${dateLabel(nextStart)}).`
}

/** Text shown before saving "Hitung belanja sejak 1 Januari". */
export function countEstimateText(preview: CountPreview): string {
  const base = `${formatNumber(preview.orders)} order terbayar akan dihitung.`
  if (preview.estimatedDays > 1) {
    return `${base} Memakan waktu sekitar ${formatNumber(preview.estimatedDays)} hari (maks. ${formatNumber(preview.dailyLimit)} order per hari).`
  }
  return base
}

/** Concrete example explaining how points accumulate within a period. */
export function pointsExampleHint(per: number): string {
  const safePer = Math.max(1_000, Math.round(per))
  const first = Math.floor(safePer * 1.5)
  const second = safePer * 3 - first
  const pairText = first === second ? `dua belanja ${rupiah(first)}` : `belanja ${rupiah(first)} dan ${rupiah(second)}`
  return `Contoh: dengan ${rupiah(safePer)} per poin, ${pairText} digabung menjadi ${rupiah(safePer * 3)} dan menghasilkan 3 poin.`
}

/** Warning shown inside refund dialogs; null when points do not change or the period is already closed. */
export function refundWarningText(preview: RefundPreview | null): string | null {
  if (!preview || preview.periodClosed) return null
  if (preview.pointsLost === 0 && preview.pendingLost === 0 && preview.pointsMinus === 0) return null
  const parts: string[] = []
  if (preview.pointsLost > 0) {
    if (typeof preview.nextBalance === 'number') {
      parts.push(`Refund ini mengurangi ${formatNumber(preview.pointsLost)} poin pelanggan (saldo menjadi ${formatNumber(preview.nextBalance)} poin).`)
    } else {
      parts.push(`Refund ini mengurangi ${formatNumber(preview.pointsLost)} poin pelanggan.`)
    }
  }
  if (preview.pointsMinus > 0) {
    parts.push(`${formatNumber(preview.pointsMinus)} poin menjadi minus dan akan dipotong dari poin berikutnya.`)
    if (preview.balanceUntouched) {
      parts.push('Saldo pelanggan tidak dikurangi.')
    }
  }
  if (preview.pendingLost > 0) {
    parts.push(`${formatNumber(preview.pendingLost)} poin yang masih menunggu tidak jadi masuk.`)
  }
  return parts.join(' ')
}

/** Description inside the Delete Customer confirmation dialog. */
export function deleteCustomerDescription(info: CustomerDeleteInfo | undefined): string {
  const base = 'Alamat pelanggan ikut terhapus. Order-ordernya tetap ada, tanpa pelanggan.'
  if (!info) return base
  if (!info.canDelete && info.reason) return info.reason
  if (info.pointsLost > 0) {
    return `${base} Pelanggan ini masih punya ${formatNumber(info.pointsLost)} poin yang akan hangus dan tidak bisa dikembalikan.`
  }
  return base
}

/** Formats "01-31" as "31 Jan". */
export function monthDayLabel(mmdd: string): string {
  if (!/^\d{2}-\d{2}$/.test(mmdd)) return mmdd
  return new Date(`2025-${mmdd}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Short rupiah text for Belanja per poin. */
export const rateHint = (per: number) => `1 poin untuk setiap kelipatan ${rupiah(per)} belanja bersih.`

/** Default YYYY-MM-DD bounds for a new redemption window in `year`. */
export function defaultWindowDates(year: number, today: string): { firstDay: string; lastDay: string } {
  const start = `${year}-01-01`
  const firstDay = start < today && Number(today.slice(0, 4)) === year ? today : start
  return { firstDay, lastDay: `${year}-12-31` }
}
