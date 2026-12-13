// Order Custom Labels (Berdu's app): label sets, each a list of statuses with a colour and one default. Every order
// has one status per set; an order nobody labelled shows the set's default. Pure: shared by the admin pages and the DO.
import type { FieldErrors } from './contract'

export const LABEL_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const
export type LabelColor = (typeof LABEL_COLORS)[number]
export const LABEL_COLOR_NAMES: Record<LabelColor, string> = {
  gray: 'Abu-abu', red: 'Merah', orange: 'Oranye', yellow: 'Kuning', green: 'Hijau', teal: 'Toska', blue: 'Biru', purple: 'Ungu', pink: 'Merah muda',
}

export type LabelStatus = { id: number; name: string; color: LabelColor; isDefault: boolean }
export type LabelSet = { id: number; name: string; statuses: LabelStatus[] }
/** The form: statuses keep their id when edited; `defaultIndex` is the default's place in the list, or null. */
export type LabelSetInput = { name: string; statuses: { id: number | null; name: string; color: LabelColor }[]; defaultIndex: number | null }
/** An order's status in one set: what staff chose, else the set's default (null when it has none). */
export type OrderLabel = { setId: number; statusId: number | null }

export const LABEL_LIMITS = { name: 40, statuses: 20 }

export function parseLabelSet(raw: unknown): { value: LabelSetInput } | FieldErrors {
  const body = (raw ?? {}) as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > LABEL_LIMITS.name) errors.name = `Isi nama label (paling banyak ${LABEL_LIMITS.name} karakter).`
  const list = Array.isArray(body.statuses) ? body.statuses : []
  const statuses: LabelSetInput['statuses'] = []
  for (const item of list) {
    const s = (item ?? {}) as Record<string, unknown>
    const text = typeof s.name === 'string' ? s.name.trim() : ''
    const color = LABEL_COLORS.includes(s.color as LabelColor) ? s.color as LabelColor : null
    const id = typeof s.id === 'number' && Number.isInteger(s.id) ? s.id : null
    if (!text || text.length > LABEL_LIMITS.name || !color) { errors.statuses = `Setiap status perlu nama (paling banyak ${LABEL_LIMITS.name} karakter) dan warna.`; continue }
    statuses.push({ id, name: text, color })
  }
  if (!list.length || list.length > LABEL_LIMITS.statuses) errors.statuses = `Isi 1 sampai ${LABEL_LIMITS.statuses} status.`
  else if (new Set(statuses.map((s) => s.name.toLowerCase())).size !== statuses.length) errors.statuses = 'Nama status tidak boleh kembar.'
  const d = body.defaultIndex
  const defaultIndex = d === null || d === undefined ? null : typeof d === 'number' && Number.isInteger(d) && d >= 0 && d < list.length ? d : -1
  if (defaultIndex === -1) errors.defaultIndex = 'Status default tidak ditemukan.'
  return Object.keys(errors).length ? { errors } : { value: { name, statuses, defaultIndex } }
}
