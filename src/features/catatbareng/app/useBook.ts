import { useCallback, useEffect, useRef, useState } from 'react'
import type { AuthUser } from '@/features/auth/contract'
import type { ExpenseInput, ExpenseSnapshot } from '@/features/catatbareng/contract'
import { readOfflineState, saveOfflineSnapshot, replayOfflineCreates, subscribeOfflineChanges, markOfflineSessionExpired, type PendingCreate } from '@/features/catatbareng/offline'
import { request, RequestError } from '@/ui/shared'
import { periodRange, today } from './form'

export type Range = { start: string; end: string }
export type CachedBook = { data: ExpenseSnapshot; range: Range }
export const message = (error: unknown) => error instanceof Error ? error.message : 'Tidak dapat terhubung. Data belum dibuang; coba lagi.'

export async function bookRequest<T>(accountId: number, path: string, method = 'GET', body?: unknown) {
  try { return await request<T>(path, method, body) }
  catch (failure) {
    if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) await markOfflineSessionExpired(accountId)
    throw failure
  }
}

export async function accountGuard(user: AuthUser, online: boolean) {
  const local = await readOfflineState<CachedBook, ExpenseInput>(user.id)
  if (!local || local.user.id !== user.id) throw new Error('Identitas akun berubah. Buka kembali aplikasi sebelum menyimpan.')
  if (!online && local.sessionExpired) throw new Error('Sesi akun ini perlu diperbarui. Masuk kembali saat online; draf belum dibuang.')
  if (online) {
    try {
      const current = await request<{ user: AuthUser | null }>('/api/auth/me')
      if (!current.user || current.user.id !== user.id || !current.user.active || current.user.must_change_password) {
        await markOfflineSessionExpired(user.id)
        throw new Error('Sesi tidak sesuai. Masuk kembali dengan akun yang sama sebelum menyimpan.')
      }
    } catch (failure) {
      if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) await markOfflineSessionExpired(user.id)
      throw failure
    }
  }
}

export function useBook(user: AuthUser, range: Range | null) {
  const [cached, setCached] = useState<CachedBook | null>(null)
  const [pending, setPending] = useState<PendingCreate<ExpenseInput>[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [connection, setConnection] = useState('Menghubungkan pembaruan langsung…')
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const mounted = useRef(true)
  const generation = useRef(0)
  const syncingRef = useRef(false)

  const readLocal = useCallback(async () => {
    const state = await readOfflineState<CachedBook, ExpenseInput>(user.id)
    if (!mounted.current) return
    setPending(state?.pending ?? [])
    setExpired((previous) => previous || !state || state.sessionExpired)
    if (!state || state.sessionExpired) setCached(null)
    return state
  }, [user.id])

  const refresh = useCallback(async () => {
    const current = ++generation.current
    setLoading(true)
    let local
    try { local = await readLocal() }
    catch (failure) {
      if (mounted.current && current === generation.current) { setError(message(failure)); setLoading(false) }
      return
    }
    if (!mounted.current || current !== generation.current) return
    if (local?.snapshot && !local.sessionExpired) setCached((previous) => previous ?? local.snapshot)
    if (!navigator.onLine) { setLoading(false); return }
    try {
      const query = `?${new URLSearchParams({ ...range, accountId: String(user.id) })}`
      const data = await request<ExpenseSnapshot>(`/api/expenses${query}`)
      if (!mounted.current || current !== generation.current) return
      const effective = range ?? periodRange(today(data.timezone), 'month')
      const value = { data, range: effective }
      setCached(value); setError(''); setExpired(false)
      try { await saveOfflineSnapshot(user.id, value) }
      catch (failure) { if (mounted.current) setError(`Data online termuat, tetapi salinan offline belum tersimpan: ${message(failure)}`) }
    } catch (failure) {
      if (!mounted.current || current !== generation.current) return
      setError(message(failure))
      if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) {
        setExpired(true)
        setCached(null)
        await markOfflineSessionExpired(user.id).catch((storageError) => { if (mounted.current) setError(message(storageError)) })
      }
    } finally { if (mounted.current && current === generation.current) setLoading(false) }
  }, [user.id, range?.start, range?.end, readLocal])

  const sync = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine) return
    syncingRef.current = true; setSyncing(true)
    try {
      await accountGuard(user, true)
      const result = await replayOfflineCreates<ExpenseInput>(user, (body) => request('/api/expenses', 'POST', body))
      if (result.blocked === 'session' || result.blocked === 'account') setExpired(true)
      await readLocal()
      if (result.succeeded.length) await refresh()
    } catch (failure) { if (mounted.current) setError(message(failure)) }
    finally { syncingRef.current = false; if (mounted.current) setSyncing(false) }
  }, [user, readLocal, refresh])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const unsubscribe = subscribeOfflineChanges(() => { void readLocal().catch((failure) => { if (mounted.current) setError(message(failure)) }) })
    return () => { mounted.current = false; generation.current++; unsubscribe() }
  }, [refresh, readLocal])

  useEffect(() => {
    const reconnect = () => { setOnline(true); void refresh(); void sync() }
    const disconnect = () => { setOnline(false); setConnection('Offline — hanya tambah pengeluaran yang tersedia') }
    window.addEventListener('online', reconnect); window.addEventListener('offline', disconnect)
    if (navigator.onLine) void sync()
    return () => { window.removeEventListener('online', reconnect); window.removeEventListener('offline', disconnect) }
  }, [refresh, sync])

  useEffect(() => {
    if (!online) return
    let stopped = false
    let socket: WebSocket | undefined
    let timer: number | undefined
    let heartbeat: number | undefined
    const connect = () => {
      setConnection('Menghubungkan pembaruan langsung…')
      const url = new URL('/api/events', window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => {
        if (stopped) return
        setConnection('Terhubung langsung'); void refresh()
        heartbeat = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('heartbeat') }, 30000)
      }
      socket.onmessage = (event) => { if (!stopped && event.data === 'changed') void refresh() }
      socket.onerror = () => socket?.close()
      socket.onclose = (event) => {
        window.clearInterval(heartbeat)
        if (stopped) return
        if (event.code === 4001) {
          setExpired(true); setConnection('Sesi berakhir — masuk kembali')
          setCached(null)
          void markOfflineSessionExpired(user.id).catch((storageError) => { if (mounted.current) setError(message(storageError)) })
          return
        }
        setConnection('Koneksi langsung terputus — mencoba kembali')
        timer = window.setTimeout(connect, 5000)
      }
    }
    connect()
    return () => { stopped = true; window.clearTimeout(timer); window.clearInterval(heartbeat); socket?.close() }
  }, [online, refresh])

  return { cached, pending, online, connection, error, expired, loading, syncing, refresh, readLocal, sync }
}
