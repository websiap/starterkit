/** @jsxImportSource react */
import { useContext, type ReactNode } from 'react'
import { Outlet, UNSAFE_RouteContext as RouteContext, useRevalidator } from 'react-router-dom'
import { roleLabel } from '@/app.config'
import type { AuthUser } from '@/features/auth/contract'
import type { Workspace } from '@/ui/shared'

/**
 * Gives `children` the outlet context every page has (`Workspace`), for a dialog the layout itself shows: the starter's
 * `OwnPasswordField` reads the signed-in admin from it. React Router provides that context only around a route's
 * outlet, so the children stand in for one.
 */
export function WorkspaceContext({ user, children }: { user: AuthUser; children: ReactNode }) {
  const route = useContext(RouteContext)
  const { revalidate } = useRevalidator()
  return <RouteContext.Provider value={{ ...route, outlet: <>{children}</> }}>
    <Outlet context={{ user, refresh: revalidate, roleLabel: roleLabel(user.role) } satisfies Workspace} />
  </RouteContext.Provider>
}
