// SQLite queries and atomic rules for Flowkit. Runs only inside Durable Object `FlowkitDb`.
// Never import Hono or Response here, and never await between a check and a write.
import { getSetting } from '@/features/settings/read'
import { computeNextScheduleAt } from './apps/core'
import { getOperation } from './apps/registry'
import {
  type Connection,
  type DatastoreEntry,
  type Execution,
  type ExecutionDetail,
  type ExecutionStatus,
  type ExecutionStep,
  type ExecutionStepStatus,
  type Flow,
  type FlowDetail,
  type FlowInput,
  type FlowStatus,
  type Folder,
  type JobKind,
  type JobStatus,
  type JsonObject,
  type JsonValue,
  type Step,
  type StepInput,
  truncateJson,
} from './contract'
import { randomHex } from './crypto'

/* =========================================================================
 * Row types & mappers
 * ========================================================================= */

type FolderRow = { id: number; user_id: number; name: string; created_at: number }
type ConnectionRow = {
  id: number; user_id: number; app_key: string; name: string
  credentials_enc: string; meta_json: string; created_at: number; updated_at: number
}
type FlowRow = {
  id: number; user_id: number; folder_id: number | null; name: string; status: FlowStatus
  hook_token: string; hook_secret_enc: string | null; created_at: number; updated_at: number
}
type StepRow = {
  id: number; flow_id: number; position: number; type: 'trigger' | 'action'
  app_key: string; action_key: string; name: string; connection_id: number | null
  parameters_json: string; last_test_json: string | null; created_at: number; updated_at: number
}
type ExecutionRow = {
  id: number; flow_id: number; flow_name?: string; user_id: number; status: ExecutionStatus
  trigger_source: string; started_at: number; finished_at: number | null; error: string | null
}
type ExecutionStepRow = {
  id: number; execution_id: number; step_id: number | null; position: number
  app_key: string; action_key: string; status: ExecutionStepStatus
  input_json: string | null; output_json: string | null; error: string | null
  started_at: number; finished_at: number | null
}
export type JobRow = {
  id: number; kind: JobKind; flow_id: number | null; execution_id: number | null
  step_id: number | null; payload_json: string | null; status: JobStatus
  attempts: number; run_at: number; claimed_at: number | null; last_error: string | null; created_at: number
}

function parseJsonSafe<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try { return JSON.parse(text) as T } catch { return fallback }
}

const mapFolder = (r: FolderRow): Folder => ({ id: r.id, name: r.name, created_at: r.created_at })
const mapConnection = (r: ConnectionRow): Connection => ({
  id: r.id,
  app_key: r.app_key,
  name: r.name,
  meta: parseJsonSafe<JsonObject>(r.meta_json, {}),
  created_at: r.created_at,
  updated_at: r.updated_at,
})
const mapFlow = (r: FlowRow): Flow => ({
  id: r.id,
  folder_id: r.folder_id,
  name: r.name,
  status: r.status,
  hook_token: r.hook_token,
  has_hook_secret: r.hook_secret_enc !== null,
  created_at: r.created_at,
  updated_at: r.updated_at,
})
const mapStep = (r: StepRow): Step => ({
  id: r.id,
  flow_id: r.flow_id,
  position: r.position,
  type: r.type,
  app_key: r.app_key,
  action_key: r.action_key,
  name: r.name,
  connection_id: r.connection_id,
  parameters: parseJsonSafe<JsonObject>(r.parameters_json, {}),
  last_test: parseJsonSafe<JsonValue | null>(r.last_test_json, null),
  created_at: r.created_at,
  updated_at: r.updated_at,
})
const mapExecution = (r: ExecutionRow): Execution => ({
  id: r.id,
  flow_id: r.flow_id,
  ...(r.flow_name !== undefined ? { flow_name: r.flow_name } : {}),
  status: r.status,
  trigger_source: r.trigger_source,
  started_at: r.started_at,
  finished_at: r.finished_at,
  error: r.error,
})
const mapExecutionStep = (r: ExecutionStepRow): ExecutionStep => ({
  id: r.id,
  execution_id: r.execution_id,
  step_id: r.step_id,
  position: r.position,
  app_key: r.app_key,
  action_key: r.action_key,
  status: r.status,
  input: parseJsonSafe<JsonValue | null>(r.input_json, null),
  output: parseJsonSafe<JsonValue | null>(r.output_json, null),
  error: r.error,
  started_at: r.started_at,
  finished_at: r.finished_at,
})

function lastInsertId(sql: SqlStorage): number {
  return sql.exec<{ id: number }>('SELECT last_insert_rowid() AS id').one().id
}

/* =========================================================================
 * Folders
 * ========================================================================= */

export function listFolders(sql: SqlStorage, userId: number): Folder[] {
  return sql.exec<FolderRow>(
    'SELECT id, user_id, name, created_at FROM flowkit_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC',
    userId,
  ).toArray().map(mapFolder)
}

export function createFolder(sql: SqlStorage, userId: number, name: string, now = Date.now()): Folder {
  sql.exec('INSERT INTO flowkit_folders (user_id, name, created_at) VALUES (?, ?, ?)', userId, name, now)
  const id = lastInsertId(sql)
  return { id, name, created_at: now }
}

export function renameFolder(sql: SqlStorage, userId: number, folderId: number, name: string): Folder | null {
  const existing = sql.exec<FolderRow>(
    'SELECT id, user_id, name, created_at FROM flowkit_folders WHERE id = ? AND user_id = ?',
    folderId, userId,
  ).toArray()[0]
  if (!existing) return null
  sql.exec('UPDATE flowkit_folders SET name = ? WHERE id = ? AND user_id = ?', name, folderId, userId)
  return { id: existing.id, name, created_at: existing.created_at }
}

export function deleteFolder(sql: SqlStorage, userId: number, folderId: number): boolean {
  const existing = sql.exec<{ id: number }>('SELECT id FROM flowkit_folders WHERE id = ? AND user_id = ?', folderId, userId).toArray()[0]
  if (!existing) return false
  sql.exec('DELETE FROM flowkit_folders WHERE id = ? AND user_id = ?', folderId, userId)
  return true
}

/* =========================================================================
 * Connections (credentials are encrypted/decrypted outside SQL transactions)
 * ========================================================================= */

export function listConnections(sql: SqlStorage, userId: number, appKey?: string): Connection[] {
  const rows = appKey
    ? sql.exec<ConnectionRow>(
        'SELECT * FROM flowkit_connections WHERE user_id = ? AND app_key = ? ORDER BY updated_at DESC',
        userId, appKey,
      ).toArray()
    : sql.exec<ConnectionRow>(
        'SELECT * FROM flowkit_connections WHERE user_id = ? ORDER BY updated_at DESC',
        userId,
      ).toArray()
  return rows.map(mapConnection)
}

export function getConnectionRow(sql: SqlStorage, userId: number, connectionId: number): ConnectionRow | null {
  return sql.exec<ConnectionRow>(
    'SELECT * FROM flowkit_connections WHERE id = ? AND user_id = ?',
    connectionId, userId,
  ).toArray()[0] ?? null
}

export function insertConnection(
  sql: SqlStorage,
  userId: number,
  appKey: string,
  name: string,
  credentialsEnc: string,
  meta: JsonObject,
  now = Date.now(),
): Connection {
  sql.exec(
    `INSERT INTO flowkit_connections (user_id, app_key, name, credentials_enc, meta_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    userId, appKey, name, credentialsEnc, JSON.stringify(meta), now, now,
  )
  const id = lastInsertId(sql)
  return { id, app_key: appKey, name, meta, created_at: now, updated_at: now }
}

export function updateConnectionRow(
  sql: SqlStorage,
  userId: number,
  connectionId: number,
  name: string,
  credentialsEnc: string | null,
  meta: JsonObject | null,
  now = Date.now(),
): Connection | null {
  const existing = getConnectionRow(sql, userId, connectionId)
  if (!existing) return null
  const nextEnc = credentialsEnc ?? existing.credentials_enc
  const nextMeta = meta ? JSON.stringify(meta) : existing.meta_json
  sql.exec(
    'UPDATE flowkit_connections SET name = ?, credentials_enc = ?, meta_json = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    name, nextEnc, nextMeta, now, connectionId, userId,
  )
  return mapConnection({ ...existing, name, credentials_enc: nextEnc, meta_json: nextMeta, updated_at: now })
}

export function deleteConnection(sql: SqlStorage, userId: number, connectionId: number): boolean {
  const existing = getConnectionRow(sql, userId, connectionId)
  if (!existing) return false
  sql.exec('DELETE FROM flowkit_connections WHERE id = ? AND user_id = ?', connectionId, userId)
  return true
}

/* =========================================================================
 * Flows & Steps
 * ========================================================================= */

export function listFlows(sql: SqlStorage, userId: number, folderId?: number | null): Flow[] {
  const rows = folderId !== undefined
    ? folderId === null
      ? sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE user_id = ? AND folder_id IS NULL ORDER BY updated_at DESC', userId).toArray()
      : sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE user_id = ? AND folder_id = ? ORDER BY updated_at DESC', userId, folderId).toArray()
    : sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE user_id = ? ORDER BY updated_at DESC', userId).toArray()
  return rows.map(mapFlow)
}

export function getFlowDetail(sql: SqlStorage, userId: number, flowId: number): FlowDetail | null {
  const row = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!row) return null
  const steps = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE flow_id = ? ORDER BY position ASC', flowId).toArray().map(mapStep)
  return { ...mapFlow(row), steps }
}

export function getFlowRowInternal(sql: SqlStorage, flowId: number): { flow: FlowRow; steps: StepRow[] } | null {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ?', flowId).toArray()[0]
  if (!flow) return null
  const steps = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE flow_id = ? ORDER BY position ASC', flowId).toArray()
  return { flow, steps }
}

export function getFlowByHookToken(sql: SqlStorage, hookToken: string): { flow: FlowRow; steps: StepRow[] } | null {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE hook_token = ?', hookToken).toArray()[0]
  if (!flow) return null
  const steps = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE flow_id = ? ORDER BY position ASC', flow.id).toArray()
  return { flow, steps }
}

export function createFlow(
  sql: SqlStorage,
  userId: number,
  input: { name: string; folder_id?: number | null; hookToken?: string; hookSecretEnc?: string | null },
  now = Date.now(),
): { flow: Flow } | { error: string; status: number } {
  if (input.folder_id !== undefined && input.folder_id !== null) {
    const folder = sql.exec<{ id: number }>('SELECT id FROM flowkit_folders WHERE id = ? AND user_id = ?', input.folder_id, userId).toArray()[0]
    if (!folder) return { error: 'Folder tidak ditemukan.', status: 404 }
  }
  const hookToken = input.hookToken ?? `wh_${randomHex(16)}`
  sql.exec(
    `INSERT INTO flowkit_flows (user_id, folder_id, name, status, hook_token, hook_secret_enc, created_at, updated_at)
     VALUES (?, ?, ?, 'draft', ?, ?, ?, ?)`,
    userId, input.folder_id ?? null, input.name, hookToken, input.hookSecretEnc ?? null, now, now,
  )
  const id = lastInsertId(sql)
  return {
    flow: {
      id,
      folder_id: input.folder_id ?? null,
      name: input.name,
      status: 'draft',
      hook_token: hookToken,
      has_hook_secret: (input.hookSecretEnc ?? null) !== null,
      created_at: now,
      updated_at: now,
    },
  }
}

export function updateFlow(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  userId: number,
  flowId: number,
  input: Partial<FlowInput> & { hookSecretEnc?: string | null; clearHookSecret?: boolean },
  now = Date.now(),
): { flow: Flow } | { error: string; status: number } {
  const existing = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!existing) return { error: 'Alur tidak ditemukan.', status: 404 }

  const folderId = input.folder_id !== undefined ? input.folder_id : existing.folder_id
  if (folderId !== null) {
    const folder = sql.exec<{ id: number }>('SELECT id FROM flowkit_folders WHERE id = ? AND user_id = ?', folderId, userId).toArray()[0]
    if (!folder) return { error: 'Folder tidak ditemukan.', status: 404 }
  }

  const name = input.name ?? existing.name
  const status: FlowStatus = input.status ?? existing.status
  const hookSecretEnc = input.clearHookSecret
    ? null
    : input.hookSecretEnc !== undefined
      ? input.hookSecretEnc
      : existing.hook_secret_enc

  if (status === 'active') {
    const trigger = sql.exec<StepRow>(
      "SELECT * FROM flowkit_steps WHERE flow_id = ? AND type = 'trigger' ORDER BY position ASC LIMIT 1",
      flowId,
    ).toArray()[0]
    if (!trigger) return { error: 'Alur harus memiliki langkah trigger sebelum diaktifkan.', status: 400 }
  }

  sql.exec(
    `UPDATE flowkit_flows
     SET folder_id = ?, name = ?, status = ?, hook_secret_enc = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    folderId, name, status, hookSecretEnc, now, flowId, userId,
  )

  syncFlowSchedule(sql, storage, flowId, now)

  return {
    flow: mapFlow({ ...existing, folder_id: folderId, name, status, hook_secret_enc: hookSecretEnc, updated_at: now }),
  }
}

export function deleteFlow(sql: SqlStorage, storage: DurableObjectStorage, userId: number, flowId: number): boolean {
  const existing = sql.exec<{ id: number }>('SELECT id FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!existing) return false
  sql.exec('DELETE FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId)
  syncAlarm(storage, sql)
  return true
}

export function addStep(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  userId: number,
  flowId: number,
  input: StepInput,
  now = Date.now(),
): { step: Step } | { error: string; status: number } {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!flow) return { error: 'Alur tidak ditemukan.', status: 404 }

  const op = getOperation(input.app_key, input.type, input.action_key)
  if (!op) return { error: 'Aplikasi atau operasi tidak ditemukan.', status: 400 }

  if (input.connection_id !== undefined && input.connection_id !== null) {
    const conn = getConnectionRow(sql, userId, input.connection_id)
    if (!conn || conn.app_key !== input.app_key) return { error: 'Koneksi tidak ditemukan.', status: 404 }
  }

  const existingSteps = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE flow_id = ? ORDER BY position ASC', flowId).toArray()
  const maxSteps = getSetting(sql, 'flowkit.maxSteps')
  if (existingSteps.length >= maxSteps) {
    return { error: `Maksimal ${maxSteps} langkah per alur.`, status: 400 }
  }

  let position: number
  if (input.type === 'trigger') {
    if (existingSteps.some(s => s.type === 'trigger')) {
      return { error: 'Alur sudah memiliki langkah trigger.', status: 400 }
    }
    position = 0
  } else {
    const maxPos = existingSteps.reduce((acc, s) => Math.max(acc, s.position), 0)
    position = Math.max(1, maxPos + 1)
  }

  const name = input.name ?? op.name
  const paramsJson = JSON.stringify(input.parameters ?? {})
  sql.exec(
    `INSERT INTO flowkit_steps (flow_id, position, type, app_key, action_key, name, connection_id, parameters_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    flowId, position, input.type, input.app_key, input.action_key, name, input.connection_id ?? null, paramsJson, now, now,
  )
  const id = lastInsertId(sql)
  sql.exec('UPDATE flowkit_flows SET updated_at = ? WHERE id = ?', now, flowId)

  if (input.type === 'trigger') syncFlowSchedule(sql, storage, flowId, now)

  const row = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE id = ?', id).one()
  return { step: mapStep(row) }
}

export function updateStep(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  userId: number,
  flowId: number,
  stepId: number,
  input: Partial<StepInput>,
  now = Date.now(),
): { step: Step } | { error: string; status: number } {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!flow) return { error: 'Alur tidak ditemukan.', status: 404 }

  const existing = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE id = ? AND flow_id = ?', stepId, flowId).toArray()[0]
  if (!existing) return { error: 'Langkah tidak ditemukan.', status: 404 }

  const appKey = input.app_key ?? existing.app_key
  const actionKey = input.action_key ?? existing.action_key
  const op = getOperation(appKey, existing.type, actionKey)
  if (!op) return { error: 'Aplikasi atau operasi tidak ditemukan.', status: 400 }

  const connId = input.connection_id !== undefined ? input.connection_id : existing.connection_id
  if (connId !== null) {
    const conn = getConnectionRow(sql, userId, connId)
    if (!conn || conn.app_key !== appKey) return { error: 'Koneksi tidak ditemukan.', status: 404 }
  }

  const name = input.name ?? existing.name
  const paramsJson = input.parameters !== undefined ? JSON.stringify(input.parameters) : existing.parameters_json

  sql.exec(
    `UPDATE flowkit_steps
     SET app_key = ?, action_key = ?, name = ?, connection_id = ?, parameters_json = ?, updated_at = ?
     WHERE id = ? AND flow_id = ?`,
    appKey, actionKey, name, connId, paramsJson, now, stepId, flowId,
  )
  sql.exec('UPDATE flowkit_flows SET updated_at = ? WHERE id = ?', now, flowId)

  if (existing.type === 'trigger') syncFlowSchedule(sql, storage, flowId, now)

  const row = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE id = ?', stepId).one()
  return { step: mapStep(row) }
}

export function deleteStep(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  userId: number,
  flowId: number,
  stepId: number,
  now = Date.now(),
): boolean {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!flow) return false
  const existing = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE id = ? AND flow_id = ?', stepId, flowId).toArray()[0]
  if (!existing) return false

  sql.exec('DELETE FROM flowkit_steps WHERE id = ? AND flow_id = ?', stepId, flowId)

  // Compact action positions to 1..N while preserving order
  if (existing.type === 'action') {
    const actions = sql.exec<StepRow>(
      "SELECT id FROM flowkit_steps WHERE flow_id = ? AND type = 'action' ORDER BY position ASC",
      flowId,
    ).toArray()
    // Offset first to avoid unique index collision on (flow_id, position)
    for (let i = 0; i < actions.length; i++) {
      sql.exec('UPDATE flowkit_steps SET position = ? WHERE id = ?', 1000 + i, actions[i]!.id)
    }
    for (let i = 0; i < actions.length; i++) {
      sql.exec('UPDATE flowkit_steps SET position = ? WHERE id = ?', i + 1, actions[i]!.id)
    }
  } else {
    // Trigger deleted: pause flow if it was active
    if (flow.status === 'active') {
      sql.exec("UPDATE flowkit_flows SET status = 'paused', updated_at = ? WHERE id = ?", now, flowId)
    }
    syncFlowSchedule(sql, storage, flowId, now)
  }

  sql.exec('UPDATE flowkit_flows SET updated_at = ? WHERE id = ?', now, flowId)
  return true
}

export function reorderActionSteps(
  sql: SqlStorage,
  userId: number,
  flowId: number,
  orderedStepIds: number[],
  now = Date.now(),
): { steps: Step[] } | { error: string; status: number } {
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ? AND user_id = ?', flowId, userId).toArray()[0]
  if (!flow) return { error: 'Alur tidak ditemukan.', status: 404 }

  const actions = sql.exec<StepRow>(
    "SELECT * FROM flowkit_steps WHERE flow_id = ? AND type = 'action' ORDER BY position ASC",
    flowId,
  ).toArray()

  if (orderedStepIds.length !== actions.length) {
    return { error: 'Daftar urutan langkah tidak cocok.', status: 400 }
  }
  const existingSet = new Set(actions.map(a => a.id))
  const uniqueRequested = new Set(orderedStepIds)
  if (uniqueRequested.size !== actions.length || orderedStepIds.some(id => !existingSet.has(id))) {
    return { error: 'Daftar urutan langkah tidak valid.', status: 400 }
  }

  // Offset first to avoid UNIQUE(flow_id, position) collisions
  for (let i = 0; i < orderedStepIds.length; i++) {
    sql.exec('UPDATE flowkit_steps SET position = ? WHERE id = ? AND flow_id = ?', 1000 + i, orderedStepIds[i]!, flowId)
  }
  for (let i = 0; i < orderedStepIds.length; i++) {
    sql.exec('UPDATE flowkit_steps SET position = ?, updated_at = ? WHERE id = ? AND flow_id = ?', i + 1, now, orderedStepIds[i]!, flowId)
  }
  sql.exec('UPDATE flowkit_flows SET updated_at = ? WHERE id = ?', now, flowId)

  const updated = sql.exec<StepRow>('SELECT * FROM flowkit_steps WHERE flow_id = ? ORDER BY position ASC', flowId).toArray()
  return { steps: updated.map(mapStep) }
}

export function saveStepTestOutput(sql: SqlStorage, stepId: number, output: unknown, now = Date.now()): void {
  sql.exec('UPDATE flowkit_steps SET last_test_json = ?, updated_at = ? WHERE id = ?', truncateJson(output), now, stepId)
}

export type PublicFormConfig = {
  flowId: number
  title: string
  description: string
  submitLabel: string
  successMessage: string
  fields: JsonValue
}

/** Public form config for an active flow whose trigger is `form.submission`. */
export function getPublicForm(sql: SqlStorage, hookToken: string): PublicFormConfig | null {
  const found = getFlowByHookToken(sql, hookToken)
  if (!found || found.flow.status !== 'active') return null
  const trigger = found.steps.find(s => s.type === 'trigger' && s.app_key === 'form' && s.action_key === 'submission')
  if (!trigger) return null
  const p = parseJsonSafe<Record<string, unknown>>(trigger.parameters_json, {})
  return {
    flowId: found.flow.id,
    title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : found.flow.name,
    description: typeof p.description === 'string' ? p.description : '',
    submitLabel: typeof p.submitLabel === 'string' && p.submitLabel.trim() ? p.submitLabel.trim() : 'Kirim',
    successMessage: typeof p.successMessage === 'string' && p.successMessage.trim()
      ? p.successMessage.trim()
      : 'Terima kasih! Data Anda telah kami terima.',
    fields: (p.fields ?? null) as JsonValue,
  }
}

/** Import or create a flow with steps atomically (used by JSON import, starter templates, and MCP flowkit.createFlow). */
export function importFlow(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  userId: number,
  input: { name: string; folder_id?: number | null; steps: StepInput[]; activate?: boolean },
  now = Date.now(),
): { flow: FlowDetail } | { error: string; status: number } {
  const maxSteps = getSetting(sql, 'flowkit.maxSteps')
  if (input.steps.length > maxSteps) {
    return { error: `Maksimal ${maxSteps} langkah per alur.`, status: 400 }
  }
  if (input.folder_id !== undefined && input.folder_id !== null) {
    const folder = sql.exec<{ id: number }>('SELECT id FROM flowkit_folders WHERE id = ? AND user_id = ?', input.folder_id, userId).toArray()[0]
    if (!folder) return { error: 'Folder tidak ditemukan.', status: 404 }
  }
  let triggerCount = 0
  for (const s of input.steps) {
    if (!getOperation(s.app_key, s.type, s.action_key)) {
      return { error: `Operasi "${s.app_key}.${s.action_key}" tidak dikenal.`, status: 400 }
    }
    if (s.type === 'trigger') triggerCount++
    if (s.connection_id !== undefined && s.connection_id !== null) {
      const conn = getConnectionRow(sql, userId, s.connection_id)
      if (!conn || conn.app_key !== s.app_key) return { error: 'Koneksi tidak ditemukan.', status: 404 }
    }
  }
  if (triggerCount > 1) return { error: 'Alur hanya boleh memiliki satu trigger.', status: 400 }
  if (input.activate && triggerCount === 0) {
    return { error: 'Alur harus memiliki langkah trigger sebelum diaktifkan.', status: 400 }
  }

  const hookToken = `wh_${randomHex(16)}`
  const initialStatus: FlowStatus = input.activate ? 'active' : 'draft'
  sql.exec(
    `INSERT INTO flowkit_flows (user_id, folder_id, name, status, hook_token, hook_secret_enc, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
    userId, input.folder_id ?? null, input.name, initialStatus, hookToken, now, now,
  )
  const flowId = lastInsertId(sql)

  let actionPos = 1
  for (const s of input.steps) {
    const op = getOperation(s.app_key, s.type, s.action_key)!
    const position = s.type === 'trigger' ? 0 : actionPos++
    sql.exec(
      `INSERT INTO flowkit_steps (flow_id, position, type, app_key, action_key, name, connection_id, parameters_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      flowId, position, s.type, s.app_key, s.action_key, s.name ?? op.name, s.connection_id ?? null, JSON.stringify(s.parameters ?? {}), now, now,
    )
  }

  if (input.activate) syncFlowSchedule(sql, storage, flowId, now)

  const detail = getFlowDetail(sql, userId, flowId)!
  return { flow: detail }
}

/* =========================================================================
 * Datastore (per user)
 * ========================================================================= */

export function listDatastore(sql: SqlStorage, userId: number): DatastoreEntry[] {
  return sql.exec<{ key: string; value_json: string; updated_at: number }>(
    'SELECT key, value_json, updated_at FROM flowkit_datastore WHERE user_id = ? ORDER BY key ASC',
    userId,
  ).toArray().map(r => ({
    key: r.key,
    value: parseJsonSafe<JsonValue>(r.value_json, null),
    updated_at: r.updated_at,
  }))
}

export function getDatastoreValue(sql: SqlStorage, userId: number, key: string): JsonValue | null {
  const row = sql.exec<{ value_json: string }>(
    'SELECT value_json FROM flowkit_datastore WHERE user_id = ? AND key = ?',
    userId, key,
  ).toArray()[0]
  return row ? parseJsonSafe<JsonValue>(row.value_json, null) : null
}

export function setDatastoreValue(sql: SqlStorage, userId: number, key: string, value: JsonValue, now = Date.now()): DatastoreEntry {
  const valueJson = JSON.stringify(value ?? null)
  sql.exec(
    `INSERT INTO flowkit_datastore (user_id, key, value_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    userId, key, valueJson, now,
  )
  return { key, value: value ?? null, updated_at: now }
}

export function deleteDatastoreValue(sql: SqlStorage, userId: number, key: string): boolean {
  const existing = sql.exec<{ key: string }>('SELECT key FROM flowkit_datastore WHERE user_id = ? AND key = ?', userId, key).toArray()[0]
  if (!existing) return false
  sql.exec('DELETE FROM flowkit_datastore WHERE user_id = ? AND key = ?', userId, key)
  return true
}

/* =========================================================================
 * Executions & Execution Steps
 * ========================================================================= */

export function listExecutions(sql: SqlStorage, userId: number, flowId?: number, limit = 50): Execution[] {
  const cap = Math.max(1, Math.min(100, limit))
  const rows = flowId
    ? sql.exec<ExecutionRow>(
        `SELECT e.*, f.name AS flow_name FROM flowkit_executions e
         JOIN flowkit_flows f ON f.id = e.flow_id
         WHERE e.user_id = ? AND e.flow_id = ?
         ORDER BY e.started_at DESC, e.id DESC LIMIT ?`,
        userId, flowId, cap,
      ).toArray()
    : sql.exec<ExecutionRow>(
        `SELECT e.*, f.name AS flow_name FROM flowkit_executions e
         JOIN flowkit_flows f ON f.id = e.flow_id
         WHERE e.user_id = ?
         ORDER BY e.started_at DESC, e.id DESC LIMIT ?`,
        userId, cap,
      ).toArray()
  return rows.map(mapExecution)
}

export function getExecutionDetail(sql: SqlStorage, userId: number, executionId: number): ExecutionDetail | null {
  const row = sql.exec<ExecutionRow>(
    `SELECT e.*, f.name AS flow_name FROM flowkit_executions e
     JOIN flowkit_flows f ON f.id = e.flow_id
     WHERE e.id = ? AND e.user_id = ?`,
    executionId, userId,
  ).toArray()[0]
  if (!row) return null
  const steps = sql.exec<ExecutionStepRow>(
    'SELECT * FROM flowkit_execution_steps WHERE execution_id = ? ORDER BY position ASC, id ASC',
    executionId,
  ).toArray().map(mapExecutionStep)
  return { ...mapExecution(row), steps }
}

export function createExecution(
  sql: SqlStorage,
  flowId: number,
  userId: number,
  triggerSource: string,
  now = Date.now(),
): number {
  sql.exec(
    `INSERT INTO flowkit_executions (flow_id, user_id, status, trigger_source, started_at)
     VALUES (?, ?, 'running', ?, ?)`,
    flowId, userId, triggerSource, now,
  )
  return lastInsertId(sql)
}

export function recordExecutionStep(
  sql: SqlStorage,
  data: {
    executionId: number
    stepId: number | null
    position: number
    appKey: string
    actionKey: string
    status: ExecutionStepStatus
    input: unknown
    output: unknown
    error: string | null
    startedAt: number
    finishedAt: number
  },
): number {
  sql.exec(
    `INSERT INTO flowkit_execution_steps
     (execution_id, step_id, position, app_key, action_key, status, input_json, output_json, error, started_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    data.executionId,
    data.stepId,
    data.position,
    data.appKey,
    data.actionKey,
    data.status,
    truncateJson(data.input),
    truncateJson(data.output),
    data.error,
    data.startedAt,
    data.finishedAt,
  )
  return lastInsertId(sql)
}

export function finishExecution(
  sql: SqlStorage,
  executionId: number,
  status: ExecutionStatus,
  error: string | null,
  now = Date.now(),
): void {
  const finishedAt = status === 'waiting' ? null : now
  sql.exec(
    'UPDATE flowkit_executions SET status = ?, error = ?, finished_at = ? WHERE id = ?',
    status, error, finishedAt, executionId,
  )
}

export function loadExecutionOutputs(sql: SqlStorage, executionId: number): { stepId: number; position: number; output: unknown }[] {
  const rows = sql.exec<{ step_id: number | null; position: number; output_json: string | null }>(
    "SELECT step_id, position, output_json FROM flowkit_execution_steps WHERE execution_id = ? AND status IN ('succeeded', 'waiting') ORDER BY position ASC",
    executionId,
  ).toArray()
  return rows.map(r => ({
    stepId: r.step_id ?? 0,
    position: r.position,
    output: parseJsonSafe<unknown>(r.output_json, null),
  }))
}

/* =========================================================================
 * Job Queue & Durable Object Alarm helpers
 * ========================================================================= */

const STUCK_LEASE_MS = 120_000
const DAY_MS = 86_400_000

/** Point the Durable Object alarm at the earliest pending job, if any. */
export function syncAlarm(storage: DurableObjectStorage, sql: SqlStorage, minRunAt?: number): void {
  const next = sql.exec<{ run_at: number | null }>(
    "SELECT MIN(run_at) AS run_at FROM flowkit_jobs WHERE status = 'pending'",
  ).one().run_at
  if (next === null) return
  const target = minRunAt !== undefined ? Math.min(next, minRunAt) : next
  void storage.setAlarm(Math.max(Date.now(), target))
}

export function enqueueJob(
  sql: SqlStorage,
  storage: DurableObjectStorage,
  job: {
    kind: JobKind
    flowId?: number | null
    executionId?: number | null
    stepId?: number | null
    payload?: unknown
    runAt: number
  },
  now = Date.now(),
): number {
  sql.exec(
    `INSERT INTO flowkit_jobs (kind, flow_id, execution_id, step_id, payload_json, status, attempts, run_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
    job.kind,
    job.flowId ?? null,
    job.executionId ?? null,
    job.stepId ?? null,
    job.payload === undefined ? null : truncateJson(job.payload),
    job.runAt,
    now,
  )
  const id = lastInsertId(sql)
  syncAlarm(storage, sql)
  return id
}

/** Ensure a flow's pending schedule/poll jobs match its active status and trigger configuration. */
export function syncFlowSchedule(sql: SqlStorage, storage: DurableObjectStorage, flowId: number, now = Date.now()): void {
  // Remove any pending schedule/poll jobs for this flow
  sql.exec(
    "DELETE FROM flowkit_jobs WHERE flow_id = ? AND kind IN ('schedule_tick', 'poll_tick') AND status = 'pending'",
    flowId,
  )
  const flow = sql.exec<FlowRow>('SELECT * FROM flowkit_flows WHERE id = ?', flowId).toArray()[0]
  if (!flow || flow.status !== 'active') {
    syncAlarm(storage, sql)
    return
  }
  const trigger = sql.exec<StepRow>(
    "SELECT * FROM flowkit_steps WHERE flow_id = ? AND type = 'trigger' ORDER BY position ASC LIMIT 1",
    flowId,
  ).toArray()[0]
  if (!trigger) {
    syncAlarm(storage, sql)
    return
  }
  const op = getOperation(trigger.app_key, 'trigger', trigger.action_key)
  if (!op) return

  if (op.triggerMode === 'schedule') {
    const params = parseJsonSafe<Record<string, unknown>>(trigger.parameters_json, {})
    const minMinutes = getSetting(sql, 'flowkit.minScheduleMinutes')
    const nextRun = computeNextScheduleAt(trigger.action_key, params, now, minMinutes)
    enqueueJob(sql, storage, { kind: 'schedule_tick', flowId, stepId: trigger.id, runAt: nextRun }, now)
  } else if (op.triggerMode === 'poll') {
    const params = parseJsonSafe<Record<string, unknown>>(trigger.parameters_json, {})
    const minMinutes = getSetting(sql, 'flowkit.minScheduleMinutes')
    const requested = Number(params.intervalMinutes ?? minMinutes)
    const minutes = Math.max(minMinutes, Math.min(1440, Number.isFinite(requested) ? Math.floor(requested) : minMinutes))
    enqueueJob(sql, storage, { kind: 'poll_tick', flowId, stepId: trigger.id, runAt: now + minutes * 60_000 }, now)
  }
}

/**
 * Deduplicate polled item keys against `flowkit_poll_seen` and record newly seen ones.
 * Returns only the unseen `itemKey`s (preserving order).
 */
export function filterAndRecordPollSeen(sql: SqlStorage, stepId: number, itemKeys: readonly string[], now = Date.now()): string[] {
  if (itemKeys.length === 0) return []
  const unseen: string[] = []
  for (const key of itemKeys) {
    if (!key) continue
    const exists = sql.exec<{ item_key: string }>(
      'SELECT item_key FROM flowkit_poll_seen WHERE step_id = ? AND item_key = ?',
      stepId, key,
    ).toArray()[0]
    if (!exists) {
      sql.exec('INSERT OR IGNORE INTO flowkit_poll_seen (step_id, item_key, seen_at) VALUES (?, ?, ?)', stepId, key, now)
      unseen.push(key)
    }
  }
  return unseen
}

export function claimDueJobs(sql: SqlStorage, now: number, limit = 3): JobRow[] {
  // Reclaim stale running leases first
  sql.exec(
    "UPDATE flowkit_jobs SET status = 'pending', claimed_at = NULL WHERE status = 'running' AND claimed_at IS NOT NULL AND claimed_at < ?",
    now - STUCK_LEASE_MS,
  )
  // Ensure daily pruning job exists if there are any executions or flows
  const hasPrune = sql.exec<{ id: number }>(
    "SELECT id FROM flowkit_jobs WHERE kind = 'prune_executions' AND status IN ('pending', 'running') LIMIT 1",
  ).toArray()[0]
  if (!hasPrune) {
    sql.exec(
      `INSERT INTO flowkit_jobs (kind, status, attempts, run_at, created_at)
       VALUES ('prune_executions', 'pending', 0, ?, ?)`,
      now + DAY_MS, now,
    )
  }

  const due = sql.exec<JobRow>(
    "SELECT * FROM flowkit_jobs WHERE status = 'pending' AND run_at <= ? ORDER BY run_at ASC, id ASC LIMIT ?",
    now, limit,
  ).toArray()

  for (const job of due) {
    sql.exec(
      "UPDATE flowkit_jobs SET status = 'running', claimed_at = ?, attempts = attempts + 1 WHERE id = ?",
      now, job.id,
    )
    job.status = 'running'
    job.claimed_at = now
    job.attempts += 1
  }
  return due
}

export function completeJob(sql: SqlStorage, jobId: number): void {
  sql.exec("UPDATE flowkit_jobs SET status = 'done', claimed_at = NULL, last_error = NULL WHERE id = ?", jobId)
}

export function failJob(sql: SqlStorage, jobId: number, error: string, retryAt: number | null): void {
  if (retryAt !== null) {
    sql.exec(
      "UPDATE flowkit_jobs SET status = 'pending', claimed_at = NULL, run_at = ?, last_error = ? WHERE id = ?",
      retryAt, error.slice(0, 500), jobId,
    )
  } else {
    sql.exec(
      "UPDATE flowkit_jobs SET status = 'failed', claimed_at = NULL, last_error = ? WHERE id = ?",
      error.slice(0, 500), jobId,
    )
  }
}

export function hasMoreDueJobs(sql: SqlStorage, now: number): boolean {
  return sql.exec<{ id: number }>(
    "SELECT id FROM flowkit_jobs WHERE status = 'pending' AND run_at <= ? LIMIT 1",
    now,
  ).toArray().length > 0
}

export function pruneOldData(sql: SqlStorage, now: number): { deletedExecutions: number; deletedJobs: number } {
  const retentionDays = getSetting(sql, 'flowkit.retentionDays')
  const cutoff = now - retentionDays * DAY_MS
  const execCount = sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM flowkit_executions WHERE started_at < ?', cutoff).one().c
  sql.exec('DELETE FROM flowkit_executions WHERE started_at < ?', cutoff)
  const jobCutoff = now - 7 * DAY_MS
  const jobCount = sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM flowkit_jobs WHERE status IN ('done', 'failed') AND created_at < ?", jobCutoff).one().c
  sql.exec("DELETE FROM flowkit_jobs WHERE status IN ('done', 'failed') AND created_at < ?", jobCutoff)
  sql.exec('DELETE FROM flowkit_poll_seen WHERE seen_at < ?', cutoff)
  return { deletedExecutions: execCount, deletedJobs: jobCount }
}
