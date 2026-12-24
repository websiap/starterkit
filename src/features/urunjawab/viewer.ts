// Who is asking and what they may do (docs/urunjawab/SPEC.md, sections 2 and 8). Runs only inside the Durable Object.
import { getSetting } from '@/features/settings/read'
import { parseThresholds, slugify, type Person, type Rights } from './contract'

export type Viewer = { id: number; moderator: boolean; points: number; level: number; rights: Rights }

export const reputationOn = (sql: SqlStorage) => getSetting(sql, 'urunjawab.reputation')
export const thresholds = (sql: SqlStorage) => parseThresholds(getSetting(sql, 'urunjawab.levels')) ?? [50, 250, 1000] as const
/** 1 (Warga) to 4 (Penjaga). */
export const levelOf = (sql: SqlStorage, points: number) => 1 + thresholds(sql).filter(min => points >= min).length

/** The active account behind a request with its rights, or null (a visitor, or an account that is gone or inactive). */
export function viewerOf(sql: SqlStorage, userId: number | null): Viewer | null {
  if (userId === null) return null
  const row = sql.exec<{ role: string; points: number | null; approved_at: string | null; is_moderator: number | null }>(`SELECT u.role, p.points, p.approved_at, p.is_moderator
    FROM users u LEFT JOIN uj_profiles p ON p.user_id = u.id WHERE u.id = ? AND u.active = 1`, userId).toArray()[0]
  if (!row) return null
  const moderator = row.role === 'admin' || row.is_moderator === 1
  const approved = moderator || row.approved_at !== null
  const points = row.points ?? 0
  const level = levelOf(sql, points)
  // With reputation off, level 2's rights are everyone's and the higher ones only the moderators'.
  const has = (needed: number) => moderator || (approved && (reputationOn(sql) ? level >= needed : needed <= 2))
  return { id: userId, moderator, points, level, rights: { approved, downvote: has(2), createTag: has(2), editOthers: has(3), close: has(4), moderate: moderator } }
}

/** Makes the account's public profile at its first write. The handle comes from the display name, never from the username. */
export function ensureProfile(sql: SqlStorage, userId: number, at: string): void {
  if (sql.exec('SELECT 1 FROM uj_profiles WHERE user_id = ?', userId).toArray().length) return
  const { display_name } = sql.exec<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', userId).one()
  const name = slugify(display_name, 40)
  const base = name.replace(/-/g, '').length >= 3 ? name : `anggota-${userId}`
  let handle = base
  for (let n = 2; sql.exec('SELECT 1 FROM uj_profiles WHERE handle = ?', handle).toArray().length; n++) handle = `${base}-${n}`
  sql.exec('INSERT INTO uj_profiles (user_id, handle, created_at) VALUES (?, ?, ?)', userId, handle, at)
}

/** Several accounts as others see them, by id. A deleted account is absent: "Pengguna dihapus". */
export function people(sql: SqlStorage, ids: Iterable<number | null>): (id: number | null) => Person | null {
  const wanted = [...new Set([...ids].filter((id): id is number => id !== null))]
  const found = new Map<number, Person>()
  const show = wanted.length > 0 && reputationOn(sql)
  for (let i = 0; i < wanted.length; i += 90) {
    const part = wanted.slice(i, i + 90)
    for (const row of sql.exec<{ user_id: number; handle: string; display_name: string; avatar_url: string; points: number }>(`SELECT p.user_id, p.handle, u.display_name, u.avatar_url, p.points
      FROM uj_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id IN (${part.map(() => '?').join()})`, ...part)) {
      found.set(row.user_id, { handle: row.handle, name: row.display_name || row.handle, avatar: row.avatar_url, points: show ? Math.max(0, row.points) : null })
    }
  }
  return id => (id === null ? null : found.get(id) ?? null)
}
