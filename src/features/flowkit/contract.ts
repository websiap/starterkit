// Pure types and input validation for Flowkit. Safe on both client and server.

type Json0 = string | number | boolean | null
type Json1 = Json0 | Json0[] | { [key: string]: Json0 }
type Json2 = Json1 | Json1[] | { [key: string]: Json1 }
export type JsonValue = Json2 | Json2[] | { [key: string]: Json2 }
export type JsonObject = { [key: string]: JsonValue }

export type FlowStatus = 'draft' | 'active' | 'paused'
export type StepType = 'trigger' | 'action'
export type ExecutionStatus = 'queued' | 'running' | 'waiting' | 'succeeded' | 'filtered' | 'failed'
export type ExecutionStepStatus = 'running' | 'succeeded' | 'filtered' | 'waiting' | 'failed'
export type JobKind = 'webhook_run' | 'resume_flow' | 'schedule_tick' | 'poll_tick' | 'prune_executions'
export type JobStatus = 'pending' | 'running' | 'done' | 'failed'

export const FLOW_STATUSES: readonly FlowStatus[] = ['draft', 'active', 'paused']
export const STEP_TYPES: readonly StepType[] = ['trigger', 'action']

export type Folder = {
  id: number
  name: string
  created_at: number
}

export type Connection = {
  id: number
  app_key: string
  name: string
  meta: JsonObject
  created_at: number
  updated_at: number
}

export type Step = {
  id: number
  flow_id: number
  position: number
  type: StepType
  app_key: string
  action_key: string
  name: string
  connection_id: number | null
  parameters: JsonObject
  last_test: JsonValue | null
  created_at: number
  updated_at: number
}

export type Flow = {
  id: number
  folder_id: number | null
  name: string
  status: FlowStatus
  hook_token: string
  has_hook_secret: boolean
  created_at: number
  updated_at: number
}

export type FlowDetail = Flow & {
  steps: Step[]
}

export type Execution = {
  id: number
  flow_id: number
  flow_name?: string
  status: ExecutionStatus
  trigger_source: string
  started_at: number
  finished_at: number | null
  error: string | null
}

export type ExecutionStep = {
  id: number
  execution_id: number
  step_id: number | null
  position: number
  app_key: string
  action_key: string
  status: ExecutionStepStatus
  input: JsonValue | null
  output: JsonValue | null
  error: string | null
  started_at: number
  finished_at: number | null
}

export type ExecutionDetail = Execution & {
  steps: ExecutionStep[]
}

export type DatastoreEntry = {
  key: string
  value: JsonValue
  updated_at: number
}

export type FieldOption = { label: string; value: string | number | boolean }

export type AppFieldDef = {
  key: string
  label: string
  type: 'string' | 'text' | 'number' | 'boolean' | 'select' | 'json' | 'key-value' | 'filter-rules'
  required?: boolean
  description?: string
  placeholder?: string
  defaultValue?: unknown
  options?: FieldOption[]
  supportsVariables?: boolean
}

export type AppOperationMeta = {
  key: string
  name: string
  description: string
  type: StepType
  triggerMode?: 'webhook' | 'schedule' | 'poll' | 'form'
  fields: AppFieldDef[]
}

export type AppMeta = {
  key: string
  name: string
  description: string
  category: 'core' | 'integration'
  requiresConnection: boolean
  authFields: AppFieldDef[]
  triggers: AppOperationMeta[]
  actions: AppOperationMeta[]
}

export type WebhookRequestPayload = {
  method: string
  headers: Record<string, string>
  query: Record<string, string>
  body: JsonValue
  rawBody: string
}

export type SyncWebhookResponse = {
  statusCode: number
  headers: Record<string, string>
  body: JsonValue
}

export type FolderInput = { name: string }
export type FlowInput = {
  name: string
  folder_id?: number | null
  status?: FlowStatus
  hook_secret?: string | null
}
export type StepInput = {
  type: StepType
  app_key: string
  action_key: string
  name?: string
  connection_id?: number | null
  parameters?: JsonObject
}
export type ConnectionInput = {
  app_key: string
  name: string
  credentials: JsonObject
  meta?: JsonObject
}
export type DatastoreInput = {
  key: string
  value: JsonValue
}

export const LIMITS = {
  folderName: 80,
  flowName: 120,
  stepName: 120,
  connectionName: 120,
  datastoreKey: 120,
  datastoreValueBytes: 64 * 1024,
  parametersBytes: 64 * 1024,
  credentialsBytes: 32 * 1024,
  hookSecretMax: 256,
  logJsonBytes: 64 * 1024,
} as const

const KEY_RE = /^[a-zA-Z0-9._:-]{1,120}$/
const APP_KEY_RE = /^[a-z0-9-]{1,64}$/
const ACTION_KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseFolderInput(raw: unknown): FolderInput | null {
  if (!isPlainObject(raw) || typeof raw.name !== 'string') return null
  const name = raw.name.trim()
  if (!name || name.length > LIMITS.folderName) return null
  return { name }
}

export function parseFlowInput(raw: unknown): FlowInput | null {
  if (!isPlainObject(raw) || typeof raw.name !== 'string') return null
  const name = raw.name.trim()
  if (!name || name.length > LIMITS.flowName) return null
  let folder_id: number | null | undefined = undefined
  if (raw.folder_id !== undefined) {
    if (raw.folder_id === null) folder_id = null
    else if (typeof raw.folder_id === 'number' && Number.isSafeInteger(raw.folder_id) && raw.folder_id > 0) folder_id = raw.folder_id
    else return null
  }
  let status: FlowStatus | undefined = undefined
  if (raw.status !== undefined) {
    if (typeof raw.status === 'string' && (FLOW_STATUSES as readonly string[]).includes(raw.status)) status = raw.status as FlowStatus
    else return null
  }
  let hook_secret: string | null | undefined = undefined
  if (raw.hook_secret !== undefined) {
    if (raw.hook_secret === null || raw.hook_secret === '') hook_secret = null
    else if (typeof raw.hook_secret === 'string' && raw.hook_secret.length <= LIMITS.hookSecretMax) hook_secret = raw.hook_secret
    else return null
  }
  return { name, folder_id, status, hook_secret }
}

export function parseStepInput(raw: unknown): StepInput | null {
  if (!isPlainObject(raw)) return null
  if (typeof raw.type !== 'string' || !(STEP_TYPES as readonly string[]).includes(raw.type)) return null
  if (typeof raw.app_key !== 'string' || !APP_KEY_RE.test(raw.app_key)) return null
  if (typeof raw.action_key !== 'string' || !ACTION_KEY_RE.test(raw.action_key)) return null
  let name: string | undefined = undefined
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string') return null
    const trimmed = raw.name.trim()
    if (trimmed.length > LIMITS.stepName) return null
    if (trimmed) name = trimmed
  }
  let connection_id: number | null | undefined = undefined
  if (raw.connection_id !== undefined) {
    if (raw.connection_id === null) connection_id = null
    else if (typeof raw.connection_id === 'number' && Number.isSafeInteger(raw.connection_id) && raw.connection_id > 0) connection_id = raw.connection_id
    else return null
  }
  let parameters: JsonObject = {}
  if (raw.parameters !== undefined) {
    if (!isPlainObject(raw.parameters)) return null
    if (JSON.stringify(raw.parameters).length > LIMITS.parametersBytes) return null
    parameters = raw.parameters as JsonObject
  }
  return {
    type: raw.type as StepType,
    app_key: raw.app_key,
    action_key: raw.action_key,
    name,
    connection_id,
    parameters,
  }
}

export function parseConnectionInput(raw: unknown): ConnectionInput | null {
  if (!isPlainObject(raw)) return null
  if (typeof raw.app_key !== 'string' || !APP_KEY_RE.test(raw.app_key)) return null
  if (typeof raw.name !== 'string') return null
  const name = raw.name.trim()
  if (!name || name.length > LIMITS.connectionName) return null
  if (!isPlainObject(raw.credentials)) return null
  if (JSON.stringify(raw.credentials).length > LIMITS.credentialsBytes) return null
  let meta: JsonObject = {}
  if (raw.meta !== undefined) {
    if (!isPlainObject(raw.meta)) return null
    meta = raw.meta as JsonObject
  }
  return { app_key: raw.app_key, name, credentials: raw.credentials as JsonObject, meta }
}

export function parseDatastoreInput(raw: unknown): DatastoreInput | null {
  if (!isPlainObject(raw) || typeof raw.key !== 'string') return null
  const key = raw.key.trim()
  if (!KEY_RE.test(key)) return null
  if (raw.value === undefined) return null
  const serialized = JSON.stringify(raw.value)
  if (serialized === undefined || serialized.length > LIMITS.datastoreValueBytes) return null
  return { key, value: JSON.parse(serialized) as JsonValue }
}

export function truncateJson(value: unknown, maxBytes = LIMITS.logJsonBytes): string | null {
  if (value === undefined) return null
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return null
    if (text.length <= maxBytes) return text
    return JSON.stringify({ _truncated: true, preview: text.slice(0, Math.max(256, maxBytes - 128)) })
  } catch {
    return JSON.stringify({ _error: 'unserializable' })
  }
}
