import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import { migrations } from './schema'
import * as sapabot from './server'
import * as kbDocs from './kb/docs'
import * as kbSemantic from './kb/semantic'
import * as catalog from './catalog'
import * as convs from './conversations'
import * as live from './live'
import type {
  AppendMessageInput,
  CatalogItemInput,
  ChannelId,
  KbDocInput,
  LeadInput,
  LeadStatus,
  TicketInput,
} from './contract'

const plugin = definePlugin({
  name: 'sapabot',
  after: ['auth'],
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
  afterWrite({ state }, method) {
    live.broadcastAfterWrite(state, method)
  },
  rpc: {
    sapabotStatus: read(ctx => sapabot.getStatus(ctx)),
    sapabotAiConfig: read(ctx => sapabot.getAiConfig(ctx)),
    sapabotAgentBehavior: read(({ sql }) => sapabot.getAgentBehavior(sql)),
    sapabotChannelConfig: read(ctx => sapabot.getChannelConfig(ctx)),
    sapabotCalcomConfig: read(ctx => sapabot.getCalcomConfig(ctx)),
    sapabotChannelsSummary: read(ctx => sapabot.getChannelsSummary(ctx)),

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

    // Conversations, Inbox, Messages, Spam, Dedupe, Leads, Tickets
    sapabotGetOrCreateConv: write(
      ({ sql }, channel: ChannelId, channelUserId: string, displayName?: string) =>
        convs.getOrCreateConversation(sql, channel, channelUserId, displayName),
    ),
    sapabotGetConv: read(({ sql }, id: string) => convs.getConversationById(sql, id)),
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
    sapabotCheckSpam: read(({ sql }, conversationId: string, text: string) => ({
      repeatSpam: convs.isRepeatSpam(sql, conversationId, text),
      overDailyCap: convs.isOverDailyCap(sql, conversationId),
    })),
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
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
