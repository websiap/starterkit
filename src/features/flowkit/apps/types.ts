import type {
  AppFieldDef,
  AppMeta,
  AppOperationMeta,
  StepType,
  SyncWebhookResponse,
  WebhookRequestPayload,
} from '../contract'

export type DatastoreAccess = {
  get: (key: string) => Promise<unknown | null>
  set: (key: string, value: unknown) => Promise<void>
  del: (key: string) => Promise<boolean>
}

export type AppMailSender = (mail: { to: string; subject: string; text: string; html?: string | null }) => Promise<{ queued: boolean; sent: number; failed: number }>

export type PollItem = { itemKey: string; data: unknown }

export type OperationContext = {
  userId: number
  flowId: number
  stepId: number
  parameters: Record<string, unknown>
  credentials: Record<string, unknown> | null
  request?: WebhookRequestPayload
  httpTimeoutMs: number
  now: number
  fetch: typeof fetch
  datastore: DatastoreAccess
  sendAppMail?: AppMailSender
}

export type OperationResult =
  | { kind: 'ok'; output: unknown }
  | { kind: 'filtered'; output: unknown }
  | { kind: 'delay'; resumeAt: number; output: unknown }
  | { kind: 'respond'; response: SyncWebhookResponse; output: unknown }

export type AppOperation = AppOperationMeta & {
  run: (ctx: OperationContext) => Promise<OperationResult>
  /** For `triggerMode: 'poll'` triggers: fetches candidate items to deduplicate via `flowkit_poll_seen`. */
  poll?: (ctx: OperationContext) => Promise<PollItem[]>
}

export type AppDefinition = {
  key: string
  name: string
  description: string
  category: 'core' | 'integration'
  requiresConnection: boolean
  authFields: AppFieldDef[]
  triggers: AppOperation[]
  actions: AppOperation[]
}

export function toAppMeta(app: AppDefinition): AppMeta {
  const strip = (op: AppOperation): AppOperationMeta => ({
    key: op.key,
    name: op.name,
    description: op.description,
    type: op.type,
    ...(op.triggerMode ? { triggerMode: op.triggerMode } : {}),
    fields: op.fields,
  })
  return {
    key: app.key,
    name: app.name,
    description: app.description,
    category: app.category,
    requiresConnection: app.requiresConnection,
    authFields: app.authFields,
    triggers: app.triggers.map(strip),
    actions: app.actions.map(strip),
  }
}

export function findOperation(app: AppDefinition, type: StepType, actionKey: string): AppOperation | undefined {
  const list = type === 'trigger' ? app.triggers : app.actions
  return list.find(op => op.key === actionKey)
}
