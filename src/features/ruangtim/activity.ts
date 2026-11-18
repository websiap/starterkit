// Activity rows (SPEC "Aktivitas"): written in the same transaction as the change they describe. Phase 4 reads them
// on /app/aktivitas. Runs inside the Durable Object.
import type { ActivityTarget } from './contract-tasks'

export type ActivityEntry = {
  roomId: number | null
  actorId: number
  /** `card.move`, `room.create`, … */
  action: string
  targetType: ActivityTarget
  targetId: number | null
  /** Names and values the feed line needs (`{ name, from, to }`), so it reads well after renames and deletions. */
  summary?: Record<string, string | number | null>
}

export function logActivity(sql: SqlStorage, entry: ActivityEntry, at = Date.now()) {
  sql.exec('INSERT INTO rt_activity (room_id, actor_id, action, target_type, target_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    entry.roomId, entry.actorId, entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.summary ?? {}), at)
}
