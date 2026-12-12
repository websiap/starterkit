import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CatalogInput } from './catalog'
import * as catalogs from './catalogs'
import type { ProductInput } from './contract'
import * as general from './general'
import { migrations } from './migrations'
import * as products from './products'
import * as regions from './regions'

const plugin = definePlugin({
  name: 'shopkit',
  after: ['auth', 'settings'],
  migrations,
  rpc: {
    shopkitGeneral: read(({ sql }: RpcContext) => general.general(sql)),
    shopkitSaveGeneral: write(({ storage }: RpcContext, actorId: number, input: unknown) => general.saveGeneral(storage, actorId, input)),

    shopkitListProducts: read(({ sql }: RpcContext, search: string) => products.listProducts(sql, search)),
    shopkitGetProduct: read(({ sql }: RpcContext, code: string) => products.getProduct(sql, code)),
    shopkitSaveProduct: write(({ storage }: RpcContext, actorId: number, input: ProductInput, code?: string) => products.saveProduct(storage, actorId, input, code)),
    shopkitDuplicateProduct: write(({ storage }: RpcContext, actorId: number, code: string) => products.duplicateProduct(storage, actorId, code)),
    shopkitDeleteProduct: write(({ storage }: RpcContext, code: string) => products.deleteProduct(storage, code)),

    shopkitListCategories: read(({ sql }: RpcContext) => products.listCategories(sql)),
    shopkitSaveCategory: write(({ sql }: RpcContext, input: unknown, id?: number) => products.saveCategory(sql, input, id)),
    shopkitDeleteCategory: write(({ sql }: RpcContext, id: number) => products.deleteCategory(sql, id)),
    shopkitOrderCategories: write(({ storage }: RpcContext, ids: number[]) => products.orderCategories(storage, ids)),

    shopkitListInventory: read(({ sql }: RpcContext, search: string) => products.listInventory(sql, search)),
    shopkitAdjustStock: write(({ storage }: RpcContext, actorId: number, id: number, mode: 'add' | 'set', qty: number) => products.adjustStock(storage, actorId, id, mode, qty)),
    shopkitListCatalogs: read(({ sql }: RpcContext) => catalogs.listCatalogs(sql)),
    shopkitGetCatalog: read(({ sql }: RpcContext, id: number) => catalogs.getCatalog(sql, id)),
    shopkitPreviewCatalog: read(({ sql }: RpcContext, input: CatalogInput) => catalogs.previewCatalog(sql, input)),
    shopkitSaveCatalog: write(({ storage }: RpcContext, input: CatalogInput, id?: number) => catalogs.saveCatalog(storage, input, id)),
    shopkitDeleteCatalog: write(({ sql }: RpcContext, id: number) => catalogs.deleteCatalog(sql, id)),
    shopkitRegionStatus: read(({ sql }: RpcContext) => regions.regionStatus(sql)),
    shopkitSaveRegionSource: write(({ storage }: RpcContext, actorId: number, input: unknown) => regions.saveRegionSource(storage, actorId, input)),
    shopkitSyncRegions: steps((ctx: RpcContext) => regions.syncRegions(ctx)),
    shopkitSearchDistricts: read(({ sql }: RpcContext, q: string) => regions.searchDistricts(sql, q)),
    shopkitGetDistrict: read(({ sql }: RpcContext, code: string) => regions.getDistrict(sql, code)),
    shopkitListStockHistory: read(({ sql }: RpcContext, search: string) => products.listStockHistory(sql, search)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
