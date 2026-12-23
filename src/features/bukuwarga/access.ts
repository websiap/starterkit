import { getSetting } from '@/features/settings/read'
import { CHANGES, FORBIDDEN, HIDDEN, NO_ROLE, SEES, isError, type AppError, type Area, type Me, type Right, type Role, type StaffRole } from './contract'
import { today } from './time'

// Runs inside the Durable Object. Every RPC method resolves the actor again from the user id (SPEC 2).

export type Actor = { userId: number; name: string; role: Role }

export function actorOf(sql: SqlStorage, userId: number): Actor | AppError {
  const user = sql.exec<{ username: string; display_name: string | null; role: string; active: number; staff: string | null }>(
    `SELECT u.username, u.display_name, u.role, u.active, s.role AS staff FROM users u LEFT JOIN bukuwarga_staff s ON s.user_id = u.id WHERE u.id = ?`, userId).toArray()[0]
  if (!user || user.active !== 1) return NO_ROLE
  const role: Role | null = user.role === 'admin' ? 'admin' : user.staff as StaffRole | null
  return role ? { userId, name: user.display_name || user.username, role } : NO_ROLE
}

/** The actor when their role sees `area`; otherwise the area answers like something that does not exist. */
export function seeing(sql: SqlStorage, userId: number, area: Area): Actor | AppError {
  const actor = actorOf(sql, userId)
  return isError(actor) || SEES[actor.role].includes(area) ? actor : HIDDEN
}

/** The actor when their role may change `right`: 403 when they may only look at `area`, 404 when they may not even see it. */
export function changing(sql: SqlStorage, userId: number, right: Right, area?: Area): Actor | AppError {
  const actor = actorOf(sql, userId)
  if (isError(actor) || CHANGES[actor.role].includes(right)) return actor
  return area && !SEES[actor.role].includes(area) ? HIDDEN : FORBIDDEN
}

export const communityOf = (sql: SqlStorage) => ({
  name: getSetting(sql, 'bukuwarga.name'), type: getSetting(sql, 'bukuwarga.type') as 'RT' | 'RW', address: getSetting(sql, 'bukuwarga.address'),
})

export function me(sql: SqlStorage, userId: number): Me {
  const actor = actorOf(sql, userId)
  return { role: isError(actor) ? null : actor.role, name: isError(actor) ? '' : actor.name, today: today(sql), community: communityOf(sql) }
}
