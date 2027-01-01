import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CatalogInput } from './catalog'
import * as catalogs from './catalogs'
import * as couriers from './couriers'
import * as abandoned from './abandoned'
import type { Access } from './permissions'
import type { RefundPreviewInput } from './points-contract'
import * as staff from './staff'
import { adminAccess } from './staff-access'
import * as bundles from './bundles'
import type { PageInput } from './page'
import * as pages from './pages'
import type { BundleInput } from './bundle'
import type { AbandonedInput } from './abandoned-cart'
import * as digital from './digital'
import * as resellerSignups from './reseller-signups'
import type { ApplicationDecision, ApplicationInput, ApplicationStatus, SignupForm } from './reseller-signup'
import * as payments from './payments'
import * as online from './online'
import * as orders from './orders'
import * as feeds from './feeds'
import * as marketing from './marketing'
import * as orderAdmin from './order-admin'
import * as affiliates from './affiliates'
import * as commissions from './commissions'
import * as payouts from './payouts'
import type { AffiliateAction, AffiliateJoinInput, CommissionAdjustInput, PayoutBatchInput } from './affiliate-contract'
import * as balance from './balance'
import type { AdjustBalanceInput } from './balance-contract'
import * as points from './points'
import * as rewards from './rewards'
import * as expiry from './expiry'
import * as customers from './customers'
import type { EmailKey, EmailTemplateInput } from './email-templates'
import * as notifications from './notifications'
import type { Notify } from './notifications'
import type { WhatsappTemplateInput } from './whatsapp'
import * as discountAdmin from './discount-admin'
import * as drafts from './drafts'
import type { PoAction, PoFollow, PoFillLine, PoInput, PoReduceInput, PoWantInput } from './po'
import * as poFollow from './po-follow'
import * as poList from './po-list'
import type { PoReportQuery } from './po-report'
import * as poResults from './po-results'
import * as po from './po-admin'
import * as exports from './exports'
import * as labels from './labels'
import * as specs from './specs'
import type { SpecTableInput } from './spec'
import type { LabelSetInput } from './label'
import type { ExportFilter, ExportKind } from './exports'
import * as reports from './reports'
import type { ReportQuery } from './report'
import type { DraftFinalize, DraftInput } from './draft'
import type { DiscountInput } from './discount-form'
import * as customerAuth from './customer-auth'
import type { AccountInput, CustomerInput, ResellerGroupInput, SignupInput } from './customer'
import type { CheckoutChoice, CheckoutInput, OrderEdit, PaymentAction, PaymentReport, PrintKind, ShippingAction } from './order'
import type { PaymentSettings } from './payment'
import * as store from './storefront'
import { invalidateAfter } from './cache'
import type { ReviewAction, ReviewInput } from './review'
import * as reviews from './reviews'
import { sitemapEntries } from './sitemap'
import type { ProductInput } from './contract'
import * as general from './general'
import { migrations } from './migrations'
import * as products from './products'
import * as regions from './regions'
import type { CourierInput } from './shipping'
import type { CartInputLine } from './cart-pricing'
import { getSecret } from '@/features/settings/server'

const plugin = definePlugin({
  name: 'shopkit',
  after: ['auth', 'settings'],
  migrations,
  // Customer sessions and Lupa Password links: short-lived, left out of backups.
  rowlessTables: ['shopkit_customer_sessions', 'shopkit_customer_resets', 'shopkit_abandoned_checkouts'],
  rpc: {
    shopkitGeneral: read(({ sql }: RpcContext) => general.general(sql)),
    shopkitSaveGeneral: write(({ storage }: RpcContext, actorId: number, input: unknown) => general.saveGeneral(storage, actorId, input)),

    shopkitListProducts: read(({ sql }: RpcContext, search: string) => products.listProducts(sql, search)),
    shopkitGetProduct: read(({ sql }: RpcContext, code: string) => products.getProduct(sql, code)),
    shopkitSaveProduct: write(({ storage }: RpcContext, actorId: number, input: ProductInput, code?: string, costs = true) => products.saveProduct(storage, actorId, input, code, costs)),
    shopkitDuplicateProduct: write(({ storage }: RpcContext, actorId: number, code: string) => products.duplicateProduct(storage, actorId, code)),
    shopkitDeleteProduct: write(({ storage }: RpcContext, code: string) => products.deleteProduct(storage, code)),
    shopkitRestoreProduct: write(({ sql }: RpcContext, code: string) => products.restoreProduct(sql, code)),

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
    shopkitSyncRegions: steps((ctx: RpcContext, first = false) => regions.syncRegions(ctx, first)),
    shopkitSearchDistricts: read(({ sql }: RpcContext, q: string) => regions.searchDistricts(sql, q)),
    shopkitSearchRegions: read(({ sql }: RpcContext, q: string) => regions.searchRegions(sql, q)),
    shopkitGetDistrict: read(({ sql }: RpcContext, code: string) => regions.getDistrict(sql, code)),
    shopkitStoreList: read(({ sql }: RpcContext, options: { q?: string; category?: string; sort?: store.StoreSort; page?: number }) => store.storeList(sql, options)),
    shopkitStoreCatalog: read(({ sql }: RpcContext, slug: string, page?: number) => store.storeCatalog(sql, slug, page)),
    shopkitStoreCart: read(({ sql }: RpcContext, lines: CartInputLine[], customerHash: string | null = null) => store.storeCart(sql, lines, customerAuth.resellerGroupOf(sql, customerHash))),
    shopkitStoreHome: read(({ sql }: RpcContext) => store.storeHome(sql)),
    shopkitStoreProduct: read(({ sql }: RpcContext, slug: string, customerHash: string | null = null) => store.storeProduct(sql, slug, customerAuth.resellerGroupOf(sql, customerHash))),
    shopkitCheckoutPreview: read(({ sql }: RpcContext, lines: CartInputLine[], district: string | null, customerHash: string | null = null, choice?: CheckoutChoice) => orders.checkoutPreview(sql, lines, district, customerHash, choice)),
    shopkitCreateOrder: write((ctx: RpcContext, input: CheckoutInput, clientKey: string, customerHash: string | null = null, notify: Notify | null = null) => expiry.rescheduled(ctx, orders.createOrder(ctx.storage, input, clientKey, customerHash, notify))),
    shopkitDigitalDownload: read(({ sql }: RpcContext, number: string, secret: string, key: string) => digital.digitalDownload(sql, number, secret, key)),
    shopkitResendDigital: write(({ sql }: RpcContext, number: string, notify: Notify, actorId: number) => digital.resendDigital(sql, number, notify, actorId)),
    shopkitStoreInvoice: read(({ sql }: RpcContext, number: string, secret: string) => orders.storeInvoice(sql, number, secret)),
    shopkitListOrders: read(({ sql }: RpcContext, search: string) => orderAdmin.listOrders(sql, search)),
    shopkitGetOrder: read(({ sql }: RpcContext, number: string) => orderAdmin.getAdminOrder(sql, number)),
    /** The Turnstile secret for the checkout route (server only), or null when none is set or it cannot be read. */
    shopkitTurnstileSecret: read(async ({ storage, env }: RpcContext) => getSecret(storage, env, 'shopkit.turnstileSecret').catch((error: unknown) => {
      console.error('shopkit: Turnstile secret unreadable, checkout runs without it:', error instanceof Error ? error.message : error)
      return null
    })),
    shopkitListSpecTables: read(({ sql }: RpcContext) => specs.listSpecTables(sql)),
    shopkitSaveSpecTable: write(({ sql }: RpcContext, input: SpecTableInput, id?: number) => specs.saveSpecTable(sql, input, id)),
    shopkitDeleteSpecTable: write(({ sql }: RpcContext, id: number) => specs.deleteSpecTable(sql, id)),
    shopkitListLabelSets: read(({ sql }: RpcContext) => labels.listLabelSets(sql)),
    shopkitSaveLabelSet: write(({ storage }: RpcContext, input: LabelSetInput, id?: number) => labels.saveLabelSet(storage, input, id)),
    shopkitDeleteLabelSet: write(({ sql }: RpcContext, id: number) => labels.deleteLabelSet(sql, id)),
    shopkitSetOrderLabel: write(({ sql }: RpcContext, actorId: number, number: string, statusId: number) => labels.setOrderLabel(sql, actorId, number, statusId)),
    shopkitSaveStaffNote: write(({ sql }: RpcContext, actorId: number, number: string, note: string) => orderAdmin.saveStaffNote(sql, actorId, number, note)),
    shopkitOrderPaymentAction: write((ctx: RpcContext, actorId: number, number: string, action: PaymentAction, notify: Notify | null = null) => expiry.rescheduled(ctx, orderAdmin.paymentAction(ctx.storage, actorId, number, action, notify))),
    shopkitOrderStockAction: write(({ storage }: RpcContext, actorId: number, number: string, action: 'reduce' | 'restore') => orderAdmin.stockAction(storage, actorId, number, action)),
    shopkitOrderShippingAction: write((ctx: RpcContext, actorId: number, number: string, action: ShippingAction, notify: Notify | null = null) => expiry.rescheduled(ctx, orderAdmin.shippingAction(ctx.storage, actorId, number, action, notify))),
    shopkitPrintData: read(({ sql }: RpcContext, numbers: string[]) => orderAdmin.printData(sql, numbers)),
    shopkitMarkPrinted: write(({ sql }: RpcContext, numbers: string[], kind: PrintKind, printed: boolean) => orderAdmin.markPrinted(sql, numbers, kind, printed)),
    shopkitEditOrder: write((ctx: RpcContext, actorId: number, number: string, input: OrderEdit) => expiry.rescheduled(ctx, orderAdmin.editOrder(ctx.storage, actorId, number, input))),
    shopkitListCustomers: read(({ sql }: RpcContext, search: string) => customers.listCustomers(sql, search)),
    shopkitGetCustomer: read(({ sql }: RpcContext, code: string) => customers.getCustomer(sql, code)),
    shopkitSaveCustomer: write(({ storage }: RpcContext, input: CustomerInput, code: string | null) => customers.saveCustomer(storage, input, code)),
    shopkitDeleteCustomer: write(({ sql }: RpcContext, code: string) => customers.deleteCustomer(sql, code)),
    shopkitCustomerDeleteInfo: read(({ sql }: RpcContext, code: string) => customers.customerDeleteInfo(sql, code)),
    shopkitSignup: write(({ storage, env }: RpcContext, input: SignupInput, clientKey: string, origin = '') => customerAuth.signup(storage, env.AUTH_PEPPER, input, clientKey, origin)),
    shopkitLogin: write(({ storage, env }: RpcContext, email: unknown, password: unknown, clientKey: string) => customerAuth.login(storage, env.AUTH_PEPPER, email, password, clientKey)),
    shopkitLogout: write(({ sql }: RpcContext, hash: string | null) => customerAuth.logout(sql, hash)),
    shopkitAccount: read(({ sql }: RpcContext, hash: string | null) => customerAuth.getAccount(sql, hash)),
    shopkitSaveAccount: write(({ storage }: RpcContext, hash: string | null, input: AccountInput) => customerAuth.saveAccount(storage, hash, input)),
    shopkitChangeCustomerPassword: write(({ storage, env }: RpcContext, hash: string | null, current: unknown, next: unknown) => customerAuth.changePassword(storage, env.AUTH_PEPPER, hash, current, next)),
    shopkitRequestReset: write(({ storage }: RpcContext, email: unknown, clientKey: string, origin: string) => customerAuth.requestReset(storage, email, clientKey, origin)),
    shopkitResetPassword: write(({ storage, env }: RpcContext, token: unknown, password: unknown) => customerAuth.resetPassword(storage, env.AUTH_PEPPER, token, password)),
    shopkitLoginAs: write(({ storage }: RpcContext, staffId: number, code: string) => customerAuth.loginAs(storage, staffId, code)),
    shopkitSetCustomerPassword: write(({ storage, env }: RpcContext, staffId: number, code: string, password: unknown) => customerAuth.setPassword(storage, env.AUTH_PEPPER, staffId, code, password)),
    shopkitStaffAccess: read(({ sql }: RpcContext, userId: number) => staff.accessOf(sql, userId)),
    shopkitStaff: read(({ sql }: RpcContext, selfId: number) => staff.listStaff(sql, selfId)),
    shopkitSaveStaffAccess: write(({ sql }: RpcContext, actorId: number, userId: number, access: Access) => staff.saveAccess(sql, actorId, userId, access)),
    shopkitBundles: read(({ sql }: RpcContext) => bundles.listBundles(sql)),
    shopkitGetBundle: read(({ sql }: RpcContext, code: string) => bundles.getBundle(sql, code)),
    shopkitSaveBundle: write(({ storage }: RpcContext, input: BundleInput, code: string | null) => bundles.saveBundle(storage, input, code)),
    shopkitPages: read(({ sql }: RpcContext) => pages.listPages(sql)),
    shopkitGetPage: read(({ sql }: RpcContext, id: number) => pages.getPage(sql, id)),
    shopkitSavePage: write(({ sql }: RpcContext, input: PageInput, id: number | null) => pages.savePage(sql, input, id)),
    shopkitDeletePage: write(({ sql }: RpcContext, id: number) => pages.deletePage(sql, id)),
    shopkitOrderPages: write(({ storage }: RpcContext, ids: number[]) => pages.orderPages(storage, ids)),
    /** What every storefront page needs, in one call; `tags`: the page may run tracking tags. */
    shopkitPageFrame: read(({ sql }: RpcContext, tags: boolean) => ({ general: general.general(sql), pages: pages.footerPages(sql), tracking: tags ? marketing.storeTracking(sql) : null, affiliateQuery: affiliates.storeAffiliateQuery(sql) })),
    shopkitCountPurchase: write(({ storage }: RpcContext, number: string, secret: string) => marketing.countPurchase(storage, number, secret)),
    shopkitFeedFile: read(({ sql }: RpcContext, token: string, origin: string) => feeds.feedFile(sql, token, origin)),
    shopkitFeed: read(({ sql }: RpcContext, origin: string) => ({ ...feeds.feedSettings(sql), ...feeds.feedReport(sql, origin) })),
    shopkitSaveFeed: write(({ storage }: RpcContext, actorId: number, input: unknown) => feeds.saveFeed(storage, actorId, input)),
    shopkitRenewFeed: write(({ sql }: RpcContext, actorId: number) => feeds.renewFeed(sql, actorId)),
    shopkitTracking: read(({ sql }: RpcContext) => marketing.trackingSettings(sql)),
    shopkitSaveTracking: write(({ storage }: RpcContext, actorId: number, input: unknown) => marketing.saveTracking(storage, actorId, input)),
    shopkitStorePage: read(({ sql }: RpcContext, slug: string) => pages.storePageBySlug(sql, slug)),
    shopkitDeleteBundle: write(({ sql }: RpcContext, code: string) => bundles.deleteBundle(sql, code)),
    shopkitStoreBundle: read(({ sql }: RpcContext, slug: string, customerHash: string | null) => bundles.storeBundle(sql, slug, customerAuth.resellerGroupOf(sql, customerHash))),
    shopkitSaveReview: write(({ storage }: RpcContext, number: string, secret: string, code: string, input: ReviewInput, clientKey: string) => reviews.saveReview(storage, number, secret, code, input, clientKey)),
    shopkitDeleteReview: write(({ storage }: RpcContext, number: string, secret: string, code: string) => reviews.deleteReview(storage, number, secret, code)),
    shopkitStoreReviews: read(({ sql }: RpcContext, slug: string, before: number | null) => reviews.storeReviews(sql, slug, before)),
    shopkitListReviews: read(({ sql }: RpcContext, search: string) => reviews.listReviews(sql, search)),
    shopkitReviewAction: write(({ storage }: RpcContext, actorId: number, id: number, input: ReviewAction) => reviews.reviewAction(storage, actorId, id, input)),
    shopkitSitemap: read(({ sql }: RpcContext) => sitemapEntries(sql)),
    shopkitStoreBundles: read(({ sql }: RpcContext) => bundles.storeBundles(sql)),
    shopkitRecordAbandoned: write((ctx: RpcContext, input: AbandonedInput, clientKey: string, customerHash: string | null, origin: string) =>
      expiry.rescheduled(ctx, abandoned.recordAbandoned(ctx.sql, input, clientKey, customerHash, origin))),
    shopkitAbandoned: read(({ sql }: RpcContext) => abandoned.listAbandoned(sql)),
    shopkitAbandonedReminder: read(({ sql }: RpcContext) => abandoned.abandonedReminder(sql)),
    shopkitDeleteAbandoned: write(({ sql }: RpcContext, id: number) => abandoned.deleteAbandoned(sql, id)),
    shopkitAbandonedCart: read(({ sql }: RpcContext, token: string) => abandoned.abandonedCart(sql, token)),
    shopkitSetAbandonedReminder: write((ctx: RpcContext, value: string) => expiry.rescheduled(ctx, abandoned.setAbandonedReminder(ctx.sql, value))),
    shopkitResellerForm: read(({ sql }: RpcContext) => resellerSignups.signupForm(sql)),
    shopkitSaveResellerForm: write(({ sql }: RpcContext, form: SignupForm) => resellerSignups.saveSignupForm(sql, form)),
    shopkitResellerSignupPage: read(({ sql }: RpcContext, hash: string | null) => resellerSignups.signupPage(sql, hash)),
    shopkitApplyReseller: write(({ storage }: RpcContext, hash: string | null, input: ApplicationInput, origin: string) => resellerSignups.applyForReseller(storage, hash, input, origin)),
    shopkitResellerApplications: read(({ sql }: RpcContext, status: ApplicationStatus) => resellerSignups.listApplications(sql, status)),
    shopkitDecideReseller: write(({ sql }: RpcContext, actorId: number, id: number, decision: ApplicationDecision, origin: string) => resellerSignups.decideApplication(sql, actorId, id, decision, origin)),
    shopkitResellerGroups: read(({ sql }: RpcContext) => customers.listResellerGroups(sql)),
    shopkitSaveResellerGroup: write(({ sql }: RpcContext, input: ResellerGroupInput, id: number | null) => customers.saveResellerGroup(sql, input, id)),
    shopkitDeleteResellerGroup: write(({ sql }: RpcContext, id: number) => customers.deleteResellerGroup(sql, id)),
    shopkitListDiscounts: read(({ sql }: RpcContext, search: string) => discountAdmin.listDiscounts(sql, search)),
    shopkitGetDiscount: read(({ sql }: RpcContext, publicId: string) => discountAdmin.getDiscount(sql, publicId)),
    shopkitSaveDiscount: write(({ sql }: RpcContext, input: DiscountInput, publicId: string | null) => discountAdmin.saveDiscount(sql, input, publicId)),
    shopkitDeleteDiscount: write(({ sql }: RpcContext, publicId: string) => discountAdmin.deleteDiscount(sql, publicId)),
    shopkitListPo: read(({ sql }: RpcContext, search: string) => po.listPo(sql, search)),
    shopkitGetPo: read(({ sql }: RpcContext, code: string) => po.getPo(sql, code)),
    shopkitSavePo: write((ctx: RpcContext, input: PoInput, code: string | null) => expiry.rescheduled(ctx, po.savePo(ctx.storage, input, code))),
    shopkitActPo: write((ctx: RpcContext, actorId: number, code: string, action: PoAction, notify: Notify | null = null) => expiry.rescheduled(ctx, po.actPo(ctx.storage, actorId, code, action, notify))),
    shopkitFollowPo: write((ctx: RpcContext, actorId: number, code: string, input: PoFollow) => expiry.rescheduled(ctx, poFollow.followPo(ctx.storage, actorId, code, input))),
    shopkitPoTable: read(({ sql }: RpcContext, code: string) => poFollow.poTable(sql, code)),
    shopkitPoReport: read(({ sql }: RpcContext, query: PoReportQuery, costs: boolean) => poResults.poReport(sql, query, costs)),
    shopkitPoPeriodReport: read(({ sql }: RpcContext, code: string, costs: boolean) => poResults.poPeriodReport(sql, code, costs)),
    shopkitPoReportTable: read(({ sql }: RpcContext, source: string | PoReportQuery, costs: boolean) => poResults.poReportTable(sql, source, costs)),
    shopkitPoRecap: read(({ sql }: RpcContext, code: string) => poList.poRecap(sql, code)),
    shopkitReducePo: write(({ storage }: RpcContext, actorId: number, code: string, input: PoReduceInput) => poList.reducePo(storage, actorId, code, input)),
    shopkitMyPo: read(({ sql }: RpcContext, hash: string | null) => poList.myPo(sql, hash)),
    shopkitMyPoList: read(({ sql }: RpcContext, hash: string | null, code: string) => poList.myPoList(sql, hash, code)),
    shopkitFillPo: write(({ storage }: RpcContext, hash: string | null, code: string, lines: PoFillLine[]) => poList.fillPo(storage, hash, code, lines)),
    shopkitWantPo: write(({ storage }: RpcContext, hash: string | null, code: string, input: PoWantInput) => poList.wantPo(storage, hash, code, input)),
    shopkitPoEstimate: read(({ sql }: RpcContext, hash: string | null, code: string, lines: PoFillLine[]) => poList.previewPo(sql, hash, code, lines)),
    shopkitStorePo: read(({ sql }: RpcContext, code: string) => poList.storePo(sql, code)),
    shopkitDeletePo: write(({ sql }: RpcContext, code: string) => po.deletePo(sql, code)),
    shopkitCanReportPayment: read(({ sql }: RpcContext, number: string, secret: string) => orders.canReportPayment(sql, number, secret)),
    shopkitReportPayment: write((ctx: RpcContext, number: string, secret: string, input: PaymentReport, proof: string | null, clientKey: string, notify: Notify | null = null) => expiry.rescheduled(ctx, orders.reportPayment(ctx.storage, number, secret, input, proof, clientKey, notify))),
    shopkitScheduleAlarm: write(({ storage }: RpcContext) => expiry.scheduleAlarm(storage)),
    shopkitListEmailLog: read(({ sql }: RpcContext, search: string) => notifications.listEmailLog(sql, search)),
    shopkitGetEmailLog: read(({ sql }: RpcContext, id: number) => notifications.getEmailLog(sql, id)),
    shopkitListWhatsappTemplates: read(({ sql }: RpcContext) => notifications.listWhatsappTemplates(sql)),
    shopkitSaveWhatsappTemplate: write(({ sql }: RpcContext, input: WhatsappTemplateInput, id: number | null) => notifications.saveWhatsappTemplate(sql, input, id)),
    shopkitDeleteWhatsappTemplate: write(({ sql }: RpcContext, id: number) => notifications.deleteWhatsappTemplate(sql, id)),
    shopkitOrderWhatsapp: read(({ sql }: RpcContext, number: string, notify: Notify) => notifications.orderWhatsapp(sql, number, notify)),
    shopkitSalesReport: read(({ sql }: RpcContext, query: ReportQuery) => reports.salesReport(sql, query)),
    shopkitHomeFigures: read(({ sql }: RpcContext) => reports.homeFigures(sql)),
    shopkitExportTable: read(({ sql }: RpcContext, kind: Exclude<ExportKind, 'points' | 'redemptions' | 'affiliate_transactions' | 'affiliate_payouts'>, origin: string, filter: ExportFilter) => exports.exportTable(sql, kind, origin, filter)),
    shopkitExportPointsPage: read(({ sql }: RpcContext, afterId = 0, limit = exports.EXPORT_PAGE_SIZE) => exports.exportPointsPage(sql, afterId, limit)),
    shopkitExportAffiliateTransactionsPage: read(({ sql }: RpcContext, afterId = 0, limit = exports.EXPORT_PAGE_SIZE) => exports.exportAffiliateTransactionsPage(sql, afterId, limit)),
    shopkitExportAffiliatePayoutsPage: read(({ sql }: RpcContext, afterId = 0, limit = exports.EXPORT_PAGE_SIZE, fullBank = false) => exports.exportAffiliatePayoutsPage(sql, afterId, limit, fullBank)),
    shopkitExportRedemptionsPage: read(({ sql }: RpcContext, afterId = 0, limit = exports.EXPORT_PAGE_SIZE, fullBank = false) => exports.exportRedemptionsPage(sql, afterId, limit, fullBank)),
    shopkitToday: read(({ sql }: RpcContext) => reports.today(sql)),
    shopkitListDrafts: read(({ sql }: RpcContext) => drafts.listDrafts(sql)),
    shopkitGetDraft: read(({ sql }: RpcContext, number: string) => drafts.getDraft(sql, number)),
    shopkitSaveDraft: write(({ sql }: RpcContext, actorId: number, input: DraftInput, number: string | null) => drafts.saveDraft(sql, actorId, input, number)),
    shopkitDuplicateOrder: write(({ sql }: RpcContext, actorId: number, number: string) => drafts.duplicateOrder(sql, actorId, number)),
    shopkitDeleteDraft: write(({ sql }: RpcContext, number: string) => drafts.deleteDraft(sql, number)),
    shopkitFinalizeDraft: write((ctx: RpcContext, actorId: number, number: string, confirm: DraftFinalize, notify: Notify | null) =>
      expiry.rescheduled(ctx, drafts.finalizeDraft(ctx.storage, actorId, number, confirm, notify))),
    shopkitSendsEmail: read(({ sql }: RpcContext, ...keys: EmailKey[]) => notifications.sendsEmail(sql, ...keys)),
    shopkitListEmailTemplates: read(({ sql }: RpcContext) => notifications.listEmailTemplates(sql)),
    shopkitSaveEmailTemplate: write(({ sql }: RpcContext, key: string, input: EmailTemplateInput) => notifications.saveEmailTemplate(sql, key, input)),
    shopkitResetEmailTemplate: write(({ sql }: RpcContext, key: string) => notifications.resetEmailTemplate(sql, key)),
    shopkitSendTestEmail: write(({ sql }: RpcContext, key: string, to: unknown, notify: Notify) => notifications.sendTestEmail(sql, key, to, notify)),
    shopkitCancelOrder: write((ctx: RpcContext, number: string, secret: string, clientKey: string) => expiry.rescheduled(ctx, orders.cancelOrder(ctx.storage, number, secret, clientKey))),
    shopkitRequestRefund: write((ctx: RpcContext, number: string, secret: string, reason: string, clientKey: string) => expiry.rescheduled(ctx, orders.requestRefund(ctx.storage, number, secret, reason, clientKey))),
    shopkitFindOrderLink: write(({ storage }: RpcContext, number: string, contact: string, clientKey: string) => orders.findOrderLink(storage, number, contact, clientKey)),
    shopkitPaymentSettings: read(({ sql }: RpcContext) => payments.paymentSettings(sql)),
    shopkitStartOnline: steps((ctx: RpcContext, number: string, secret: string, clientKey: string, origin: string) => online.startOnline(ctx, number, secret, clientKey, origin)),
    shopkitCheckOnline: steps((ctx: RpcContext, number: string, secret: string, clientKey: string) => online.checkOnline(ctx, number, secret, clientKey)),
    shopkitDuitkuCallback: steps((ctx: RpcContext, fields: Record<string, string>) => online.duitkuCallback(ctx, fields)),
    shopkitTestDuitku: read((ctx: RpcContext) => online.testDuitku(ctx)),
    shopkitSavePaymentSettings: write(({ storage }: RpcContext, actorId: number, input: PaymentSettings) => payments.savePaymentSettings(storage, actorId, input)),
    shopkitListCouriers: read(({ sql }: RpcContext) => couriers.listCouriers(sql)),
    shopkitGetCourier: read(({ sql }: RpcContext, id: number) => couriers.getCourier(sql, id)),
    shopkitSaveCourier: write(({ storage }: RpcContext, input: CourierInput, id?: number) => couriers.saveCourier(storage, input, id)),
    shopkitDeleteCourier: write(({ sql }: RpcContext, id: number) => couriers.deleteCourier(sql, id)),
    shopkitShippingSettings: read(({ sql }: RpcContext) => couriers.shippingSettings(sql)),
    shopkitSaveShippingSettings: write(({ storage }: RpcContext, actorId: number, input: unknown) => couriers.saveShippingSettings(storage, actorId, input)),
    shopkitDeliveryNeeds: read(({ sql }: RpcContext) => couriers.deliveryNeeds(sql)),
    shopkitQuoteShipping: read(({ sql }: RpcContext, district: string, grams: number) => couriers.quoteShipping(sql, district, grams)),
    shopkitListStockHistory: read(({ sql }: RpcContext, search: string) => products.listStockHistory(sql, search)),
    shopkitPointSettings: read(({ sql }: RpcContext) => points.pointSettings(sql)),
    shopkitCountPreview: read(({ sql }: RpcContext, fromDay?: string) => points.countPreview(sql, fromDay)),
    shopkitPointsEnabled: read(({ sql }: RpcContext) => rewards.pointsEnabled(sql)),
    shopkitPointsUse: read(({ sql }: RpcContext) => rewards.pointsUseSetting(sql)),
    shopkitSavePointSettings: write((ctx: RpcContext, actorId: number, input: unknown, origin = '') => expiry.rescheduled(ctx, points.savePointSettings(ctx.storage, actorId, input, Date.now(), origin))),
    shopkitCustomerPoints: read(({ sql }: RpcContext, code: string, page = 1) => points.customerPoints(sql, code, page)),
    shopkitAdjustPoints: write((ctx: RpcContext, actorId: number, input: points.AdjustPointsInput) => expiry.rescheduled(ctx, points.adjustPoints(ctx.storage, actorId, input))),
    shopkitConvertPoints: write((ctx: RpcContext, sessionHash: string | null, input: points.ConvertPointsInput, clientKey: string) => expiry.rescheduled(ctx, points.convertPoints(ctx.storage, sessionHash, input, clientKey))),
    shopkitRefundPreview: read(({ sql }: RpcContext, number: string, input: RefundPreviewInput) => orderAdmin.refundPreview(sql, number, input)),
    shopkitListRewards: read(({ sql }: RpcContext) => rewards.listRewards(sql)),
    shopkitSaveReward: write(({ sql }: RpcContext, input: unknown, id: number | null = null) => rewards.saveReward(sql, input, id)),
    shopkitDeleteReward: write(({ sql }: RpcContext, id: number) => rewards.deleteReward(sql, id)),
    shopkitOrderRewards: write(({ storage }: RpcContext, ids: number[]) => rewards.orderRewards(storage, ids)),
    shopkitRewardSchedule: read(({ sql }: RpcContext) => rewards.rewardSchedule(sql)),
    shopkitSaveRewardSchedule: write(({ sql }: RpcContext, input: unknown, actorId = 1) => rewards.saveRewardSchedule(sql, input, actorId)),
    shopkitListRewardWindows: read(({ sql }: RpcContext, periodId?: number) => rewards.listRewardWindows(sql, periodId)),
    shopkitSaveRewardWindow: write((ctx: RpcContext, input: unknown, id: number | null = null) => expiry.rescheduled(ctx, rewards.saveRewardWindow(ctx.sql, input, id))),
    shopkitDeleteRewardWindow: write((ctx: RpcContext, id: number) => expiry.rescheduled(ctx, rewards.deleteRewardWindow(ctx.sql, id))),
    shopkitPointsSummary: read(({ sql }: RpcContext, sessionHash: string | null) => rewards.pointsSummary(sql, sessionHash)),
    shopkitStoreRewards: read(({ sql }: RpcContext, sessionHash: string | null, opts?: { page?: number; reqPage?: number }) => rewards.storeRewards(sql, sessionHash, Date.now(), opts)),
    shopkitRedeemReward: write((ctx: RpcContext, sessionHash: string | null, input: rewards.RedeemInput, clientKey: string, origin = '') => expiry.rescheduled(ctx, rewards.redeemReward(ctx.storage, sessionHash, input, clientKey, origin))),
    shopkitCancelRedemption: write((ctx: RpcContext, sessionHash: string | null, code: string, seenVoidedPoints?: number) => expiry.rescheduled(ctx, rewards.cancelRedemption(ctx.storage, sessionHash, code, Date.now(), seenVoidedPoints))),
    shopkitRedemptionsWaiting: read(({ sql }: RpcContext) => rewards.redemptionsWaiting(sql)),
    shopkitHasAnyRedemption: read(({ sql }: RpcContext) => rewards.hasAnyRedemption(sql)),
    shopkitHasOpenRedemption: read(({ sql }: RpcContext) => rewards.hasOpenRedemption(sql)),
    shopkitListRedemptions: read(({ sql }: RpcContext, opts?: { status?: rewards.RedemptionStatus; q?: string; page?: number }) => rewards.listRedemptions(sql, opts)),
    shopkitGetRedemption: read(({ sql }: RpcContext, code: string, full = false) => rewards.getRedemption(sql, code, full)),
    shopkitActRedemption: write((ctx: RpcContext, actorId: number, code: string, action: rewards.RedemptionAction, origin = '') => expiry.rescheduled(ctx, rewards.actRedemption(ctx.storage, actorId, code, action, origin))),
    shopkitBalanceEnabled: read(({ sql }: RpcContext) => balance.balanceEnabled(sql)),
    shopkitBalanceSettings: read(({ sql }: RpcContext) => balance.balanceSettings(sql)),
    shopkitSaveBalanceSettings: write((ctx: RpcContext, actorId: number, enabled: boolean, months?: number, origin = '', allowPartial?: boolean) => expiry.rescheduled(ctx, balance.saveBalanceSettings(ctx.storage.sql, actorId, enabled, months, origin, Date.now(), allowPartial))),
    shopkitHasPositiveBalance: read(({ sql }: RpcContext) => balance.hasPositiveBalance(sql)),
    shopkitHasBalanceEverUsed: read(({ sql }: RpcContext) => balance.hasBalanceEverUsed(sql)),
    shopkitBalanceOverview: read(({ sql }: RpcContext, opts?: { page?: number; size?: number }) => balance.balanceOverview(sql, opts)),
    shopkitReconcileBalances: read(({ sql }: RpcContext) => balance.reconcileBalances(sql)),
    shopkitCustomerBalance: read(({ sql }: RpcContext, code: string, page = 1) => balance.customerBalance(sql, code, page)),
    shopkitAdjustBalance: write((ctx: RpcContext, actorId: number, code: string, input: AdjustBalanceInput, origin = '') => expiry.rescheduled(ctx, balance.adjustBalance(ctx.storage, actorId, code, input, origin))),
    shopkitBalanceSummary: read(({ sql }: RpcContext, sessionHash: string | null) => balance.balanceSummary(sql, sessionHash)),
    shopkitStoreBalance: read(({ sql }: RpcContext, sessionHash: string | null, page = 1) => balance.storeBalance(sql, sessionHash, page)),
    shopkitAffiliateEnabled: read(({ sql }: RpcContext) => affiliates.affiliateEnabled(sql)),
    shopkitHasAnyAffiliate: read(({ sql }: RpcContext) => affiliates.hasAnyAffiliate(sql)),
    shopkitAffiliateSettings: read(({ sql }: RpcContext) => affiliates.affiliateSettings(sql)),
    shopkitSaveAffiliateSettings: write(({ sql }: RpcContext, actorId: number, input: unknown, origin = '') => affiliates.saveAffiliateSettings(sql, actorId, input, origin)),
    shopkitListAffiliates: read(({ sql }: RpcContext, opts: { status?: string; q?: string; page?: number }, fullBank = false) => affiliates.listAffiliates(sql, opts, fullBank)),
    shopkitGetAffiliate: read(({ sql }: RpcContext, id: number, fullBank = false) => affiliates.getAffiliate(sql, id, fullBank)),
    shopkitAddAffiliateByStaff: write(({ sql }: RpcContext, actorId: number, customerCode: string) => affiliates.addAffiliateByStaff(sql, actorId, customerCode)),
    shopkitActAffiliate: write(({ sql }: RpcContext, actorId: number, id: number, input: AffiliateAction, origin = '') => affiliates.actAffiliate(sql, actorId, id, input, origin)),
    shopkitAffiliateSummary: read(({ sql }: RpcContext, sessionHash: string | null) => affiliates.affiliateSummary(sql, sessionHash)),
    shopkitAffiliateSignupPage: read(({ sql }: RpcContext, sessionHash: string | null) => affiliates.affiliateSignupPage(sql, sessionHash)),
    shopkitJoinAffiliate: write(({ storage }: RpcContext, sessionHash: string | null, input: AffiliateJoinInput, clientKey: string, origin = '') => affiliates.joinAffiliate(storage, sessionHash, input, clientKey, origin)),
    shopkitStoreAffiliateView: read(({ sql }: RpcContext, sessionHash: string | null, origin = '') => affiliates.storeAffiliateView(sql, sessionHash, origin)),
    shopkitStoreAffiliateCommissions: read(({ sql }: RpcContext, sessionHash: string | null, page = 1) => affiliates.storeAffiliateCommissions(sql, sessionHash, page)),
    shopkitStoreAffiliateAdjustments: read(({ sql }: RpcContext, sessionHash: string | null, page = 1) => affiliates.storeAffiliateAdjustments(sql, sessionHash, page)),
    shopkitStoreAffiliatePayouts: read(({ sql }: RpcContext, sessionHash: string | null, page = 1) => affiliates.storeAffiliatePayouts(sql, sessionHash, page)),
    shopkitGetAffiliateByCustomer: read(({ sql }: RpcContext, customerCode: string, fullBank = false) => affiliates.getAffiliateByCustomerCode(sql, customerCode, fullBank)),
    shopkitAgreeAffiliateTerms: write(({ sql }: RpcContext, sessionHash: string | null, version: number) => affiliates.agreeAffiliateTerms(sql, sessionHash, version)),
    shopkitUpdateAffiliatePayout: write(({ sql }: RpcContext, sessionHash: string | null, raw: unknown) => affiliates.updateAffiliatePayout(sql, sessionHash, raw)),
    // Paket B Stage 3 (16m Part 1): commissions, refusal, Ubah Komisi.
    shopkitListCommissions: read(({ sql }: RpcContext, opts: { state?: string; affiliateCode?: string; page?: number; includeBuyer: boolean }) => commissions.listCommissions(sql, opts)),
    shopkitAffiliateCommissions: read(({ sql }: RpcContext, id: number, page = 1) => commissions.affiliateCommissionEntries(sql, id, page)),
    shopkitRefuseCommission: write((ctx: RpcContext, orderId: number, actorId: number, reason: unknown) => expiry.rescheduled(ctx, commissions.refuseCommission(ctx.storage.sql, orderId, actorId, reason))),
    shopkitAdjustCommission: write(({ sql }: RpcContext, affiliateId: number, actorId: number, input: CommissionAdjustInput) => commissions.adjustCommission(sql, affiliateId, actorId, input)),
    // Paket B Stage 3 (16m Part 2): affiliate payouts, Batalkan Pencairan, Home reminder.
    shopkitListPayoutCandidates: read(({ sql }: RpcContext, page = 1) => payouts.listPayoutCandidates(sql, Date.now(), { page })),
    shopkitListPayouts: read(({ sql }: RpcContext, opts: { status?: string; affiliateCode?: string; page?: number }) => payouts.listPayouts(sql, opts)),
    shopkitCreatePayoutBatch: write((ctx: RpcContext, actorId: number, input: PayoutBatchInput, origin = '') => payouts.createPayoutBatch(ctx.storage, actorId, input, Date.now(), origin)),
    shopkitCancelPayout: write((ctx: RpcContext, actorId: number, payoutId: number, reason: unknown) => payouts.cancelPayout(ctx.storage, actorId, payoutId, reason)),
    shopkitPayoutReminderCount: read(({ sql }: RpcContext) => payouts.payoutReminderCount(sql)),
  },
  /** Expires unpaid orders past their time (expiry.ts); it schedules itself. */
  // Duitku's payment callback: signed, from its servers.
  serverApi: { prefix: '/api/webhook/duitku' },
  afterWrite: (ctx, method) => invalidateAfter(ctx.sql, method),
  alarm: (ctx) => expiry.runAlarm(ctx),
  adminAccess: (env, user, request) => adminAccess(env, user, request),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
