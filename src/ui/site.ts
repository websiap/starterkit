import { useSyncExternalStore } from 'react'
import type { PublicSettings } from '@/features/settings/contract'
import { siteTitle } from '@/features/site/title'

/** Public settings that the server embedded in the page shell (`spa()` in src/index.tsx). */
function embedded(): PublicSettings {
  try { return JSON.parse(document.getElementById('public-settings')?.textContent ?? '{}') } catch { return {} }
}

let current = embedded()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export const getPublicSettings = () => current

/** Called after an admin saves public settings, so the open page shows them without a reload. */
export function updatePublicSettings(patch: PublicSettings) {
  current = { ...current, ...patch }
  document.title = siteTitle(current)
  for (const listener of listeners) listener()
}

export const useSiteTitle = () => useSyncExternalStore(subscribe, () => siteTitle(current))

/** The public settings, re-rendering after `updatePublicSettings`. */
export const usePublicSettings = () => useSyncExternalStore(subscribe, () => current)
