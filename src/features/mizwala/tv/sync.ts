// The TV's side of sync (docs/mizwala/SPEC.md, "Sync"): the last snapshot it received, kept in localStorage as one
// value so switching versions is atomic, and the requests for pairing and the snapshot. The secret is an httpOnly
// cookie the browser sends by itself; script never sees it.
import type { ScreenState, Snapshot } from '../contract'
import { buildTag, runningEntry } from './update'

export const APP_VERSION = 'tv-6'
const SNAPSHOT_KEY = 'mizwala.snapshot'

export type Stored = { etag: string; data: Snapshot }

/** The stored snapshot, or null when there is none or it is malformed. */
export function parseStored(raw: string | null): Stored | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<Stored>
    const data = value.data as Partial<Snapshot> | undefined
    if (typeof value.etag !== 'string' || !data || typeof data.settings !== 'object' || data.settings === null
      || !Array.isArray(data.monthStarts) || !Array.isArray(data.agenda) || !Array.isArray(data.schedule)) return null
    return value as Stored
  } catch { return null }
}

export function loadSnapshot(): Stored | null {
  try { return parseStored(localStorage.getItem(SNAPSHOT_KEY)) } catch { return null }
}

/** Saves the whole snapshot in one write; false when storage refused it (the TV keeps showing the old one). */
export function saveSnapshot(stored: Stored): boolean {
  try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(stored)); return true } catch { return false }
}

async function freeStorage(): Promise<number | null> {
  try {
    const estimate = await navigator.storage?.estimate?.()
    return estimate?.quota !== undefined && estimate.usage !== undefined ? Math.max(0, Math.round(estimate.quota - estimate.usage)) : null
  } catch { return null }
}

export type SyncResult = { kind: 'same' } | { kind: 'new'; stored: Stored } | { kind: 'unpaired' }

/** Asks for the snapshot with the version it shows. Throws when offline or the server fails (keep what is shown). */
export async function fetchSnapshot(current: Stored | null): Promise<SyncResult> {
  const build = buildTag(runningEntry())
  const headers: Record<string, string> = { 'X-Mizwala-App': build ? `${APP_VERSION}+${build}` : APP_VERSION }
  if (current) { headers['If-None-Match'] = current.etag; headers['X-Mizwala-Applied'] = current.etag }
  const free = await freeStorage()
  if (free !== null) headers['X-Mizwala-Storage'] = String(free)
  const response = await fetch('/api/tv/snapshot', { headers, cache: 'no-store' })
  if (response.status === 304) return { kind: 'same' }
  if (response.status === 401) return { kind: 'unpaired' }
  if (!response.ok) throw new Error(`snapshot ${response.status}`)
  const etag = response.headers.get('ETag')
  const stored = parseStored(JSON.stringify({ etag, data: await response.json() }))
  if (!stored) throw new Error('snapshot: bad answer')
  return { kind: 'new', stored }
}

export async function fetchScreenState(): Promise<ScreenState> {
  const response = await fetch('/api/tv/state', { cache: 'no-store' })
  if (!response.ok) throw new Error(`state ${response.status}`)
  return await response.json() as ScreenState
}

export async function requestCode(): Promise<ScreenState> {
  const response = await fetch('/api/tv/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store' })
  if (!response.ok) throw new Error(`pair ${response.status}`)
  return await response.json() as ScreenState
}
