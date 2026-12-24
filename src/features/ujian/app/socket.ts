// One socket of a page (live.ts), opened again after it breaks. The exam and the monitoring page both use it.
type Options<T> = { onEvent: (event: T) => void; /** `false` while broken: what is on screen may be old. */ onChange?: (open: boolean) => void; say: string; every: number }

/** Returns the function that closes it for good. The server ends it with 4001 (no longer allowed) or 4000 (reset): then it stays closed. */
export function openSocket<T>(path: string, { onEvent, onChange, say, every }: Options<T>): () => void {
  let stopped = false, socket: WebSocket | undefined, retry: ReturnType<typeof setTimeout> | undefined, ping: ReturnType<typeof setInterval> | undefined, failures = 0
  const connect = () => {
    const url = new URL(path, location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const mine = socket = new WebSocket(url)
    mine.onopen = () => { failures = 0; ping = setInterval(() => { if (mine.readyState === WebSocket.OPEN) mine.send(say) }, every); onChange?.(true) }
    mine.onmessage = ({ data }) => { if (stopped || data === 'pong') return; try { onEvent(JSON.parse(String(data)) as T) } catch { /* not ours */ } }
    mine.onclose = ({ code }) => {
      clearInterval(ping)
      if (stopped || socket !== mine) return
      onChange?.(false)
      if (code === 4000 || code === 4001 || code === 4002) return
      // 2 seconds, doubling to half a minute; the spread keeps a room's phones apart when its Wi-Fi returns.
      retry = setTimeout(connect, Math.min(30_000, 2000 * 2 ** failures++) * (1 + Math.random() / 2))
    }
  }
  const wake = () => { if (!stopped && document.visibilityState === 'visible' && socket?.readyState === WebSocket.CLOSED && retry) { clearTimeout(retry); retry = undefined; connect() } }
  connect()
  addEventListener('online', wake); document.addEventListener('visibilitychange', wake)
  return () => { stopped = true; clearTimeout(retry); clearInterval(ping); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); socket?.close() }
}
