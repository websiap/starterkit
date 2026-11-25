// Notices a newer deploy while the SPA is open: it compares this bundle's commit with the one GET /api/version
// answers. Once they differ the update is "ready": a banner offers to reload, and the next page change reloads.

export type UpdateWatcher = {
  /** Asks the server for its commit; a failure (offline, an error page) changes nothing. */
  check(): Promise<void>
  /** True once the server runs another build than this bundle. */
  ready(): boolean
  /** Marks the update ready without asking (an asset of this build is gone from the server). */
  markReady(): void
  subscribe(listener: () => void): () => void
}

/** `fetchCommit` answers the live build's commit, or null when it cannot tell. */
export function updateWatcher(current: string, fetchCommit: () => Promise<string | null>): UpdateWatcher {
  let ready = false
  let running: Promise<void> | null = null
  const listeners = new Set<() => void>()
  const markReady = () => {
    if (ready) return
    ready = true
    for (const listener of listeners) listener()
  }
  return {
    check() {
      if (ready) return Promise.resolve()
      running ??= fetchCommit()
        .then(commit => { if (commit && commit !== current) markReady() })
        .catch(() => {})
        .finally(() => { running = null })
      return running
    },
    ready: () => ready,
    markReady,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/** The live build's commit from GET /api/version. */
export async function liveCommit(): Promise<string | null> {
  const response = await fetch('/api/version', { cache: 'no-store', headers: { Accept: 'application/json' } })
  if (!response.ok) return null
  const body = await response.json() as { commit?: unknown }
  return typeof body.commit === 'string' ? body.commit : null
}

/** How often a visible tab asks, besides when it becomes visible again. */
export const CHECK_EVERY_MS = 5 * 60 * 1000

/**
 * Checks when the tab comes back into view and every few minutes while it is visible. A dynamic import that fails
 * (`vite:preloadError`: the old build's file is gone) marks the update ready at once.
 */
export function watchForUpdates(watcher: UpdateWatcher) {
  const visible = () => document.visibilityState === 'visible'
  const checkIfVisible = () => { if (visible()) void watcher.check() }
  document.addEventListener('visibilitychange', checkIfVisible)
  window.addEventListener('focus', checkIfVisible)
  window.addEventListener('online', checkIfVisible)
  window.addEventListener('vite:preloadError', () => watcher.markReady())
  setInterval(checkIfVisible, CHECK_EVERY_MS)
}

/** True when a navigation from `from` to `to` should load the page fresh: an update is ready and the page changed. */
export const reloadOnNavigation = (ready: boolean, from: string, to: string) => ready && from !== to
