import { householdDate, parseExpenseInput, type ExpenseInput } from '@/features/catatbareng/contract'

export type Draft = {
  amount: string
  date: string
  note: string
  categoryId: string
  split: boolean
  splits: { categoryId: string; amount: string }[]
}
const currency = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
export const money = (amount: number | string) => currency.format(typeof amount === 'string' ? BigInt(amount) : amount)

export const today = householdDate
export function periodRange(date: string, period: 'day' | 'week' | 'month') {
  if (period === 'day') return { start: date, end: date }
  const day = new Date(`${date}T00:00:00Z`)
  if (period === 'week') {
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
    const start = day.toISOString().slice(0, 10)
    day.setUTCDate(day.getUTCDate() + 6)
    return { start, end: day.toISOString().slice(0, 10) }
  }
  day.setUTCMonth(day.getUTCMonth() + 1, 0)
  return { start: `${date.slice(0, 7)}-01`, end: day.toISOString().slice(0, 10) }
}
export function draftFrom(input: ExpenseInput): Draft {
  return { amount: String(input.amount), date: input.date, note: input.note, categoryId: input.categoryId === null ? '' : String(input.categoryId), split: input.splits.length > 0, splits: input.splits.map((split) => ({ categoryId: String(split.categoryId), amount: String(split.amount) })) }
}
export function emptyDraft(date: string): Draft {
  return { amount: '', date, note: '', categoryId: '', split: false, splits: [{ categoryId: '', amount: '' }, { categoryId: '', amount: '' }] }
}
function positiveInteger(value: string) {
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number <= 0) throw new Error('Nominal harus berupa rupiah bulat positif dalam batas bilangan aman.')
  return number
}
export function inputFrom(draft: Draft): ExpenseInput {
  const amount = positiveInteger(draft.amount)
  const splits = draft.split ? draft.splits.map((split) => ({ categoryId: positiveInteger(split.categoryId), amount: positiveInteger(split.amount) })) : []
  const parsed = parseExpenseInput({ amount, date: draft.date, note: draft.note, categoryId: draft.split || !draft.categoryId ? null : positiveInteger(draft.categoryId), splits })
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.value
}
