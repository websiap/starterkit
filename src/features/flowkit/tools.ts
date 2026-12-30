// MCP tools exposed by Flowkit (auto-discovered by src/server/tools.ts).
// Lets AI assistants discover apps, inspect connections, create/edit/delete flows & steps,
// test individual steps, trigger flows, and debug execution logs.
// Ownership is enforced in server.ts using the authenticated token's user.id; secrets are never returned.
import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import { listAppCatalog } from './apps/registry'
import {
  FLOW_STATUSES,
  isPlainObject,
  LIMITS,
  parseStepInput,
  type FlowStatus,
  type JsonObject,
  type JsonValue,
  type StepInput,
} from './contract'

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1

const stepSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    position: { type: 'integer' },
    type: { type: 'string', enum: ['trigger', 'action'] },
    app_key: { type: 'string' },
    action_key: { type: 'string' },
    name: { type: 'string' },
    connection_id: { type: ['integer', 'null'] },
    parameters: { type: 'object' },
    last_test: {},
  },
  required: ['id', 'position', 'type', 'app_key', 'action_key', 'name', 'connection_id', 'parameters', 'last_test'],
  additionalProperties: false,
} as const satisfies ToolSchema

const flowSummarySchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    folder_id: { type: ['integer', 'null'] },
    name: { type: 'string' },
    status: { type: 'string', enum: ['draft', 'active', 'paused'] },
    hook_token: { type: 'string' },
  },
  required: ['id', 'folder_id', 'name', 'status', 'hook_token'],
  additionalProperties: false,
} as const satisfies ToolSchema

const flowDetailSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    folder_id: { type: ['integer', 'null'] },
    name: { type: 'string' },
    status: { type: 'string', enum: ['draft', 'active', 'paused'] },
    hook_token: { type: 'string' },
    steps: { type: 'array', items: stepSchema },
  },
  required: ['id', 'folder_id', 'name', 'status', 'hook_token', 'steps'],
  additionalProperties: false,
} as const satisfies ToolSchema

const executionSummarySchema = {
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

const executionStepSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    step_id: { type: ['integer', 'null'] },
    position: { type: 'integer' },
    app_key: { type: 'string' },
    action_key: { type: 'string' },
    status: { type: 'string' },
    input: {},
    output: {},
    error: { type: ['string', 'null'] },
  },
  required: ['id', 'step_id', 'position', 'app_key', 'action_key', 'status', 'input', 'output', 'error'],
  additionalProperties: false,
} as const satisfies ToolSchema

const stepInputSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['trigger', 'action'] },
    app_key: { type: 'string', description: 'App key from flowkit.listApps (e.g. webhook, scheduler, filter, formatter, expression, telegram).' },
    action_key: { type: 'string', description: 'Trigger or action key from flowkit.listApps.' },
    name: { type: 'string', description: 'Optional display label.' },
    connection_id: { type: ['integer', 'null'], description: 'Optional connection ID from flowkit.listConnections.' },
    parameters: { type: 'object', description: 'Operation parameters; supports {{trigger.body.field}} and {{step1.result}} templates. For scheduler everyDay and everyWeek triggers, optional timezone is WIB (UTC+7), WITA (UTC+8), WIT (UTC+9), or UTC; omitting it means UTC.' },
  },
  required: ['type', 'app_key', 'action_key'],
  additionalProperties: false,
} as const

export const consent: ToolConsent = {
  read: 'Membaca daftar aplikasi, koneksi tersamar, alur otomasi, dan riwayat eksekusi Flowkit Anda.',
  write: 'Membuat, mengubah, menghapus, menguji, dan menjalankan alur otomasi Flowkit atas nama Anda.',
}

const mapStepOut = (s: {
  id: number; position: number; type: 'trigger' | 'action'; app_key: string; action_key: string
  name: string; connection_id: number | null; parameters: JsonObject; last_test: JsonValue | null
}) => ({
  id: s.id,
  position: s.position,
  type: s.type,
  app_key: s.app_key,
  action_key: s.action_key,
  name: s.name,
  connection_id: s.connection_id,
  parameters: s.parameters,
  last_test: s.last_test,
})

export default {
  /* =========================================================================
   * Discovery & Read Tools (`mcp:read`)
   * ========================================================================= */

  'flowkit.listApps': defineTool<{ appKey?: string }, { apps: unknown[] }>({
    description: 'List available Flowkit apps, triggers, actions, and their parameter schemas. Pass appKey to inspect one app in detail before creating or editing steps. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        appKey: { type: 'string', description: 'Optional app key filter (e.g. "webhook", "filter", "telegram", "expression").' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { apps: { type: 'array', items: { type: 'object' } } },
      required: ['apps'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args)) return null
      if (args.appKey !== undefined && (typeof args.appKey !== 'string' || !args.appKey.trim())) return null
      return { appKey: typeof args.appKey === 'string' ? args.appKey.trim() : undefined }
    },
    async run(_db, _user, args) {
      const catalog = listAppCatalog()
      const filtered = args.appKey ? catalog.filter(a => a.key === args.appKey) : catalog
      return { data: { apps: filtered } }
    },
  }),

  'flowkit.listConnections': defineTool<{ appKey?: string }, { connections: { id: number; app_key: string; name: string; meta: JsonObject }[] }>({
    description: 'List your saved Flowkit app connections (masked metadata only; secrets are never returned) so you can attach connection_id to steps. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        appKey: { type: 'string', description: 'Optional app key filter (e.g. "telegram", "sheets", "ai").' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        connections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              app_key: { type: 'string' },
              name: { type: 'string' },
              meta: { type: 'object' },
            },
            required: ['id', 'app_key', 'name', 'meta'],
            additionalProperties: false,
          },
        },
      },
      required: ['connections'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args)) return null
      if (args.appKey !== undefined && typeof args.appKey !== 'string') return null
      return { appKey: typeof args.appKey === 'string' && args.appKey.trim() ? args.appKey.trim() : undefined }
    },
    async run(db, user, args) {
      const list = await db.flowkitListConnections(user.id, args.appKey)
      return {
        data: {
          connections: list.map(c => ({ id: c.id, app_key: c.app_key, name: c.name, meta: c.meta })),
        },
      }
    },
  }),

  'flowkit.listFlows': defineTool<Record<string, never>, { flows: { id: number; folder_id: number | null; name: string; status: FlowStatus; hook_token: string }[] }>({
    description: 'List your Flowkit automation workflows with their ID, name, status, and webhook/form token. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: { flows: { type: 'array', items: flowSummarySchema } },
      required: ['flows'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) ? ({} as Record<string, never>) : null),
    async run(db, user) {
      const list = await db.flowkitListFlows(user.id)
      return {
        data: {
          flows: list.map(f => ({ id: f.id, folder_id: f.folder_id, name: f.name, status: f.status, hook_token: f.hook_token })),
        },
      }
    },
  }),

  'flowkit.getFlow': defineTool<{ flowId: number }, { flow: unknown }>({
    description: 'Get full details of one of your flows including all ordered trigger and action steps and their parameters. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { flowId: { type: 'integer', minimum: 1 } },
      required: ['flowId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { flow: flowDetailSchema },
      required: ['flow'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) && isId(args.flowId) ? { flowId: args.flowId } : null),
    async run(db, user, args) {
      const detail = await db.flowkitGetFlow(user.id, args.flowId)
      if (!detail) return toolError('not_found', 'Alur tidak ditemukan.')
      return {
        data: {
          flow: {
            id: detail.id,
            folder_id: detail.folder_id,
            name: detail.name,
            status: detail.status,
            hook_token: detail.hook_token,
            steps: detail.steps.map(mapStepOut),
          },
        },
      }
    },
  }),

  'flowkit.listExecutions': defineTool<{ flowId?: number; limit?: number }, { executions: unknown[] }>({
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
      properties: { executions: { type: 'array', items: executionSummarySchema } },
      required: ['executions'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args)) return null
      const { flowId, limit } = args
      if (flowId !== undefined && !isId(flowId)) return null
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

  'flowkit.getExecution': defineTool<{ executionId: number }, { execution: unknown }>({
    description: 'Read full execution details including every step input, output, status, and error message for debugging. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { executionId: { type: 'integer', minimum: 1 } },
      required: ['executionId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        execution: {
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
            steps: { type: 'array', items: executionStepSchema },
          },
          required: ['id', 'flow_id', 'flow_name', 'status', 'trigger_source', 'started_at', 'finished_at', 'error', 'steps'],
          additionalProperties: false,
        },
      },
      required: ['execution'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) && isId(args.executionId) ? { executionId: args.executionId } : null),
    async run(db, user, args) {
      const detail = await db.flowkitGetExecution(user.id, args.executionId)
      if (!detail) return toolError('not_found', 'Riwayat eksekusi tidak ditemukan.')
      return {
        data: {
          execution: {
            id: detail.id,
            flow_id: detail.flow_id,
            flow_name: detail.flow_name ?? '',
            status: detail.status,
            trigger_source: detail.trigger_source,
            started_at: detail.started_at,
            finished_at: detail.finished_at,
            error: detail.error,
            steps: detail.steps.map(s => ({
              id: s.id,
              step_id: s.step_id,
              position: s.position,
              app_key: s.app_key,
              action_key: s.action_key,
              status: s.status,
              input: s.input,
              output: s.output,
              error: s.error,
            })),
          },
        },
      }
    },
  }),

  /* =========================================================================
   * Flow & Step Management Tools (`mcp:write`)
   * ========================================================================= */

  'flowkit.createFlow': defineTool<
    { name: string; folder_id?: number | null; steps?: StepInput[]; activate?: boolean },
    { flow: unknown }
  >({
    description: 'Create a new Flowkit workflow, optionally with a complete list of trigger and action steps and immediate activation. Call flowkit.listApps first to check valid app_key, action_key, and parameters.',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: LIMITS.flowName, description: 'Name of the new flow.' },
        folder_id: { type: ['integer', 'null'], description: 'Optional folder ID.' },
        steps: { type: 'array', items: stepInputSchema, description: 'Optional ordered steps (at most one trigger + actions).' },
        activate: { type: 'boolean', description: 'If true (and a trigger is included), immediately activates the flow.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { flow: flowDetailSchema },
      required: ['flow'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || typeof args.name !== 'string') return null
      const name = args.name.trim()
      if (!name || name.length > LIMITS.flowName) return null
      let folder_id: number | null | undefined = undefined
      if (args.folder_id !== undefined) {
        if (args.folder_id === null) folder_id = null
        else if (isId(args.folder_id)) folder_id = args.folder_id
        else return null
      }
      const steps: StepInput[] = []
      if (args.steps !== undefined) {
        if (!Array.isArray(args.steps) || args.steps.length > 50) return null
        for (const item of args.steps) {
          const parsed = parseStepInput(item)
          if (!parsed) return null
          steps.push(parsed)
        }
      }
      if (args.activate !== undefined && typeof args.activate !== 'boolean') return null
      return { name, folder_id, steps, activate: args.activate === true }
    },
    async run(db, user, args) {
      const res = await db.flowkitImportFlow(user.id, {
        name: args.name,
        folder_id: args.folder_id,
        steps: args.steps ?? [],
        activate: args.activate,
      })
      if ('error' in res) return toolError(res.status === 404 ? 'not_found' : 'invalid_input', res.error)
      return {
        data: {
          flow: {
            id: res.flow.id,
            folder_id: res.flow.folder_id,
            name: res.flow.name,
            status: res.flow.status,
            hook_token: res.flow.hook_token,
            steps: res.flow.steps.map(mapStepOut),
          },
        },
      }
    },
  }),

  'flowkit.updateFlow': defineTool<
    { flowId: number; name?: string; status?: FlowStatus; folder_id?: number | null },
    { flow: unknown }
  >({
    description: 'Update a flow name, folder, or status (draft, active, paused).',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1 },
        name: { type: 'string', minLength: 1, maxLength: LIMITS.flowName },
        status: { type: 'string', enum: ['draft', 'active', 'paused'] },
        folder_id: { type: ['integer', 'null'] },
      },
      required: ['flowId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { flow: flowSummarySchema },
      required: ['flow'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || !isId(args.flowId)) return null
      const out: { flowId: number; name?: string; status?: FlowStatus; folder_id?: number | null } = { flowId: args.flowId }
      if (args.name !== undefined) {
        if (typeof args.name !== 'string' || !args.name.trim() || args.name.trim().length > LIMITS.flowName) return null
        out.name = args.name.trim()
      }
      if (args.status !== undefined) {
        if (typeof args.status !== 'string' || !(FLOW_STATUSES as readonly string[]).includes(args.status)) return null
        out.status = args.status as FlowStatus
      }
      if (args.folder_id !== undefined) {
        if (args.folder_id === null) out.folder_id = null
        else if (isId(args.folder_id)) out.folder_id = args.folder_id
        else return null
      }
      return out
    },
    async run(db, user, args) {
      const { flowId, ...patch } = args
      const res = await db.flowkitUpdateFlow(user.id, flowId, patch)
      if ('error' in res) return toolError(res.status === 404 ? 'not_found' : 'invalid_input', res.error)
      return {
        data: {
          flow: {
            id: res.flow.id,
            folder_id: res.flow.folder_id,
            name: res.flow.name,
            status: res.flow.status,
            hook_token: res.flow.hook_token,
          },
        },
      }
    },
  }),

  'flowkit.deleteFlow': defineTool<{ flowId: number }, { ok: boolean }>({
    description: 'Permanently delete one of your flows along with its steps and execution history.',
    kind: 'write',
    hints: { destructive: true },
    inputSchema: {
      type: 'object',
      properties: { flowId: { type: 'integer', minimum: 1 } },
      required: ['flowId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) && isId(args.flowId) ? { flowId: args.flowId } : null),
    async run(db, user, args) {
      const deleted = await db.flowkitDeleteFlow(user.id, args.flowId)
      if (!deleted) return toolError('not_found', 'Alur tidak ditemukan.')
      return { data: { ok: true } }
    },
  }),

  'flowkit.addStep': defineTool<{ flowId: number; step: StepInput }, { step: unknown }>({
    description: 'Add a trigger or action step to one of your flows.',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1 },
        step: stepInputSchema,
      },
      required: ['flowId', 'step'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { step: stepSchema },
      required: ['step'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || !isId(args.flowId)) return null
      const step = parseStepInput(args.step)
      if (!step) return null
      return { flowId: args.flowId, step }
    },
    async run(db, user, args) {
      const res = await db.flowkitAddStep(user.id, args.flowId, args.step)
      if ('error' in res) return toolError(res.status === 404 ? 'not_found' : 'invalid_input', res.error)
      return { data: { step: mapStepOut(res.step) } }
    },
  }),

  'flowkit.updateStep': defineTool<
    { flowId: number; stepId: number; name?: string; connection_id?: number | null; parameters?: JsonObject },
    { step: unknown }
  >({
    description: 'Update an existing step name, connection_id, or parameters inside one of your flows.',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1 },
        stepId: { type: 'integer', minimum: 1 },
        name: { type: 'string', maxLength: LIMITS.stepName },
        connection_id: { type: ['integer', 'null'] },
        parameters: { type: 'object', description: 'Operation parameters. For scheduler everyDay and everyWeek triggers, optional timezone is WIB (UTC+7), WITA (UTC+8), WIT (UTC+9), or UTC; omitting it means UTC.' },
      },
      required: ['flowId', 'stepId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { step: stepSchema },
      required: ['step'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || !isId(args.flowId) || !isId(args.stepId)) return null
      const out: { flowId: number; stepId: number; name?: string; connection_id?: number | null; parameters?: JsonObject } = {
        flowId: args.flowId,
        stepId: args.stepId,
      }
      if (args.name !== undefined) {
        if (typeof args.name !== 'string' || args.name.trim().length > LIMITS.stepName) return null
        out.name = args.name.trim()
      }
      if (args.connection_id !== undefined) {
        if (args.connection_id === null) out.connection_id = null
        else if (isId(args.connection_id)) out.connection_id = args.connection_id
        else return null
      }
      if (args.parameters !== undefined) {
        if (!isPlainObject(args.parameters) || JSON.stringify(args.parameters).length > LIMITS.parametersBytes) return null
        out.parameters = args.parameters as JsonObject
      }
      return out
    },
    async run(db, user, args) {
      const { flowId, stepId, ...patch } = args
      const res = await db.flowkitUpdateStep(user.id, flowId, stepId, patch)
      if ('error' in res) return toolError(res.status === 404 ? 'not_found' : 'invalid_input', res.error)
      return { data: { step: mapStepOut(res.step) } }
    },
  }),

  'flowkit.deleteStep': defineTool<{ flowId: number; stepId: number }, { ok: boolean }>({
    description: 'Delete a step from one of your flows.',
    kind: 'write',
    hints: { destructive: true },
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1 },
        stepId: { type: 'integer', minimum: 1 },
      },
      required: ['flowId', 'stepId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
    parse: (args) => (isPlainObject(args) && isId(args.flowId) && isId(args.stepId) ? { flowId: args.flowId, stepId: args.stepId } : null),
    async run(db, user, args) {
      const deleted = await db.flowkitDeleteStep(user.id, args.flowId, args.stepId)
      if (!deleted) return toolError('not_found', 'Langkah tidak ditemukan.')
      return { data: { ok: true } }
    },
  }),

  'flowkit.testStep': defineTool<
    { flowId: number; stepId: number; sampleBody?: JsonObject },
    { kind: string; output: JsonValue }
  >({
    description: 'Test a single step in one of your flows using previous steps test outputs (pass sampleBody for webhook triggers) and save the test result.',
    kind: 'write',
    inputSchema: {
      type: 'object',
      properties: {
        flowId: { type: 'integer', minimum: 1 },
        stepId: { type: 'integer', minimum: 1 },
        sampleBody: { type: 'object', description: 'Optional sample JSON body when testing a webhook trigger.' },
      },
      required: ['flowId', 'stepId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        output: {},
      },
      required: ['kind', 'output'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || !isId(args.flowId) || !isId(args.stepId)) return null
      if (args.sampleBody !== undefined && !isPlainObject(args.sampleBody)) return null
      return { flowId: args.flowId, stepId: args.stepId, sampleBody: args.sampleBody as JsonObject | undefined }
    },
    async run(db, user, args) {
      const sampleReq = args.sampleBody
        ? { method: 'POST', headers: {}, query: {}, body: args.sampleBody as unknown as JsonValue, rawBody: JSON.stringify(args.sampleBody) }
        : undefined
      const res = await db.flowkitTestStep(user.id, args.flowId, args.stepId, sampleReq)
      if (!res.ok) return toolError(res.status === 404 ? 'not_found' : 'invalid_input', res.error)
      return { data: { kind: res.kind, output: res.output } }
    },
  }),

  'flowkit.triggerFlow': defineTool<
    { flowId: number; payload?: JsonObject },
    { executionId: number; status: string; output: JsonValue; error: string | null }
  >({
    description: 'Trigger one of your own Flowkit workflows immediately with an optional JSON payload and return the execution status and final step / Respond With output.',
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
        output: {},
        error: { type: ['string', 'null'] },
      },
      required: ['executionId', 'status', 'output', 'error'],
      additionalProperties: false,
    },
    parse: (args) => {
      if (!isPlainObject(args) || !isId(args.flowId)) return null
      if (args.payload !== undefined && !isPlainObject(args.payload)) return null
      return { flowId: args.flowId, payload: args.payload as JsonObject | undefined }
    },
    async run(db, user, args) {
      const res = await db.flowkitTriggerFlow(user.id, args.flowId, args.payload ?? {})
      if (!res) return toolError('not_found', 'Alur tidak ditemukan atau belum memiliki trigger.')
      return {
        data: {
          executionId: res.executionId,
          status: res.status,
          output: res.lastOutput ?? null,
          error: res.error ?? null,
        },
      }
    },
  }),
}
