/** @jsxImportSource react */
import { Outlet, useLoaderData, useOutletContext, useRevalidator, type RouteObject } from 'react-router-dom'
import type { Category } from '@/features/categories/contract'
import type { Page } from '@/features/pages/contract'
import type { Post } from '@/features/posts/contract'
import { request, type Workspace as BaseWorkspace } from '@/ui/shared'

export { date, request, useUnsaved } from '@/ui/shared'

type CmsData = { posts: Post[]; categories: Category[]; pages: Page[] }
/** Outlet context for CMS admin pages: the shell's user plus all content lists. */
export type Workspace = BaseWorkspace & CmsData

async function loadCms(): Promise<CmsData | null> {
  try {
    const [posts, categories, pages] = await Promise.all([
      request<Post[]>('/api/admin/posts'), request<Category[]>('/api/admin/categories'), request<Page[]>('/api/admin/pages'),
    ])
    return { posts, categories, pages }
  } catch {
    // The shell loader redirects when the session is missing; render nothing meanwhile.
    return null
  }
}

function CmsData() {
  const parent = useOutletContext<BaseWorkspace>()
  const data = useLoaderData() as CmsData | null
  const revalidator = useRevalidator()
  if (!data || !parent) return null
  return <Outlet context={{ ...parent, ...data, refresh: revalidator.revalidate } satisfies Workspace} />
}

/** Wraps the generated admin routes in a layout route that loads CMS content once per navigation. */
export const withCmsData = (routes: RouteObject[]): RouteObject[] => [{ id: 'cms', loader: loadCms, element: <CmsData />, children: routes }]
