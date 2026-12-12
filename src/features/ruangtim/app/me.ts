import { useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from '@/ui/shared'
import type { Me, Prefs, PrefsChange } from '../contract'

export const ME = '/api/ruangtim/me'

// The copy fetched by the `session` hook (client.ts) before the first page: the command palette's entries need my
// company role before React renders, and the layout's first `useMe` starts from it instead of fetching again.
let primed: { me: Me; at: number } | null = null

/** Loads `me` for the command palette and the first render. Never throws: without it the palette shows less. */
export async function primeMe(): Promise<void> {
  try {
    const response = await fetch(ME)
    primed = response.ok ? { me: await response.json() as Me, at: Date.now() } : null
  } catch { primed = null }
}

/** The copy `primeMe` loaded, or null. */
export const cachedMe = () => primed?.me ?? null

/** Who I am, the company, and my rooms: loaded once by the layout, shared by every page through the query cache. */
export function useMe() {
  return useQuery<Me>({ queryKey: [ME], staleTime: 30_000, initialData: primed?.me, initialDataUpdatedAt: primed?.at })
}

/** Saves one change to my settings and puts the answer in the cache at once (no refetch of every list). */
export function usePrefs() {
  const client = useQueryClient()
  return async (change: PrefsChange) => {
    const response = await fetch('/api/ruangtim/me/prefs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) })
    if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error ?? 'Gagal menyimpan.')
    const prefs = await response.json() as Prefs
    client.setQueryData<Me>([ME], me => (me ? { ...me, prefs } : me))
    return prefs
  }
}

/** Reloads `me` after a write that changes it (my name, the company). */
export const refreshMe = (client: ReturnType<typeof useQueryClient>) => client.invalidateQueries({ queryKey: [ME] })

export { request }
