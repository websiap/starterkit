import { useEffect, useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import { PING, PONG, type LiveKind, type LiveNotice } from '../contract'

// One WebSocket per tab for the outlet in the URL. A notice says which kinds of data changed at that outlet and the
// affected queries refetch through the normal API (no data travels over the socket). While the socket is down, screens
// fall back to slow polling (useFallbackInterval) and the top bar says so.

const listeners = new Set<() => void>()
let connected = false
function setConnected(value: boolean) { connected = value; for (const listener of listeners) listener() }

/** True while change notices arrive over the WebSocket. */
export const useLiveConnected = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => connected)

/** Slow polling, only while the socket is down. Pass it as `refetchInterval`; hidden tabs do not poll. */
export const FALLBACK_MS = 30_000
export function useFallbackInterval(): number | false { return useLiveConnected() ? false : FALLBACK_MS }

const PARTS: Record<LiveKind, string[]> = { queue: ['/queue', '/ready'], bill: ['/bills'], table: ['/tables'] }

function invalidate(outletId: number, kinds: LiveKind[]) {
  const prefix = `/api/resto/outlets/${outletId}/`
  const parts = kinds.flatMap((kind) => PARTS[kind])
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) => {
      const key = typeof queryKey[0] === 'string' ? queryKey[0] : ''
      return key.startsWith(prefix) && parts.some((part) => key.startsWith(`${prefix}${part.slice(1)}`))
    },
  })
}

/** Opens the socket for one outlet with backoff reconnects (1 s up to 30 s). Returns the function that closes it. */
function openOutletSocket(outletId: number): () => void {
  let stopped = false
  let attempt = 0
  let socket: WebSocket | undefined
  let ping: ReturnType<typeof setInterval> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  const connect = () => {
    const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/resto/outlets/${outletId}/live`)
    ws.onopen = () => {
      attempt = 0
      setConnected(true)
      void queryClient.invalidateQueries() // catch up on anything that changed while disconnected
      ping = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(PING) }, 30_000)
    }
    ws.onmessage = (event) => {
      if (event.data === PONG) return
      try {
        const notice = JSON.parse(event.data as string) as LiveNotice
        if (notice.outletId === outletId) invalidate(outletId, notice.kinds)
      } catch { /* ignore malformed */ }
    }
    ws.onclose = (event) => {
      clearInterval(ping)
      if (stopped) return
      setConnected(false)
      if (event.code === 1008) void queryClient.invalidateQueries({ queryKey: ['/api/resto/me'] }) // access changed: check it again
      retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++))
    }
  }
  connect()
  return () => { stopped = true; clearTimeout(retry); clearInterval(ping); socket?.close(); setConnected(false) }
}

/** Keeps live updates running for the outlet in the URL. Mount once, high in the resto pages. */
export function useOutletLive(outletId: number | null) {
  useEffect(() => (outletId === null || typeof WebSocket === 'undefined' ? undefined : openOutletSocket(outletId)), [outletId])
}
