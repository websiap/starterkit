/** @jsxImportSource react */
import { lazy, Suspense } from 'react'

// Loaded only here: the editor (TipTap) is larger than the rest of the dashboard's pages together.
const ArticlePage = lazy(() => import('@/features/siteposts/app/ArticlePage'))

export default function Page() {
  return <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Memuat tulisan…</p>}><ArticlePage /></Suspense>
}
