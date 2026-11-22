import { toast } from 'sonner'
import { queryClient } from '@/ui/shared'
import type { LiveMessage } from '@/features/mailbox/contract'

// The browser end of the live updates (docs/mailbox/SPEC.md "Live updates"): a WebSocket that says "fetch again".
// It reconnects with backoff, and refetches after a reconnect because messages may have been missed.

let socket: WebSocket | null = null
let wanted = false
let attempt = 0
let timer: ReturnType<typeof setTimeout> | undefined
let keepalive: ReturnType<typeof setInterval> | undefined

const refresh = () => void queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith('/api/mailbox/') })

export function startLive() {
  wanted = true
  if (socket || typeof WebSocket === 'undefined') return
  const next = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/mailbox/live`)
  socket = next
  next.onopen = () => {
    if (attempt > 0) refresh()
    attempt = 0
    keepalive = setInterval(() => next.readyState === WebSocket.OPEN && next.send('ping'), 30_000)
  }
  next.onmessage = event => {
    if (event.data === 'pong') return
    refresh()
    if ((JSON.parse(String(event.data)) as LiveMessage).type === 'mail' && document.visibilityState === 'visible') toast('Email baru masuk.')
  }
  next.onclose = () => {
    clearInterval(keepalive)
    if (socket === next) socket = null
    if (wanted) timer = setTimeout(startLive, Math.min(30_000, 1000 * 2 ** attempt++))
  }
}

export function stopLive() {
  wanted = false
  clearTimeout(timer)
  clearInterval(keepalive)
  socket?.close()
  socket = null
}
