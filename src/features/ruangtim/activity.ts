// Activity rows (SPEC "Aktivitas"): written in the same transaction as the change they describe. Phase 4 reads them
// on /app/aktivitas (the feed below). Each row also tells the open sockets which part of the room changed. Runs inside the Durable
// Object.
import { can } from './access'
import { addDays, dayStart } from './app/format'
import type { Failure } from './contract'
import { ACTIVITY_FEATURES, ACTIVITY_LIMITS, describeActivity, type ActivityLine, type ActivityOptions, type ActivityPage, type ActivityQuery } from './contract-activity'
import type { ActivityTarget } from './contract-tasks'
import { timeZoneOf } from './members'
import { changed, type ItemRef, type RoomWhat } from './realtime'
import { visibleRooms } from './rooms'
import { asPerson, forbidden, isFailure, roomScope, type Storage } from './scope'
import { folderLink, roomLink, targetScope, type TargetScope, type TargetType } from './targets'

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

// ---- The Aktivitas feed (phase 4) ----

const FEED_BATCH = 200

/** Days activity rows are kept (setting `ruangtim.activityDays`). */
export function activityDays(sql: SqlStorage): number {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.activityDays'").toArray()[0]
  const days = row ? Number(JSON.parse(row.value)) : ACTIVITY_LIMITS.days
  return Number.isInteger(days) && days >= 30 && days <= 3650 ? days : ACTIVITY_LIMITS.days
}

type FeedRow = {
  id: number; room_id: number; room_name: string; actor_id: number | null; actor_name: string | null; action: string; target_type: string
  target_id: number | null; summary: string; created_at: number
}

/** The item whose access decides who sees the row, `'room'` when the room's is enough, or null when it is gone. */
function itemOf(sql: SqlStorage, row: FeedRow): { type: TargetType; id: number } | 'room' | null {
  if (row.target_id === null) return 'room'
  switch (row.target_type) {
    case 'card': case 'post': case 'doc': case 'event': case 'checkin': return { type: row.target_type, id: row.target_id }
    case 'checklist': {
      const card = sql.exec<{ card_id: number }>('SELECT card_id FROM rt_checklists WHERE id = ?', row.target_id).toArray()[0]
      return card ? { type: 'card', id: card.card_id } : null
    }
    case 'file': {
      // Deleted files too: the line stays, with the access of what the file was on.
      const file = sql.exec<{ target_type: TargetType | null; target_id: number | null }>('SELECT target_type, target_id FROM rt_files WHERE id = ?', row.target_id).toArray()[0]
      if (!file) return null
      return file.target_type === null ? 'room' : { type: file.target_type, id: file.target_id! }
    }
    default: return 'room'
  }
}

/** Where a room-level line leads. */
function roomLevelLink(sql: SqlStorage, row: FeedRow): string {
  switch (row.target_type) {
    case 'folder': return folderLink(row.room_id, row.target_id)
    case 'file': {
      const file = sql.exec<{ folder_id: number | null }>('SELECT folder_id FROM rt_files WHERE id = ?', row.target_id).toArray()[0]
      return folderLink(row.room_id, file?.folder_id ?? null)
    }
    case 'list': case 'label': return roomLink(row.room_id, '/tugas')
    default: return row.action.startsWith('board.') ? roomLink(row.room_id, '/tugas') : roomLink(row.room_id)
  }
}

export function activityOptions(storage: Storage, userId: number): ActivityOptions | Failure {
  return asPerson(storage, userId, person => {
    if (!can(person.role, 'report.others')) return forbidden
    const people = storage.sql.exec<{ id: number; name: string }>('SELECT user_id AS id, full_name AS name FROM rt_members ORDER BY full_name COLLATE NOCASE').toArray()
    return { people, rooms: visibleRooms(storage.sql, person).map(room => ({ id: room.id, name: room.name, archived: room.archived })) }
  })
}

/**
 * The feed for leaders, newest first (by time, then id): rows of rooms they see whose item they may open (the same check as opening it),
 * filtered by period, feature, room, and person. Pengelolaan sees every room's rows. Rows without a room (files of
 * direct chats) are never shown.
 */
export function activityFeed(storage: Storage, userId: number, query: ActivityQuery): ActivityPage | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    if (!can(person.role, 'report.others')) return forbidden
    if (query.roomId !== null && isFailure(roomScope(sql, person, query.roomId))) return { error: 'Ruang tidak ditemukan.', status: 404 }
    const everything = can(person.role, 'room.seeAll') && can(person.role, 'secret.seeAll')
    const timeZone = timeZoneOf(sql)
    const where = ['a.room_id IS NOT NULL']
    const params: unknown[] = []
    if (!everything) { where.push('a.room_id IN (SELECT room_id FROM rt_room_members WHERE user_id = ?)'); params.push(person.id) }
    if (query.from && query.to) {
      where.push('a.created_at >= ? AND a.created_at < ?')
      params.push(dayStart(query.from, timeZone), dayStart(addDays(query.to, 1), timeZone))
    }
    if (query.roomId !== null) { where.push('a.room_id = ?'); params.push(query.roomId) }
    if (query.actorId !== null) { where.push('a.actor_id = ?'); params.push(query.actorId) }
    if (query.feature) {
      const prefixes = ACTIVITY_FEATURES[query.feature].prefixes
      where.push(`(${prefixes.map(() => "a.action LIKE ? ESCAPE '\\'").join(' OR ')})`)
      params.push(...prefixes.map(prefix => `${prefix.replace(/[\\%_]/g, char => `\\${char}`)}%`))
    }
    const names = new Map<number, string>()
    const personName = (id: number) => {
      if (!names.has(id)) names.set(id, sql.exec<{ full_name: string }>('SELECT full_name FROM rt_members WHERE user_id = ?', id).toArray()[0]?.full_name ?? 'mantan anggota')
      return names.get(id)!
    }
    const scopes = new Map<string, TargetScope | null>()
    const scopeOf = (item: { type: TargetType; id: number }) => {
      const key = `${item.type}:${item.id}`
      if (!scopes.has(key)) { const scope = targetScope(sql, person, item.type, item.id); scopes.set(key, isFailure(scope) ? null : scope) }
      return scopes.get(key)!
    }

    const lines: ActivityLine[] = []
    let cursor = query.before
    let scanned = 0
    let exhausted = false
    while (lines.length < ACTIVITY_LIMITS.page && scanned < ACTIVITY_LIMITS.scan) {
      const rows = sql.exec<FeedRow>(`SELECT a.id, a.room_id, r.name AS room_name, a.actor_id, m.full_name AS actor_name, a.action, a.target_type, a.target_id,
          a.summary, a.created_at
        FROM rt_activity a JOIN rt_rooms r ON r.id = a.room_id LEFT JOIN rt_members m ON m.user_id = a.actor_id
        WHERE ${[...where, ...(cursor === null ? [] : ['(a.created_at < ? OR (a.created_at = ? AND a.id < ?))'])].join(' AND ')}
        ORDER BY a.created_at DESC, a.id DESC LIMIT ${FEED_BATCH}`,
        ...params, ...(cursor === null ? [] : [cursor.at, cursor.at, cursor.id])).toArray()
      rows.forEach((row, index) => {
        if (lines.length >= ACTIVITY_LIMITS.page) return
        scanned++
        cursor = { at: row.created_at, id: row.id }
        // The last row of a short batch: nothing older is left.
        if (index === rows.length - 1 && rows.length < FEED_BATCH) exhausted = true
        const item = itemOf(sql, row)
        const scope = item && item !== 'room' ? scopeOf(item) : null
        if (!everything && item !== 'room' && scope === null) return
        const sentence = describeActivity(row.action, JSON.parse(row.summary) as Record<string, unknown>, personName)
        lines.push({
          id: row.id, at: row.created_at, action: row.action, ...sentence,
          actor: row.actor_id === null ? null : { id: row.actor_id, name: row.actor_name ?? 'mantan anggota' },
          room: { id: row.room_id, name: row.room_name },
          link: item === 'room' ? roomLevelLink(sql, row) : scope?.link ?? null,
        })
      })
      if (!rows.length) exhausted = true
      if (exhausted) break
    }
    return { lines, next: exhausted || cursor === null ? null : `${cursor.at}-${cursor.id}` }
  })
}
