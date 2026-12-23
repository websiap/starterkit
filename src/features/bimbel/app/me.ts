import { useQuery } from '@tanstack/react-query'
import type { Defaults, Me } from '../contract'
import { queryClient, request } from '@/ui/shared'

// The signed-in account's bimbel role, as the server reports it. It only hides sidebar entries and picks what a page
// shows; the server resolves the actor again on every call.
export const ME_URL = '/api/bimbel/me'

let current: Me | null = null
export const roleNow = () => current?.role ?? null
/** Transfers are verified, or one still waits. After a change, `refresh` of the workspace loads it again. */
export const transfersNow = () => current?.transfers ?? false

/** Called by the client's `session` hook: loads the role before the sidebar renders. */
export async function loadMe(signedIn: boolean): Promise<void> {
  if (!signedIn) { current = null; queryClient.removeQueries({ queryKey: [ME_URL] }); return }
  try {
    current = await request<Me>(ME_URL)
    queryClient.setQueryData([ME_URL], current)
  } catch { current = null }
}

export function useMe() {
  const query = useQuery<Me>({ queryKey: [ME_URL] })
  return { me: query.data ?? null, loading: query.isLoading }
}

export const DEFAULTS_URL = '/api/bimbel/defaults'
/** Settings the pages need (lesson days, rounding, today in the business timezone). */
export function useDefaults() {
  return useQuery<Defaults>({ queryKey: [DEFAULTS_URL], staleTime: 60_000 }).data ?? null
}
