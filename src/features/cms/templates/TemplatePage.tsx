import { PublicLayout } from '@/public/layout'
import { RenderNode } from './render'
import type { RenderInput } from './server'

/** A bound or previewed template inside the site's public frame. */
export function TemplatePage({ input }: { input: RenderInput }) {
  return <PublicLayout>
    {input.mode === 'preview' && <p class="cms-preview-note" role="status">Pratinjau draf. Hanya admin yang melihat halaman ini.</p>}
    <main class="cms-page"><RenderNode node={input.layout} context={input.data} /></main>
  </PublicLayout>
}
