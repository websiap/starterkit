import { useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import { PING, PONG, type LiveMessage } from '@/features/gb/live/contract'

// One WebSocket per tab to /api/live. A change notice refetches the affected merchant's queries that are on
// screen; polling in the lists stays as a slow fallback (isLiveConnected) for when the socket is down.

let connected = false
let started = false
let attempt = 0
const listeners = new Set<() => void>()

function setConnected(value: boolean) {
  connected = value
  for (const listener of listeners) listener()
}

export const isLiveConnected = () => connected

/** True while change notices arrive by WebSocket. */
export const useLiveConnected = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => connected)

const keyOf = (queryKey: readonly unknown[]) => typeof queryKey[0] === 'string' ? queryKey[0] : ''

function apply(message: LiveMessage) {
  if (message.type !== 'changed') return
  const merchants = Object.keys(message.merchants)
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) => {
      const key = keyOf(queryKey)
      return key === '/api/admin/merchants' || key.startsWith('/api/admin/bridge') || (merchants.length > 0 && key.startsWith('/api/admin/invoices')) || (message.gobiz === true && key === '/api/admin/gobiz') || merchants.some((id) => key.startsWith(`/api/admin/merchants/${id}`))
    },
  })
}

function connect() {
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`)
  let ping: ReturnType<typeof setInterval> | undefined
  socket.onopen = () => {
    attempt = 0
    setConnected(true)
    void queryClient.invalidateQueries() // catch up on anything that changed while disconnected
    ping = setInterval(() => { if (socket.readyState === WebSocket.OPEN) socket.send(PING) }, 30_000)
  }
  socket.onmessage = (event) => {
    if (event.data === PONG) return
    try { apply(JSON.parse(event.data as string) as LiveMessage) } catch { /* ignore malformed */ }
  }
  socket.onclose = () => {
    clearInterval(ping)
    setConnected(false)
    setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++)) // 1 s, 2 s, 4 s … up to 30 s
  }
}

/** Starts live updates for this tab (once). Call from an SPA entry. */
export function startLive() {
  if (started || typeof WebSocket === 'undefined') return
  started = true
  connect()
}
