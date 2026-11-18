// Requests from the check-in app. A link session's token lives in this browser (per list) and travels as a header;
// signed-in staff use their session cookie and need none.
import { useEffect, useRef, useState } from 'react'

export const listCode = () => decodeURIComponent(location.pathname.split('/')[2] ?? '').toUpperCase()
const key = (code: string) => `checkin-token:${code}`
export const savedToken = (code: string) => { try { return localStorage.getItem(key(code)) ?? '' } catch { return '' } }
export const saveToken = (code: string, token: string) => { try { if (token) localStorage.setItem(key(code), token); else localStorage.removeItem(key(code)) } catch { /* private mode */ } }

export class CheckinError extends Error {
  constructor(message: string, readonly status: number, readonly data: Record<string, unknown>) { super(message) }
}

export async function checkinApi<T>(code: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = savedToken(code)
  const response = await fetch(`/api/publik/checkin/${code}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Checkin-Token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new CheckinError((data as { error?: string }).error || 'Permintaan gagal. Coba lagi.', response.status, data as Record<string, unknown>)
  return data
}

/**
 * Calls `refresh` when another device checks someone in on this list (WebSocket), and when the page or the network
 * comes back. Returns whether the device is online with a live connection, for the offline banner.
 */
export function useLiveList(code: string, enabled: boolean, refresh: () => void): boolean {
  const latest = useRef(refresh)
  latest.current = refresh
  const [live, setLive] = useState(true)
  useEffect(() => {
    if (!enabled) return
    let socket: WebSocket | null = null
    let retry: number | undefined
    let ping: number | undefined
    let failures = 0
    let disposed = false
    const connect = () => {
      if (disposed) return
      const url = new URL(`/api/publik/checkin/${code}/live`, location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const token = savedToken(code)
      if (token) url.searchParams.set('s', token)
      socket = new WebSocket(url)
      socket.onopen = () => { failures = 0; setLive(navigator.onLine); latest.current(); ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send('ping'), 30_000) }
      socket.onmessage = (event) => { if (event.data !== 'pong') latest.current() }
      socket.onclose = () => {
        window.clearInterval(ping)
        if (disposed) return
        setLive(false)
        retry = window.setTimeout(connect, Math.min(1000 * 2 ** failures++, 15_000))
      }
    }
    const onOnline = () => { setLive(socket?.readyState === WebSocket.OPEN); latest.current() }
    const onOffline = () => setLive(false)
    const onVisible = () => { if (document.visibilityState === 'visible') latest.current() }
    connect()
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      window.clearTimeout(retry); window.clearInterval(ping)
      socket?.close(1000)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [code, enabled])
  return live
}

/** A short beep: high for a check-in, two low ones for a refusal. Off when the staff member turned sound off. */
let audio: AudioContext | null = null
export function beep(kind: 'ok' | 'warn' | 'error') {
  try {
    audio ??= new AudioContext()
    const tones = kind === 'ok' ? [[880, 0]] : kind === 'warn' ? [[520, 0]] : [[300, 0], [300, 0.18]]
    for (const [frequency, at] of tones) {
      const oscillator = audio.createOscillator()
      const gain = audio.createGain()
      oscillator.frequency.value = frequency!
      gain.gain.setValueAtTime(0.2, audio.currentTime + at!)
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + at! + 0.15)
      oscillator.connect(gain).connect(audio.destination)
      oscillator.start(audio.currentTime + at!)
      oscillator.stop(audio.currentTime + at! + 0.16)
    }
  } catch { /* no audio */ }
}
