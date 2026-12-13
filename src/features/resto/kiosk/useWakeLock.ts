import { useEffect } from 'react'

type WakeLockSentinelLike = { release: () => Promise<void> }
type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
}

/** Keeps the screen awake on tablets and TVs while a kiosk display tab is visible. */
export function useWakeLock() {
  useEffect(() => {
    const wl = (navigator as NavigatorWithWakeLock).wakeLock
    if (!wl) return
    let sentinel: WakeLockSentinelLike | null = null
    let disposed = false

    async function acquire() {
      if (disposed || document.visibilityState !== 'visible') return
      try {
        sentinel = await wl!.request('screen')
      } catch {
        // Ignore when browser denies wake lock (low battery, unsupported, or not visible).
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      void sentinel?.release().catch(() => {})
    }
  }, [])
}
