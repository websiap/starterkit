// Keeps an order page current while it waits for a payment. Phones drop sockets while the buyer is in their
// e-wallet app, which is exactly when the payment lands, so the page also fetches the order whenever it becomes
// visible again, and falls back to polling when the socket keeps failing.
import { useEffect, useRef } from 'react'

const PING_MS = 30_000
const POLL_MS = 5_000

/** Calls `refresh` when the order changes (socket), when the page comes back, and every 5 s without a socket. */
export function useOrderUpdates(code: string, token: string, active: boolean, refresh: () => void) {
  const latest = useRef(refresh)
  latest.current = refresh

  useEffect(() => {
    if (!active) return
    let socket: WebSocket | null = null
    let failures = 0
    let ping: number | undefined
    let poll: number | undefined
    let retry: number | undefined
    let disposed = false

    const startPolling = () => { if (poll === undefined) poll = window.setInterval(() => latest.current(), POLL_MS) }
    const connect = () => {
      if (disposed) return
      const url = new URL(`/api/publik/pesanan/${code}/status`, location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('t', token)
      let opened = false
      socket = new WebSocket(url)
      socket.onopen = () => { opened = true; failures = 0; ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send('ping'), PING_MS) }
      socket.onmessage = (event) => { if (event.data !== 'pong') latest.current() }
      socket.onclose = () => {
        window.clearInterval(ping)
        if (disposed) return
        if (!opened && ++failures >= 3) return startPolling()
        retry = window.setTimeout(connect, Math.min(1000 * 2 ** failures, 15_000))
      }
    }
    const onVisible = () => { if (document.visibilityState === 'visible') latest.current() }

    connect()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      disposed = true
      window.clearInterval(ping); window.clearInterval(poll); window.clearTimeout(retry)
      socket?.close(1000)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [code, token, active])
}
