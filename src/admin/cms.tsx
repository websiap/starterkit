/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Outlet, useOutletContext, type RouteObject } from 'react-router-dom'
import type { Category } from '@/features/categories/contract'
import type { Page } from '@/features/pages/contract'
import { queryClient, type Workspace as BaseWorkspace } from '@/ui/shared'

export { date, request, useUnsaved } from '@/ui/shared'

type CmsData = { categories: Category[]; pages: Page[] }
/** Outlet context for CMS admin pages: the shell's user plus categories and the page tree. Posts are paged on demand (DataTable). */
export type Workspace = BaseWorkspace & CmsData

function CmsData() {
  const parent = useOutletContext<BaseWorkspace>()
  const categories = useQuery<Category[]>({ queryKey: ['/api/admin/categories'] })
  const pages = useQuery<Page[]>({ queryKey: ['/api/admin/pages'] })
  // Render nothing until both load; the shell loader redirects when the session is missing.
  if (!categories.data || !pages.data || !parent) return null
  return <Outlet context={{ ...parent, categories: categories.data, pages: pages.data, refresh: () => queryClient.invalidateQueries() } satisfies Workspace} />
}

/** Wraps the generated admin routes in a layout route that provides categories and the page tree (cached, refetched after writes). */
export const withCmsData = (routes: RouteObject[]): RouteObject[] => [{ id: 'cms', element: <CmsData />, children: routes }]
