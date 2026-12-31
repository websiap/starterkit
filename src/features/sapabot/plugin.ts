import { definePlugin, read, steps, write, type RpcOf } from '@/server/plugin'
import { migrations } from './schema'
import * as sapabot from './server'
import * as kbDocs from './kb/docs'
import * as kbSemantic from './kb/semantic'
import * as catalog from './catalog'
import * as convs from './conversations'
import * as autoReplies from './auto/server'
import type { AutoReplyInput } from './auto/contract'
import type { PreviewInput } from './auto/preview'
import * as delivery from './delivery'
import * as live from './live'
import * as autoDb from './automation/db'
import { runAlarm } from './automation/runner'
import { ensureRecurringJobs, forgetOldJobs, getNextNightlyRunAt, rescheduleNightlyJob, startJobs } from './jobs'
import * as telegram from './channels/telegram-connection'
import * as campaigns from './campaigns'
import type { SendOutcome } from './channels/sender'
import * as costs from './costs'
import { recordAiUsage } from './ai-usage'
import { getSetting } from '@/features/settings/read'
import { adminSettings, putSetting, saveSettings } from '@/features/settings/server'
import { AGENT_SECTION, agentRegistry } from './agent/settings'
import type {
  AiCall,
  AiPriceRow,
  AiPurpose,
  AppendMessageInput,
  AutonomyLevel,
  CatalogItemInput,
  ChannelId,
  KbDocInput,
  LeadInput,
  LeadStatus,
  NoAnswerInput,
  ReceiveInput,
  WaIdentityChange,
  WaReport,
  Resolution,
  Sentiment,
  SuggestionPayload,
  TicketInput,
} from './contract'

const plugin = definePlugin({
  name: 'sapabot',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['sb_rate', 'sb_chunk_vectors', 'sb_vector_deletes'],
  serverApi: {
    prefix: '/api/webhooks',
    error: c => c.json({ ok: false, error: 'internal_error' }, 500),
  },
  init({ state }) {
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  },
  fetch({ state, sql }, request) {
    if (new URL(request.url).pathname !== live.LIVE_PATH) return null
    return live.connectStaff(state, sql, request.headers.get(live.SESSION_HASH_HEADER))
  },
  webSocketMessage({ sql }, socket) {
    live.receiveStaff(sql, socket)
  },
  afterWrite({ state, storage, sql }, method) {
    startJobs(storage, () => getSetting(sql, 'sapabot.nightlyHourWib'))
    live.broadcastAfterWrite(state, method)
  },
  alarm(ctx) {
    return runAlarm(ctx)
  },
  rpc: {
    sapabotStatus: read(ctx => sapabot.getStatus(ctx)),
    sapabotAiConfig: read(ctx => sapabot.getAiConfig(ctx)),
    sapabotDraftAiConfig: read((ctx, changes: unknown) => sapabot.draftAiConfig(ctx, changes)),
    sapabotAgentSummary: read(ctx => sapabot.getAgentSummary(ctx)),
    sapabotAgentSettings: read(({ storage, env }, token: string | null) => adminSettings(storage, env, token, agentRegistry)),
    sapabotSaveAgentSettings: write(({ storage, env }, token: string | null, changes: unknown) =>
      saveSettings(storage, env, token, AGENT_SECTION, changes, agentRegistry),
    ),
    sapabotAgentBehavior: read(({ sql }) => sapabot.getAgentBehavior(sql)),
    sapabotChannelConfig: read(ctx => sapabot.getChannelConfig(ctx)),
    sapabotCalcomConfig: read(ctx => sapabot.getCalcomConfig(ctx)),
    sapabotChannelsSummary: read(ctx => sapabot.getChannelsSummary(ctx)),
    sapabotConnectTelegram: steps((ctx, origin: string, pasted: string | null, userId: number | null) =>
      telegram.connectTelegram(ctx, origin, pasted, userId),
    ),
    sapabotDisconnectTelegram: steps((ctx, origin: string, userId: number | null) => telegram.disconnectTelegram(ctx, origin, userId)),
    sapabotSecureTelegram: steps((ctx, host: string) => telegram.secureTelegram(ctx, host)),
    sapabotQueueOwnerMail: write(({ storage }, to: string, alert: { subject: string; body: string }) =>
      sapabot.queueOwnerMail(storage, to, alert),
    ),

    // Knowledge Base
    sapabotListKbDocs: read(({ sql }) => kbDocs.listKbDocs(sql)),
    sapabotGetKbDoc: read(({ sql }, id: string) => kbDocs.getKbDoc(sql, id)),
    sapabotSaveKbDoc: write(({ storage }, input: KbDocInput) => kbDocs.upsertKbDoc(storage, input)),
    sapabotDeleteKbDoc: write(({ storage }, id: string) => kbDocs.deleteKbDoc(storage, id)),
    sapabotSearchKbFts: read(({ sql }, query: string, limit?: number) => kbDocs.searchKbFts(sql, query, limit)),
    sapabotGetKbChunks: read(({ sql }, ids: number[]) => kbDocs.getKbChunksByIds(sql, ids)),
    sapabotSemanticStatus: read(({ sql, env }) => kbSemantic.getSemanticStatus(sql, env)),
    sapabotVectorPending: read(({ sql }, batchSize?: number) => kbSemantic.getPendingVectors(sql, batchSize)),
    sapabotMarkVectorsSynced: write(({ sql }, chunkIds: number[]) => kbSemantic.markVectorsSynced(sql, chunkIds)),
    sapabotClearVectorDeletes: write(({ sql }, chunkIds: number[]) => kbSemantic.clearVectorDeletes(sql, chunkIds)),
    sapabotResetVectorState: write(({ sql }) => kbSemantic.resetVectorState(sql)),

    // Catalog
    sapabotListCatalog: read(({ sql }, activeOnly?: boolean) => catalog.listCatalog(sql, activeOnly)),
    sapabotGetCatalogItem: read(({ sql }, id: string) => catalog.getCatalogItem(sql, id)),
    sapabotSaveCatalogItem: write(({ sql }, input: CatalogItemInput) => catalog.upsertCatalogItem(sql, input)),
    sapabotDeleteCatalogItem: write(({ sql }, id: string) => catalog.deleteCatalogItem(sql, id)),
    sapabotSearchCatalog: read(({ sql }, query: string, limit?: number) => catalog.searchCatalog(sql, query, limit)),
    sapabotPreviewCatalogImport: read((_, records: catalog.CatalogImportRow[]) =>
      catalog.previewCatalogImport(records),
    ),
    sapabotCommitCatalogImport: write(({ storage }, records: catalog.CatalogImportRow[]) =>
      catalog.commitCatalogImport(storage, records),
    ),

    // Conversations, Inbox, Messages, Spam, Dedupe, Leads, Tickets
    sapabotGetOrCreateConv: write(
      ({ sql }, channel: ChannelId, channelUserId: string, displayName?: string) =>
        convs.getOrCreateConversation(sql, channel, channelUserId, displayName),
    ),
    sapabotGetConv: read(({ sql }, id: string) => convs.getConversationById(sql, id)),
    sapabotWaChannelUserId: read(({ sql }, waUserId: string) => convs.waChannelUserId(sql, waUserId)),
    sapabotChangeWaIdentity: write(({ sql }, change: WaIdentityChange) => convs.changeWaIdentity(sql, change)),
    sapabotListConvs: read(({ sql }, opts?: { q?: string; filter?: string; channel?: string; limit?: number }) =>
      convs.listConversations(sql, opts),
    ),
    sapabotSetConvPaused: write(({ sql }, id: string, pausedUntil: number | null) =>
      convs.setConversationPausedUntil(sql, id, pausedUntil),
    ),
    sapabotIsConvPaused: read(({ sql }, id: string) => convs.isConversationPaused(sql, id)),
    sapabotAppendMessage: write(({ sql }, input: AppendMessageInput) => convs.appendMessage(sql, input)),
    sapabotLastMessages: read(({ sql }, conversationId: string, limit?: number) =>
      convs.lastMessages(sql, conversationId, limit),
    ),
    sapabotThread: read(({ sql }, conversationId: string, limit: number) => convs.threadMessages(sql, conversationId, limit)),
    sapabotPhotoOf: read(({ sql }, conversationId: string, messageId: string) => convs.photoOf(sql, conversationId, messageId)),
    sapabotReceive: write(async (ctx, input: ReceiveInput) => convs.receiveMessage(ctx.storage, input, await sapabot.hasAi(ctx))),
    sapabotNoAnswer: write(({ storage }, input: NoAnswerInput) => convs.answerWithoutAi(storage, input)),
    sapabotSetSendError: write(({ sql }, messageId: string, error: string) => convs.recordSendError(sql, messageId, error)),
    sapabotKeepWaId: write(({ sql, state }, waId: string, messageId: string, part?: number, parts?: number) => {
      const { changed, alert } = delivery.keepWaId(sql, waId, messageId, part, parts)
      if (changed) live.broadcast(state, 'sapabotKeepWaId')
      return alert
    }),
    sapabotWaReports: write(({ sql, state }, reports: WaReport[]) => {
      const { changed, alerts } = delivery.applyWaReports(sql, reports)
      if (changed) live.broadcast(state, 'sapabotWaReports')
      return alerts
    }),
    sapabotStartTurn: write(({ sql }, conversationId: string) => convs.startTurn(sql, conversationId)),
    sapabotFinishTurn: write(({ sql }, answer: AppendMessageInput, ownPause: number | null, calls: AiCall[]) =>
      convs.finishTurn(sql, answer, ownPause, calls),
    ),
    sapabotClaimWebhookId: write(({ sql }, key: string, ttlMs?: number) =>
      convs.claimWebhookRequestId(sql, key, ttlMs),
    ),
    sapabotCreateLead: write(({ sql }, input: LeadInput) => convs.createLead(sql, input)),
    sapabotListLeads: read(({ sql }, opts?: { q?: string; status?: string }) => convs.listLeads(sql, opts)),
    sapabotUpdateLeadStatus: write(({ sql }, id: string, status: LeadStatus) =>
      convs.updateLeadStatus(sql, id, status),
    ),
    sapabotDeleteLead: write(({ sql }, id: string) => convs.deleteLead(sql, id)),
    sapabotExportLeadsCsv: read(({ sql }) => convs.exportLeadsCsv(sql)),
    sapabotCreateTicket: write(({ sql }, input: TicketInput) => convs.createTicket(sql, input)),
    sapabotListTickets: read(({ sql }, status?: string) => convs.listTickets(sql, status)),
    sapabotResolveTicket: write(({ sql }, id: string, userId: number | null) =>
      convs.resolveTicket(sql, id, userId),
    ),

    // Auto replies and menus
    sapabotListAutoReplies: read(({ sql }) => autoReplies.listAutoReplies(sql)),
    sapabotSaveAutoReply: write(({ storage }, id: number | null, input: AutoReplyInput, userId: number | null) =>
      autoReplies.saveAutoReply(storage, id, input, userId),
    ),
    sapabotAddAutoExamples: write(({ storage }, userId: number | null) => autoReplies.addAutoExamples(storage, userId)),
    sapabotSetAutoReplyEnabled: write(({ sql }, id: number, enabled: boolean, userId: number | null) =>
      autoReplies.setAutoReplyEnabled(sql, id, enabled, userId),
    ),
    sapabotMoveAutoReply: write(({ storage }, id: number, direction: 'up' | 'down') =>
      autoReplies.moveAutoReply(storage, id, direction),
    ),
    sapabotDeleteAutoReply: write(({ sql }, id: number) => autoReplies.deleteAutoReply(sql, id)),
    sapabotPreviewAutoReply: read(async (ctx, input: PreviewInput) => autoReplies.previewAutoReply(ctx.sql, input, await sapabot.hasAi(ctx))),

    // Automation: Insights, Customer Facts, Flywheel, Follow-up, Watchdog, Purge, Jobs
    sapabotEnsureJobs: write(({ storage, sql }) =>
      ensureRecurringJobs(storage, getSetting(sql, 'sapabot.nightlyHourWib')),
    ),
    sapabotNightlySchedule: read(({ sql }) => ({
      nightlyAnalysis: getSetting(sql, 'sapabot.nightlyAnalysis'),
      nightlyHourWib: getSetting(sql, 'sapabot.nightlyHourWib'),
      nextNightlyAt: getNextNightlyRunAt(sql),
    })),
    sapabotSetNightlyAnalysis: write(({ sql }, on: boolean, userId: number | null) => putSetting(sql, 'sapabot.nightlyAnalysis', on, userId)),
    sapabotSetNightlyHour: write(({ storage, sql }, hourWib: number) => {
      const clamped = Math.max(0, Math.min(23, Math.floor(Number.isFinite(hourWib) ? hourWib : 2)))
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('sapabot.nightlyHourWib', ?, datetime('now'), NULL)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        JSON.stringify(clamped),
      )
      const nextNightlyAt = rescheduleNightlyJob(storage, clamped)
      return { nightlyAnalysis: getSetting(sql, 'sapabot.nightlyAnalysis'), nightlyHourWib: clamped, nextNightlyAt }
    }),
    sapabotClaimAiRun: write(({ sql }, kind: 'analysis' | 'improvement') => autoDb.claimAiRun(sql, kind)),
    sapabotEndAiRun: write(({ sql }, kind: 'analysis' | 'improvement') => autoDb.endAiRun(sql, kind)),
    sapabotPickPendingInsights: read(({ sql }, now?: number, limit?: number) =>
      autoDb.pickPendingInsights(sql, now, limit),
    ),
    sapabotCountPendingInsights: read(({ sql }, now?: number) => autoDb.countPendingInsights(sql, now)),
    sapabotUpsertInsight: write(
      (
        { sql },
        input: {
          conversationId: string
          analyzedAt: number
          sentiment: Sentiment
          resolution: Resolution
          botScore: number
          topics: string[]
          summary: string
          missedKb: string | null
          saleOpportunity: boolean
          customerFacts: string[]
        },
      ) => autoDb.upsertInsight(sql, input),
    ),
    sapabotListInsights: read(({ sql }, limit?: number) => autoDb.listInsights(sql, limit)),
    sapabotCustomerFacts: read(({ sql }, conversationId: string, limit?: number) =>
      autoDb.getCustomerFacts(sql, conversationId, limit),
    ),
    sapabotListMissedKb: read(({ sql }, sinceMs: number, limit?: number) =>
      autoDb.listMissedKbQuestions(sql, sinceMs, limit),
    ),
    sapabotListRecentTakeovers: read(({ sql }, sinceMs: number, limit?: number) =>
      autoDb.listRecentTakeoverConvs(sql, sinceMs, limit),
    ),
    sapabotGradeFailed: write(({ sql }, conversationId: string, upTo: number) => autoDb.gradeFailed(sql, conversationId, upTo)),
    sapabotDraftFailed: write(({ sql }, question: string) => autoDb.draftFailed(sql, question)),
    sapabotNoLesson: write(({ sql }, conversationId: string, upTo: number) => autoDb.noLessonIn(sql, conversationId, upTo)),
    sapabotCreateSuggestion: write(
      (
        { sql },
        input: {
          kind: 'kb_entry' | 'leccion'
          fingerprint: string
          title: string
          payload: SuggestionPayload
          evidence?: string
        },
      ) => autoDb.createSuggestionIfNew(sql, input),
    ),
    sapabotListSuggestions: read(({ sql }, status?: string) => autoDb.listSuggestions(sql, status)),
    sapabotGetSuggestion: read(({ sql }, id: string) => autoDb.getSuggestion(sql, id)),
    sapabotSetSuggestionStatus: write(({ sql }, id: string, status: 'applied' | 'dismissed') =>
      autoDb.setSuggestionStatus(sql, id, status),
    ),
    sapabotGetLessons: read(({ sql }) => autoDb.getLearnedLessons(sql)),
    sapabotSaveLessons: write(({ sql }, lessons: string[]) => autoDb.saveLearnedLessons(sql, lessons)),
    sapabotGetAutonomy: read(({ sql }) => autoDb.getAutonomyLevel(sql)),
    sapabotSetAutonomy: write(({ sql }, level: AutonomyLevel) => autoDb.setAutonomyLevel(sql, level)),
    sapabotIsFollowupEnabled: read(({ sql }) => getSetting(sql, 'sapabot.followupEnabled')),
    sapabotPickFollowups: read(({ sql }, now?: number, limit?: number) =>
      autoDb.pickFollowupCandidates(sql, now, limit),
    ),
    sapabotCountFollowups24h: read(({ sql }, now?: number) => autoDb.countFollowupsSentLast24h(sql, now)),
    sapabotClaimFollowup: write(({ sql }, conversationId: string, reason: 'hot' | 'active', now?: number) =>
      autoDb.claimFollowupSend(sql, conversationId, reason, now),
    ),
    sapabotFinishFollowup: write(({ sql }, conversationId: string, message: { content: string; modelUsed?: string } | null, outcome: SendOutcome) =>
      autoDb.finishFollowupSend(sql, conversationId, message, outcome),
    ),
    sapabotCountBotFailures: read(({ sql }, windowMs?: number, now?: number) =>
      autoDb.countRecentBotFailures(sql, windowMs, now),
    ),
    sapabotPurgeOldMessages: write(({ sql }, limit?: number, now?: number) => autoDb.purgeOldMessages(sql, limit, now)),
    sapabotForgetOldJobs: write(({ sql }) => forgetOldJobs(sql)),
    sapabotForgetOldWaIds: write(({ sql }) => delivery.forgetOldWaIds(sql)),

    // Campaigns, Tracked Links, Costs, & Quick Agent Controls
    sapabotListSegments: read(({ sql }, now?: number) => campaigns.listSegments(sql, now)),
    sapabotSegmentMembers: read(({ sql }, segmentId: campaigns.SegmentId, now?: number) =>
      campaigns.getSegmentMembers(sql, segmentId, now),
    ),
    sapabotCountCampaignSends24h: read(({ sql }, now?: number) => campaigns.countCampaignSends24h(sql, now)),
    sapabotDailyCampaignCap: read(({ sql }) => getSetting(sql, 'sapabot.dailyCampaignCap')),
    sapabotClaimCampaignSend: write(
      ({ sql }, campaignKey: string, conversationId: string, kind: 'freeform' | 'template', now?: number) =>
        campaigns.claimCampaignSend(sql, campaignKey, conversationId, kind, now),
    ),
    sapabotFinishCampaignSend: write(({ sql }, campaignKey: string, conversationId: string, content: string, outcome: SendOutcome) =>
      campaigns.finishCampaignSend(sql, campaignKey, conversationId, content, outcome),
    ),
    sapabotRecentCampaigns: read(({ sql }, limit?: number) => campaigns.listRecentCampaignSends(sql, limit)),
    sapabotCreateTrackedLink: write(
      ({ sql }, input: { conversationId: string; target: string; targetUrl: string }, now?: number) =>
        campaigns.createTrackedLink(sql, input, now),
    ),
    sapabotHitTrackedLink: write(({ sql }, code: string, now?: number) => campaigns.hitTrackedLink(sql, code, now)),
    sapabotRecordAiUsage: write(({ sql }, purpose: AiPurpose, calls: AiCall[], now?: number) => recordAiUsage(sql, purpose, calls, now)),
    sapabotCostReport: read(({ sql }, days?: number, now?: number) => costs.getCostReport(sql, days, now)),
    sapabotUpsertAiPrice: write(({ sql }, input: AiPriceRow) => costs.upsertAiPrice(sql, input)),
    sapabotDeleteAiPrice: write(({ sql }, modelId: string) => costs.deleteAiPrice(sql, modelId)),
    sapabotSetMonthlyBudget: write(({ sql }, usd: number) => costs.setMonthlyBudgetUsd(sql, usd)),
    sapabotToggleTool: write(({ sql }, toolName: string) => costs.toggleToolEnabled(sql, toolName)),
    sapabotSetGlobalPause: write(({ sql }, paused: boolean) => costs.setGlobalBotPaused(sql, paused)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
