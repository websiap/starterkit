// In-app notifications (SPEC "Notifications"): written in the same transaction as the change they report, only for
// people who may see the item and have not turned that kind off. The bell hears about them through the socket. Runs
// inside the Durable Object.
import type { Failure, NotificationKind, Ok } from './contract'
import { COMM_LIMITS, type Notification, type NotificationPage, type ReadSelection } from './contract-comm'
import { prefsOf } from './members'
import { personOf } from './person'
import { changed } from './realtime'
import { cardLink, targetScope, type TargetType } from './targets'
import { asPerson, isFailure, roomScope, type Storage } from './scope'

type NotifyTarget = TargetType | 'room'

export type NotifyInput = {
  kind: NotificationKind
  userIds: Iterable<number | null>
  /** Who did it; null for the scheduler (reminders, rounds), which tells everyone, the item's author included. */
  actorId: number | null
  targetType: NotifyTarget
  targetId: number
  roomId: number | null
  link: string
  /** `name` of the item; `content` of a cheer; `text`: a short quote (or, for reminders, when: "1 jam lagi"). */
  summary: { name: string; content?: string; text?: string; system?: boolean }
}

/** Whether `userId` still sees what a notification points at. */
function sees(sql: SqlStorage, userId: number, type: NotifyTarget, id: number): boolean {
  const person = personOf(sql, userId)
  if (isFailure(person)) return false
  return !isFailure(type === 'room' ? roomScope(sql, person, id) : targetScope(sql, person, type, id))
}

/** Notifies each person once (never the actor), when they may see the target and want this kind. */
export function notify(sql: SqlStorage, input: NotifyInput, at = Date.now()) {
  const people = new Set([...input.userIds].filter((id): id is number => id !== null && id !== input.actorId))
  for (const userId of people) {
    if (prefsOf(sql, userId).muted.includes(input.kind)) continue
    if (!sees(sql, userId, input.targetType, input.targetId)) continue
    // Direct messages: one unread line per conversation, moved to the top.
    if (input.kind === 'direct') {
      const open = sql.exec<{ id: number }>(`SELECT id FROM rt_notifications WHERE user_id = ? AND kind = 'direct' AND target_type = ? AND target_id = ? AND read_at IS NULL`,
        userId, input.targetType, input.targetId).toArray()[0]
      if (open) sql.exec('DELETE FROM rt_notifications WHERE id = ?', open.id)
    }
    sql.exec(`INSERT INTO rt_notifications (user_id, kind, actor_id, target_type, target_id, room_id, link, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, userId, input.kind, input.actorId, input.targetType, input.targetId, input.roomId, input.link,
    JSON.stringify(input.actorId === null ? { ...input.summary, system: true } : input.summary), at)
    changed(sql, { t: 'notifications', userId })
  }
}

/** Marks the notifications about a target read for a person (opening the item answers them). */
export function readNotificationsOf(sql: SqlStorage, userId: number, targets: { type: NotifyTarget; id: number }[], at = Date.now()) {
  let count = 0
  for (const target of targets) {
    count += sql.exec('UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND target_type = ? AND target_id = ? AND read_at IS NULL RETURNING id',
      at, userId, target.type, target.id).toArray().length
  }
  if (count) changed(sql, { t: 'notifications', userId })
}

export function notificationLine(kind: NotificationKind, actor: string, summary: NotifyInput['summary']): string {
  const name = `“${summary.name}”`
  // Made by the scheduler: a recurring card's new copy.
  if (summary.system && kind === 'assigned') return `Tugas berulang untukmu: ${name}`
  switch (kind) {
    case 'assigned': return `${actor} menambahkanmu ke ${name}`
    case 'mention': return `${actor} menyebutmu di ${name}`
    case 'comment': return `${actor} mengomentari ${name}`
    case 'reply': return `${actor} membalas komentarmu di ${name}`
    case 'cheer': return `${actor} memberi ${summary.content ?? 'cheers'} untuk ${name}`
    case 'direct': return `${actor} mengirim pesan pribadi${summary.text ? `: ${summary.text}` : ''}`
    case 'post': return `${actor} mengumumkan ${name}`
    case 'room': return `${actor} menambahkanmu ke ruang ${name}`
    case 'event': return `${actor} mengundangmu ke ${name}${summary.text ? ` (${summary.text})` : ''}`
    case 'event_reminder': return `${name} ${summary.text ?? 'segera dimulai'}`
    case 'checkin': return `Pertanyaan menunggu jawabanmu: ${name}`
    case 'due': return `${name} ${summary.text ?? 'mendekati tenggat'}`
  }
}

type Row = {
  id: number; kind: NotificationKind; actor_id: number | null; actor: string | null; target_type: NotifyTarget; target_id: number; link: string
  summary: string; created_at: number; read_at: number | null; room_name: string | null; card_room: number | null
}

/** My notifications, newest first (only those whose item I still see); `before` pages back. */
export function listNotifications(storage: Storage, userId: number, unreadOnly: boolean, before: number | null): NotificationPage | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const rows = sql.exec<Row>(`SELECT n.id, n.kind, n.actor_id, m.full_name AS actor, n.target_type, n.target_id, n.link, n.summary, n.created_at, n.read_at,
        r.name AS room_name, (SELECT room_id FROM rt_cards WHERE n.target_type = 'card' AND id = n.target_id) AS card_room
      FROM rt_notifications n LEFT JOIN rt_members m ON m.user_id = n.actor_id LEFT JOIN rt_rooms r ON r.id = n.room_id
      WHERE n.user_id = ? ${unreadOnly ? 'AND n.read_at IS NULL' : ''} ${before ? 'AND n.id < ?' : ''}
      ORDER BY n.id DESC LIMIT ?`, ...[person.id, ...(before ? [before] : []), COMM_LIMITS.notificationsPage + 1]).toArray()
    const items: Notification[] = []
    for (const row of rows.slice(0, COMM_LIMITS.notificationsPage)) {
      if (!(row.target_type === 'room' ? !isFailure(roomScope(sql, person, row.target_id)) : !isFailure(targetScope(sql, person, row.target_type, row.target_id)))) continue
      const summary = JSON.parse(row.summary) as NotifyInput['summary']
      const actor = row.actor_id === null ? 'Mantan anggota' : row.actor ?? 'Seseorang'
      items.push({
        id: row.id, kind: row.kind, actor: row.actor_id === null ? null : { id: row.actor_id, fullName: actor }, text: notificationLine(row.kind, actor, summary),
        // A card may have moved to another room since.
        link: row.card_room !== null ? cardLink(row.card_room, row.target_id) : row.link,
        roomName: row.room_name, createdAt: row.created_at, read: row.read_at !== null,
      })
    }
    return { items, through: rows[0]?.id ?? 0, unread: sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_notifications WHERE user_id = ? AND read_at IS NULL', person.id).one().n, hasMore: rows.length > COMM_LIMITS.notificationsPage }
  })
}

/** Marks some of my notifications read, or all of them. */
export function markNotificationsRead(storage: Storage, userId: number, ids: ReadSelection): Ok | Failure {
  return asPerson(storage, userId, person => {
    const at = Date.now()
    if (ids === 'all') storage.sql.exec('UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', at, person.id)
    else if ('through' in ids) storage.sql.exec('UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id <= ?', at, person.id, ids.through)
    else storage.sql.exec(`UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(', ')})`, at, person.id, ...ids)
    changed(storage.sql, { t: 'notifications', userId: person.id })
    return { success: true }
  })
}
