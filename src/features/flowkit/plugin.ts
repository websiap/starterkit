import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type {
  ConnectionInput,
  FlowInput,
  JsonObject,
  JsonValue,
  StepInput,
  WebhookRequestPayload,
} from './contract'
import { encryptConnectionCredentials, encryptHookSecret, maskCredentialsMeta, randomHex } from './crypto'
import * as engine from './engine'
import * as live from './live'
import { FLOWKIT_0001_INIT } from './schema'
import * as flowkit from './server'

async function createConnectionOp(ctx: RpcContext, userId: number, input: ConnectionInput) {
  const enc = await encryptConnectionCredentials(ctx.env.SETTINGS_KEY, userId, input.app_key, input.credentials)
  const meta = maskCredentialsMeta(input.credentials, input.meta)
  return flowkit.insertConnection(ctx.sql, userId, input.app_key, input.name, enc, meta)
}

async function updateConnectionOp(
  ctx: RpcContext,
  userId: number,
  connectionId: number,
  input: { name: string; credentials?: JsonObject; meta?: JsonObject },
) {
  const existing = flowkit.getConnectionRow(ctx.sql, userId, connectionId)
  if (!existing) return null
  let enc: string | null = null
  let meta: JsonObject | null = input.meta ?? null
  if (input.credentials) {
    enc = await encryptConnectionCredentials(ctx.env.SETTINGS_KEY, userId, existing.app_key, input.credentials)
    meta = maskCredentialsMeta(input.credentials, input.meta)
  }
  return flowkit.updateConnectionRow(ctx.sql, userId, connectionId, input.name, enc, meta)
}

async function createFlowOp(ctx: RpcContext, userId: number, input: FlowInput) {
  const hookToken = `wh_${randomHex(16)}`
  const hookSecretEnc = input.hook_secret
    ? await encryptHookSecret(ctx.env.SETTINGS_KEY, userId, hookToken, input.hook_secret)
    : null
  return flowkit.createFlow(ctx.sql, userId, {
    name: input.name,
    folder_id: input.folder_id,
    hookToken,
    hookSecretEnc,
  })
}

async function updateFlowOp(ctx: RpcContext, userId: number, flowId: number, input: Partial<FlowInput>) {
  const current = flowkit.getFlowDetail(ctx.sql, userId, flowId)
  if (!current) return { error: 'Alur tidak ditemukan.', status: 404 }
  let hookSecretEnc: string | null | undefined = undefined
  let clearHookSecret = false
  if (input.hook_secret === null) {
    clearHookSecret = true
  } else if (typeof input.hook_secret === 'string' && input.hook_secret) {
    hookSecretEnc = await encryptHookSecret(ctx.env.SETTINGS_KEY, userId, current.hook_token, input.hook_secret)
  }
  return flowkit.updateFlow(ctx.sql, ctx.storage, userId, flowId, {
    ...input,
    hookSecretEnc,
    clearHookSecret,
  })
}

const plugin = definePlugin({
  name: 'flowkit',
  after: ['auth', 'settings'],
  migrations: [
    { name: 'flowkit_0001_init', sql: FLOWKIT_0001_INIT },
  ],
  rowlessTables: ['flowkit_poll_seen'],
  serverApi: {
    prefix: '/api/hooks',
    cors: true,
    error: c => c.json({ ok: false, error: 'Internal webhook error.' }, 500),
  },
  init: ({ state }) => live.enableAutoPong(state),
  fetch: ({ state }, request) => live.acceptLiveSocket(state, request),
  alarm: async (ctx: RpcContext) => {
    await engine.runAlarm(ctx)
  },
  rpc: {
    // Folders
    flowkitListFolders: read(({ sql }: RpcContext, userId: number) => flowkit.listFolders(sql, userId)),
    flowkitCreateFolder: write(({ sql }: RpcContext, userId: number, name: string) => flowkit.createFolder(sql, userId, name)),
    flowkitRenameFolder: write(({ sql }: RpcContext, userId: number, folderId: number, name: string) => flowkit.renameFolder(sql, userId, folderId, name)),
    flowkitDeleteFolder: write(({ sql }: RpcContext, userId: number, folderId: number) => flowkit.deleteFolder(sql, userId, folderId)),

    // Connections
    flowkitListConnections: read(({ sql }: RpcContext, userId: number, appKey?: string) => flowkit.listConnections(sql, userId, appKey)),
    flowkitCreateConnection: write((ctx: RpcContext, userId: number, input: ConnectionInput) => createConnectionOp(ctx, userId, input)),
    flowkitUpdateConnection: write(
      (ctx: RpcContext, userId: number, connectionId: number, input: { name: string; credentials?: JsonObject; meta?: JsonObject }) =>
        updateConnectionOp(ctx, userId, connectionId, input),
    ),
    flowkitDeleteConnection: write(({ sql }: RpcContext, userId: number, connectionId: number) => flowkit.deleteConnection(sql, userId, connectionId)),

    // Flows & Steps
    flowkitListFlows: read(({ sql }: RpcContext, userId: number, folderId?: number | null) => flowkit.listFlows(sql, userId, folderId)),
    flowkitGetFlow: read(({ sql }: RpcContext, userId: number, flowId: number) => flowkit.getFlowDetail(sql, userId, flowId)),
    flowkitCreateFlow: write((ctx: RpcContext, userId: number, input: FlowInput) => createFlowOp(ctx, userId, input)),
    flowkitUpdateFlow: write((ctx: RpcContext, userId: number, flowId: number, input: Partial<FlowInput>) => updateFlowOp(ctx, userId, flowId, input)),
    flowkitDeleteFlow: write(({ sql, storage }: RpcContext, userId: number, flowId: number) => flowkit.deleteFlow(sql, storage, userId, flowId)),
    flowkitAddStep: write(({ sql, storage }: RpcContext, userId: number, flowId: number, input: StepInput) => flowkit.addStep(sql, storage, userId, flowId, input)),
    flowkitUpdateStep: write(({ sql, storage }: RpcContext, userId: number, flowId: number, stepId: number, input: Partial<StepInput>) =>
      flowkit.updateStep(sql, storage, userId, flowId, stepId, input)),
    flowkitDeleteStep: write(({ sql, storage }: RpcContext, userId: number, flowId: number, stepId: number) => flowkit.deleteStep(sql, storage, userId, flowId, stepId)),
    flowkitReorderSteps: write(({ sql }: RpcContext, userId: number, flowId: number, stepIds: number[]) => flowkit.reorderActionSteps(sql, userId, flowId, stepIds)),
    flowkitImportFlow: write(({ sql, storage }: RpcContext, userId: number, input: { name: string; folder_id?: number | null; steps: StepInput[]; activate?: boolean }) =>
      flowkit.importFlow(sql, storage, userId, input)),
    flowkitGetPublicForm: read(({ sql }: RpcContext, hookToken: string) => flowkit.getPublicForm(sql, hookToken)),

    // Datastore
    flowkitListDatastore: read(({ sql }: RpcContext, userId: number) => flowkit.listDatastore(sql, userId)),
    flowkitSetDatastore: write(({ sql }: RpcContext, userId: number, key: string, value: JsonValue) => flowkit.setDatastoreValue(sql, userId, key, value)),
    flowkitDeleteDatastore: write(({ sql }: RpcContext, userId: number, key: string) => flowkit.deleteDatastoreValue(sql, userId, key)),

    // Executions
    flowkitListExecutions: read(({ sql }: RpcContext, userId: number, flowId?: number, limit?: number) => flowkit.listExecutions(sql, userId, flowId, limit)),
    flowkitGetExecution: read(({ sql }: RpcContext, userId: number, executionId: number) => flowkit.getExecutionDetail(sql, userId, executionId)),

    // Engine (external I/O outside lock; each DB step uses ctx.write)
    flowkitHandleWebhook: steps((ctx: RpcContext, hookToken: string, request: WebhookRequestPayload) => engine.handleWebhook(ctx, hookToken, request)),
    flowkitTestStep: steps((ctx: RpcContext, userId: number, flowId: number, stepId: number, sampleRequest?: WebhookRequestPayload) =>
      engine.testSingleStep(ctx, userId, flowId, stepId, sampleRequest)),
    flowkitRunDueJobs: steps((ctx: RpcContext, now?: number) => engine.runAlarm(ctx, now)),
    flowkitHandleFormSubmit: steps((ctx: RpcContext, hookToken: string, fields: JsonObject) => engine.handleFormSubmit(ctx, hookToken, fields)),
    flowkitTriggerFlow: steps((ctx: RpcContext, userId: number, flowId: number, payload: JsonObject) => engine.triggerFlowManually(ctx, userId, flowId, payload)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
