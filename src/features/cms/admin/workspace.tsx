/** @jsxImportSource react */
import { createContext, useContext, type ComponentType } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import type { Category } from '@/features/cms/categories/contract'
import type { Page } from '@/features/cms/pages/contract'
import { queryClient, type Workspace as BaseWorkspace } from '@/ui/shared'

export { date, request, useUnsaved } from '@/ui/shared'

type CmsData = { categories: Category[]; pages: Page[] }
/** What CMS admin pages read: the shell's user plus categories and the page tree. Posts are paged on demand (DataTable). */
export type Workspace = BaseWorkspace & CmsData

const WorkspaceContext = createContext<Workspace | null>(null)

/** The workspace of a page wrapped in `withCmsData`. */
export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw new Error('useWorkspace() outside withCmsData().')
  return workspace
}

/** Wraps a CMS admin page: loads categories and the page tree (cached, refetched after writes) before it renders. */
export function withCmsData(Page: ComponentType): ComponentType {
  return function CmsPage() {
    const parent = useOutletContext<BaseWorkspace>()
    const categories = useQuery<Category[]>({ queryKey: ['/api/admin/categories'] })
    const pages = useQuery<Page[]>({ queryKey: ['/api/admin/pages'] })
    // Render nothing until both load; the shell loader redirects when the session is missing.
    if (!categories.data || !pages.data || !parent) return null
    const workspace: Workspace = { ...parent, categories: categories.data, pages: pages.data, refresh: () => queryClient.invalidateQueries() }
    return <WorkspaceContext.Provider value={workspace}><Page /></WorkspaceContext.Provider>
  }
}
