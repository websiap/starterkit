import { useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from '@/ui/shared'
import type { Me, Prefs, PrefsChange } from '../contract'

export const ME = '/api/ruangtim/me'

/** Who I am, the company, and my rooms: loaded once by the layout, shared by every page through the query cache. */
export function useMe() {
  return useQuery<Me>({ queryKey: [ME], staleTime: 30_000 })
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
