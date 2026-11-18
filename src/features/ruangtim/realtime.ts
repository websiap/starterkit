// Live updates (SPEC "Realtime"): one WebSocket per open tab, tagged `ruangtim` and `u:<userId>`. Sockets only receive
// short change events, never contents; the page refetches through the API, which applies the access rules. Writes
// record what they changed with `changed`; `afterWrite` sends each socket the events its user may see. The socket
// handlers never write. Runs inside the Durable Object.
import { canSeeRoom, type CompanyRole } from './access'

/** What changed in a room; the client refetches that part. `room` = settings, members, the room itself. */
export type RoomWhat = 'room' | 'cards' | 'chat' | 'posts' | 'events' | 'checkins' | 'docs'

/** An item whose visibility narrows the room's (a secret card): only those who see it are told. */
export type ItemRef = { type: 'card' | 'post' | 'doc' | 'event' | 'checkin'; id: number }

/** A change recorded by a write, before it is filtered and sent. */
export type Change =
  | { t: 'room'; roomId: number; what: RoomWhat; item?: ItemRef }
  | { t: 'conversation'; id: number }
  /** The person's own rooms, role, or account changed (sidebar, Akses). */
  | { t: 'user'; userId: number }
  /** The company's people changed (names, roles, who is active). */
  | { t: 'people' }
  | { t: 'notifications'; userId: number }

/** What a socket receives. */
export type LiveEvent =
  | { t: 'room'; roomId: number; what: RoomWhat }
  | { t: 'conversation'; id: number; roomId: number | null }
  | { t: 'me' }
  | { t: 'people' }
  | { t: 'notifications'; unread: number }
  | { t: 'presence'; userId: number; online: boolean }
  | { t: 'ready'; online: number[] }

export const SOCKET_TAG = 'ruangtim'
const userTag = (userId: number) => `u:${userId}`

type Attachment = { hash: string; userId: number }

// Changes recorded by the write that is running, per database (tests run several objects in one isolate). Writes are
// serialized by the write lock, so one list per database is enough.
const pending = new WeakMap<SqlStorage, Change[]>()

/** Records a change for the sockets; sent after the write method returns. Call inside the write's transaction. */
export function changed(sql: SqlStorage, change: Change) {
  const list = pending.get(sql)
  if (list) list.push(change)
  else pending.set(sql, [change])
}

/** How many changes are recorded; `forget(sql, mark)` drops those recorded after (a transaction that threw). */
export const pendingMark = (sql: SqlStorage) => pending.get(sql)?.length ?? 0
export function forget(sql: SqlStorage, mark: number) {
  pending.get(sql)?.splice(mark)
}

/** The user of a session that may still use the app, or null (signed out, expired, deactivated, must change password). */
export function activeSession(sql: SqlStorage, hash: string | null): number | null {
  if (!hash) return null
  return sql.exec<{ id: number }>(`SELECT u.id FROM auth_sessions s JOIN users u ON u.id = s.user_id JOIN rt_members m ON m.user_id = u.id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.must_change_password = 0`, hash, Date.now()).toArray()[0]?.id ?? null
}

const openSockets = (state: DurableObjectState, tag = SOCKET_TAG) => state.getWebSockets(tag).filter(socket => socket.readyState === WebSocket.OPEN)

/** The people with at least one open socket. */
export function onlineUsers(state: DurableObjectState): number[] {
  const ids = new Set<number>()
  for (const socket of openSockets(state)) {
    const attachment = socket.deserializeAttachment() as Attachment | null
    if (attachment) ids.add(attachment.userId)
  }
  return [...ids]
}

function send(socket: WebSocket, event: LiveEvent) {
  try { socket.send(JSON.stringify(event)) } catch { /* closed meanwhile */ }
}

function broadcast(state: DurableObjectState, event: LiveEvent, except?: WebSocket) {
  for (const socket of openSockets(state)) if (socket !== except) send(socket, event)
}

/** Accepts a WebSocket for the session `hash`; answers 401 when it cannot use the app. */
export function connect(state: DurableObjectState, sql: SqlStorage, hash: string | null): Response {
  const userId = activeSession(sql, hash)
  if (!userId || !hash) return Response.json({ error: 'Silakan login.' }, { status: 401 })
  const wasOnline = openSockets(state, userTag(userId)).length > 0
  const pair = new WebSocketPair()
  pair[1].serializeAttachment({ hash, userId } satisfies Attachment)
  state.acceptWebSocket(pair[1], [SOCKET_TAG, userTag(userId)])
  send(pair[1], { t: 'ready', online: onlineUsers(state) })
  if (!wasOnline) broadcast(state, { t: 'presence', userId, online: true }, pair[1])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** A closed socket: tells the others when its person has no socket left. */
export function disconnect(state: DurableObjectState, socket: WebSocket) {
  const attachment = socket.deserializeAttachment() as Attachment | null
  if (!attachment) return
  const left = openSockets(state, userTag(attachment.userId)).filter(other => other !== socket)
  if (!left.length) broadcast(state, { t: 'presence', userId: attachment.userId, online: false }, socket)
}

/** A message from the page (only pings, answered by the runtime): re-check the session. */
export function receive(sql: SqlStorage, socket: WebSocket) {
  const attachment = socket.deserializeAttachment() as Attachment | null
  if (!attachment || activeSession(sql, attachment.hash) !== attachment.userId) socket.close(4001, 'Sesi berakhir')
}

type Viewer = { role: CompanyRole; rooms: Set<number> }

/** Sends the recorded changes to the sockets whose user may see them; closes sockets whose session ended. */
export function flush(state: DurableObjectState, sql: SqlStorage, checkSessions = false) {
  const changes = pending.get(sql) ?? []
  pending.delete(sql)
  if (!changes.length && !checkSessions) return
  const sockets = openSockets(state)
  if (!sockets.length) return

  const viewers = new Map<number, Viewer | null>()
  const viewer = (userId: number): Viewer | null => {
    if (viewers.has(userId)) return viewers.get(userId)!
    const role = sql.exec<{ role: CompanyRole }>('SELECT role FROM rt_members WHERE user_id = ?', userId).toArray()[0]?.role
    const found = role ? { role, rooms: new Set(sql.exec<{ room_id: number }>('SELECT room_id FROM rt_room_members WHERE user_id = ?', userId).toArray().map(row => row.room_id)) } : null
    viewers.set(userId, found)
    return found
  }
  const items = new Map<string, Set<number> | null>()
  /** Who may see a secret item (null: the item is not secret, its room decides). */
  const itemAudience = (item: ItemRef): Set<number> | null => {
    const key = `${item.type}:${item.id}`
    if (!items.has(key)) items.set(key, secretAudience(sql, item))
    return items.get(key)!
  }
  const conversations = new Map<number, { roomId: number | null; people: number[] } | null>()
  const conversation = (id: number) => {
    if (!conversations.has(id)) {
      const row = sql.exec<{ room_id: number | null; user_a: number | null; user_b: number | null }>('SELECT room_id, user_a, user_b FROM rt_conversations WHERE id = ?', id).toArray()[0]
      conversations.set(id, row ? { roomId: row.room_id, people: [row.user_a, row.user_b].filter((user): user is number => user !== null) } : null)
    }
    return conversations.get(id)!
  }
  const unread = new Map<number, number>()
  const unreadOf = (userId: number) => {
    if (!unread.has(userId)) unread.set(userId, unreadNotifications(sql, userId))
    return unread.get(userId)!
  }

  // One event per distinct change.
  const unique = [...new Map(changes.map(change => [JSON.stringify(change), change])).values()]
  const sessions = new Map<string, number | null>()
  for (const socket of sockets) {
    const attachment = socket.deserializeAttachment() as Attachment | null
    if (!attachment) continue
    if (!sessions.has(attachment.hash)) sessions.set(attachment.hash, activeSession(sql, attachment.hash))
    if (sessions.get(attachment.hash) !== attachment.userId) { socket.close(4001, 'Sesi berakhir'); continue }
    const me = viewer(attachment.userId)
    if (!me) { socket.close(4001, 'Sesi berakhir'); continue }
    for (const change of unique) {
      const event = eventFor(change, attachment.userId, me, itemAudience, conversation, unreadOf)
      if (event) send(socket, event)
    }
  }
}

function eventFor(change: Change, userId: number, me: Viewer, itemAudience: (item: ItemRef) => Set<number> | null,
  conversation: (id: number) => { roomId: number | null; people: number[] } | null, unreadOf: (userId: number) => number): LiveEvent | null {
  switch (change.t) {
    case 'room': {
      if (!canSeeRoom(me.role, me.rooms.has(change.roomId))) return null
      if (change.item && !canSeeSecret(me.role)) {
        const audience = itemAudience(change.item)
        if (audience && !audience.has(userId)) return null
      }
      return { t: 'room', roomId: change.roomId, what: change.what }
    }
    case 'conversation': {
      const found = conversation(change.id)
      if (!found) return null
      // Direct messages: only the two people, never Pengelolaan.
      if (found.roomId === null) return found.people.includes(userId) ? { t: 'conversation', id: change.id, roomId: null } : null
      return canSeeRoom(me.role, me.rooms.has(found.roomId)) ? { t: 'conversation', id: change.id, roomId: found.roomId } : null
    }
    case 'user': return change.userId === userId ? { t: 'me' } : null
    case 'people': return { t: 'people' }
    case 'notifications': return change.userId === userId ? { t: 'notifications', unread: unreadOf(userId) } : null
  }
}

const canSeeSecret = (role: CompanyRole) => role === 'owner' || role === 'admin'

/**
 * Who may see a secret item besides Pengelolaan, or null when it is not secret (or gone: then its room decides). The
 * same rules as the item's scope: a card's members, a post's recipients and author, a document's author, an event's
 * participants and author, a check-in's recipients and author.
 */
function secretAudience(sql: SqlStorage, item: ItemRef): Set<number> | null {
  const table = { card: 'rt_cards', post: 'rt_posts', doc: 'rt_docs', event: 'rt_events', checkin: 'rt_checkins' }[item.type]
  const row = sql.exec<{ secret: number; created_by: number | null }>(`SELECT secret, created_by FROM ${table} WHERE id = ?`, item.id).toArray()[0]
  if (!row || row.secret !== 1) return null
  const people = new Set<number>()
  if (item.type !== 'card' && row.created_by !== null) people.add(row.created_by)
  const members = item.type === 'card' ? 'SELECT user_id FROM rt_card_members WHERE card_id = ?'
    : item.type === 'post' ? 'SELECT user_id FROM rt_post_recipients WHERE post_id = ?'
    : item.type === 'event' ? 'SELECT user_id FROM rt_event_participants WHERE event_id = ?'
    : item.type === 'checkin' ? 'SELECT user_id FROM rt_checkin_recipients WHERE checkin_id = ?'
    : null
  if (members) for (const member of sql.exec<{ user_id: number }>(members, item.id).toArray()) people.add(member.user_id)
  return people
}

export const unreadNotifications = (sql: SqlStorage, userId: number): number =>
  sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_notifications WHERE user_id = ? AND read_at IS NULL', userId).one().n
