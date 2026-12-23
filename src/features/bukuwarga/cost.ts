import { addMonths, monthName, type Cell, type DuesType, type HouseStatus, type Item } from './contract'

// What a house owes (SPEC 5.1). Pure: calculated from the house, never stored.

export type LedgerHouse = {
  id: number; number: string; rt: string; headName: string; phone: string; billedAt: string | null
  billedFrom: string; archivedMonth: string | null
  /** Oldest first. */
  statuses: { from: string; status: HouseStatus }[]
  exemptions: { id: number; typeId: number; from: string; to: string | null; amount: number; reason: string }[]
  opening: number; openingNote: string
  /** `itemKey` → what was paid, and what it cost at the latest payment. */
  paid: Record<string, [paid: number, owed: number]>
}

export const itemKey = (typeId: number | null, month: string | null) => `${typeId ?? 0}:${month ?? ''}`
/** The month a one-time type belongs to. */
const monthOf = (type: DuesType, month: string | null) => type.kind === 'once' ? type.dueDate!.slice(0, 7) : month!
const latest = <T extends { from: string }>(rows: T[], month: string) => rows.findLast(row => row.from <= month)

/** What `month` costs, or null when the house is not charged for it. Whether it is settled is `cellOf`'s question. */
export function costOf(house: LedgerHouse, type: DuesType, month: string): number | null {
  if (month < type.startMonth || month < house.billedFrom || (type.endMonth && month > type.endMonth) || (house.archivedMonth && month > house.archivedMonth)) return null
  const exemption = house.exemptions.find(e => e.typeId === type.id && e.from <= month && (!e.to || month <= e.to))
  if (exemption) return exemption.amount
  const rate = latest(type.rates, month)
  if (!rate) return null
  return latest(house.statuses, month)?.status === 'kosong' ? rate.vacantAmount : rate.amount
}

/** The state of one month (`month` null for a one-time type), or null when the house has nothing to do with it. */
export function cellOf(house: LedgerHouse, type: DuesType, month: string | null): Cell | null {
  const [paid, owed] = house.paid[itemKey(type.id, type.kind === 'once' ? null : month)] ?? [0, 0]
  // Settled months stay settled, whatever changed since.
  if (paid > 0 && paid >= owed) return { state: 'lunas', cost: paid, paid, left: 0 }
  const cost = costOf(house, type, monthOf(type, month))
  if (paid > 0 && (cost ?? 0) <= paid) return { state: 'lunas', cost: cost ?? 0, paid, left: 0 }
  if (cost === null) return null
  if (cost === 0) return { state: 'bebas', cost, paid, left: 0 }
  return { state: paid > 0 ? 'sebagian' : 'belum', cost, paid, left: cost - paid }
}

export const openingLeft = (house: LedgerHouse) => Math.max(0, house.opening - (house.paid[itemKey(null, null)]?.[0] ?? 0))
export const itemLabel = (type: DuesType | undefined, month: string | null) => !type ? 'Tunggakan awal' : month ? `${type.name} ${monthName(month)}` : type.name

/** Unpaid dues in the order money fills them, up to the current month; `arrears` marks the ones that are late (SPEC 5.1). */
export function unpaid(house: LedgerHouse, types: DuesType[], today: string): (Item & { arrears: boolean })[] {
  const current = today.slice(0, 7), items: (Item & { arrears: boolean; at: string })[] = []
  for (const type of types) {
    if (type.kind === 'once') {
      const cell = cellOf(house, type, null)
      if (cell?.left && type.dueDate!.slice(0, 7) <= current) items.push({ typeId: type.id, month: null, label: itemLabel(type, null), left: cell.left, arrears: type.dueDate! < today, at: type.dueDate!.slice(0, 7) })
      continue
    }
    const end = [current, type.endMonth, house.archivedMonth].filter(m => m !== null).sort()[0]!
    for (let month = type.startMonth > house.billedFrom ? type.startMonth : house.billedFrom; month <= end; month = addMonths(month, 1)) {
      const cell = cellOf(house, type, month)
      if (cell?.left) items.push({ typeId: type.id, month, label: itemLabel(type, month), left: cell.left, arrears: true, at: month })
    }
  }
  // Late ones first: a one-time type due later this month does not take the money of this month's dues.
  items.sort((a, b) => Number(b.arrears) - Number(a.arrears) || a.at.localeCompare(b.at) || a.typeId! - b.typeId!)
  const opening = openingLeft(house)
  return [...(opening ? [{ typeId: null, month: null, label: itemLabel(undefined, null), left: opening, arrears: true }] : []), ...items.map(({ at: _, ...item }) => item)]
}

/** One-time dues of a month after the current one: nothing asks for them yet, but they can be paid. */
export const laterItems = (house: LedgerHouse, types: DuesType[], current: string): Item[] => types.filter(type => type.kind === 'once' && !type.archived && type.dueDate!.slice(0, 7) > current).flatMap(type => {
  const cell = cellOf(house, type, null)
  return cell?.left ? [{ typeId: type.id, month: null, label: itemLabel(type, null), left: cell.left }] : []
})

/** Whether the house's monthly dues of `month` are all settled; null when none costs anything. */
export function monthSettled(house: LedgerHouse, types: DuesType[], month: string): boolean | null {
  const cells = types.filter(type => type.kind === 'monthly').map(type => cellOf(house, type, month)).filter(cell => cell !== null && cell.state !== 'bebas')
  return cells.length ? cells.every(cell => cell!.state === 'lunas') : null
}
