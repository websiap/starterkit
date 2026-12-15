import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { plainText, renderMarkdown } from '@/features/shopkit/markdown'
import { Island, mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { database } from '@/server/db'

/** A bundle's page: image, name, and description on the server; choosing the picks is the React island. */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const hash = await customerHash(c)
  const bundle = await database(c.env).shopkitStoreBundle(slug, hash)
  if (!bundle) return storeNotFound(c, `/paket/${slug}`, 'Paket tidak ditemukan', 'Paket ini tidak ada atau tidak lagi dijual.')
  const image = bundle.image ?? bundle.groups.flatMap((g) => g.products.flatMap((p) => p.images))[0]
  return storePage(c, { title: bundle.name, description: plainText(bundle.description), path: `/paket/${bundle.slug}`, image, cacheControl: hash ? 'private, no-store' : PUBLIC_STORE_CACHE_CONTROL }, <div class="space-y-8 pb-24 md:pb-0">
    <nav aria-label="Breadcrumb" class="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
      <a href="/" class="hover:text-foreground">Beranda</a><span>/</span><a href="/paket" class="hover:text-foreground">Paket</a>
    </nav>
    <div class="grid gap-6 md:grid-cols-2 md:gap-10">
      <div class="space-y-5">
        <div class="aspect-square overflow-hidden rounded-2xl border bg-muted">
          {image ? <img src={mediaUrl(image)} alt={bundle.name} class="size-full object-cover" /> : <div class="grid size-full place-items-center text-sm text-muted-foreground">Belum ada gambar</div>}
        </div>
        {bundle.description && <div class="prose-store text-[15px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(bundle.description) }} />}
      </div>
      <div class="space-y-5">
        <h1 class="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{bundle.name}</h1>
        <Island page="bundle"><ul class="list-disc space-y-1 pl-5 text-sm">{bundle.groups.map((g) => <li>{g.name}: {g.products.map((p) => p.name).join(', ')}</li>)}</ul></Island>
      </div>
    </div>
  </div>, { data: { bundle } })
}
