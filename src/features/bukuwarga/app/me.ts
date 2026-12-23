import { useQuery } from '@tanstack/react-query'
import { CHANGES, SEES, type Area, type Me, type Right } from '../contract'
import { queryClient, request } from '@/ui/shared'

// The signed-in account's role as the server reports it. It only hides entries and buttons; the server decides again on every call.
export const ME_URL = '/api/bukuwarga/me'

let current: Me | null = null
export const roleNow = () => current?.role ?? null
export const seesNow = (area: Area) => !!current?.role && SEES[current.role].includes(area)

/** The client's `session` hook: loads the role before the sidebar renders. */
export async function loadMe(signedIn: boolean): Promise<void> {
  if (!signedIn) { current = null; queryClient.removeQueries({ queryKey: [ME_URL] }); return }
  try {
    current = await request<Me>(ME_URL)
    queryClient.setQueryData([ME_URL], current)
  } catch { current = null }
}

export function useMe() {
  const { data } = useQuery<Me>({ queryKey: [ME_URL] })
  const role = data?.role ?? null
  return {
    me: data ?? null, role, today: data?.today ?? '',
    sees: (area: Area) => !!role && SEES[role].includes(area),
    can: (right: Right) => !!role && CHANGES[role].includes(right),
  }
}
