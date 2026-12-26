import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { BundleGrid, Empty } from '@/features/shopkit/site/parts'
import { database } from '@/server/db'

/** Every bundle on sale. */
export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).shopkitStoreBundles()
  return storePage(c, { title: 'Paket', path: '/paket', tags: true, cacheControl: PUBLIC_STORE_CACHE_CONTROL }, <div class="space-y-5">
    <h1 class="text-2xl font-semibold tracking-tight">Paket</h1>
    {items.length ? <BundleGrid items={items} /> : <Empty title="Belum ada paket" text="Lihat produk satuan di halaman Produk." />}
  </div>)
}
