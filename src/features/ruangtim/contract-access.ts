// Item overrides (SPEC "Item overrides"): types and input. Shared by the route, the server, and the browser. Pure.
import { isOverrideRole, type CompanyRole, type OverrideRole } from './access'
import type { Failure } from './contract'
import { positiveId } from './contract'

export const ACCESS_ITEM_TYPES = ['card', 'post', 'event', 'checkin', 'doc'] as const
export type AccessItem = (typeof ACCESS_ITEM_TYPES)[number]

/** One member of the item's room who sees it. `choices`: what I may set for them (null: follow the room role). */
export type ItemAccessPerson = {
  id: number
  fullName: string
  companyRole: CompanyRole
  /** Their role in the room (company role, or the room's override). */
  roomRole: CompanyRole
  override: OverrideRole | null
  /** Their role on this item. */
  role: CompanyRole
  choices: (OverrideRole | null)[]
}

export type ItemAccess = { name: string; roomName: string; myRole: CompanyRole; people: ItemAccessPerson[] }

export type ItemAccessChange = { userId: number; role: OverrideRole | null }

export function parseItemAccessChange(body: unknown): ItemAccessChange | Failure {
  const input = (body ?? {}) as { userId?: unknown; role?: unknown }
  const userId = positiveId(input.userId)
  if (!userId) return { error: 'Pilih orang.', status: 400 }
  if (input.role !== null && !isOverrideRole(input.role)) return { error: 'Peran tidak valid.', status: 400 }
  return { userId, role: input.role }
}
