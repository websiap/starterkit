// Sockets of a session (SPEC 9). Staff who watch get a row per change; a participant gets only what concerns their own
// attempt. A write notes what to tell while it has the records in hand, so watching reads nothing extra; `flush` sends it
// after the write. The handlers never write. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import type { AttemptEvent, WatchEvent } from './contract'

export const TAG = 'ujian'
const attemptTag = (id: number) => `a:${id}`, roomTag = (session: number) => `p:${session}`, staffTag = (session: number) => `w:${session}`
type Seat = { attempt: number; session: number } | { user: number; hash: string; session: number }
type Note = { attempt: number; event: () => AttemptEvent } | { room: number; event: () => AttemptEvent } | { staff: number; event: () => WatchEvent } | { drop: number }

// Per database: tests run several objects in one isolate. Writes wait for each other, so one list is enough.
const notes = new WeakMap<SqlStorage, Note[]>()
export function note(sql: SqlStorage, item: Note) { const list = notes.get(sql); if (list) list.push(item); else notes.set(sql, [item]) }
export const forgetNotes = (sql: SqlStorage) => { notes.delete(sql) }

const openOnes = (state: DurableObjectState, tag: string) => state.getWebSockets(tag).filter(socket => socket.readyState === WebSocket.OPEN)
const send = (socket: WebSocket, text: string) => { try { socket.send(text) } catch { /* closed meanwhile */ } }

export function flush({ sql, state }: Pick<RpcContext, 'sql' | 'state'>) {
  const list = notes.get(sql)
  notes.delete(sql)
  for (const item of list ?? []) {
    if ('drop' in item) { for (const socket of openOnes(state, attemptTag(item.drop))) { send(socket, JSON.stringify({ t: 'reload' } satisfies AttemptEvent)); socket.close(4000, 'reset') } continue }
    const sockets = openOnes(state, 'attempt' in item ? attemptTag(item.attempt) : 'room' in item ? roomTag(item.room) : staffTag(item.staff))
    if (!sockets.length) continue // nobody listens: the event is not even made
    const text = JSON.stringify(item.event())
    for (const socket of sockets) send(socket, text)
  }
}

const seatOf = (socket: WebSocket) => socket.deserializeAttachment() as Seat | null
function accept(state: DurableObjectState, seat: Seat, tags: string[], first: AttemptEvent | WatchEvent): Response {
  const pair = new WebSocketPair()
  pair[1].serializeAttachment(seat)
  state.acceptWebSocket(pair[1], [TAG, ...tags])
  send(pair[1], JSON.stringify(first))
  return new Response(null, { status: 101, webSocket: pair[0] })
}
const tellStaff = (state: DurableObjectState, session: number, event: WatchEvent) => { for (const socket of openOnes(state, staffTag(session))) send(socket, JSON.stringify(event)) }

export function seatParticipant(state: DurableObjectState, attempt: number, session: number, first: AttemptEvent): Response {
  for (const old of openOnes(state, attemptTag(attempt))) old.close(4002, 'baru') // the same browser again
  const response = accept(state, { attempt, session }, [attemptTag(attempt), roomTag(session)], first)
  tellStaff(state, session, { t: 'online', id: attempt, on: true })
  return response
}
export const seatStaff = (state: DurableObjectState, session: number, user: number, hash: string): Response => accept(state, { user, hash, session }, [staffTag(session)], online(state, session))

/** A phone that lost its network never says goodbye. Its page pings every 45 seconds, which the runtime answers and dates. */
const QUIET_MS = 110_000
export function online(state: DurableObjectState, session: number, now = Date.now()): WatchEvent {
  const ids = openOnes(state, roomTag(session)).flatMap(socket => {
    const seat = seatOf(socket), seen = state.getWebSocketAutoResponseTimestamp(socket)
    return seat && 'attempt' in seat && (!seen || now - seen.getTime() < QUIET_MS) ? [seat.attempt] : []
  })
  return { t: 'who', ids: [...new Set(ids)] }
}
export const reached = (state: DurableObjectState, to: { attempt: number } | { room: number }) => openOnes(state, 'attempt' in to ? attemptTag(to.attempt) : roomTag(to.room)).length

export function gone(state: DurableObjectState, socket: WebSocket) {
  const seat = seatOf(socket)
  if (seat && 'attempt' in seat && !openOnes(state, attemptTag(seat.attempt)).some(other => other !== socket)) tellStaff(state, seat.session, { t: 'online', id: seat.attempt, on: false })
}

/** Staff whose sign-in ended, or who may no longer watch, are let go. `may` reads the rules fresh. */
export function checkStaff(state: DurableObjectState, may: (user: number, hash: string, session: number) => boolean, only?: WebSocket) {
  for (const socket of only ? [only] : state.getWebSockets(TAG)) {
    const seat = seatOf(socket)
    if (seat && 'user' in seat && socket.readyState === WebSocket.OPEN && !may(seat.user, seat.hash, seat.session)) socket.close(4001, 'Tidak boleh')
  }
}
export function heard(state: DurableObjectState, socket: WebSocket) {
  const seat = seatOf(socket)
  if (seat && 'user' in seat && socket.readyState === WebSocket.OPEN) send(socket, JSON.stringify(online(state, seat.session)))
}
