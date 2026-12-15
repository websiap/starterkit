import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as campaigns from './campaigns'
import type { CampaignAction, CampaignInput, CategoryInput, PageOptionsInput, UpdateInput } from './contract'
import * as content from './content'
import { JOB_KINDS } from './job-kinds'
import { fenceOf, rearmJobs, runJobs, setDispatchPaused } from './jobs'
import * as forms from './forms'
import * as checkout from './checkout'
import * as region from './region'
import * as invoice from './invoice'
import * as settlement from './settlement'
import * as payments from './payments'
import * as media from './media'
import * as reports from './reports'
import * as publicDonations from './public-donations'
import { invalidateDonationsCache, invalidatesPublicDonations } from './cache'
import type { AssetMeta } from './media'
import { migrations } from './schema'

// Fundraising (docs/donations/SPEC.md, DESIGN.md): campaigns, donations and payments. Serves
// `/` (the public campaign listing), `/app` and `/admin` in place of the disabled `home` plugin. Migrations are named
// `donations_*`, RPC methods start with `donations`, tables with `donations_`.
const plugin = definePlugin({
  name: 'donations',
  after: ['auth', 'settings'],
  migrations,
  // The durable job core (jobs.ts): takes the lock per step.
  alarm: (ctx) => runJobs(ctx, JOB_KINDS),
  afterWrite: (ctx, method) => { if (invalidatesPublicDonations(method)) invalidateDonationsCache(ctx.sql) },
  rpc: {
    /** Pauses or resumes external and destructive jobs (the operational backup runbook, phase 10). */
    donationsSetDispatchPaused: write(({ storage, env }: RpcContext, paused: boolean, userId: number | null) => setDispatchPaused(storage, env, paused, userId)),
    /** Points the alarm at due work again: after a restore, or after the effects flag changed. */
    donationsRearmJobs: write(({ storage, env, sql }: RpcContext) => rearmJobs(storage, fenceOf(sql, env))),

    /** Campaigns and their categories (DESIGN §3): administrator work, all of it. */
    donationsCategories: read(({ sql }: RpcContext, userId: number) => campaigns.listCategories(sql, userId)),
    donationsCreateCategory: write(({ storage }: RpcContext, userId: number, name: unknown) => campaigns.createCategory(storage, userId, name)),
    donationsUpdateCategory: write(({ storage }: RpcContext, userId: number, id: number, patch: CategoryInput) => campaigns.updateCategory(storage, userId, id, patch)),
    donationsDeleteCategory: write(({ storage }: RpcContext, userId: number, id: number, moveTo: number | null) => campaigns.deleteCategory(storage, userId, id, moveTo)),
    donationsCampaigns: read(({ sql }: RpcContext, userId: number, search: string) => campaigns.listCampaigns(sql, userId, search)),
    donationsCampaign: read(({ sql }: RpcContext, userId: number, id: number) => campaigns.campaignDetail(sql, userId, id)),
    donationsCreateCampaign: write(({ storage }: RpcContext, userId: number, input: unknown) => campaigns.createCampaign(storage, userId, input)),
    donationsSaveCampaign: write(({ storage }: RpcContext, userId: number, id: number, input: CampaignInput) => campaigns.saveCampaign(storage, userId, id, input)),
    donationsCampaignAction: write(({ storage }: RpcContext, userId: number, id: number, action: Exclude<CampaignAction, 'delete'>) => campaigns.campaignAction(storage, userId, id, action)),
    donationsDeleteCampaign: write(({ storage }: RpcContext, userId: number, id: number) => campaigns.deleteCampaign(storage, userId, id)),
    donationsSavePageOptions: write(({ storage }: RpcContext, userId: number, id: number, input: PageOptionsInput) => campaigns.savePageOptions(storage, userId, id, input)),
    /** The public campaign page behind a short link: no session, published and archived only. */
    donationsPublicCampaign: read(({ sql }: RpcContext, slug: string) => campaigns.publicCampaign(sql, slug)),

    /** The public listing's cards (the prototype's `pub-beranda.html`): published, listed, public categories. */
    donationsPublicList: read(({ sql }: RpcContext) => campaigns.publicList(sql)),

    /** The campaign's story and updates (DESIGN §6): the editor's HTML is sanitized before it is stored. */
    donationsSaveStory: write(async ({ storage, env }: RpcContext, userId: number, id: number, html: unknown) => content.saveStory(storage, userId, id, html, env)),
    donationsPreviewRichText: read(async ({ sql }: RpcContext, userId: number, html: unknown) => content.previewRichText(sql, userId, html)),
    donationsUpdates: read(({ sql }: RpcContext, userId: number, id: number) => content.listUpdates(sql, userId, id)),
    donationsSaveUpdate: write(async ({ storage }: RpcContext, userId: number, id: number, updateId: number | null, input: UpdateInput) => content.saveUpdate(storage, userId, id, updateId, input)),
    donationsDeleteUpdate: write(({ storage }: RpcContext, userId: number, id: number, updateId: number) => content.deleteUpdate(storage, userId, id, updateId)),

    /** The public asset store (DESIGN §6): a staged upload is registered, then attached under domain authorization;
     *  the media route looks a media path up here. Replaced assets are claimed and cleaned up by the job. */
    donationsStageAsset: write(({ storage, env }: RpcContext, userId: number, meta: AssetMeta) => media.stageAsset(storage, userId, meta, env)),
    donationsAttachCampaignCover: write(({ storage, env }: RpcContext, userId: number, campaignId: number, meta: AssetMeta) => media.attachCampaignCover(storage, userId, campaignId, meta, env)),
    donationsMediaAsset: read(({ sql }: RpcContext, path: string) => media.publicMedia(sql, path)),

    /** The donation form (INVENTORY 3.1–3.11): the current version, and its save as a new immutable version. */
    donationsForm: read(({ sql }: RpcContext, id: number) => forms.formOf(sql, id)),
    donationsSaveForm: write(({ storage }: RpcContext, userId: number, id: number, value: unknown) => forms.saveForm(storage, userId, id, value)),

    /** The checkout (DESIGN §4.1): idempotent, server-computed, one transaction. The device data comes from the
     *  request; donors give as guests. */
    donationsCheckout: write(async ({ storage, env }: RpcContext, value: unknown, device: { ip: string; os: string; browser: string; kind: '' | 'mobile' | 'desktop' }) => checkout.checkout(storage, env, value, device)),

    /** The manual-transfer bank accounts (INVENTORY 6.1): administrator work. */
    donationsPaymentAccounts: read(({ sql }: RpcContext, userId: number) => payments.listPaymentAccounts(sql, userId)),
    donationsSavePaymentAccount: write(({ storage }: RpcContext, userId: number, id: number | null, value: unknown) => payments.savePaymentAccount(storage, userId, id, value)),
    donationsDeletePaymentAccount: write(({ storage }: RpcContext, userId: number, id: number) => payments.deletePaymentAccount(storage, userId, id)),

    /** The private invoice (DESIGN §6): the capability exchange, the page's view, the donor's transfer evidence
     *  (never a settlement), revocation, the proof bytes and the public receipt assertion. The token travels from
     *  the cookie; only its hash is looked up. */
    donationsExchangeInvoiceCapability: write(async ({ storage }: RpcContext, token: unknown, clientKey: string) => invoice.exchangeCapability(storage, token, clientKey)),
    donationsInvoiceView: read(async ({ sql }: RpcContext, name: string, token: string | null, userId: number | null) => {
      const tokenHash = token && invoice.CAPABILITY_TEST.test(token) ? await invoice.hashToken(token) : null
      const access = invoice.accessOf(sql, name, tokenHash, userId)
      return access ? invoice.invoiceView(sql, name, access, tokenHash) : { error: 'Invoice tidak ditemukan.', status: 404 as const }
    }),
    donationsReportTransfer: write(async ({ storage }: RpcContext, name: string, token: string | null, userId: number | null, value: unknown, clientKey: string) => {
      const tokenHash = token && invoice.CAPABILITY_TEST.test(token) ? await invoice.hashToken(token) : null
      return invoice.reportTransfer(storage, name, tokenHash, userId, value, clientKey)
    }),
    donationsAttachDonationProof: write(async ({ storage }: RpcContext, name: string, token: string | null, userId: number | null, file: invoice.ProofFile, note: string) => {
      const tokenHash = token && invoice.CAPABILITY_TEST.test(token) ? await invoice.hashToken(token) : null
      return invoice.attachDonationProof(storage, name, tokenHash, userId, file, note)
    }),
    donationsRevokeInvoiceCapability: write(({ storage }: RpcContext, userId: number, name: string) => invoice.revokeCapabilities(storage, userId, name)),
    donationsOpenDonationProof: read(async ({ sql }: RpcContext, name: string, proofId: number, token: string | null, userId: number | null) => {
      const tokenHash = token && invoice.CAPABILITY_TEST.test(token) ? await invoice.hashToken(token) : null
      return invoice.openDonationProof(sql, name, tokenHash, userId, proofId)
    }),
    donationsReceiptAssertion: read(({ sql }: RpcContext, name: string) => invoice.receiptAssertion(sql, name)),
    /** The public receipt page's payload (phase 7 item 5): the assertion plus the configured title, organisation,
     *  address, closing note and QR toggle. */
    donationsReceiptView: read(({ sql }: RpcContext, name: string) => invoice.receiptView(sql, name)),

    /** The staff donation queue and the settlement (DESIGN §4.5, §7): the one audited path a donation takes to
     *  "paid", by any team account. Money events are written here and nowhere else. */
    donationsStaffDonationCampaigns: read(({ sql }: RpcContext, userId: number) => settlement.donationCampaigns(sql, userId)),
    donationsStaffDonations: read(({ sql }: RpcContext, userId: number, status: 'pending' | 'expired' | 'paid' | 'reversed' | 'open', filter?: settlement.DonationFilter) => settlement.listDonations(sql, userId, status, filter)),
    donationsStaffDonation: read(({ sql }: RpcContext, userId: number, id: number) => settlement.donationDetail(sql, userId, id)),
    donationsSettle: write(({ storage, env }: RpcContext, userId: number, id: number, value: unknown) => settlement.settle(storage, env, userId, id, value)),
    /** The team home's counts. */
    donationsTeamSummary: read(({ sql }: RpcContext, userId: number) => settlement.teamSummary(sql, userId)),
    donationsAuditLog: read(({ sql }: RpcContext, userId: number) => settlement.auditLog(sql, userId)),
    /** The campaign/global dashboard (phase 7): the same row scope as the staff queue, aggregated per currency. */
    donationsReport: read(({ sql }: RpcContext, userId: number, filter: reports.ReportFilter) => reports.reportView(sql, userId, filter)),
    /** The export's pages (phase 7): the same filter and scope as the report, read in chunks the browser then writes
     *  to XLSX. Nothing is stored server-side. */
    donationsReportExport: read(({ sql }: RpcContext, userId: number, filter: reports.ReportFilter, offset: number, limit: number) => reports.reportExportPage(sql, userId, filter, offset, limit)),
    /** Opening a donor's proof is a read of sensitive bytes: it is logged. */
    donationsOpenStaffProof: write(({ storage }: RpcContext, userId: number, donationId: number, proofId: number) => settlement.openStaffProof(storage, userId, donationId, proofId)),

    /** The campaign page's donor list: real paid donations, anonymous when the gift is. */
    donationsPublicDonations: read(({ sql }: RpcContext, filter: publicDonations.DonationFilter) => publicDonations.publicDonations(sql, filter)),
    /** The institution's region choices (phase 8 item 5): the zone a date is shown in and the default currency. */
    donationsPublicRegion: read(({ sql }: RpcContext) => ({ timezone: region.timezoneOf(sql), defaultCurrency: region.currencyOf(sql) })),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
