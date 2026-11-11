/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { satisfies, type MeCompany, type MeOutlet, type RestoRole } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'

/**
 * Renders `children` for the outlet in the URL when the user holds one of `roles` there (company admin counts for all).
 * Anything else shows a clear message and a way back to the selector, never another outlet. The server enforces the same rules.
 */
export default function OutletGate({ roles, denied, children }: { roles: RestoRole[]; denied: string; children: (ctx: { outletId: number; outlet: MeOutlet; company: MeCompany }) => ReactNode }) {
  const outletId = useOutletId()
  const me = useMe()
  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const company = me.data.companies.find((c) => c.outlets.some((o) => o.id === outletId))
  const outlet = company?.outlets.find((o) => o.id === outletId)
  const allowed = !!outlet && roles.some((need) => satisfies(outlet.role, need))
  if (outletId === null || !company || !outlet || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>{outlet ? denied : 'Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.'}</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>
  return <>{children({ outletId, outlet, company })}</>
}
