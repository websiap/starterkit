// The browser side of offline reading: registering the worker, remembering who was signed in, and cleaning up on sign-out.
import { useEffect, useState } from 'react'
import { queryClient } from '@/ui/shared'
import type { AuthUser } from '@/features/auth/contract'

const USER_KEY = 'silsilah.user'

const store = (): Storage | null => { try { return localStorage } catch { return null } }

/** Registers the worker (in a build only: in `vite dev` it would fight hot reload) and lets queries run offline, answered by the worker's copies. */
export function startOffline(): void {
  const defaults = queryClient.getDefaultOptions().queries
  queryClient.setDefaultOptions({ queries: { ...defaults, networkMode: 'always' } })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/silsilah-sw.js', { scope: '/' }).catch(() => undefined)
}

export async function clearOfflineData(): Promise<void> {
  store()?.removeItem(USER_KEY)
  if (!('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.getRegistration('/')
  registration?.active?.postMessage('clear')
  if ('caches' in window) for (const key of await caches.keys()) if (key.startsWith('silsilah-')) await caches.delete(key)
}

/** Called once the session is known: the signed-in user is kept for offline starts; a different user or none clears what the last one left. */
export function rememberUser(user: AuthUser | null): void {
  const kept = store()?.getItem(USER_KEY)
  const previous = kept ? (JSON.parse(kept) as AuthUser) : null
  if (!user || (previous && previous.id !== user.id)) void clearOfflineData()
  if (user) store()?.setItem(USER_KEY, JSON.stringify(user))
}

/** Who was signed in the last time, for starting without a connection. */
export function offlineUser(): AuthUser | null {
  const kept = store()?.getItem(USER_KEY)
  try { return kept ? (JSON.parse(kept) as AuthUser) : null } catch { return null }
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  return online
}
