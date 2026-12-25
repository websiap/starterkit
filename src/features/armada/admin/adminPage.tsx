/** @jsxImportSource react */
import type { ComponentType } from 'react'
import { useOutletContext } from 'react-router-dom'
import Missing from '@/ui/Missing'
import type { Workspace } from '@/ui/shared'

/** A page for admins under /app, where the server lets every account in: anyone else gets the 404 page. The data is guarded by /api/admin. */
export function adminPage(Page: ComponentType) {
  return function AdminPage() {
    const { user } = useOutletContext<Workspace>()
    return user.role === 'admin' ? <Page /> : <Missing />
  }
}
