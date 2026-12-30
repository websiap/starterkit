// People of the company: the Super User made at setup, my own profile and settings, and Anggota (roles, deactivate,
// remove, password resets, handing over Super User). `rt_members.role` is the company role; `users.role` follows it
// (access.ts `starterRole`) and is written only here, in the same transaction. Runs inside the Durable Object.
import { mailEnabled } from '@/features/mail/server'
import { hashPassword } from '@/features/auth/server'
import { isSampleMode, isSamplePerson } from './sample'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ListPage } from '@/features/list/contract'
import { can, canChangeRole, canManagePerson, makesAdmin, starterRole, type CompanyRole } from './access'
import { EMPTY_PREFS, LIMITS, type CompanyInput, type Failure, type Me, type Member, type MemberChange, type Ok, type Prefs, type PrefsChange, type ProfileInput } from './contract'
import { hqId, joinRoom, visibleRooms } from './rooms'
import { confirmPlan, type OwnPassword } from './own-password'
import { personOf } from './person'
import { changed } from './realtime'
import { temporaryPassword } from './tokens'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const NOW_ISO = () => new Date().toISOString()
/** Sample people (sample.ts) cannot sign in or take over the workspace. */
const SAMPLE_PERSON: Failure = { error: 'Ini orang contoh: tidak bisa masuk atau menjadi Super User.', status: 409 }
const forbidden: Failure = { error: 'Kamu tidak punya akses untuk ini.', status: 403 }
const personNotFound: Failure = { error: 'Orang tidak ditemukan.', status: 404 }

/** A readable default name from an email: "rina.sari@x.co" → "Rina Sari". */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email
  const name = local.split(/[._+-]+/).filter(Boolean).map(part => part[0]!.toUpperCase() + part.slice(1)).join(' ')
  return (name || 'Pemilik').slice(0, LIMITS.fullName)
}

/**
 * Makes the first account (from /setup) the Super User and puts it in HQ. Runs from `afterWrite` after the starter's
 * `register`, inside the same write lock. Later accounts come from invitations, so this does nothing then.
 */
export function ensureOwner(sql: SqlStorage, result: unknown) {
  const user = (result as { user?: { id?: unknown; role?: unknown } } | null)?.user
  if (!user || typeof user.id !== 'number' || user.role !== 'admin') return
  if (sql.exec("SELECT 1 FROM rt_members WHERE role = 'owner'").toArray().length) return
  const email = sql.exec<{ email: string | null }>('SELECT email FROM users WHERE id = ?', user.id).toArray()[0]?.email ?? ''
  const at = Date.now()
  sql.exec(`INSERT INTO rt_members (user_id, full_name, role, joined_at) VALUES (?, ?, 'owner', ?)`, user.id, nameFromEmail(email), at)
  joinRoom(sql, hqId(sql), user.id, at)
}

// ---- My profile and settings ----

export function prefsOf(sql: SqlStorage, userId: number): Prefs {
  const raw = sql.exec<{ prefs: string }>('SELECT prefs FROM rt_user_prefs WHERE user_id = ?', userId).toArray()[0]?.prefs
  if (!raw) return { ...EMPTY_PREFS }
  const stored = JSON.parse(raw) as Partial<Prefs>
  return { ...EMPTY_PREFS, ...stored }
}

const companyName = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'site.title'").toArray()[0]
  return row ? { name: JSON.parse(row.value) as string, configured: true } : null
}

/** The company time zone (setting `ruangtim.timeZone`). */
export const timeZoneOf = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.timeZone'").toArray()[0]
  return row ? JSON.parse(row.value) as string : 'Asia/Jakarta'
}

export function me(storage: Storage, userId: number, appName: string): Me | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    const row = storage.sql.exec<{ email: string; status: string }>('SELECT users.email, m.status FROM users JOIN rt_members m ON m.user_id = users.id WHERE users.id = ?', userId).one()
    const company = companyName(storage.sql)
    const rooms = visibleRooms(storage.sql, person)
    const visible = new Set(rooms.map(room => room.id))
    const prefs = prefsOf(storage.sql, userId)
    return {
      id: person.id, email: row.email, fullName: person.fullName, role: person.role, status: row.status,
      // Rooms I can no longer see drop out of my favorites and recent list.
      prefs: { ...prefs, favorites: prefs.favorites.filter(id => visible.has(id)), recent: prefs.recent.filter(id => visible.has(id)) },
      company: {
        name: company?.name ?? appName, timeZone: timeZoneOf(storage.sql), configured: !!company,
        people: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_members').one().n, mail: mailEnabled(storage.sql),
        sample: isSampleMode(storage.sql),
      },
      rooms,
    }
  })
}

export function updateProfile(storage: Storage, userId: number, input: ProfileInput): Ok | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (input.fullName !== undefined) storage.sql.exec('UPDATE rt_members SET full_name = ? WHERE user_id = ?', input.fullName, userId)
    if (input.status !== undefined) storage.sql.exec('UPDATE rt_members SET status = ? WHERE user_id = ?', input.status, userId)
    changed(storage.sql, { t: 'people' })
    return { success: true }
  })
}

export function updatePrefs(storage: Storage, userId: number, change: PrefsChange): Prefs | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    const prefs = prefsOf(storage.sql, userId)
    if ('tipSeen' in change) {
      if (!prefs.tipsSeen.includes(change.tipSeen)) prefs.tipsSeen = [...prefs.tipsSeen, change.tipSeen].slice(-LIMITS.tipsSeen)
    } else if ('favorite' in change || 'opened' in change) {
      const roomId = 'favorite' in change ? change.favorite.roomId : change.opened
      if (!visibleRooms(storage.sql, person).some(room => room.id === roomId)) return { error: 'Ruang tidak ditemukan.', status: 404 }
      if ('favorite' in change) {
        prefs.favorites = prefs.favorites.filter(id => id !== roomId)
        if (change.favorite.on) prefs.favorites.push(roomId)
      } else {
        prefs.recent = [roomId, ...prefs.recent.filter(id => id !== roomId)].slice(0, LIMITS.recentRooms)
      }
    } else if ('lastCreate' in change) {
      prefs.lastCreate = change.lastCreate
    } else if ('muted' in change) {
      prefs.muted = change.muted
    } else if ('textSize' in change) {
      prefs.textSize = change.textSize
    } else {
      prefs.setupDismissed = change.setupDismissed
    }
    storage.sql.exec(`INSERT INTO rt_user_prefs (user_id, prefs) VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs`, userId, JSON.stringify(prefs))
    return prefs
  })
}

/** Company name and time zone, from the setup card on Beranda. Also renames HQ after the company. */
export function setupCompany(storage: Storage, userId: number, input: CompanyInput): Ok | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.settings')) return forbidden
    const at = NOW_ISO()
    for (const [key, value] of [['site.title', input.name], ['ruangtim.timeZone', input.timeZone]] as const) {
      storage.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), at, userId)
    }
    storage.sql.exec("UPDATE rt_rooms SET name = ?, updated_at = ? WHERE kind = 'hq'", input.name, Date.now())
    changed(storage.sql, { t: 'room', roomId: hqId(storage.sql), what: 'room' })
    return { success: true }
  })
}

/** Records the logo's version (its upload time) after the route stored its PNGs in R2; 0 removes it. */
export function setLogo(storage: Storage, userId: number, version: number): Ok | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.settings')) return forbidden
    storage.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('ruangtim.logo', ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, JSON.stringify(version), NOW_ISO(), userId)
    return { success: true }
  })
}

// ---- Anggota ----

/** One row per person; `rooms` counts rooms besides HQ. */
const MEMBERS_TABLE = `(SELECT m.user_id AS id, users.email AS email, m.full_name AS full_name, m.role AS role, users.active AS active,
  m.status AS status, m.joined_at AS joined_at, m.last_active_at AS last_active_at,
  (SELECT count(*) FROM rt_room_members rm JOIN rt_rooms r ON r.id = rm.room_id WHERE rm.user_id = m.user_id AND r.kind <> 'hq') AS rooms,
  CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'manager' THEN 2 WHEN 'contributor' THEN 3 ELSE 4 END AS role_rank
  FROM rt_members m JOIN users ON users.id = m.user_id)`

const MEMBER_LIST: ListSpec = {
  search: "(full_name || ' ' || email)",
  sort: { name: 'full_name COLLATE NOCASE', role: 'role_rank', joined_at: 'joined_at' },
  defaultSort: 'name',
  facets: {
    role: { column: 'role', values: { owner: 'owner', admin: 'admin', manager: 'manager', contributor: 'contributor', member: 'member' } },
    status: { column: 'active', values: { active: 1, inactive: 0 } },
  },
}

type MemberRow = { id: number; email: string; full_name: string; role: CompanyRole; active: number; status: string; joined_at: number; last_active_at: number | null; rooms: number; role_rank: number }

const memberOf = (row: MemberRow): Member => ({
  id: row.id, email: row.email, fullName: row.full_name, role: row.role, active: row.active === 1, status: row.status,
  joinedAt: row.joined_at, lastActiveAt: row.last_active_at, rooms: row.rooms,
})

export function listMembers(storage: Storage, userId: number, search: string): ListPage<Member> | Failure {
  const query = parseListQuery(new URLSearchParams(search), MEMBER_LIST)
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'members.manage')) return forbidden
    const page = listPage<MemberRow>(storage.sql, MEMBERS_TABLE, '*', MEMBER_LIST, query)
    return { items: page.items.map(memberOf), total: page.total }
  })
}

function targetOf(sql: SqlStorage, targetId: number) {
  return sql.exec<{ id: number; role: CompanyRole; active: number }>(`SELECT m.user_id AS id, m.role, users.active FROM rt_members m
    JOIN users ON users.id = m.user_id WHERE m.user_id = ?`, targetId).toArray()[0] ?? null
}

/**
 * Changes a person's company role (and the starter role with it) or deactivates and reactivates them. Making somebody
 * Administrator asks for the acting admin's own password (own-password.ts).
 */
export async function changeMember(storage: Storage, pepper: string, userId: number, own: OwnPassword, targetId: number, change: MemberChange): Promise<Ok | Failure> {
  const checked = await confirmPlan(storage, pepper, own, () => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'members.manage')) return forbidden
    const target = targetOf(storage.sql, targetId)
    if (!target) return personNotFound
    const role = change.role !== undefined && change.role !== target.role ? change.role : null
    const active = change.active !== undefined && change.active !== (target.active === 1) ? change.active : null
    if (role && !canChangeRole(person, target, role)) return { error: 'Peran orang ini tidak bisa kamu ubah.', status: 403 }
    if (active !== null && !canManagePerson(person, target)) return { error: 'Orang ini tidak bisa kamu nonaktifkan.', status: 403 }
    return { role, active, opensAdmin: role !== null && makesAdmin(target.role, role) }
  })
  if ('error' in checked) return checked
  return storage.transactionSync(() => {
    const plan = checked()
    if ('error' in plan) return plan
    if (plan.role) {
      storage.sql.exec('UPDATE rt_members SET role = ? WHERE user_id = ?', plan.role, targetId)
      storage.sql.exec('UPDATE users SET role = ? WHERE id = ?', starterRole(plan.role), targetId)
    }
    if (plan.active !== null) {
      storage.sql.exec('UPDATE users SET active = ? WHERE id = ?', plan.active ? 1 : 0, targetId)
      if (!plan.active) storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', targetId)
    }
    changed(storage.sql, { t: 'people' })
    changed(storage.sql, { t: 'user', userId: targetId })
    return { success: true }
  })
}

/**
 * Removes a person's account. Their memberships and personal state go with it (ON DELETE CASCADE); what they wrote
 * stays, without an author ("Mantan anggota").
 */
export function removeMember(storage: Storage, userId: number, targetId: number): Ok | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'members.manage')) return forbidden
    const target = targetOf(storage.sql, targetId)
    if (!target) return personNotFound
    if (!canManagePerson(person, target)) return { error: 'Orang ini tidak bisa kamu hapus.', status: 403 }
    storage.sql.exec('DELETE FROM users WHERE id = ?', targetId)
    changed(storage.sql, { t: 'people' })
    return { success: true }
  })
}

/**
 * Sets a temporary password the person must change at their next sign-in, and ends their sessions. For an
 * Administrator it asks for the acting admin's own password (own-password.ts), never for anybody else.
 */
export async function resetPassword(storage: Storage, pepper: string, userId: number, own: OwnPassword, targetId: number): Promise<{ password: string } | Failure> {
  const checked = await confirmPlan(storage, pepper, own, () => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'members.manage')) return forbidden
    const target = targetOf(storage.sql, targetId)
    if (!target) return personNotFound
    if (!canManagePerson(person, target)) return { error: 'Kata sandi orang ini tidak bisa kamu atur ulang.', status: 403 }
    if (isSamplePerson(storage.sql, targetId)) return SAMPLE_PERSON
    return { opensAdmin: starterRole(target.role) === 'admin' }
  })
  if ('error' in checked) return checked
  const password = temporaryPassword()
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const plan = checked()
    if ('error' in plan) return plan
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hash, targetId)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', targetId)
    return { password }
  })
}

/**
 * The Super User hands their role to an active person, and becomes Administrator. To somebody who is not an
 * Administrator yet, it asks for their own password (own-password.ts).
 */
export async function transferOwner(storage: Storage, pepper: string, userId: number, own: OwnPassword, targetId: number): Promise<Ok | Failure> {
  const checked = await confirmPlan(storage, pepper, own, () => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'owner.transfer')) return forbidden
    const target = targetOf(storage.sql, targetId)
    if (!target || target.active !== 1) return personNotFound
    if (target.id === person.id) return { error: 'Pilih orang lain.', status: 400 }
    if (isSamplePerson(storage.sql, targetId)) return SAMPLE_PERSON
    return { opensAdmin: makesAdmin(target.role, 'owner') }
  })
  if ('error' in checked) return checked
  return storage.transactionSync(() => {
    const plan = checked()
    if ('error' in plan) return plan
    // The partial unique index allows one owner at a time: step down first.
    storage.sql.exec("UPDATE rt_members SET role = 'admin' WHERE user_id = ?", userId)
    storage.sql.exec("UPDATE rt_members SET role = 'owner' WHERE user_id = ?", targetId)
    storage.sql.exec("UPDATE users SET role = 'admin' WHERE id IN (?, ?)", userId, targetId)
    changed(storage.sql, { t: 'people' })
    changed(storage.sql, { t: 'user', userId })
    changed(storage.sql, { t: 'user', userId: targetId })
    return { success: true }
  })
}

// ---- Colleagues ----

/** Active people of the company (names and roles only), for member pickers. */
export function people(storage: Storage, userId: number): { id: number; fullName: string; role: CompanyRole }[] | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    return storage.sql.exec<{ id: number; full_name: string; role: CompanyRole }>(`SELECT m.user_id AS id, m.full_name, m.role FROM rt_members m
      JOIN users ON users.id = m.user_id WHERE users.active = 1 ORDER BY m.full_name COLLATE NOCASE`).toArray()
      .map(row => ({ id: row.id, fullName: row.full_name, role: row.role }))
  })
}
