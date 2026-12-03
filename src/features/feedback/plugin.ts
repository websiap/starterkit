import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { BoardInput, ProductCreateInput, ProductPatch } from './contract'
import * as products from './products'
import { rateAllowed } from './rate'
import { migrations } from './schema'

// Customer support and product feedback for several products of one team (docs/feedback/SPEC.md). Tables are `fb_*`,
// migrations `feedback_*`, RPC methods start with `feedback`.
const plugin = definePlugin({
  name: 'feedback',
  after: ['auth'],
  migrations,
  rowlessTables: ['fb_rate'],
  rpc: {
    feedbackProducts: read(({ sql }: RpcContext) => products.listProducts(sql)),
    feedbackProductSummaries: read(({ sql }: RpcContext) => products.listProductSummaries(sql)),
    feedbackProduct: read(({ sql }: RpcContext, id: number) => products.getProduct(sql, id)),
    feedbackPublicProduct: read(({ sql }: RpcContext, slug: string) => products.publicProduct(sql, slug)),
    feedbackCreateProduct: write(({ storage }: RpcContext, input: ProductCreateInput) => products.createProduct(storage, input)),
    feedbackUpdateProduct: write(({ sql }: RpcContext, id: number, patch: ProductPatch) => products.updateProduct(sql, id, patch)),
    feedbackSetSsoSecret: write(({ sql }: RpcContext, id: number, encrypted: string | null) => products.setSsoSecret(sql, id, encrypted)),
    feedbackSsoSecret: read(({ sql }: RpcContext, id: number) => products.ssoSecret(sql, id)),
    feedbackSetArchived: write(({ sql }: RpcContext, id: number, archived: boolean) => products.setArchived(sql, id, archived)),
    feedbackSaveLogo: write(({ sql }: RpcContext, productId: number, contentType: string, bytes: Uint8Array) => products.saveLogo(sql, productId, contentType, bytes)),
    feedbackRemoveLogo: write(({ sql }: RpcContext, productId: number) => products.removeLogo(sql, productId)),
    feedbackPublicLogo: read(({ sql }: RpcContext, slug: string) => products.publicLogo(sql, slug)),

    feedbackBoards: read(({ sql }: RpcContext, productId: number) => products.listBoards(sql, productId)),
    feedbackCreateBoard: write(({ sql }: RpcContext, productId: number, input: BoardInput) => products.createBoard(sql, productId, input)),
    feedbackUpdateBoard: write(({ sql }: RpcContext, productId: number, id: number, input: BoardInput) => products.updateBoard(sql, productId, id, input)),
    feedbackDeleteBoard: write(({ sql }: RpcContext, productId: number, id: number) => products.deleteBoard(sql, productId, id)),
    feedbackOrderBoards: write(({ storage }: RpcContext, productId: number, ids: number[]) => products.orderBoards(storage, productId, ids)),

    /** Counts a visitor call against its limit (`fb_rate` is short-lived, left out of backups, but still a write). */
    feedbackRateAllowed: write(({ sql }: RpcContext, key: string, limit: number, windowMs: number) => rateAllowed(sql, key, limit, windowMs)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
