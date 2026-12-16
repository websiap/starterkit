// One socket per tab. Only the authenticated HTTP API returns item contents.
import { useEffect, useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import type { LiveEvent } from '../realtime'
import type { NotificationPage } from '../contract-comm'
import { NOTIFICATIONS, reads } from './comm'
import { endSession } from './offline'
import { fromSocket } from './refresh'
import { refresh } from './write'

export type LiveStatus = 'connecting' | 'online' | 'offline' | 'ended'

type State = { status: LiveStatus; online: ReadonlySet<number> }

let state: State = { status: 'connecting', online: new Set() }
const listeners = new Set<() => void>()
function set(change: Partial<State>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }

export const useLiveStatus = () => useSyncExternalStore(subscribe, () => state.status)
export const useOnline = () => useSyncExternalStore(subscribe, () => state.online)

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
    case 'notifications':
      if (!reads.snapshot().length) queryClient.setQueryData<NotificationPage>([NOTIFICATIONS], old => old && { ...old, unread: event.unread })
  }
  refresh.enqueue(fromSocket(event))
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
        // After a gap, whatever is on screen may be stale.
        if (connectedBefore || attempts > 0) refresh.enqueue(() => true)
        connectedBefore = true
        attempts = 0
        ping = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, PING_MS)
      }
      socket.onmessage = message => {
        if (stopped || message.data === 'pong') return
        try { handle(JSON.parse(String(message.data)) as LiveEvent) } catch { /* not ours */ }
      }
      socket.onerror = () => socket?.close()
      socket.onclose = event => {
        window.clearInterval(ping)
        if (stopped) return
        set({ online: new Set() })
        if (event.code === 4001) {
          set({ status: 'ended' })
          void endSession().finally(() => location.replace('/login'))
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
