// Cheers (an emoji or a short word) on cards, comments, and attachments. Runs inside the Durable Object.
import type { CheerSummary } from './contract-tasks'

type CheerRow = { primary_id: number; content: string; created_by: number | null; full_name: string | null }

/** Cheers of each target, grouped by content, in the order they were first given. */
export function cheersFor(sql: SqlStorage, type: 'card' | 'comment' | 'file', ids: number[], viewerId: number): Map<number, CheerSummary[]> {
  const result = new Map<number, CheerSummary[]>()
  if (!ids.length) return result
  const rows = sql.exec<CheerRow>(`SELECT ch.primary_id, ch.content, ch.created_by, m.full_name FROM rt_cheers ch
    LEFT JOIN rt_members m ON m.user_id = ch.created_by WHERE ch.primary_type = ? AND ch.primary_id IN (${ids.map(() => '?').join(', ')})
    ORDER BY ch.id`, type, ...ids).toArray()
  for (const row of rows) {
    const list = result.get(row.primary_id) ?? []
    let entry = list.find(cheer => cheer.content === row.content)
    if (!entry) { entry = { content: row.content, count: 0, mine: false, names: [] }; list.push(entry) }
    entry.count++
    if (row.created_by === viewerId) entry.mine = true
    entry.names.push(row.full_name ?? 'Mantan anggota')
    result.set(row.primary_id, list)
  }
  return result
}

/** Gives or takes back my cheer. Returns whether it is now on. Call after checking that the target is visible. */
export function toggleCheerRow(sql: SqlStorage, cheer: {
  roomId: number; content: string; by: number; receiver: number | null; type: 'card' | 'comment' | 'file'; id: number; secondaryType: string | null; secondaryId: number | null
}): boolean {
  const removed = sql.exec('DELETE FROM rt_cheers WHERE primary_type = ? AND primary_id = ? AND created_by = ? AND content = ? RETURNING id',
    cheer.type, cheer.id, cheer.by, cheer.content).toArray().length
  if (removed) return false
  sql.exec(`INSERT INTO rt_cheers (room_id, content, created_by, receiver_id, primary_type, primary_id, secondary_type, secondary_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, cheer.roomId, cheer.content, cheer.by, cheer.receiver, cheer.type, cheer.id, cheer.secondaryType, cheer.secondaryId, Date.now())
  return true
}

/** Removes the cheers of targets that are gone. */
export function deleteCheers(sql: SqlStorage, type: 'card' | 'comment' | 'file', ids: number[]) {
  if (ids.length) sql.exec(`DELETE FROM rt_cheers WHERE primary_type = ? AND primary_id IN (${ids.map(() => '?').join(', ')})`, type, ...ids)
}
