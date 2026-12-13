/** @jsxImportSource react */
import { useEffect } from 'react'
import { queryClient } from '@/ui/shared'

/** Keeps SapaBot queries fresh in realtime via `/api/sapabot/live` WebSocket. */
export function useLiveInbox() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return
    let closed = false
    let ws: WebSocket | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null

    const connect = () => {
      if (closed) return
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      ws = new WebSocket(`${proto}//${window.location.host}/api/sapabot/live`)
      ws.onmessage = ev => {
        if (ev.data === 'pong') return
        try {
          const parsed = JSON.parse(String(ev.data)) as { t?: string }
          if (parsed.t === 'changed') {
            void queryClient.invalidateQueries({ queryKey: ['sapabot'] })
          }
        } catch {
          // ignore non-JSON frames
        }
      }
      ws.onopen = () => {
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.send('ping')
        }, 25_000)
      }
      ws.onclose = () => {
        if (pingTimer) clearInterval(pingTimer)
        if (!closed) reconnectTimer = setTimeout(connect, 3000)
      }
    }

    connect()
    return () => {
      closed = true
      if (pingTimer) clearInterval(pingTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      ws?.close()
    }
  }, [])
}
