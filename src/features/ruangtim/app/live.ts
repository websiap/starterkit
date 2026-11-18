// The live socket in the browser (SPEC "Realtime"): one per tab, opened by the layout. Events only say what changed;
// this file turns them into query invalidations, so every page refetches through the API. Reconnects with backoff
// and refetches what is shown after a reconnect. Also keeps who is online and the unread notification count.
import { useEffect, useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import type { LiveEvent } from '../realtime'
import { ME } from './me'

export type LiveStatus = 'connecting' | 'online' | 'offline' | 'ended'

type State = { status: LiveStatus; online: ReadonlySet<number>; unread: number | null }

let state: State = { status: 'connecting', online: new Set(), unread: null }
const listeners = new Set<() => void>()
function set(change: Partial<State>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }

export const useLiveStatus = () => useSyncExternalStore(subscribe, () => state.status)
export const useOnline = () => useSyncExternalStore(subscribe, () => state.online)
/** Unread notifications pushed by the socket (null until the first push; the bell's query has the first value). */
export const useLiveUnread = () => useSyncExternalStore(subscribe, () => state.unread)

const startsWith = (...prefixes: string[]) => (query: { queryKey: readonly unknown[] }) => {
  const key = String(query.queryKey[0])
  return prefixes.some(prefix => key.startsWith(prefix))
}
const refetch = (...prefixes: string[]) => void queryClient.invalidateQueries({ predicate: startsWith(...prefixes) })

/** Listeners of conversations (an open chat reloads its messages). */
const conversationListeners = new Set<(id: number) => void>()
export function onConversation(listener: (id: number) => void) {
  conversationListeners.add(listener)
  return () => { conversationListeners.delete(listener) }
}

function handle(event: LiveEvent) {
  switch (event.t) {
    case 'ready':
      set({ status: 'online', online: new Set(event.online) })
      return
    case 'presence': {
      const online = new Set(state.online)
      if (event.online) online.add(event.userId)
      else online.delete(event.userId)
      set({ online })
      return
    }
    case 'room': {
      const room = `/api/ruangtim/rooms/${event.roomId}`
      if (event.what === 'room') refetch(room, ME, '/api/ruangtim/rooms?', '/api/ruangtim/rooms')
      else if (event.what === 'cards') refetch(`${room}/board`, `${room}/archive`, `${room}/summary`, '/api/ruangtim/cards/', '/api/ruangtim/tugas-saya', '/api/ruangtim/home')
      else refetch(`${room}/${event.what}`, `${room}/summary`, '/api/ruangtim/posts/', '/api/ruangtim/docs/', '/api/ruangtim/events', '/api/ruangtim/checkins/', '/api/ruangtim/home')
      return
    }
    case 'conversation':
      for (const listener of conversationListeners) listener(event.id)
      refetch('/api/ruangtim/conversations', '/api/ruangtim/home', ...(event.roomId ? [`/api/ruangtim/rooms/${event.roomId}/summary`] : []))
      return
    case 'me':
      refetch(ME, '/api/ruangtim/rooms', '/api/ruangtim/home', '/api/ruangtim/tugas-saya')
      return
    case 'people':
      refetch('/api/ruangtim/people', ME, '/api/ruangtim/rooms/')
      return
    case 'notifications':
      set({ unread: event.unread })
      refetch('/api/ruangtim/notifications', '/api/ruangtim/home')
      return
  }
}

const PING_MS = 30_000
const MAX_DELAY_MS = 30_000

/** Opens the socket while the layout is mounted. */
export function useLive(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let socket: WebSocket | undefined
    let retry: number | undefined
    let ping: number | undefined
    let attempts = 0
    let connectedBefore = false

    const connect = () => {
      set({ status: 'connecting' })
      const url = new URL('/api/ruangtim/live', window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => {
        attempts = 0
        // After a gap, whatever is on screen may be stale.
        if (connectedBefore) void queryClient.invalidateQueries()
        connectedBefore = true
        ping = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, PING_MS)
      }
      socket.onmessage = message => {
        if (message.data === 'pong') return
        try { handle(JSON.parse(String(message.data)) as LiveEvent) } catch { /* not ours */ }
      }
      socket.onerror = () => socket?.close()
      socket.onclose = event => {
        window.clearInterval(ping)
        if (stopped) return
        set({ online: new Set() })
        if (event.code === 4001) {
          set({ status: 'ended' })
          void queryClient.invalidateQueries({ queryKey: [ME] })
          return
        }
        set({ status: 'offline' })
        // 1 s, 2 s, 4 s … up to 30 s, with jitter; at once when the tab comes back.
        const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempts++) * (0.75 + Math.random() / 2)
        retry = window.setTimeout(connect, delay)
      }
    }
    const wake = () => {
      if (document.visibilityState !== 'visible' || stopped) return
      if (socket?.readyState === WebSocket.CLOSED && state.status !== 'ended') {
        window.clearTimeout(retry)
        connect()
      }
    }
    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      stopped = true
      window.clearTimeout(retry)
      window.clearInterval(ping)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      socket?.close()
    }
  }, [enabled])
}
