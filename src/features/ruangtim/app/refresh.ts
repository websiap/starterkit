import type { Query, QueryClient } from '@tanstack/react-query'
import type { LiveEvent, RoomWhat } from '../realtime'
import type { Board, CardDetail } from '../contract-tasks'
import type { ConversationSummary } from '../contract-comm'

const root = '/api/ruangtim/'
const resource = (url: string) => url.slice(root.length).split('?', 1)[0]!
type Affected = (key: string, data: unknown) => boolean
const under = (key: string, path: string) => key === path || key.startsWith(`${path}/`)
const home = (key: string) => under(key, 'home')
const inbox = (key: string) => key === 'notifications' || key === 'home'
const feeds = (key: string) => key === 'activity' || key === 'search'
const reports = (key: string) => key === 'reports' || key === 'reports/team'
const details = /^(cards|posts|events|docs|checkins|checkin-answers)\//

function conversation(id?: number, roomId?: number | null): Affected {
  return key => key === 'conversations' || key === 'home' || key === 'search' ||
    (id ? under(key, `conversations/${id}`) : key.startsWith('conversations/')) ||
    (roomId === undefined ? /^rooms\/\d+\/summary$/.test(key) : key === `rooms/${roomId}/summary`)
}

/** A socket knows the room but not the item. A local edit often knows both. */
function room(what: RoomWhat, roomId?: number, id?: number): Affected {
  if (what === 'chat') return conversation(undefined, roomId)
  const item = what === 'room' ? '' : what.slice(0, -1)
  return (key, data) => {
    if (home(key) || feeds(key)) return true
    if (what === 'room' && (key === 'me' || key === 'rooms' || key === 'tugas-saya' || key === 'events' ||
      under(key, 'conversations') || under(key, 'reports') || key === 'activity/options' || key === 'notifications' || key.startsWith('access/'))) return true
    if (what === 'cards' && (key === 'rooms' || key === 'tugas-saya' || reports(key))) return true
    if (what === 'events' && key === 'events') return true
    if (what === 'checkins' && key.startsWith('checkin-answers/')) return true
    if (key.startsWith('rooms/')) {
      const [, number, part] = key.split('/')
      if (roomId && number !== String(roomId)) return false
      return what === 'room' || part === 'summary' || (what === 'cards' ? part === 'board' || part === 'archive' : part === what)
    }
    if (what === 'room' ? !details.test(key) : !key.startsWith(`${what}/`)) {
      return under(key, id ? `access/${item}/${id}` : `access/${item}`)
    }
    if (id) return under(key, `${what}/${id}`)
    const owner = (data as { roomId?: number } | undefined)?.roomId
    return !roomId || !owner || owner === roomId
  }
}

const people: Affected = key => key === 'people' || key === 'me' || key === 'rooms' || /^rooms\/\d+(\/(summary|posts|docs|events|checkins))?$/.test(key) ||
  details.test(key) || under(key, 'access') || under(key, 'conversations') || under(key, 'reports') || under(key, 'activity') || inbox(key) || home(key) || key === 'events'

export function fromSocket(event: Exclude<LiveEvent, { t: 'presence' | 'ready' }>): Affected {
  switch (event.t) {
    case 'room': return room(event.what, event.roomId)
    case 'conversation': return conversation(event.id, event.roomId)
    case 'notifications': return inbox
    case 'people': return people
    case 'me': return room('room')
  }
}

/** Capture scope before a write can remove or move its target. Unknown parents widen only the affected feature. */
export function fromWrite(client: QueryClient, url: string, body: unknown): Affected {
  if (!url.startsWith(root)) return () => true
  const [kind, raw, action] = resource(url).split('/')
  const id = Number(raw) || undefined
  const input = body as { roomId?: number; listId?: number; targetType?: string; targetId?: number; sourceMessageId?: number } | undefined
  const detail = (what: RoomWhat, itemId?: number) => {
    const data = itemId && client.getQueryData<{ roomId: number }>([`${root}${what}/${itemId}`])
    return room(what, data ? data.roomId : input?.roomId, itemId)
  }
  const chat = (chatId?: number) => {
    const info = client.getQueryData<ConversationSummary[]>([`${root}conversations`])?.find(c => c.id === chatId)
    return conversation(chatId, info?.roomId)
  }
  const comments: Affected = key => key.endsWith('/comments') || key === 'home' || feeds(key) || details.test(key) || /^rooms\/\d+\/(board|posts|docs|events|checkins)$/.test(key)
  const files: Affected = key => details.test(key) || /^rooms\/\d+\/(board|docs|summary)$/.test(key) || feeds(key) || key === 'tugas-saya'
  if (kind === 'cheers' || (kind === 'files' && input?.targetType)) {
    switch (input?.targetType) {
      case 'message': return chat()
      case 'comment': return key => key.endsWith('/comments')
      case 'file': return files
      case 'card': return detail('cards', input.targetId)
      case 'checklist_item': return room('cards')
      case 'post': return detail('posts', input.targetId)
      case 'doc': return detail('docs', input.targetId)
      case 'event': return detail('events', input.targetId)
      case 'checkin_answer': return room('checkins')
      case 'room': return room('docs', input.targetId)
      case 'folder': return room('docs')
    }
  }
  if (action === 'seen' || (action === 'read' && kind !== 'conversations' && kind !== 'posts')) return inbox
  if (kind === 'notifications') return inbox
  if (kind === 'home') return key => inbox(key) || key.startsWith('posts/') || key.endsWith('/posts')
  if (kind === 'me') return people
  if (kind === 'calendar-feed') return key => key === kind
  if (kind === 'access') return key => key === resource(url) || under(key, `${raw}s/${action}`) || key === 'activity'
  if (kind === 'rooms') return room(action === 'labels' || action === 'lists' || action === 'template' ? 'cards' : 'room', id)
  if ((kind === 'messages' && action === 'task') || input?.sourceMessageId) {
    const also = room(kind === 'posts' ? 'posts' : 'cards')
    const messages = chat()
    return (key, data) => also(key, data) || messages(key, data)
  }
  if (kind === 'messages' || kind === 'conversations') {
    const messages = chat(kind === 'conversations' ? id : undefined)
    return (key, data) => messages(key, data) || (key === 'notifications' && kind === 'conversations' && !!id)
  }
  if (kind === 'comments') return comments
  if (kind === 'files') return files
  if (kind === 'folders') return room('docs', input?.roomId)
  if (kind === 'checklists' || kind === 'checklist-items') {
    for (const [, card] of client.getQueriesData<CardDetail>({ predicate: q => /^\/api\/ruangtim\/cards\/\d+$/.test(String(q.queryKey[0])) })) {
      if (card?.checklists.some(list => kind === 'checklists' ? list.id === id : list.items.some(row => row.id === id))) return room('cards', card.roomId, card.id)
    }
    return room('cards')
  }
  if (kind === 'lists' || (kind === 'cards' && input?.listId)) {
    const listId = input?.listId ?? id
    const source = id && kind === 'cards' ? client.getQueryData<CardDetail>([`${root}cards/${id}`])?.roomId : undefined
    for (const [key, board] of client.getQueriesData<Board>({ predicate: q => /^\/api\/ruangtim\/rooms\/\d+\/board$/.test(String(q.queryKey[0])) })) {
      if (!board?.lists.some(list => list.id === listId)) continue
      const target = Number(resource(String(key[0])).split('/')[1])
      if ((source && source !== target) || (action === 'move' && !source && !board.cards.some(card => card.id === id))) break
      return room('cards', target, kind === 'cards' && action === 'move' ? id : undefined)
    }
    return room('cards')
  }
  if (kind === 'checkin-answers' || kind === 'checkin-rounds') {
    const changed = room('checkins')
    return (key, data) => key === 'notifications' || changed(key, data)
  }
  if (kind === 'cards' || kind === 'events' || kind === 'posts' || kind === 'docs' || kind === 'checkins') {
    const affected = detail(kind, id)
    return (key, data) => affected(key, data) || (key === 'notifications' && (action === 'comments' || action === 'read'))
  }
  return () => true
}

/** Batch a write and its socket echo. If a GET was already underway, one trailing read covers all later events. */
export function refreshQueue(client: QueryClient) {
  const pending = new Set<Query>()
  const trailing = new WeakSet<Query>()
  const writing = new Set<{ affected: Affected }>()
  let scheduled = false
  function refresh(query: Query) {
    if (client.getQueryCache().get(query.queryHash) !== query) return
    if (query.state.fetchStatus === 'fetching' && query.promise) {
      if (trailing.has(query)) return
      trailing.add(query)
      const again = () => { trailing.delete(query); refresh(query) }
      void query.promise.then(again, again)
      return
    }
    query.invalidate()
    if (query.isActive()) void query.fetch().catch(() => {})
  }
  function schedule() {
    if (scheduled || !pending.size) return
    scheduled = true
    setTimeout(() => {
      scheduled = false
      for (const query of pending) {
        const key = resource(String(query.queryKey[0]))
        // A socket event can beat the HTTP response by a whole network round trip. Don't guess which user
        // caused it: hold just the overlap and read after the last matching write, even if the write failed.
        let held = false
        for (const op of writing) if (op.affected(key, query.state.data)) { held = true; break }
        if (held) continue
        pending.delete(query)
        refresh(query)
      }
    }, 20)
  }
  function enqueue(affected: Affected) {
    for (const query of client.getQueryCache().getAll()) {
      const url = query.queryKey[0]
      if (typeof url === 'string' && url.startsWith(root) && affected(resource(url), query.state.data)) pending.add(query)
    }
    schedule()
  }
  function begin(affected: Affected) {
    const op = { affected }
    writing.add(op)
    // A stalled upload must not hide incoming changes indefinitely.
    const release = setTimeout(() => { writing.delete(op); schedule() }, 1500)
    return (success: boolean) => {
      clearTimeout(release)
      writing.delete(op)
      if (success) enqueue(affected)
      else schedule()
    }
  }
  function clear() {
    pending.clear()
    writing.clear()
  }
  return { enqueue, begin, clear }
}
