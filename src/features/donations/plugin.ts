import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as accounts from './accounts'
import * as assignment from './assignment'
import * as campaigns from './campaigns'
import { distributionInput, trackingInput } from './contract'
import type { BankInput, CampaignAction, CampaignCsInput, CampaignInput, CategoryInput, CodePurpose, PageOptionsInput, ProfileInput, StaffInput, UpdateInput, VerificationAction } from './contract'
import * as codes from './codes'
import * as content from './content'
import { JOB_KINDS } from './job-kinds'
import * as members from './members'
import * as resets from './resets'
import * as verification from './verification'
import { fenceOf, rearmJobs, runJobs, setDispatchPaused } from './jobs'
import * as forms from './forms'
import * as checkout from './checkout'
import * as tracking from './tracking'
import * as security from './security'
import * as region from './region'
import * as invoice from './invoice'
import * as settlement from './settlement'
import * as contacts from './contacts'
import * as tasks from './tasks'
import * as followup from './followup'
import * as jobops from './jobops'
import * as payments from './payments'
import * as media from './media'
import * as reports from './reports'
import * as imports from './imports'
import * as embeds from './embeds'
import type { AssetMeta } from './media'
import { migrations } from './schema'

// Fundraising (docs/donations/SPEC.md, DESIGN.md): campaigns, donations, payments, fundraisers and payouts. Serves
// `/` (the public campaign listing), `/app` and `/admin` in place of the disabled `home` plugin. Migrations are named
// `donations_*`, RPC methods start with `donations`, tables with `donations_`.
const plugin = definePlugin({
  name: 'donations',
  after: ['auth', 'settings'],
  migrations,
  // The durable job core (jobs.ts): takes the lock per step.
  alarm: (ctx) => runJobs(ctx, JOB_KINDS),
  rpc: {
    /** Pauses or resumes external and destructive jobs (the operational backup runbook, phase 10). */
    donationsSetDispatchPaused: write(({ storage, env }: RpcContext, paused: boolean, userId: number | null) => setDispatchPaused(storage, env, paused, userId)),
    /** Points the alarm at due work again: after a restore, or after the effects flag changed. */
    donationsRearmJobs: write(({ storage, env, sql }: RpcContext) => rearmJobs(storage, fenceOf(sql, env))),

    /** The public signup form (`donations.signupOpen`): account, party and session in one transaction. */
    donationsSignup: write(({ storage, env }: RpcContext, input: unknown, clientKey: string) => accounts.signup(storage, env.AUTH_PEPPER, input, clientKey)),
    donationsMyProfile: read(({ sql }: RpcContext, userId: number) => accounts.myProfile(sql, userId)),
    donationsSaveMyProfile: write(({ storage }: RpcContext, userId: number, input: ProfileInput) => accounts.saveMyProfile(storage, userId, input)),
    donationsSaveMyBank: write(({ storage, env }: RpcContext, userId: number, input: BankInput) => accounts.saveMyBank(storage, env.AUTH_PEPPER, userId, input)),
    donationsMyRoles: read(({ sql }: RpcContext, userId: number) => accounts.myRoles(sql, userId)),

    donationsListMembers: read(({ sql }: RpcContext, userId: number, search: string) => members.listMembers(sql, userId, search)),
    donationsSetStaff: write(({ storage }: RpcContext, userId: number, targetId: number, input: StaffInput) => members.setStaff(storage, userId, targetId, input)),

    donationsMyVerification: read(({ sql }: RpcContext, userId: number) => verification.myVerification(sql, userId)),
    donationsSaveMyVerification: write(({ storage }: RpcContext, userId: number, details: Record<string, string>) => verification.saveMyDetails(storage, userId, details)),
    donationsAttachVerificationDocument: write(({ storage }: RpcContext, userId: number, slot: string, file: verification.StoredFile) => verification.attachMyDocument(storage, userId, slot, file)),
    donationsSubmitVerification: write(({ storage }: RpcContext, userId: number) => verification.submitMine(storage, userId)),
    donationsListVerifications: read(({ sql }: RpcContext, userId: number, search: string) => verification.listVerifications(sql, userId, search)),
    donationsVerification: read(({ sql }: RpcContext, userId: number, id: number) => verification.verificationDetail(sql, userId, id)),
    donationsDecideVerification: write(({ storage }: RpcContext, userId: number, id: number, action: VerificationAction, reason: string) => verification.decide(storage, userId, id, action, reason)),
    /** Writes: each opening of a document is logged. */
    donationsOpenVerificationDocument: write(({ storage }: RpcContext, userId: number, id: number, slot: string) => verification.openDocument(storage, userId, id, slot)),

    /** Reverse WhatsApp number verification (DESIGN §2): codes the member sends from their own WhatsApp. */
    donationsMyCodes: read(({ sql }: RpcContext, userId: number) => codes.myCodes(sql, userId)),
    donationsRequestCode: write(async ({ storage, env }: RpcContext, userId: number, input: { purpose: CodePurpose; number?: string; password?: string }, clientKey: string) => codes.requestCode(storage, env.AUTH_PEPPER, userId, input, clientKey)),
    donationsCancelMyCodes: write(({ storage }: RpcContext, userId: number) => codes.cancelMyCodes(storage, userId)),
    donationsListCodes: read(({ sql }: RpcContext, userId: number) => codes.listCodes(sql, userId)),
    donationsActOnCode: write(async ({ storage, env }: RpcContext, userId: number, id: number, action: 'match' | 'cancel', code: unknown) => codes.actOnCode(storage, env.AUTH_PEPPER, userId, id, action, code)),

    /** The CS/administrator password reset (DESIGN §2): CS records the confirmed request, admin sets the temporary password. */
    donationsListResets: read(({ sql }: RpcContext, userId: number) => resets.listResets(sql, userId)),
    donationsRequestReset: write(({ storage }: RpcContext, userId: number, targetId: number, note: string) => resets.requestReset(storage, userId, targetId, note)),
    donationsCompleteReset: write(async ({ storage, env }: RpcContext, userId: number, id: number, password: unknown) => resets.completeReset(storage, env.AUTH_PEPPER, userId, id, password)),
    donationsCancelReset: write(({ storage }: RpcContext, userId: number, id: number) => resets.cancelReset(storage, userId, id)),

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

    /** The weighted CS team of a campaign (DESIGN §3 `campaign_cs`). */
    donationsCampaignCs: read(({ sql }: RpcContext, userId: number, id: number) => assignment.listCampaignCs(sql, userId, id)),
    donationsSetCampaignCs: write(({ storage }: RpcContext, userId: number, id: number, targetId: number, weight: number | null) => assignment.setCampaignCs(storage, userId, id, targetId, weight)),

    /** The public asset store (DESIGN §6): a staged upload is registered, then attached under domain authorization;
     *  the media route looks a media path up here. Replaced assets are claimed and cleaned up by the job. */
    donationsStageAsset: write(({ storage, env }: RpcContext, userId: number, meta: AssetMeta) => media.stageAsset(storage, userId, meta, env)),
    donationsAttachCampaignCover: write(({ storage, env }: RpcContext, userId: number, campaignId: number, meta: AssetMeta) => media.attachCampaignCover(storage, userId, campaignId, meta, env)),
    donationsAttachProfilePhoto: write(({ storage, env }: RpcContext, userId: number, meta: AssetMeta) => media.attachProfilePhoto(storage, userId, meta, env)),
    donationsMediaAsset: read(({ sql }: RpcContext, path: string) => media.publicMedia(sql, path)),

    /** The donation form (INVENTORY 3.1–3.11): the current version, and its save as a new immutable version. */
    donationsForm: read(({ sql }: RpcContext, id: number) => forms.formOf(sql, id)),
    donationsSaveForm: write(({ storage }: RpcContext, userId: number, id: number, value: unknown) => forms.saveForm(storage, userId, id, value)),

    /** The checkout (DESIGN §4.1): idempotent, server-computed, one transaction. The device data comes from the
     *  request; the session is optional (a guest may donate where the form allows it). */
    donationsCheckout: write(async ({ storage, env }: RpcContext, value: unknown, device: { ip: string; os: string; browser: string; kind: '' | 'mobile' | 'desktop' }, userId: number | null) => checkout.checkout(storage, env, value, device, userId)),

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
     *  "paid" — an administrator anywhere, a CS with `canMarkPaid` on the donations assigned to them. Money
     *  events are written here and nowhere else. */
    donationsStaffDonationCampaigns: read(({ sql }: RpcContext, userId: number) => settlement.donationCampaigns(sql, userId)),
    donationsStaffDonations: read(({ sql }: RpcContext, userId: number, status: 'pending' | 'expired' | 'paid' | 'reversed' | 'open', filter?: settlement.DonationFilter) => settlement.listDonations(sql, userId, status, filter)),
    donationsStaffDonation: read(({ sql }: RpcContext, userId: number, id: number) => settlement.donationDetail(sql, userId, id)),
    donationsSettle: write(({ storage, env }: RpcContext, userId: number, id: number, value: unknown) => settlement.settle(storage, env, userId, id, value)),
    donationsAuditLog: read(({ sql }: RpcContext, userId: number) => settlement.auditLog(sql, userId)),
    /** The campaign/global dashboard (phase 7): the same row scope as the staff queue, aggregated per currency. */
    donationsReport: read(({ sql }: RpcContext, userId: number, filter: reports.ReportFilter) => reports.reportView(sql, userId, filter)),
    /** The export's pages (phase 7): the same filter and scope as the report, read in chunks the browser then writes
     *  to XLSX. Nothing is stored server-side. */
    donationsReportExport: read(({ sql }: RpcContext, userId: number, filter: reports.ReportFilter, offset: number, limit: number) => reports.reportExportPage(sql, userId, filter, offset, limit)),
    /** Imports by paste (phase 7): the targets, the preview (a read that writes nothing) and the all-or-nothing,
     *  idempotent save. Administrator only; imported paid history is inert. */
    donationsImportTargets: read(({ sql }: RpcContext, userId: number) => imports.importTargets(sql, userId)),
    donationsImportDonationsPreview: read(({ sql }: RpcContext, userId: number, campaignId: number, records: unknown) => imports.previewDonations(sql, userId, campaignId, records)),
    donationsImportDonationsSave: write(({ storage }: RpcContext, userId: number, campaignId: number, key: string, records: unknown) => imports.saveDonations(storage, userId, campaignId, key, records)),
    donationsImportGroupsPreview: read(({ sql }: RpcContext, userId: number, groupId: number, records: unknown) => imports.previewGroups(sql, userId, groupId, records)),
    donationsImportGroupsSave: write(({ storage }: RpcContext, userId: number, groupId: number, key: string, records: unknown) => imports.saveGroups(storage, userId, groupId, key, records)),
    donationsImports: read(({ sql }: RpcContext, userId: number) => imports.importHistory(sql, userId)),
    /** Opening a donor's proof is a read of sensitive bytes: logged like the verification documents are. */
    donationsOpenStaffProof: write(({ storage }: RpcContext, userId: number, donationId: number, proofId: number) => settlement.openStaffProof(storage, userId, donationId, proofId)),

    donationsContacts: read(({ sql }: RpcContext, userId: number, filter: contacts.ContactFilter) => contacts.listContacts(sql, userId, filter)),
    donationsContact: read(({ sql }: RpcContext, userId: number, id: number) => contacts.contactDetail(sql, userId, id)),
    donationsContactCreate: write(({ sql }: RpcContext, userId: number, input: contacts.ContactInput) => contacts.createContact(sql, userId, input)),
    donationsContactUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: contacts.ContactInput) => contacts.updateContact(sql, userId, id, input)),
    donationsContactDelete: write(({ sql }: RpcContext, userId: number, id: number) => contacts.deleteContact(sql, userId, id)),
    donationsContactGroups: read(({ sql }: RpcContext, userId: number) => contacts.listGroups(sql, userId)),
    donationsContactGroupCreate: write(({ sql }: RpcContext, userId: number, input: contacts.GroupInput) => contacts.createGroup(sql, userId, input)),
    donationsContactGroupUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: contacts.GroupInput) => contacts.updateGroup(sql, userId, id, input)),
    donationsContactGroupDelete: write(({ sql }: RpcContext, userId: number, id: number) => contacts.deleteGroup(sql, userId, id)),

    donationsTasks: write(({ sql }: RpcContext, userId: number, tab: tasks.TaskTab, kind: tasks.TaskKind | 'all') => tasks.listTasks(sql, userId, tab, kind)),
    donationsTask: write(({ sql }: RpcContext, userId: number, id: number) => tasks.taskDetail(sql, userId, id)),
    donationsTaskCreate: write(({ storage }: RpcContext, userId: number, donationId: number) => tasks.createReceiptLinkTask(storage, userId, donationId)),
    donationsTaskMark: write(({ sql }: RpcContext, userId: number, id: number, value: unknown) => tasks.markTask(sql, userId, id, value)),
    donationsTaskTemplates: read(({ sql }: RpcContext, userId: number) => tasks.listTemplates(sql, userId)),
    donationsTaskTemplateUpdate: write(({ sql }: RpcContext, userId: number, id: number, input: tasks.TemplateInput) => tasks.updateTemplate(sql, userId, id, input)),
    donationsTeamAlerts: read(({ sql }: RpcContext, userId: number) => tasks.teamAlerts(sql, userId)),

    donationsFollowupStages: read(({ sql }: RpcContext, userId: number) => followup.listStages(sql, userId)),
    donationsFollowupStageUpdate: write(({ storage }: RpcContext, userId: number, stage: number, value: unknown) => followup.updateStage(storage, userId, stage, value)),
    donationsCampaignFollowup: write(({ storage }: RpcContext, userId: number, campaignId: number, enabled: unknown) => followup.setCampaignFollowup(storage, userId, campaignId, enabled)),
    donationsSchedules: read(({ sql }: RpcContext, userId: number, groupId: number) => {
      const error = contacts.staffActor(sql, userId)
      return 'error' in error ? error : followup.listSchedules(sql, groupId)
    }),
    donationsScheduleSave: write(({ storage, env }: RpcContext, userId: number, id: number | null, value: unknown) => followup.saveSchedule(storage, env, userId, id, value)),
    donationsScheduleDelete: write(({ storage }: RpcContext, userId: number, id: number, groupId: number) => followup.deleteSchedule(storage, userId, id, groupId)),

    donationsJobs: read(({ sql }: RpcContext, userId: number, state: 'open' | 'pending' | 'leased' | 'succeeded' | 'failed' | 'unknown' | 'cancelled' | 'settled') => jobops.jobOpsView(sql, userId, state)),
    donationsJobRetry: write(({ storage, env }: RpcContext, userId: number, id: number, value: unknown) => jobops.retryJob(storage, env, userId, id, value)),
    donationsJobCancel: write(({ storage, env }: RpcContext, userId: number, id: number) => jobops.cancelJobById(storage, env, userId, id)),
    donationsDispatchSet: write(({ storage, env }: RpcContext, userId: number, paused: unknown) => jobops.setDispatch(storage, env, userId, paused)),

    /** Stored listing definitions (PLAN phase 8 item 1): administrator work, and the public read their embeds use. */
    donationsListings: read(({ sql }: RpcContext, userId: number) => embeds.listings(sql, userId)),
    donationsListing: read(({ sql }: RpcContext, userId: number, id: number) => embeds.listingDetail(sql, userId, id)),
    donationsSaveListing: write(({ storage }: RpcContext, userId: number, id: number | null, value: unknown, copyFrom: number | null) => embeds.saveListing(storage, userId, id, value, copyFrom)),
    /** The campaign's tracking override (INVENTORY 2.17; phase 8 item 4): switch and pixel ids, never a script. */
    donationsSaveCampaignTracking: write(({ storage }: RpcContext, userId: number, id: number, value: unknown) => campaigns.saveTracking(storage, userId, id, trackingInput(value))),
    donationsSaveCampaignDistribution: write(({ storage }: RpcContext, userId: number, id: number, value: unknown) => campaigns.saveDistribution(storage, userId, id, distributionInput(value))),
    donationsDeleteListing: write(({ storage }: RpcContext, userId: number, id: number) => embeds.deleteListing(storage, userId, id)),
    donationsPublicListing: read(({ sql }: RpcContext, key: string, page: number) => embeds.embedListing(sql, key, page)),
    /** The fragments' public reads: real paid donations (anonymous when the gift is), and the totals per currency. */
    donationsPublicDonations: read(({ sql }: RpcContext, filter: embeds.DonationFilter) => embeds.publicDonations(sql, filter)),
    donationsPublicTotals: read(({ sql }: RpcContext, filter: { slug?: string | null; year?: number | null }) => embeds.publicTotals(sql, filter)),
    /** The listing's social proof: the institution-wide switch and its real recent gifts (phase 8 item 3). */
    donationsPublicProof: read(({ sql }: RpcContext) => embeds.publicProof(sql)),
    /** The tracking a public page may load (phase 8 item 4): the effective ids and the consent text, never the token. */
    donationsPublicTracking: read(({ sql }: RpcContext, slug: string | null) => tracking.publicTracking(sql, slug)),
    /** The IP and WhatsApp allow/block lists (INVENTORY 16.1–16.2): administrator work, so an entry can be audited. */
    /** The institution's region choices (phase 8 item 5): the zone a date is shown in and the default currency. */
    donationsPublicRegion: read(({ sql }: RpcContext) => ({ timezone: region.timezoneOf(sql), defaultCurrency: region.currencyOf(sql) })),
    donationsAccessRules: read(({ sql }: RpcContext, userId: number) => security.accessList(sql, userId)),
    donationsSaveAccessRule: write(({ storage }: RpcContext, userId: number, value: unknown) => security.saveAccessRule(storage, userId, value)),
    donationsDeleteAccessRule: write(({ storage }: RpcContext, userId: number, id: number) => security.deleteAccessRule(storage, userId, id)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
