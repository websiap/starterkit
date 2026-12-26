import { getSetting } from '@/features/settings/server'
import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { invalidateStorefront, invalidatesStorefront } from './cache'
import type { BlockAction, BlockInput } from './contract'
import type { ProfileInput } from './profile'
import { migrations } from './migrations'
import * as pages from './pages'
import * as profile from './server'
import type { ProductInput } from './product'
import * as products from './products'
import type { ReviewFilter, ReviewInput } from './review'
import * as reviews from './reviews'
import { productView, reviewPage, storefront } from './storefront'
import type { CheckoutInput, OrderAction, OrderFilter, PaymentSettings, TransferReport } from './order'
import * as buyers from './buyers'
import { retryMail } from './mail-state'
import * as online from './online'
import * as orders from './orders'
import * as payments from './payments'
import type { StatHit, StatPeriod } from './stat'
import * as stats from './stats'
import { trackingOf } from './trackings'
import * as vouchers from './vouchers'
import type { VoucherInput } from './voucher'

// Kioslink: the creator's storefront (`/`), its pages and blocks, digital products, checkout, orders, vouchers, and Area Pembeli, and statistics.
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
    kiosBlockHtml: read(({ sql }: RpcContext, id: number) => pages.blockHtml(sql, id)),
    kiosUpdateBlock: write(({ sql }: RpcContext, id: number, input: BlockInput) => pages.updateBlock(sql, id, input)),
    kiosBlockAction: write(({ sql }: RpcContext, id: number, action: BlockAction) => pages.blockAction(sql, id, action)),
    kiosDeleteBlock: write(({ sql }: RpcContext, id: number) => pages.deleteBlock(sql, id)),
    kiosGetProduct: read(({ sql }: RpcContext, id: number) => products.getProduct(sql, id)),
    kiosAddProduct: write(({ sql }: RpcContext, pageId: number, input: ProductInput) => products.addProduct(sql, pageId, input)),
    kiosUpdateProduct: write(({ sql }: RpcContext, id: number, input: ProductInput) => products.updateProduct(sql, id, input)),
    kiosImported: read(({ sql }: RpcContext, ref: string) => products.imported(sql, ref)),
    kiosImportedRefs: read(({ sql }: RpcContext) => products.importedRefs(sql)),
    kiosImportProduct: write(({ sql }: RpcContext, pageId: number, ref: string, input: ProductInput, notes: string[]) => products.importProduct(sql, pageId, ref, input, notes)),
    kiosStopFlashSale: write(({ sql }: RpcContext, id: number) => products.stopProductFlash(sql, id)),
    kiosProductView: read(({ sql }: RpcContext, code: string) => productView(sql, code)),
    kiosReorderBlocks: write(({ sql }: RpcContext, pageId: number, ids: number[]) => pages.reorderBlocks(sql, pageId, ids)),
    kiosPaymentSettings: read(({ sql }: RpcContext) => payments.paymentSettings(sql)),
    kiosSavePaymentSettings: write(({ sql }: RpcContext, actorId: number | null, input: PaymentSettings) => payments.savePaymentSettings(sql, actorId, input)),
    kiosCreateOrder: write((ctx: RpcContext, code: string, input: CheckoutInput, clientKey: string, origin: string) =>
      orders.rescheduled(ctx, orders.createOrder(ctx.storage, code, input, clientKey, origin))),
    kiosOrder: read(({ sql }: RpcContext, number: string, secret: string) => orders.getPublicOrder(sql, number, secret)),
    kiosOrderPage: read(({ sql }: RpcContext) => ({ profile: profile.getProfile(sql), zone: getSetting(sql, 'kios.timezone'), tracking: trackingOf(sql) })),
    kiosReportTransfer: write((ctx: RpcContext, number: string, secret: string, report: TransferReport, clientKey: string, origin: string) =>
      orders.rescheduled(ctx, orders.reportTransfer(ctx.storage, number, secret, report, clientKey, origin))),
    kiosListOrders: read(({ sql }: RpcContext, filter: OrderFilter) => orders.listOrders(sql, filter)),
    kiosExportOrders: read(({ sql }: RpcContext, filter: OrderFilter) => orders.exportOrders(sql, filter)),
    kiosOrderDetail: read(({ sql }: RpcContext, number: string) => orders.getOrderDetail(sql, number)),
    kiosSaveOrderNote: write(({ sql }: RpcContext, number: string, note: string) => orders.saveOrderNote(sql, number, note)),
    kiosOrderAction: write((ctx: RpcContext, number: string, action: OrderAction, origin: string) =>
      orders.rescheduled(ctx, orders.orderAction(ctx.storage, number, action, origin))),
    kiosStartOnline: steps((ctx: RpcContext, number: string, secret: string, clientKey: string, origin: string) => online.startOnline(ctx, number, secret, clientKey, origin)),
    kiosCheckOnline: steps((ctx: RpcContext, number: string, secret: string, clientKey: string) => online.checkOnline(ctx, number, secret, clientKey)),
    kiosDuitkuCallback: steps((ctx: RpcContext, fields: Record<string, string>) => online.duitkuCallback(ctx, fields)),
    kiosTestDuitku: read((ctx: RpcContext) => online.testDuitku(ctx)),
    kiosBuyerRequestCode: write(async (ctx: RpcContext, email: string, clientKey: string) => orders.rescheduled(ctx, await buyers.requestCode(ctx.storage, email, clientKey))),
    kiosDeliverMail: steps((ctx: RpcContext) => online.deliverMail(ctx)),
    kiosBuyerSignIn: write((ctx: RpcContext, email: string, code: string, clientKey: string) => buyers.signIn(ctx.storage, email, code, clientKey)),
    kiosBuyerSignOut: write(({ sql }: RpcContext, hash: string | null) => buyers.signOut(sql, hash)),
    kiosBuyerArea: read(({ sql }: RpcContext, hash: string | null) => buyers.buyerArea(sql, hash)),
    kiosListVouchers: read(({ sql }: RpcContext) => vouchers.listVouchers(sql)),
    kiosSaveVoucher: write(({ sql }: RpcContext, id: number | null, input: VoucherInput) => vouchers.saveVoucher(sql, id, input)),
    kiosDeleteVoucher: write(({ sql }: RpcContext, id: number) => vouchers.deleteVoucher(sql, id)),
    kiosCheckVoucher: write((ctx: RpcContext, productCode: string, code: string, clientKey: string) => vouchers.checkVoucher(ctx.storage, productCode, code, clientKey)),
    kiosBuyerFile: read(({ sql }: RpcContext, hash: string | null, fileId: number) => buyers.buyerFile(sql, hash, fileId)),
    kiosBuyerAddonFile: read(({ sql }: RpcContext, hash: string | null, fileId: number) => buyers.buyerAddonFile(sql, hash, fileId)),
    kiosSaveReview: write((ctx: RpcContext, hash: string | null, code: string, input: ReviewInput, clientKey: string) => reviews.saveReview(ctx.storage, hash, code, input, clientKey)),
    kiosDeleteReview: write(({ sql }: RpcContext, hash: string | null, code: string) => reviews.deleteReview(sql, hash, code)),
    kiosReviews: read(({ sql }: RpcContext, productId: number, before: number | null) => reviewPage(sql, productId, before)),
    kiosListReviews: read(({ sql }: RpcContext, filter: ReviewFilter) => reviews.listReviews(sql, filter)),
    kiosChangeReview: write(({ sql }: RpcContext, id: number, change: { hidden?: boolean; reply?: string }) => reviews.changeReview(sql, id, change)),
    kiosRecordHit: write(({ sql }: RpcContext, hit: StatHit) => stats.recordHit(sql, hit)),
    kiosStats: read(({ sql }: RpcContext, period: StatPeriod, blockId: number | null) => stats.readStats(sql, period, blockId)),
    kiosHome: read(({ sql }: RpcContext, period: StatPeriod) => stats.readHome(sql, period)),
  },
  rowlessTables: ['kios_buyer_codes', 'kios_buyer_sessions'],
  // Duitku's callback: a form post from its servers, signed (checked in online.ts), without a session or Origin.
  serverApi: { prefix: '/api/webhook/duitku' },
  alarm: (ctx) => online.runAlarm(ctx),
  afterWrite: (ctx, method, result) => {
    if (invalidatesStorefront(method)) invalidateStorefront(ctx.sql)
    if (method === 'saveSettings' && 'mail.host' in ((result as { settings?: object }).settings ?? {})) retryMail(ctx.storage)
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
