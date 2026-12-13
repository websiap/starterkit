import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import { migrations } from './schema'
import * as sapabot from './server'
import * as kbDocs from './kb/docs'
import * as kbSemantic from './kb/semantic'
import * as catalog from './catalog'
import type { CatalogItemInput, KbDocInput } from './contract'

const plugin = definePlugin({
  name: 'sapabot',
  after: ['auth'],
  migrations,
  rowlessTables: ['sb_rate', 'sb_chunk_vectors', 'sb_vector_deletes'],
  rpc: {
    sapabotStatus: read(ctx => sapabot.getStatus(ctx)),
    sapabotAiConfig: read(ctx => sapabot.getAiConfig(ctx)),
    sapabotAgentBehavior: read(({ sql }) => sapabot.getAgentBehavior(sql)),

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
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
