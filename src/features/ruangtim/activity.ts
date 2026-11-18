// Activity rows (SPEC "Aktivitas"): written in the same transaction as the change they describe. Phase 4 reads them
// on /app/aktivitas. Each row also tells the open sockets which part of the room changed. Runs inside the Durable
// Object.
import type { ActivityTarget } from './contract-tasks'
import { changed, type ItemRef, type RoomWhat } from './realtime'

export type ActivityEntry = {
  roomId: number | null
  actorId: number
  /** `card.move`, `room.create`, … */
  action: string
  targetType: ActivityTarget
  targetId: number | null
  /** Names and values the feed line needs (`{ name, from, to }`), so it reads well after renames and deletions. */
  summary?: Record<string, string | number | null>
  /** The item whose visibility narrows the room's, when the target is not that item itself (a card's checklist). */
  item?: ItemRef
  /** The part of the room that changed, when neither the target nor the item says (a file in a folder: `docs`). */
  what?: RoomWhat
}

const ITEM_WHAT: Record<ItemRef['type'], RoomWhat> = { card: 'cards', post: 'posts', doc: 'docs', event: 'events', checkin: 'checkins' }

const WHAT: Record<ActivityTarget, RoomWhat> = {
  room: 'room', list: 'cards', card: 'cards', checklist: 'cards', comment: 'cards', file: 'cards', label: 'cards',
  post: 'posts', message: 'chat', folder: 'docs', doc: 'docs', event: 'events', checkin: 'checkins',
}

export function logActivity(sql: SqlStorage, entry: ActivityEntry, at = Date.now()) {
  sql.exec('INSERT INTO rt_activity (room_id, actor_id, action, target_type, target_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    entry.roomId, entry.actorId, entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.summary ?? {}), at)
  if (entry.roomId === null) return
  const item = entry.item ?? (entry.targetId !== null && (entry.targetType === 'card' || entry.targetType === 'post' || entry.targetType === 'doc' || entry.targetType === 'event' || entry.targetType === 'checkin')
    ? { type: entry.targetType, id: entry.targetId } : undefined)
  const what = entry.what ?? (item ? ITEM_WHAT[item.type] : WHAT[entry.targetType])
  changed(sql, { t: 'room', roomId: entry.roomId, what, ...(item ? { item } : {}) })
  // Room membership: the person's sidebar and rooms change too.
  if (entry.action.startsWith('room.member.') && typeof entry.summary?.userId === 'number') changed(sql, { t: 'user', userId: entry.summary.userId })
}
