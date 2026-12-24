import { useQuery } from '@tanstack/react-query'
import type { AuthUser } from '@/features/auth/contract'
import { queryClient, request } from '@/ui/shared'
import type { Counts } from '../contract'

const COUNTS = '/api/urunjawab/counts'
let moderator = false
/** Before the first page: learns whether the person moderates (the sidebar) and what waits for them (the top bar). */
export async function loadSession(user: AuthUser | null): Promise<void> {
  if (!user || user.must_change_password) return
  try {
    const counts = await request<Counts>(COUNTS)
    moderator = counts.moderation !== null
    queryClient.setQueryData([COUNTS], counts)
  } catch { /* the pages say themselves when the server cannot be reached */ }
}
export const isModerator = () => moderator
/** Loads with each page and after a write; nothing polls. */
export const useCounts = () => useQuery<Counts>({ queryKey: [COUNTS] }).data
