import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { invalidateStorefront, invalidatesStorefront } from './cache'
import type { BlockAction, BlockInput } from './contract'
import type { ProfileInput } from './profile'
import { migrations } from './migrations'
import * as pages from './pages'
import * as profile from './server'
import type { ProductInput } from './product'
import * as products from './products'
import { productView, storefront } from './storefront'

// Kioslink: the creator's storefront (`/`), its pages and blocks, digital products, checkout, orders, and Area Pembeli.
// It replaces the starter's `home` plugin, so it serves `/`, `/app` (sends admins to /admin), and `/admin`.
const plugin = definePlugin({
  name: 'kios',
  after: ['auth', 'settings'],
  migrations,
  rpc: {
    kiosGetProfile: read(({ sql }: RpcContext) => profile.getProfile(sql)),
    kiosSaveProfile: write(({ sql }: RpcContext, input: ProfileInput) => profile.saveProfile(sql, input)),
    kiosStorefront: read(({ sql }: RpcContext, slug: string | null) => storefront(sql, slug)),
    kiosEditor: read(({ sql }: RpcContext) => pages.editor(sql)),
    kiosCreatePage: write(({ sql }: RpcContext, title: unknown) => pages.createPage(sql, title)),
    kiosUpdatePage: write(({ sql }: RpcContext, id: number, changes: { title?: unknown; visible?: unknown }) => pages.updatePage(sql, id, changes)),
    kiosDeletePage: write(({ sql }: RpcContext, id: number) => pages.deletePage(sql, id)),
    kiosAddBlock: write(({ sql }: RpcContext, pageId: number, input: BlockInput) => pages.addBlock(sql, pageId, input)),
    kiosUpdateBlock: write(({ sql }: RpcContext, id: number, input: BlockInput) => pages.updateBlock(sql, id, input)),
    kiosBlockAction: write(({ sql }: RpcContext, id: number, action: BlockAction) => pages.blockAction(sql, id, action)),
    kiosDeleteBlock: write(({ sql }: RpcContext, id: number) => pages.deleteBlock(sql, id)),
    kiosGetProduct: read(({ sql }: RpcContext, id: number) => products.getProduct(sql, id)),
    kiosAddProduct: write(({ sql }: RpcContext, pageId: number, input: ProductInput) => products.addProduct(sql, pageId, input)),
    kiosUpdateProduct: write(({ sql }: RpcContext, id: number, input: ProductInput) => products.updateProduct(sql, id, input)),
    kiosProductView: read(({ sql }: RpcContext, code: string) => productView(sql, code)),
    kiosReorderBlocks: write(({ sql }: RpcContext, pageId: number, ids: number[]) => pages.reorderBlocks(sql, pageId, ids)),
  },
  afterWrite: (ctx, method) => { if (invalidatesStorefront(method)) invalidateStorefront(ctx.sql) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
