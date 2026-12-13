/** @jsxImportSource react */
import { useEffect } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Skeleton } from '@/ui/components/skeleton'
import { useMe } from './ActiveOutlet'
import { activeOutlet, screenAllowed, screenPath, setMe, SCREEN_ROLES, type Screen } from './navState'

/** A sidebar entry: opens that screen of the outlet last opened, or the outlet picker when there is none. */
export default function GoScreen() {
  const screen = useParams().screen as Screen
  const { search } = useLocation()
  const me = useMe()
  useEffect(() => { if (me.data) setMe(me.data) }, [me.data])
  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const active = activeOutlet(me.data)
  if (!(screen in SCREEN_ROLES) || !active) return <Navigate to="/app/resto" replace />
  if (!screenAllowed(screen, active.outlet)) return <Navigate to={`/app/resto/o/${active.outlet.id}`} replace />
  return <Navigate to={`${screenPath(screen, active.company, active.outlet)}${search}`} replace />
}
