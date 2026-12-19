import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { getSetting } from '@/features/settings/read'
import { migrations } from './schema'
import * as memory from './server'
import * as knowledge from './knowledge'
import * as semantic from './semantic'
import * as ops from './ops'

const plugin = definePlugin({
  name: 'memokit', after: ['auth', 'settings'], migrations,
  serverApi: { prefix: '/api/v1/memokit' },
  rowlessTables: ['mk_vectors', 'mk_vector_deletes', 'mk_api_keys', 'mk_maintenance_runs'],
  alarm: semantic.alarm,
  afterWrite: semantic.afterWrite,
  rpc: {
    memokitListMemories: read(memory.listMemories),
    memokitGetMemory: write(memory.getMemory),
    memokitCreateMemory: write(memory.createMemory),
    memokitUpdateMemory: write(memory.updateMemory),
    memokitForgetMemory: write(memory.forgetMemory),
    memokitListTombstones: read(memory.listTombstones),
    memokitRemoveTombstone: write(memory.removeTombstone),
    memokitStats: read(memory.stats),
    memokitSearchFts: read(memory.searchFts),
    memokitFence: read(({ sql }: RpcContext) => getSetting(sql, 'memokit.mcpFence')),
    memokitRecall: read(semantic.recall),
    memokitVectorStatus: read(semantic.vectorStatus),
    memokitSyncVectors: steps(semantic.syncVectors),
    memokitDreamCycle: steps(semantic.dreamCycle),
    memokitListSpaces: read(knowledge.listSpaces),
    memokitSaveSpace: write(knowledge.saveSpace),
    memokitDeleteSpace: write(knowledge.deleteSpace),
    memokitListDocs: read(knowledge.listDocs),
    memokitGetDoc: read(knowledge.getDoc),
    memokitSaveDoc: write(knowledge.saveDoc),
    memokitDeleteDoc: write(knowledge.deleteDoc),
    memokitGetGraph: read(knowledge.getGraph),
    memokitCreateEdge: write(knowledge.createEdge),
    memokitDeleteEdge: write(knowledge.deleteEdge),
    memokitListKeys: read(ops.listKeys),
    memokitCreateKey: write(ops.createKey),
    memokitRevokeKey: write(ops.revokeKey),
    memokitAuthenticate: write(ops.authenticate),
    memokitExportData: read(ops.exportData),
    memokitImportData: write(ops.importData),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
