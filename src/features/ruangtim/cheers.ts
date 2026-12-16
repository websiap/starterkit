// Cheers (an emoji or a short word) on cards, comments, files, chat messages, announcements, and documents. The
// author of the cheered item is told. Runs inside the Durable Object.
import type { Failure } from './contract'
import type { CheerInput, CheerSummary, CheerTarget } from './contract-tasks'
import { notify } from './notifications'
import { changed } from './realtime'
import { asPerson, isFailure, type Storage } from './scope'
import { targetScope } from './targets'

type CheerRow = { primary_id: number; content: string; created_by: number | null; full_name: string | null }

/** Cheers of each target, grouped by content, in the order they were first given. */
export function cheersFor(sql: SqlStorage, type: CheerTarget, ids: number[], viewerId: number): Map<number, CheerSummary[]> {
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
  roomId: number | null; content: string; by: number; receiver: number | null; type: CheerTarget; id: number; secondaryType: string | null; secondaryId: number | null
}): boolean {
  const removed = sql.exec('DELETE FROM rt_cheers WHERE primary_type = ? AND primary_id = ? AND created_by = ? AND content = ? RETURNING id',
    cheer.type, cheer.id, cheer.by, cheer.content).toArray().length
  if (removed) return false
  sql.exec(`INSERT INTO rt_cheers (room_id, content, created_by, receiver_id, primary_type, primary_id, secondary_type, secondary_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, cheer.roomId, cheer.content, cheer.by, cheer.receiver, cheer.type, cheer.id, cheer.secondaryType, cheer.secondaryId, Date.now())
  return true
}

/** Removes the cheers of targets that are gone. */
export function deleteCheers(sql: SqlStorage, type: CheerTarget, ids: number[]) {
  if (ids.length) sql.exec(`DELETE FROM rt_cheers WHERE primary_type = ? AND primary_id IN (${ids.map(() => '?').join(', ')})`, type, ...ids)
}

/** Gives or takes back my cheer on anything I can see and react to; a new cheer tells the item's author. */
export function toggleCheer(storage: Storage, userId: number, input: CheerInput): { on: boolean } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = targetScope(sql, person, input.targetType, input.targetId)
    if (isFailure(scope)) return scope
    if (!scope.canReact) return { error: scope.room?.archived ? 'Ruang ini diarsipkan.' : 'Percakapan ini hanya bisa dibaca.', status: 409 }
    // Explicit intent survives two rapid taps even if the first request failed or its reply was lost.
    if (input.on !== undefined) {
      const mine = sql.exec('SELECT 1 FROM rt_cheers WHERE primary_type = ? AND primary_id = ? AND created_by = ? AND content = ?',
        input.targetType, input.targetId, person.id, input.content).toArray().length > 0
      if (mine === input.on) return { on: mine }
    }
    const receiver = scope.authorId === person.id ? null : scope.authorId
    const at = Date.now()
    const on = toggleCheerRow(sql, {
      roomId: scope.room?.id ?? null, content: input.content, by: person.id, receiver, type: input.targetType, id: input.targetId,
      secondaryType: scope.parent?.type ?? null, secondaryId: scope.parent?.id ?? null,
    })
    if (on) {
      notify(sql, { kind: 'cheer', userIds: [receiver], actorId: person.id, targetType: input.targetType, targetId: input.targetId, roomId: scope.room?.id ?? null,
        link: scope.link, summary: { name: scope.name, content: input.content } }, at)
    }
    if (scope.conversationId !== null) changed(sql, { t: 'conversation', id: scope.conversationId })
    else if (scope.room) {
      const item = scope.item ?? scope.parent ?? undefined
      changed(sql, { t: 'room', roomId: scope.room.id, what: scope.what, ...(item ? { item } : {}) })
    }
    return { on }
  })
}
