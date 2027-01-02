import { PublicLayout } from '@/public/layout'
import { RenderNode } from './render'
import type { RenderInput } from './server'

/** A bound or previewed template inside the site's public frame. */
export function TemplatePage({ input }: { input: RenderInput }) {
  // A preview shows drafts, whose images in text are not public yet.
  const imageUrl = input.mode === 'preview' ? (id: number) => `/api/admin/media/${id}/file` : undefined
  return <PublicLayout>
    {input.mode === 'preview' && <p class="cms-preview-note" role="status">Pratinjau draf. Hanya admin yang melihat halaman ini.</p>}
    <main class="cms-page"><RenderNode node={input.layout} context={input.data} imageUrl={imageUrl} pager={input.pager} /></main>
  </PublicLayout>
}
