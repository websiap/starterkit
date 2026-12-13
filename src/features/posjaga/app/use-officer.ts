import { useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'
import { startLive, useLive } from './live'

/** The signed-in officer and their live data. Every officer page calls it, so whichever opens first starts sending. */
export function useOfficer() {
  const { user } = useOutletContext<Workspace>()
  useEffect(() => startLive(user.id), [user.id])
  return { user, name: user.display_name || user.username, ...useLive() }
}
