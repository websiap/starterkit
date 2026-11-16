import type { Page } from '@/features/cms/pages/contract'

export function pageTree(pages: Page[], parent: number | null = null, depth = 0): { page: Page; depth: number }[] {
  return pages.filter((page) => page.parent_id === parent).flatMap((page) => [
    { page, depth }, ...pageTree(pages, page.id, depth + 1),
  ])
}
