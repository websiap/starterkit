/** @jsxImportSource react */
// Single page-level access guard for shopkit admin routes. Prevents unauthorized pages from mounting,
// so no empty table, filter bar, or "tidak ditemukan" flash appears (and no refused API requests fire).
import type { ComponentType, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { EmptyState, PageHeader } from '@/ui/page'
import { useAccess } from '../access-client'
import { NO_ACCESS_TEXT, pageAllowed } from '../permissions'

export function RequireAccess({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const access = useAccess()
  if (!pageAllowed(access, pathname)) {
    return <div className="space-y-6">
      <PageHeader title="Tidak punya akses" />
      <EmptyState title="Anda tidak punya akses" description={NO_ACCESS_TEXT} />
    </div>
  }
  return <>{children}</>
}

export function withAccess<P extends object>(Page: ComponentType<P>): ComponentType<P> {
  return function GuardedPage(props: P) {
    return <RequireAccess><Page {...props} /></RequireAccess>
  }
}
