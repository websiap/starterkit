// MCP tools exposed by Flowkit (auto-discovered by src/server/tools.ts).
// Ownership is enforced in server.ts using the authenticated token's user.id.
import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import { isPlainObject, type JsonObject } from './contract'

const flowItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    name: { type: 'string' },
    status: { type: 'string', enum: ['draft', 'active', 'paused'] },
    hook_token: { type: 'string' },
  },
  required: ['id', 'name', 'status', 'hook_token'],
  additionalProperties: false,
} as const satisfies ToolSchema

const executionItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    flow_id: { type: 'integer' },
    flow_name: { type: 'string' },
    status: { type: 'string' },
    trigger_source: { type: 'string' },
    started_at: { type: 'integer' },
    finished_at: { type: ['integer', 'null'] },
    error: { type: ['string', 'null'] },
  },
  required: ['id', 'flow_id', 'flow_name', 'status', 'trigger_source', 'started_at', 'finished_at', 'error'],
  additionalProperties: false,
} as const satisfies ToolSchema

export const consent: ToolConsent = {
  read: 'Membaca daftar alur otomasi dan riwayat eksekusi Flowkit Anda.',
  write: 'Menjalankan alur otomasi Flowkit milik Anda secara langsung.',
}

export default {
  'flowkit.listFlows': defineTool<Record<string, never>, { flows: { id: number; name: string; status: string; hook_token: string }[] }>({
    description: 'List your Flowkit automation workflows with their ID, name, status, and webhook token. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: { flows: { type: 'array', items: flowItemSchema } },
      required: ['flows'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) ? ({} as Record<string, never>) : null),
    async run(db, user) {
      const list = await db.flowkitListFlows(user.id)
      return {
        data: {
          flows: list.map(f => ({ id: f.id, name: f.name, status: f.status, hook_token: f.hook_token })),
        },
      }
    },
  }),

  'flowkit.listExecutions': defineTool<{ flowId?: number; limit?: number }, { executions: { id: number; flow_id: number; flow_name: string; status: string; trigger_source: string; started_at: number; finished_at: number | null; error: string | null }[] }>({
    description: 'List recent Flowkit workflow executions, optionally filtered by flowId. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1, description: 'Optional flow ID filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max executions to return (default 20).' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { executions: { type: 'array', items: executionItemSchema } },
      required: ['executions'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args)) return null
      const { flowId, limit } = args
      if (flowId !== undefined && (typeof flowId !== 'number' || !Number.isSafeInteger(flowId) || flowId < 1)) return null
      if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50)) return null
      return { flowId, limit }
    },
    async run(db, user, args) {
      const rows = await db.flowkitListExecutions(user.id, args.flowId, args.limit ?? 20)
      return {
        data: {
          executions: rows.map(r => ({
            id: r.id,
            flow_id: r.flow_id,
            flow_name: r.flow_name ?? '',
            status: r.status,
            trigger_source: r.trigger_source,
            started_at: r.started_at,
            finished_at: r.finished_at,
            error: r.error,
          })),
        },
      }
    },
  }),

  'flowkit.triggerFlow': defineTool<{ flowId: number; payload?: JsonObject }, { executionId: number; status: string; error: string | null }>({
    description: 'Trigger one of your own Flowkit workflows immediately with an optional JSON payload.',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1, description: 'ID of one of your flows.' },
        payload: { type: 'object', description: 'Optional JSON object passed as trigger body.' },
      },
      required: ['flowId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        executionId: { type: 'integer' },
        status: { type: 'string' },
        error: { type: ['string', 'null'] },
      },
      required: ['executionId', 'status', 'error'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args)) return null
      const { flowId, payload } = args
      if (typeof flowId !== 'number' || !Number.isSafeInteger(flowId) || flowId < 1) return null
      if (payload !== undefined && !isPlainObject(payload)) return null
      return { flowId, payload: payload as JsonObject | undefined }
    },
    async run(db, user, args) {
      const res = await db.flowkitTriggerFlow(user.id, args.flowId, args.payload ?? {})
      if (!res) return toolError('not_found', 'Alur tidak ditemukan atau belum memiliki trigger.')
      return { data: { executionId: res.executionId, status: res.status, error: res.error ?? null } }
    },
  }),
}
