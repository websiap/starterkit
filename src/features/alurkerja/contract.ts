import type { DueBucket, DueDateAnchor, DueDateRule, DueDateUnit } from './dates'
import { LOGIC_OPS, type LogicAction, type LogicCondition, type LogicOp, type LogicRuleV1 } from './logic'
import { parseRichDoc, type RichDoc } from './richtext'
import type { TelegramLink } from './contract-automation'

// --- Phase 0: Org roles & groups ---

export const ORG_ROLES = ['admin', 'builder', 'user', 'guest'] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  admin: 'Admin',
  builder: 'Penyusun',
  user: 'Anggota',
  guest: 'Tamu',
}

export type OrgMembership = {
  userId: number
  orgRole: OrgRole
  groupIds: number[]
}

export type OrgMember = {
  id: number
  username: string
  displayName: string
  email: string
  starterRole: 'admin' | 'member'
  orgRole: OrgRole
  active: boolean
  groupIds: number[]
}

export type OrgGroup = {
  id: number
  name: string
  description: string
  memberIds: number[]
  createdAt: number
}

export type GroupInput = {
  name: string
  description: string
  memberIds: number[]
}

export type DirectoryUser = {
  id: number
  username: string
  displayName: string
  orgRole: OrgRole
}

export type DirectoryGroup = {
  id: number
  name: string
  memberIds: number[]
}

export type DirectoryPayload = {
  users: DirectoryUser[]
  groups: DirectoryGroup[]
}

// --- Phase 1 & 2: Library, Workflows, Versions, Logic, Approvals, Runs, My Work, Pages ---

export type LibraryScope = 'org' | 'private'

export type PrincipalRef = {
  type: 'user' | 'group'
  id: number
}

export type RoleSlot = {
  key: string
  label: string
  defaultAssignee?: PrincipalRef | null
}

export const CONTENT_WIDGET_TYPES = ['text', 'image', 'file', 'video', 'subtasks', 'embed', 'snippet', 'page', 'send_email'] as const
export type ContentWidgetType = (typeof CONTENT_WIDGET_TYPES)[number]

export const FORM_FIELD_TYPES = [
  'short_text',
  'long_text',
  'email',
  'website',
  'file_upload',
  'date',
  'numbers',
  'dropdown',
  'multi_choice',
  'user',
  'table',
  'hidden',
] as const
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number]

export type FileFieldValue = {
  fileId: number
  filename: string
  contentType: string
  sizeBytes: number
}

export type DataSetLookupRef = {
  dataSetId: number
  columnKey: string
}

export type SubtaskItem = {
  key: string
  label: string
}

export type TableColumnDef = {
  key: string
  label: string
  type: 'text' | 'number'
}

export type TableRowValue = Record<string, string | number>

/** An email of a task. `to`, `subject`, and `body` may hold `{{field_key}}`; `to` takes several addresses with commas between. */
export type SendEmailWidgetV1 = {
  kind: 'content'
  type: 'send_email'
  key: string
  label?: string
  to: string
  subject: string
  body: string
  trigger: 'manual' | 'on_complete'
}

export type ContentWidgetV1 =
  | { kind: 'content'; type: 'text'; key: string; label?: string; doc: RichDoc }
  | { kind: 'content'; type: 'image'; key: string; label?: string; url: string; alt?: string }
  | { kind: 'content'; type: 'file'; key: string; label?: string; fileId: number; filename?: string; contentType?: string; sizeBytes?: number }
  | { kind: 'content'; type: 'video'; key: string; label?: string; url: string }
  | { kind: 'content'; type: 'subtasks'; key: string; label?: string; items: SubtaskItem[] }
  | { kind: 'content'; type: 'embed'; key: string; label?: string; url: string }
  | { kind: 'content'; type: 'snippet'; key: string; label?: string; template: string }
  | { kind: 'content'; type: 'page'; key: string; label?: string; pageId: number }
  | SendEmailWidgetV1

export type FormFieldWidgetV1 = {
  kind: 'field'
  type: FormFieldType
  key: string
  label: string
  required?: boolean
  placeholder?: string
  helpText?: string
  options?: string[]
  dataSetLookup?: DataSetLookupRef | null
  columns?: TableColumnDef[]
  defaultValue?: string
}

export type WorkflowWidgetV1 = ContentWidgetV1 | FormFieldWidgetV1

export type TaskPermissionMode = 'all' | 'assignees_only' | 'restricted'

export type TaskPermissionConfig = {
  mode: TaskPermissionMode
  allow?: PrincipalRef[]
}

export type ApprovalMode = 'single' | 'sequential' | 'parallel'

export type ApprovalStepDef = {
  label: string
  approvers: PrincipalRef[]
}

export type ApprovalConfig = {
  mode: ApprovalMode
  steps: ApprovalStepDef[]
  reopenTaskKey?: string | null
}

export type ApprovalStepState = {
  label: string
  approvers: PrincipalRef[]
  status: 'pending' | 'approved' | 'rejected'
  decidedBy?: number | null
  decidedByName?: string | null
  decidedAt?: number | null
  note?: string
}

export type ApprovalState = {
  mode: ApprovalMode
  currentStepIndex: number
  reopenTaskKey?: string | null
  steps: ApprovalStepState[]
}

export type ApprovalDecision = 'approved' | 'rejected'

export type ApprovalDecisionInput = {
  decision: ApprovalDecision
  note: string
}

export type ApprovalRecord = {
  id: number
  taskRunId: number
  taskKey: string
  runId: number
  stepOrder: number
  actorId: number
  actorName: string
  decision: ApprovalDecision
  note: string
  createdAt: number
}

export type WorkflowTaskV1 = {
  key: string
  title: string
  kind: 'task' | 'approval'
  isStop: boolean
  roleSlotKey?: string | null
  defaultAssignees?: PrincipalRef[]
  dueRule?: DueDateRule | null
  permissions?: TaskPermissionConfig | null
  approval?: ApprovalConfig | null
  widgets: WorkflowWidgetV1[]
}

export type WorkflowSchemaV1 = {
  schemaVersion: 1
  roleSlots: RoleSlot[]
  runDueRule?: DueDateRule | null
  tasks: WorkflowTaskV1[]
  rules: LogicRuleV1[]
}

export type Folder = {
  id: number
  parentId: number | null
  scope: LibraryScope
  ownerId: number
  name: string
  position: number
  archivedAt: number | null
  createdAt: number
  updatedAt: number
}

export type FolderInput = {
  parentId: number | null
  scope: LibraryScope
  name: string
  position?: number
}

export type WorkflowSummary = {
  id: number
  folderId: number | null
  scope: LibraryScope
  ownerId: number
  title: string
  emoji: string
  description: string
  publishedVersionId: number | null
  publishedVersionNo: number | null
  hasDraftChanges: boolean
  taskCount: number
  status: 'active' | 'archived'
  createdAt: number
  updatedAt: number
}

export type WorkflowDetail = WorkflowSummary & {
  draft: WorkflowSchemaV1
  publishedSchema: WorkflowSchemaV1 | null
  publishedAt: number | null
}

export type WorkflowSaveInput = {
  folderId: number | null
  scope: LibraryScope
  title: string
  emoji: string
  description: string
  draft: WorkflowSchemaV1
}

export type LibraryPayload = {
  folders: Folder[]
  workflows: WorkflowSummary[]
  canCreateOrg: boolean
  orgRole: OrgRole
}

export type RunStatus = 'active' | 'completed' | 'archived'
export type TaskRunStatus = 'pending' | 'completed' | 'approved' | 'rejected'

/**
 * Whether the files of a task are part of finished work: they can be neither removed nor replaced until the task is
 * reopened. A decided approval counts as finished, and so does every run that is not active (`archived` cannot be undone).
 */
export const filesLocked = (run: RunStatus, task: TaskRunStatus): boolean => run !== 'active' || task !== 'pending'
export const FILES_LOCKED_ERROR = 'File pada tugas atau eksekusi yang sudah selesai tidak bisa dihapus atau diganti. Buka kembali tugasnya dulu.'

/** The number of the file a field holds, if it holds one. */
export const fileIdOf = (value: RunFieldValue | undefined): number | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value.fileId : null

export type RunFieldValue = string | number | string[] | TableRowValue[] | FileFieldValue | null
export type RunValues = Record<string, RunFieldValue>

export type StartRunInput = {
  workflowId: number
  title: string
  roleMap: Record<string, PrincipalRef>
  initialValues?: RunValues
}

export type TaskRunView = {
  id: number
  runId: number
  taskKey: string
  position: number
  title: string
  kind: 'task' | 'approval'
  isStop: boolean
  isHidden: boolean
  status: TaskRunStatus
  dueAt: number | null
  snoozedUntil: number | null
  subtasksDone: string[]
  completedBy: number | null
  completedAt: number | null
  assignees: PrincipalRef[]
  approvalState: ApprovalState | null
}

export type LinkedPagePreview = {
  id: number
  title: string
  versionNo: number
  content: RichDoc
}

export type RunSummary = {
  id: number
  workflowId: number
  workflowTitle: string
  workflowEmoji: string
  versionId: number
  versionNo: number
  title: string
  status: RunStatus
  startedBy: number
  startedByName: string
  dueAt: number | null
  completedAt: number | null
  totalTasks: number
  completedTasks: number
  createdAt: number
  updatedAt: number
}

export type RunDetail = RunSummary & {
  schema: WorkflowSchemaV1
  values: RunValues
  roleMap: Record<string, PrincipalRef>
  taskRuns: TaskRunView[]
  approvals: ApprovalRecord[]
  hiddenFields: string[]
  linkedPages: Record<string, LinkedPagePreview>
  lookupOptions: Record<string, string[]>
  /** The last send of each email widget, by widget key; a widget that was never sent is missing. */
  emails: Record<string, EmailState>
  /** Whether an admin set up sending email. */
  emailEnabled: boolean
  timezone: string
}

export type EmailState = { recipients: number; status: 'pending' | 'sent' | 'failed'; error: string | null; at: number }

export type UpdateRunValuesInput = {
  values?: RunValues
  subtasks?: {
    taskKey: string
    done: string[]
  }
}

export type StandaloneTask = {
  id: number
  ownerId: number
  title: string
  dueAt: number | null
  snoozedUntil: number | null
  status: 'pending' | 'completed'
  createdAt: number
  completedAt: number | null
}

export type StandaloneTaskInput = {
  title?: string
  dueDate?: string | null
  status?: 'pending' | 'completed'
  /** Hides the task's notices until this day; null ends the snooze. */
  snoozeDate?: string | null
}

export type MyWorkTaskRunItem = {
  id: number
  runId: number
  runTitle: string
  workflowId: number
  workflowTitle: string
  workflowEmoji: string
  taskKey: string
  title: string
  kind: 'task' | 'approval'
  isStop: boolean
  status: TaskRunStatus
  dueAt: number | null
  snoozedUntil: number | null
  bucket: DueBucket
}

export type MyWorkStandaloneItem = StandaloneTask & {
  bucket: DueBucket
}

export type MyWorkPayload = {
  timezone: string
  orgRole: OrgRole
  taskRuns: MyWorkTaskRunItem[]
  standaloneTasks: MyWorkStandaloneItem[]
}

// --- Phase 2: SOP Pages ---

export type PageStatus = 'draft' | 'published' | 'archived'

export type PageSummary = {
  id: number
  folderId: number | null
  scope: LibraryScope
  ownerId: number
  title: string
  currentVersionNo: number
  reviewCycleDays: number | null
  nextReviewAt: number | null
  status: PageStatus
  createdAt: number
  updatedAt: number
}

export type PageDetail = PageSummary & {
  content: RichDoc
}

export type PageRevision = {
  id: number
  pageId: number
  versionNo: number
  title: string
  content: RichDoc
  note: string
  createdBy: number
  createdByName: string
  createdAt: number
}

export type PageSaveInput = {
  folderId: number | null
  scope: LibraryScope
  title: string
  content: RichDoc
  reviewCycleDays: number | null
  note: string
}

export type PagesListPayload = {
  pages: PageSummary[]
  canCreateOrg: boolean
  orgRole: OrgRole
}

// --- Allowlists & constants ---

const EMBED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'player.vimeo.com',
  'vimeo.com',
  'www.loom.com',
  'loom.com',
  'www.figma.com',
  'figma.com',
  'docs.google.com',
  'drive.google.com',
  'miro.com',
  'www.canva.com',
  'canva.com',
])

const KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/
const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,47}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const EMPTY_WORKFLOW_SCHEMA: WorkflowSchemaV1 = {
  schemaVersion: 1,
  roleSlots: [],
  runDueRule: null,
  tasks: [],
  rules: [],
}

// --- Phase 0 parsers ---

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && (ORG_ROLES as readonly string[]).includes(value)
}

export function parseOrgRole(body: unknown): OrgRole | null {
  if (!body || typeof body !== 'object') return null
  const role = (body as Record<string, unknown>).orgRole
  return isOrgRole(role) ? role : null
}

export function parseGroupInput(body: unknown): GroupInput | null {
  if (!body || typeof body !== 'object') return null
  const data = body as Record<string, unknown>
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (!name || name.length > 80 || description.length > 300) return null
  const rawMembers = Array.isArray(data.memberIds) ? data.memberIds : []
  const memberIds = [...new Set(rawMembers.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0))]
  return { name, description, memberIds }
}

export function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

// --- Phase 1 & 2 parsers ---

function safeHttpUrl(value: unknown, requireHttps = false): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2048) return null
  try {
    const parsed = new URL(trimmed)
    if (requireHttps && parsed.protocol !== 'https:') return null
    if (!requireHttps && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.href
  } catch {
    return null
  }
}

export function safeEmbedUrl(value: unknown): string | null {
  const url = safeHttpUrl(value, true)
  if (!url) return null
  try {
    const host = new URL(url).hostname.toLowerCase()
    return EMBED_HOSTS.has(host) ? url : null
  } catch {
    return null
  }
}

export function parsePrincipalRef(raw: unknown): PrincipalRef | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (obj.type !== 'user' && obj.type !== 'group') return null
  if (typeof obj.id !== 'number' || !Number.isSafeInteger(obj.id) || obj.id <= 0) return null
  return { type: obj.type, id: obj.id }
}

export function parsePrincipalList(raw: unknown): PrincipalRef[] | null {
  if (!Array.isArray(raw) || raw.length > 50) return null
  const seen = new Set<string>()
  const out: PrincipalRef[] = []
  for (const item of raw) {
    const parsed = parsePrincipalRef(item)
    if (!parsed) return null
    const k = `${parsed.type}:${parsed.id}`
    if (!seen.has(k)) {
      seen.add(k)
      out.push(parsed)
    }
  }
  return out
}

export function parseDueDateRule(raw: unknown): DueDateRule | null | undefined {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const anchor = obj.anchor as DueDateAnchor
  const offsetUnit = obj.offsetUnit as DueDateUnit
  const offsetValue = obj.offsetValue
  if (anchor !== 'run_start' && anchor !== 'task_completed' && anchor !== 'date_field') return undefined
  if (offsetUnit !== 'hours' && offsetUnit !== 'days' && offsetUnit !== 'business_days') return undefined
  if (typeof offsetValue !== 'number' || !Number.isInteger(offsetValue) || offsetValue < -365 || offsetValue > 365) {
    return undefined
  }
  const anchorKey = typeof obj.anchorKey === 'string' ? obj.anchorKey.trim() : undefined
  if (anchor !== 'run_start' && (!anchorKey || !KEY_RE.test(anchorKey))) return undefined
  return { anchor, ...(anchorKey ? { anchorKey } : {}), offsetValue, offsetUnit }
}

function parseTaskPermissions(raw: unknown): TaskPermissionConfig | null | undefined {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const mode = obj.mode as TaskPermissionMode
  if (mode !== 'all' && mode !== 'assignees_only' && mode !== 'restricted') return undefined
  if (mode === 'restricted') {
    const allow = parsePrincipalList(obj.allow ?? [])
    if (!allow) return undefined
    return { mode, allow }
  }
  return { mode }
}

function parseApprovalConfig(raw: unknown): ApprovalConfig | null | undefined {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const mode = obj.mode as ApprovalMode
  if (mode !== 'single' && mode !== 'sequential' && mode !== 'parallel') return undefined
  if (!Array.isArray(obj.steps) || obj.steps.length === 0 || obj.steps.length > 20) return undefined
  const steps: ApprovalStepDef[] = []
  for (const s of obj.steps) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return undefined
    const step = s as Record<string, unknown>
    const label = typeof step.label === 'string' ? step.label.trim() : ''
    if (!label || label.length > 120) return undefined
    const approvers = parsePrincipalList(step.approvers)
    if (!approvers || approvers.length === 0) return undefined
    steps.push({ label, approvers })
  }
  const reopenTaskKey =
    typeof obj.reopenTaskKey === 'string' && obj.reopenTaskKey.trim()
      ? obj.reopenTaskKey.trim()
      : null
  if (reopenTaskKey && !KEY_RE.test(reopenTaskKey)) return undefined
  return { mode, steps, ...(reopenTaskKey ? { reopenTaskKey } : {}) }
}

function parseLogicRules(raw: unknown): { ok: true; rules: LogicRuleV1[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, rules: [] }
  if (!Array.isArray(raw) || raw.length > 100) {
    return { ok: false, error: 'Daftar aturan tidak valid.' }
  }
  const ids = new Set<string>()
  const rules: LogicRuleV1[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Aturan tidak valid.' }
    }
    const obj = item as Record<string, unknown>
    const id = typeof obj.id === 'string' ? obj.id.trim() : ''
    if (!KEY_RE.test(id) || ids.has(id)) {
      return { ok: false, error: 'Ada aturan yang tercatat dua kali. Hapus salah satunya.' }
    }
    const match = obj.match === 'any' ? 'any' : obj.match === 'all' ? 'all' : null
    if (!match) return { ok: false, error: 'Pilih apakah aturan berlaku saat semua atau salah satu kondisi cocok.' }
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : undefined

    if (!Array.isArray(obj.conditions) || obj.conditions.length === 0 || obj.conditions.length > 20) {
      return { ok: false, error: 'Setiap aturan membutuhkan minimal satu kondisi.' }
    }
    const conditions: LogicCondition[] = []
    for (const c of obj.conditions) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        return { ok: false, error: 'Kondisi pada aturan tidak valid.' }
      }
      const cond = c as Record<string, unknown>
      const fieldKey = typeof cond.fieldKey === 'string' ? cond.fieldKey.trim() : ''
      const op = cond.op as LogicOp
      if (!FIELD_KEY_RE.test(fieldKey) || !(LOGIC_OPS as readonly string[]).includes(op)) {
        return { ok: false, error: 'Isian atau pembanding pada kondisi aturan tidak valid.' }
      }
      let value: string | number | string[] | null | undefined = undefined
      if (cond.value !== undefined && cond.value !== null) {
        if (typeof cond.value === 'string') value = cond.value.slice(0, 500)
        else if (typeof cond.value === 'number' && Number.isFinite(cond.value)) value = cond.value
        else if (Array.isArray(cond.value) && cond.value.every((x) => typeof x === 'string')) {
          value = (cond.value as string[]).map((x) => x.trim()).filter(Boolean).slice(0, 50)
        } else {
          return { ok: false, error: 'Nilai pembanding pada kondisi aturan tidak valid.' }
        }
      }
      conditions.push({ fieldKey, op, ...(value !== undefined ? { value } : {}) })
    }

    if (!Array.isArray(obj.actions) || obj.actions.length === 0 || obj.actions.length > 30) {
      return { ok: false, error: 'Setiap aturan membutuhkan minimal satu aksi.' }
    }
    const actions: LogicAction[] = []
    for (const a of obj.actions) {
      if (!a || typeof a !== 'object' || Array.isArray(a)) {
        return { ok: false, error: 'Aksi pada aturan tidak valid.' }
      }
      const act = a as Record<string, unknown>
      const effect = act.effect === 'show' ? 'show' : act.effect === 'hide' ? 'hide' : null
      const targetType = act.targetType === 'field' ? 'field' : act.targetType === 'task' ? 'task' : null
      const targetKey = typeof act.targetKey === 'string' ? act.targetKey.trim() : ''
      if (!effect || !targetType || !KEY_RE.test(targetKey)) {
        return { ok: false, error: 'Isian atau tugas yang dituju aturan tidak valid.' }
      }
      actions.push({ effect, targetType, targetKey })
    }

    ids.add(id)
    rules.push({ id, ...(note ? { note } : {}), match, conditions, actions })
  }
  return { ok: true, rules }
}

export function parseFolderInput(body: unknown): FolderInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body as Record<string, unknown>
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!name || name.length > 120) return null
  const scope: LibraryScope = data.scope === 'private' ? 'private' : data.scope === 'org' ? 'org' : ('' as LibraryScope)
  if (!scope) return null
  let parentId: number | null = null
  if (data.parentId !== undefined && data.parentId !== null) {
    if (typeof data.parentId !== 'number' || !Number.isSafeInteger(data.parentId) || data.parentId <= 0) return null
    parentId = data.parentId
  }
  const position = typeof data.position === 'number' && Number.isInteger(data.position) && data.position >= 0 && data.position <= 100_000
    ? data.position
    : undefined
  return { name, scope, parentId, ...(position !== undefined ? { position } : {}) }
}

export type SchemaParseResult =
  | { ok: true; schema: WorkflowSchemaV1 }
  | { ok: false; error: string }

/** Strictly validates a `WorkflowSchemaV1` draft/version document. Pure TS; never imports TipTap. */
export function parseWorkflowSchema(raw: unknown): SchemaParseResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Isi alur kerja tidak valid.' }
  }
  const obj = raw as Record<string, unknown>
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== 1) {
    return { ok: false, error: 'Versi alur kerja ini tidak didukung aplikasi.' }
  }

  // Role slots
  const rawSlots = obj.roleSlots === undefined ? [] : obj.roleSlots
  if (!Array.isArray(rawSlots) || rawSlots.length > 40) {
    return { ok: false, error: 'Daftar peran alur kerja tidak valid.' }
  }
  const roleSlots: RoleSlot[] = []
  const slotKeys = new Set<string>()
  for (const item of rawSlots) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Peran tidak valid.' }
    }
    const slot = item as Record<string, unknown>
    const key = typeof slot.key === 'string' ? slot.key.trim() : ''
    const label = typeof slot.label === 'string' ? slot.label.trim() : ''
    if (!KEY_RE.test(key) || slotKeys.has(key) || !label || label.length > 80) {
      return { ok: false, error: 'Ada peran yang sama dua kali atau tidak valid.' }
    }
    let defaultAssignee: PrincipalRef | null = null
    if (slot.defaultAssignee !== undefined && slot.defaultAssignee !== null) {
      const parsed = parsePrincipalRef(slot.defaultAssignee)
      if (!parsed) return { ok: false, error: 'Penanggung jawab bawaan peran tidak valid.' }
      defaultAssignee = parsed
    }
    slotKeys.add(key)
    roleSlots.push({ key, label, defaultAssignee })
  }

  const runDueRule = parseDueDateRule(obj.runDueRule)
  if (runDueRule === undefined) {
    return { ok: false, error: 'Aturan tenggat eksekusi tidak valid.' }
  }

  // Tasks
  const rawTasks = obj.tasks === undefined ? [] : obj.tasks
  if (!Array.isArray(rawTasks) || rawTasks.length > 150) {
    return { ok: false, error: 'Daftar tugas tidak valid.' }
  }

  const tasks: WorkflowTaskV1[] = []
  const taskKeys = new Set<string>()
  const fieldKeys = new Set<string>()
  const widgetKeys = new Set<string>()

  for (const rawTask of rawTasks) {
    if (!rawTask || typeof rawTask !== 'object' || Array.isArray(rawTask)) {
      return { ok: false, error: 'Data tugas tidak valid.' }
    }
    const t = rawTask as Record<string, unknown>
    const taskKey = typeof t.key === 'string' ? t.key.trim() : ''
    const title = typeof t.title === 'string' ? t.title.trim() : ''
    if (!KEY_RE.test(taskKey) || taskKeys.has(taskKey)) {
      return { ok: false, error: 'Ada tugas yang tercatat dua kali atau tidak valid.' }
    }
    if (!title || title.length > 200) {
      return { ok: false, error: 'Judul tugas wajib diisi (maksimal 200 karakter).' }
    }
    const kind = t.kind === 'approval' ? 'approval' : 'task'
    const isStop = Boolean(t.isStop)
    const roleSlotKey = typeof t.roleSlotKey === 'string' && t.roleSlotKey.trim() ? t.roleSlotKey.trim() : null
    if (roleSlotKey && !slotKeys.has(roleSlotKey)) {
      return { ok: false, error: 'Peran pada tugas tidak ditemukan.' }
    }
    const defaultAssignees = t.defaultAssignees === undefined ? [] : parsePrincipalList(t.defaultAssignees)
    if (!defaultAssignees) {
      return { ok: false, error: 'Daftar penanggung jawab tugas tidak valid.' }
    }
    const dueRule = parseDueDateRule(t.dueRule)
    if (dueRule === undefined) {
      return { ok: false, error: 'Aturan tenggat tugas tidak valid.' }
    }
    const permissions = parseTaskPermissions(t.permissions)
    if (permissions === undefined) {
      return { ok: false, error: 'Pengaturan izin tugas tidak valid.' }
    }
    const approval = parseApprovalConfig(t.approval)
    if (approval === undefined) {
      return { ok: false, error: 'Pengaturan persetujuan tugas tidak valid.' }
    }
    if (kind === 'approval' && !approval) {
      return { ok: false, error: 'Tugas persetujuan memerlukan minimal satu tahap penyetuju.' }
    }

    const rawWidgets = t.widgets === undefined ? [] : t.widgets
    if (!Array.isArray(rawWidgets) || rawWidgets.length > 80) {
      return { ok: false, error: 'Isi tugas tidak valid.' }
    }

    const widgets: WorkflowWidgetV1[] = []
    for (const rawWidget of rawWidgets) {
      if (!rawWidget || typeof rawWidget !== 'object' || Array.isArray(rawWidget)) {
        return { ok: false, error: 'Blok tidak valid.' }
      }
      const w = rawWidget as Record<string, unknown>
      if (w.kind === 'field') {
        const key = typeof w.key === 'string' ? w.key.trim() : ''
        if (!FIELD_KEY_RE.test(key) || fieldKeys.has(key)) {
          return { ok: false, error: 'Kode isian harus berbeda untuk setiap isian, dan hanya memakai huruf kecil, angka, dan garis bawah.' }
        }
        const type = w.type as FormFieldType
        if (!(FORM_FIELD_TYPES as readonly string[]).includes(type)) {
          return { ok: false, error: 'Jenis isian tidak didukung.' }
        }
        const label = typeof w.label === 'string' ? w.label.trim() : ''
        if (!label || label.length > 160) {
          return { ok: false, error: 'Nama isian wajib diisi.' }
        }
        const required = Boolean(w.required)
        const placeholder = typeof w.placeholder === 'string' ? w.placeholder.trim().slice(0, 200) : undefined
        const helpText = typeof w.helpText === 'string' ? w.helpText.trim().slice(0, 400) : undefined
        const defaultValue = typeof w.defaultValue === 'string' ? w.defaultValue.slice(0, 1000) : undefined
        let options: string[] | undefined
        let dataSetLookup: DataSetLookupRef | undefined
        let columns: TableColumnDef[] | undefined
        if (type === 'dropdown') {
          if (w.dataSetLookup && typeof w.dataSetLookup === 'object' && !Array.isArray(w.dataSetLookup)) {
            const lk = w.dataSetLookup as Record<string, unknown>
            const dsId = typeof lk.dataSetId === 'number' && Number.isSafeInteger(lk.dataSetId) && lk.dataSetId > 0 ? lk.dataSetId : null
            const colKey = typeof lk.columnKey === 'string' ? lk.columnKey.trim() : ''
            if (!dsId || !FIELD_KEY_RE.test(colKey)) {
              return { ok: false, error: 'Data Set untuk pilihan tunggal tidak valid.' }
            }
            dataSetLookup = { dataSetId: dsId, columnKey: colKey }
          }
          if (Array.isArray(w.options)) {
            options = w.options
              .filter((opt): opt is string => typeof opt === 'string')
              .map((opt) => opt.trim())
              .filter(Boolean)
              .slice(0, 200)
          }
          if (!dataSetLookup && (!options || !options.length)) {
            return { ok: false, error: 'Tambahkan minimal satu pilihan atau pilih Data Set pada isian pilihan tunggal.' }
          }
        } else if (type === 'multi_choice') {
          if (!Array.isArray(w.options)) {
            return { ok: false, error: 'Isian pilihan membutuhkan daftar pilihan.' }
          }
          options = w.options
            .filter((opt): opt is string => typeof opt === 'string')
            .map((opt) => opt.trim())
            .filter(Boolean)
            .slice(0, 200)
          if (!options.length) {
            return { ok: false, error: 'Tambahkan minimal satu pilihan pada isian pilihan.' }
          }
        }
        if (type === 'table') {
          if (!Array.isArray(w.columns) || w.columns.length === 0 || w.columns.length > 20) {
            return { ok: false, error: 'Isian tabel membutuhkan minimal satu kolom.' }
          }
          const colKeys = new Set<string>()
          columns = []
          for (const rc of w.columns) {
            if (!rc || typeof rc !== 'object' || Array.isArray(rc)) {
              return { ok: false, error: 'Pengaturan kolom tabel tidak valid.' }
            }
            const col = rc as Record<string, unknown>
            const colKey = typeof col.key === 'string' ? col.key.trim() : ''
            const colLabel = typeof col.label === 'string' ? col.label.trim() : ''
            const colType = col.type === 'number' ? 'number' : col.type === 'text' ? 'text' : null
            if (!FIELD_KEY_RE.test(colKey) || colKeys.has(colKey) || !colLabel || colLabel.length > 80 || !colType) {
              return { ok: false, error: 'Kode kolom tabel harus berbeda untuk setiap kolom, dan hanya memakai huruf kecil, angka, dan garis bawah.' }
            }
            colKeys.add(colKey)
            columns.push({ key: colKey, label: colLabel, type: colType })
          }
        }
        fieldKeys.add(key)
        widgets.push({
          kind: 'field',
          type,
          key,
          label,
          ...(required ? { required: true } : {}),
          ...(placeholder ? { placeholder } : {}),
          ...(helpText ? { helpText } : {}),
          ...(options && options.length ? { options } : {}),
          ...(dataSetLookup ? { dataSetLookup } : {}),
          ...(columns ? { columns } : {}),
          ...(defaultValue !== undefined ? { defaultValue } : {}),
        })
      } else if (w.kind === 'content') {
        const key = typeof w.key === 'string' ? w.key.trim() : ''
        if (!KEY_RE.test(key) || widgetKeys.has(key)) {
          return { ok: false, error: 'Ada blok yang tercatat dua kali atau tidak valid.' }
        }
        const type = w.type as ContentWidgetType
        if (!(CONTENT_WIDGET_TYPES as readonly string[]).includes(type)) {
          return { ok: false, error: 'Jenis blok tidak didukung.' }
        }
        const label = typeof w.label === 'string' && w.label.trim() ? w.label.trim().slice(0, 160) : undefined
        widgetKeys.add(key)

        if (type === 'text') {
          const doc = parseRichDoc(w.doc)
          if (!doc) return { ok: false, error: 'Isi teks tidak valid.' }
          widgets.push({ kind: 'content', type: 'text', key, ...(label ? { label } : {}), doc })
        } else if (type === 'image') {
          const url = safeHttpUrl(w.url)
          if (!url) return { ok: false, error: 'Alamat gambar harus diawali http:// atau https://.' }
          const alt = typeof w.alt === 'string' ? w.alt.trim().slice(0, 200) : undefined
          widgets.push({ kind: 'content', type: 'image', key, ...(label ? { label } : {}), url, ...(alt ? { alt } : {}) })
        } else if (type === 'file') {
          const fileId = typeof w.fileId === 'number' && Number.isSafeInteger(w.fileId) && w.fileId > 0 ? w.fileId : null
          if (!fileId) return { ok: false, error: 'Unggah file terlebih dahulu untuk blok file.' }
          const filename = typeof w.filename === 'string' && w.filename.trim() ? w.filename.trim().slice(0, 200) : undefined
          const contentType = typeof w.contentType === 'string' && w.contentType.trim() ? w.contentType.trim().slice(0, 120) : undefined
          const sizeBytes = typeof w.sizeBytes === 'number' && Number.isSafeInteger(w.sizeBytes) && w.sizeBytes > 0 ? w.sizeBytes : undefined
          widgets.push({
            kind: 'content',
            type: 'file',
            key,
            ...(label ? { label } : {}),
            fileId,
            ...(filename ? { filename } : {}),
            ...(contentType ? { contentType } : {}),
            ...(sizeBytes ? { sizeBytes } : {}),
          })
        } else if (type === 'video') {
          const url = safeHttpUrl(w.url)
          if (!url) return { ok: false, error: 'Alamat video harus diawali http:// atau https://.' }
          widgets.push({ kind: 'content', type: 'video', key, ...(label ? { label } : {}), url })
        } else if (type === 'embed') {
          const url = safeEmbedUrl(w.url)
          if (!url) return { ok: false, error: 'Alamat sematan harus diawali https:// dan berasal dari layanan yang didukung (YouTube, Vimeo, Loom, Figma, Google Docs/Drive, Miro, Canva).' }
          widgets.push({ kind: 'content', type: 'embed', key, ...(label ? { label } : {}), url })
        } else if (type === 'subtasks') {
          if (!Array.isArray(w.items) || w.items.length === 0 || w.items.length > 50) {
            return { ok: false, error: 'Daftar sub-tugas membutuhkan minimal satu sub-tugas.' }
          }
          const subKeys = new Set<string>()
          const items: SubtaskItem[] = []
          for (const rawItem of w.items) {
            if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
              return { ok: false, error: 'Sub-tugas tidak valid.' }
            }
            const item = rawItem as Record<string, unknown>
            const subKey = typeof item.key === 'string' ? item.key.trim() : ''
            const subLabel = typeof item.label === 'string' ? item.label.trim() : ''
            if (!KEY_RE.test(subKey) || subKeys.has(subKey) || !subLabel || subLabel.length > 200) {
              return { ok: false, error: 'Ada sub-tugas yang kosong atau tercatat dua kali.' }
            }
            subKeys.add(subKey)
            items.push({ key: subKey, label: subLabel })
          }
          widgets.push({ kind: 'content', type: 'subtasks', key, ...(label ? { label } : {}), items })
        } else if (type === 'snippet') {
          if (typeof w.template !== 'string' || w.template.length > 4000) {
            return { ok: false, error: 'Teks otomatis maksimal 4.000 karakter.' }
          }
          widgets.push({ kind: 'content', type: 'snippet', key, ...(label ? { label } : {}), template: w.template })
        } else if (type === 'page') {
          const pageId = typeof w.pageId === 'number' && Number.isSafeInteger(w.pageId) && w.pageId > 0 ? w.pageId : null
          if (!pageId) return { ok: false, error: 'Pilih halaman SOP untuk blok halaman SOP.' }
          widgets.push({ kind: 'content', type: 'page', key, ...(label ? { label } : {}), pageId })
        } else if (type === 'send_email') {
          const part = (value: unknown, max: number) => (value === undefined ? '' : typeof value === 'string' && value.length <= max ? value.trim() : null)
          const to = part(w.to, 1000)
          const subject = part(w.subject, 200)
          const body = part(w.body, 10_000)
          if (to === null || subject === null || body === null) {
            return { ok: false, error: 'Blok email: penerima maksimal 1.000, subjek 200, dan isi 10.000 karakter.' }
          }
          widgets.push({
            kind: 'content', type: 'send_email', key, ...(label ? { label } : {}),
            to, subject: subject.replace(/\s+/g, ' '), body, trigger: w.trigger === 'on_complete' ? 'on_complete' : 'manual',
          })
        }
      } else {
        return { ok: false, error: 'Jenis blok tidak dikenal.' }
      }
    }

    taskKeys.add(taskKey)
    tasks.push({
      key: taskKey,
      title,
      kind,
      isStop,
      ...(roleSlotKey ? { roleSlotKey } : {}),
      ...(defaultAssignees.length ? { defaultAssignees } : {}),
      ...(dueRule ? { dueRule } : {}),
      ...(permissions ? { permissions } : {}),
      ...(kind === 'approval' && approval ? { approval } : {}),
      widgets,
    })
  }

  const parsedRules = parseLogicRules(obj.rules)
  if (!parsedRules.ok) return parsedRules

  return {
    ok: true,
    schema: {
      schemaVersion: 1,
      roleSlots,
      runDueRule,
      tasks,
      rules: parsedRules.rules,
    },
  }
}

/** A schema as stored in the database; empty when it cannot be read. */
export function parseStoredSchema(raw: string): WorkflowSchemaV1 {
  try {
    const parsed = parseWorkflowSchema(JSON.parse(raw))
    return parsed.ok ? parsed.schema : EMPTY_WORKFLOW_SCHEMA
  } catch {
    return EMPTY_WORKFLOW_SCHEMA
  }
}

export function parseWorkflowSaveInput(body: unknown): { ok: true; data: WorkflowSaveInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Data alur kerja tidak valid.' }
  }
  const data = body as Record<string, unknown>
  const title = typeof data.title === 'string' ? data.title.trim() : ''
  if (!title || title.length > 160) {
    return { ok: false, error: 'Judul alur kerja wajib diisi (maksimal 160 karakter).' }
  }
  const emoji = typeof data.emoji === 'string' ? data.emoji.trim().slice(0, 16) : ''
  const description = typeof data.description === 'string' ? data.description.trim().slice(0, 1000) : ''
  const scope: LibraryScope = data.scope === 'private' ? 'private' : data.scope === 'org' ? 'org' : ('' as LibraryScope)
  if (!scope) return { ok: false, error: 'Pilih apakah alur kerja ini milik organisasi atau pribadi.' }

  let folderId: number | null = null
  if (data.folderId !== undefined && data.folderId !== null) {
    if (typeof data.folderId !== 'number' || !Number.isSafeInteger(data.folderId) || data.folderId <= 0) {
      return { ok: false, error: 'Folder tidak valid.' }
    }
    folderId = data.folderId
  }

  const parsedSchema = data.draft === undefined
    ? { ok: true as const, schema: EMPTY_WORKFLOW_SCHEMA }
    : parseWorkflowSchema(data.draft)
  if (!parsedSchema.ok) return parsedSchema

  return {
    ok: true,
    data: { folderId, scope, title, emoji, description, draft: parsedSchema.schema },
  }
}

export function parseStartRunInput(body: unknown): StartRunInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body as Record<string, unknown>
  if (typeof data.workflowId !== 'number' || !Number.isSafeInteger(data.workflowId) || data.workflowId <= 0) return null
  const title = typeof data.title === 'string' ? data.title.trim() : ''
  if (title.length > 200) return null
  const roleMap: Record<string, PrincipalRef> = {}
  if (data.roleMap !== undefined && data.roleMap !== null) {
    if (typeof data.roleMap !== 'object' || Array.isArray(data.roleMap)) return null
    for (const [k, v] of Object.entries(data.roleMap as Record<string, unknown>)) {
      if (!KEY_RE.test(k)) return null
      const ref = parsePrincipalRef(v)
      if (!ref) return null
      roleMap[k] = ref
    }
  }
  const initialValues = data.initialValues && typeof data.initialValues === 'object' && !Array.isArray(data.initialValues)
    ? (data.initialValues as RunValues)
    : undefined
  return { workflowId: data.workflowId, title, roleMap, ...(initialValues ? { initialValues } : {}) }
}

export function parseUpdateRunValuesInput(body: unknown): UpdateRunValuesInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body as Record<string, unknown>
  const out: UpdateRunValuesInput = {}
  if (data.values !== undefined) {
    if (!data.values || typeof data.values !== 'object' || Array.isArray(data.values)) return null
    out.values = data.values as RunValues
  }
  if (data.subtasks !== undefined) {
    if (!data.subtasks || typeof data.subtasks !== 'object' || Array.isArray(data.subtasks)) return null
    const sub = data.subtasks as Record<string, unknown>
    if (typeof sub.taskKey !== 'string' || !KEY_RE.test(sub.taskKey)) return null
    if (!Array.isArray(sub.done) || sub.done.length > 200 || !sub.done.every((k) => typeof k === 'string' && k.length <= 140)) {
      return null
    }
    out.subtasks = { taskKey: sub.taskKey, done: [...new Set(sub.done as string[])] }
  }
  if (!out.values && !out.subtasks) return null
  return out
}

export function parseApprovalDecisionInput(body: unknown): ApprovalDecisionInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body as Record<string, unknown>
  const decision = data.decision === 'approved' ? 'approved' : data.decision === 'rejected' ? 'rejected' : null
  if (!decision) return null
  const note = typeof data.note === 'string' ? data.note.trim().slice(0, 2000) : ''
  return { decision, note }
}

export function parsePageSaveInput(body: unknown): { ok: true; data: PageSaveInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Data halaman SOP tidak valid.' }
  }
  const data = body as Record<string, unknown>
  const title = typeof data.title === 'string' ? data.title.trim() : ''
  if (!title || title.length > 160) {
    return { ok: false, error: 'Judul halaman SOP wajib diisi (maksimal 160 karakter).' }
  }
  const scope: LibraryScope = data.scope === 'private' ? 'private' : data.scope === 'org' ? 'org' : ('' as LibraryScope)
  if (!scope) return { ok: false, error: 'Pilih apakah halaman SOP ini milik organisasi atau pribadi.' }

  let folderId: number | null = null
  if (data.folderId !== undefined && data.folderId !== null) {
    if (typeof data.folderId !== 'number' || !Number.isSafeInteger(data.folderId) || data.folderId <= 0) {
      return { ok: false, error: 'Folder tidak valid.' }
    }
    folderId = data.folderId
  }

  const content = parseRichDoc(data.content)
  if (!content) {
    return { ok: false, error: 'Isi dokumen SOP tidak valid.' }
  }

  let reviewCycleDays: number | null = null
  if (data.reviewCycleDays !== undefined && data.reviewCycleDays !== null && data.reviewCycleDays !== '') {
    const days = Number(data.reviewCycleDays)
    if (!Number.isInteger(days) || days < 7 || days > 3650) {
      return { ok: false, error: 'Jarak tinjau ulang harus antara 7 sampai 3650 hari.' }
    }
    reviewCycleDays = days
  }

  const note = typeof data.note === 'string' ? data.note.trim().slice(0, 300) : ''
  return { ok: true, data: { folderId, scope, title, content, reviewCycleDays, note } }
}

export function parseStandaloneTaskInput(body: unknown): StandaloneTaskInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const data = body as Record<string, unknown>
  const out: StandaloneTaskInput = {}
  if (data.title !== undefined) {
    if (typeof data.title !== 'string') return null
    const title = data.title.trim()
    if (!title || title.length > 200) return null
    out.title = title
  }
  if (data.dueDate !== undefined) {
    if (data.dueDate === null || data.dueDate === '') {
      out.dueDate = null
    } else if (typeof data.dueDate === 'string' && ISO_DATE_RE.test(data.dueDate.trim())) {
      out.dueDate = data.dueDate.trim()
    } else {
      return null
    }
  }
  if (data.status !== undefined) {
    if (data.status !== 'pending' && data.status !== 'completed') return null
    out.status = data.status
  }
  if (data.snoozeDate !== undefined) {
    if (data.snoozeDate !== null && (typeof data.snoozeDate !== 'string' || !ISO_DATE_RE.test(data.snoozeDate))) return null
    out.snoozeDate = data.snoozeDate
  }
  if (Object.keys(out).length === 0) return null
  return out
}

/** Validates and normalizes one form field value against its schema definition. */
export function validateFieldValue(
  field: FormFieldWidgetV1,
  raw: unknown,
): { ok: true; value: RunFieldValue } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: field.type === 'multi_choice' || field.type === 'table' ? [] : null }
  }
  switch (field.type) {
    case 'short_text':
    case 'hidden': {
      if (typeof raw !== 'string') return { ok: false, error: `Nilai "${field.label}" harus berupa teks.` }
      const v = raw.trim()
      if (v.length > 1000) return { ok: false, error: `Nilai "${field.label}" terlalu panjang.` }
      return { ok: true, value: v || null }
    }
    case 'long_text': {
      if (typeof raw !== 'string') return { ok: false, error: `Nilai "${field.label}" harus berupa teks.` }
      const v = raw.trim()
      if (v.length > 20_000) return { ok: false, error: `Nilai "${field.label}" terlalu panjang.` }
      return { ok: true, value: v || null }
    }
    case 'email': {
      if (typeof raw !== 'string') return { ok: false, error: `Alamat email pada "${field.label}" tidak valid.` }
      const v = raw.trim().toLowerCase()
      if (!v) return { ok: true, value: null }
      if (v.length > 254 || !EMAIL_RE.test(v)) return { ok: false, error: `Alamat email pada "${field.label}" tidak valid.` }
      return { ok: true, value: v }
    }
    case 'website': {
      const url = safeHttpUrl(raw)
      if (!url) return { ok: false, error: `Alamat web pada "${field.label}" tidak valid. Awali dengan http:// atau https://.` }
      return { ok: true, value: url }
    }
    case 'file_upload': {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: `Lampiran file pada "${field.label}" tidak valid.` }
      }
      const obj = raw as Record<string, unknown>
      const fileId = typeof obj.fileId === 'number' && Number.isSafeInteger(obj.fileId) && obj.fileId > 0 ? obj.fileId : null
      const filename = typeof obj.filename === 'string' ? obj.filename.trim().slice(0, 200) : ''
      const contentType = typeof obj.contentType === 'string' ? obj.contentType.trim().slice(0, 120) : ''
      const sizeBytes = typeof obj.sizeBytes === 'number' && Number.isSafeInteger(obj.sizeBytes) && obj.sizeBytes > 0 ? obj.sizeBytes : null
      if (!fileId || !filename || !contentType || !sizeBytes) {
        return { ok: false, error: `Lampiran file pada "${field.label}" tidak valid.` }
      }
      return { ok: true, value: { fileId, filename, contentType, sizeBytes } }
    }
    case 'date': {
      if (typeof raw !== 'string') return { ok: false, error: `Tanggal pada "${field.label}" harus ditulis tahun-bulan-tanggal, misalnya 2026-12-31.` }
      const v = raw.trim()
      if (!v) return { ok: true, value: null }
      if (!ISO_DATE_RE.test(v)) return { ok: false, error: `Tanggal pada "${field.label}" harus ditulis tahun-bulan-tanggal, misalnya 2026-12-31.` }
      return { ok: true, value: v }
    }
    case 'numbers': {
      const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN
      if (!Number.isFinite(num)) return { ok: false, error: `Nilai "${field.label}" harus berupa angka.` }
      return { ok: true, value: num }
    }
    case 'dropdown': {
      if (typeof raw !== 'string') return { ok: false, error: `Pilihan pada "${field.label}" tidak valid.` }
      const v = raw.trim()
      if (!v) return { ok: true, value: null }
      if (!field.dataSetLookup && field.options && !field.options.includes(v)) {
        return { ok: false, error: `Pilihan "${v}" tidak tersedia pada "${field.label}".` }
      }
      return { ok: true, value: v }
    }
    case 'multi_choice': {
      if (!Array.isArray(raw)) return { ok: false, error: `Pilihan ganda pada "${field.label}" tidak valid.` }
      const vals = raw.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean)
      if (field.options && vals.some((v) => !field.options!.includes(v))) {
        return { ok: false, error: `Ada pilihan yang tidak valid pada "${field.label}".` }
      }
      return { ok: true, value: [...new Set(vals)] }
    }
    case 'user': {
      const id = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN
      if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: `Pengguna pada "${field.label}" tidak valid.` }
      return { ok: true, value: id }
    }
    case 'table': {
      if (!Array.isArray(raw) || raw.length > 200) {
        return { ok: false, error: `Data tabel pada "${field.label}" tidak valid.` }
      }
      const cols = field.columns ?? []
      const rows: TableRowValue[] = []
      for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return { ok: false, error: `Baris tabel pada "${field.label}" tidak valid.` }
        }
        const src = item as Record<string, unknown>
        const row: TableRowValue = {}
        let hasAny = false
        for (const col of cols) {
          const cell = src[col.key]
          if (cell === undefined || cell === null || cell === '') continue
          if (col.type === 'number') {
            const num = typeof cell === 'number' ? cell : typeof cell === 'string' ? Number(cell.trim()) : Number.NaN
            if (!Number.isFinite(num)) {
              return { ok: false, error: `Kolom "${col.label}" pada "${field.label}" harus berupa angka.` }
            }
            row[col.key] = num
            hasAny = true
          } else {
            if (typeof cell !== 'string') {
              return { ok: false, error: `Kolom "${col.label}" pada "${field.label}" harus berupa teks.` }
            }
            const s = cell.trim().slice(0, 500)
            if (s) {
              row[col.key] = s
              hasAny = true
            }
          }
        }
        if (hasAny) rows.push(row)
      }
      return { ok: true, value: rows }
    }
  }
}

export function isFieldEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object' && 'fileId' in (value as Record<string, unknown>)) {
    const id = (value as Record<string, unknown>).fileId
    return !(typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
  }
  return false
}

// --- Phase 3: Files (R2), Data Sets, Comments, Notifications, Search, Reports, Saved Views, Activity Log ---

export type FileUploadTarget =
  | { type: 'workflow_widget'; workflowId: number; taskKey?: string; widgetKey: string }
  | { type: 'run_field'; runId: number; taskKey: string; widgetKey: string }

export type FileMeta = {
  id: number
  ownerId: number | null
  workflowId: number | null
  runId: number | null
  taskKey: string | null
  widgetKey: string | null
  filename: string
  contentType: string
  sizeBytes: number
  createdAt: number
}

export function sanitizeFilename(raw: string): string {
  const base = raw.replace(/^.*[/\\]/, '').replace(/[\x00-\x1f\x7f"<>|:*?]/g, '').trim()
  if (!base) return 'berkas'
  return base.slice(0, 180)
}

export function parseFileUploadTarget(form: FormData): FileUploadTarget | null {
  const type = form.get('targetType')
  const widgetKey = typeof form.get('widgetKey') === 'string' ? String(form.get('widgetKey')).trim() : ''
  const taskKeyRaw = typeof form.get('taskKey') === 'string' ? String(form.get('taskKey')).trim() : ''
  if (!KEY_RE.test(widgetKey)) return null
  if (type === 'workflow_widget') {
    const workflowId = parsePositiveId(typeof form.get('workflowId') === 'string' ? String(form.get('workflowId')) : undefined)
    if (!workflowId) return null
    if (taskKeyRaw && !KEY_RE.test(taskKeyRaw)) return null
    return { type: 'workflow_widget', workflowId, ...(taskKeyRaw ? { taskKey: taskKeyRaw } : {}), widgetKey }
  }
  if (type === 'run_field') {
    const runId = parsePositiveId(typeof form.get('runId') === 'string' ? String(form.get('runId')) : undefined)
    if (!runId || !KEY_RE.test(taskKeyRaw)) return null
    return { type: 'run_field', runId, taskKey: taskKeyRaw, widgetKey }
  }
  return null
}

// --- Data Sets ---

export const DATA_SET_COLUMN_TYPES = ['text', 'number', 'date', 'select', 'email', 'url'] as const
export type DataSetColumnType = (typeof DATA_SET_COLUMN_TYPES)[number]

export type DataSetColumn = {
  key: string
  label: string
  type: DataSetColumnType
  required?: boolean
  options?: string[]
}

export type DataSetSummary = {
  id: number
  name: string
  description: string
  columns: DataSetColumn[]
  rowCount: number
  createdBy: number | null
  createdAt: number
  updatedAt: number
}

export type DataSetRowItem = {
  id: number
  dataSetId: number
  data: Record<string, string | number | null>
  position: number
  createdAt: number
  updatedAt: number
}

export type DataSetDetail = DataSetSummary & {
  rows: DataSetRowItem[]
  canManage: boolean
}

export type DataSetInput = {
  name: string
  description: string
  columns: DataSetColumn[]
}

export type DataSetImportIssue = {
  row: number
  field?: string
  message: string
}

export function parseDataSetInput(body: unknown): { ok: true; data: DataSetInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Data Set tidak valid.' }
  }
  const obj = body as Record<string, unknown>
  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  if (!name || name.length > 120) {
    return { ok: false, error: 'Nama Data Set wajib diisi (maksimal 120 karakter).' }
  }
  const description = typeof obj.description === 'string' ? obj.description.trim().slice(0, 500) : ''
  if (!Array.isArray(obj.columns) || obj.columns.length === 0 || obj.columns.length > 30) {
    return { ok: false, error: 'Data Set membutuhkan 1 sampai 30 kolom.' }
  }
  const seenKeys = new Set<string>()
  const columns: DataSetColumn[] = []
  for (const rawCol of obj.columns) {
    if (!rawCol || typeof rawCol !== 'object' || Array.isArray(rawCol)) {
      return { ok: false, error: 'Pengaturan kolom Data Set tidak valid.' }
    }
    const c = rawCol as Record<string, unknown>
    const key = typeof c.key === 'string' ? c.key.trim() : ''
    const label = typeof c.label === 'string' ? c.label.trim() : ''
    const type = c.type as DataSetColumnType
    if (!FIELD_KEY_RE.test(key) || seenKeys.has(key)) {
      return { ok: false, error: 'Kode kolom Data Set harus berbeda untuk setiap kolom, dan hanya memakai huruf kecil, angka, dan garis bawah.' }
    }
    if (!label || label.length > 80) {
      return { ok: false, error: 'Nama kolom Data Set wajib diisi.' }
    }
    if (!(DATA_SET_COLUMN_TYPES as readonly string[]).includes(type)) {
      return { ok: false, error: 'Jenis kolom Data Set tidak didukung.' }
    }
    let options: string[] | undefined
    if (type === 'select') {
      if (!Array.isArray(c.options)) {
        return { ok: false, error: `Kolom pilihan "${label}" membutuhkan daftar pilihan.` }
      }
      options = [...new Set(c.options.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean))].slice(0, 200)
      if (!options.length) {
        return { ok: false, error: `Tambahkan minimal satu pilihan pada kolom "${label}".` }
      }
    }
    seenKeys.add(key)
    columns.push({
      key,
      label,
      type,
      ...(c.required ? { required: true } : {}),
      ...(options ? { options } : {}),
    })
  }
  return { ok: true, data: { name, description, columns } }
}

export function validateDataSetRow(
  columns: DataSetColumn[],
  raw: Record<string, unknown>,
  rowIndex = 0,
): { ok: true; data: Record<string, string | number | null>; searchText: string } | { ok: false; issues: DataSetImportIssue[] } {
  const data: Record<string, string | number | null> = {}
  const issues: DataSetImportIssue[] = []
  const parts: string[] = []

  for (const col of columns) {
    const rawVal = raw[col.key]
    const str = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim()
    if (!str) {
      if (col.required) {
        issues.push({ row: rowIndex, field: col.key, message: `Kolom "${col.label}" wajib diisi.` })
      }
      data[col.key] = null
      continue
    }

    switch (col.type) {
      case 'text': {
        if (str.length > 1000) {
          issues.push({ row: rowIndex, field: col.key, message: `Kolom "${col.label}" maksimal 1.000 karakter.` })
        } else {
          data[col.key] = str
          parts.push(str)
        }
        break
      }
      case 'number': {
        const normalized = str.replace(/,/g, '.')
        const num = typeof rawVal === 'number' ? rawVal : Number(normalized)
        if (!Number.isFinite(num)) {
          issues.push({ row: rowIndex, field: col.key, message: `Kolom "${col.label}" harus berupa angka.` })
        } else {
          data[col.key] = num
          parts.push(String(num))
        }
        break
      }
      case 'date': {
        if (!ISO_DATE_RE.test(str)) {
          issues.push({ row: rowIndex, field: col.key, message: `Kolom "${col.label}" harus ditulis tahun-bulan-tanggal, misalnya 2026-12-31.` })
        } else {
          data[col.key] = str
          parts.push(str)
        }
        break
      }
      case 'email': {
        const email = str.toLowerCase()
        if (email.length > 254 || !EMAIL_RE.test(email)) {
          issues.push({ row: rowIndex, field: col.key, message: `Email pada "${col.label}" tidak valid.` })
        } else {
          data[col.key] = email
          parts.push(email)
        }
        break
      }
      case 'url': {
        const url = safeHttpUrl(str)
        if (!url) {
          issues.push({ row: rowIndex, field: col.key, message: `Alamat web pada "${col.label}" harus diawali http:// atau https://.` })
        } else {
          data[col.key] = url
          parts.push(url)
        }
        break
      }
      case 'select': {
        if (col.options && !col.options.includes(str)) {
          issues.push({ row: rowIndex, field: col.key, message: `Nilai "${str}" tidak ada dalam daftar pilihan "${col.label}".` })
        } else {
          data[col.key] = str
          parts.push(str)
        }
        break
      }
    }
  }

  if (issues.length) return { ok: false, issues }
  return { ok: true, data, searchText: parts.join(' ').toLowerCase().slice(0, 2000) }
}

// --- Comments & Notifications ---

export type CommentEntityType = 'run' | 'task_run' | 'page'

export type CommentItem = {
  id: number
  entityType: CommentEntityType
  entityId: number
  authorId: number
  authorName: string
  body: string
  createdAt: number
  canDelete: boolean
}

export type CommentInput = {
  entityType: CommentEntityType
  entityId: number
  body: string
}

export function isCommentEntityType(v: unknown): v is CommentEntityType {
  return v === 'run' || v === 'task_run' || v === 'page'
}

export function parseCommentInput(body: unknown): CommentInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const obj = body as Record<string, unknown>
  if (!isCommentEntityType(obj.entityType)) return null
  if (typeof obj.entityId !== 'number' || !Number.isSafeInteger(obj.entityId) || obj.entityId <= 0) return null
  const text = typeof obj.body === 'string' ? obj.body.trim() : ''
  if (!text || text.length > 4000) return null
  return { entityType: obj.entityType, entityId: obj.entityId, body: text }
}

export type NotificationItem = {
  id: number
  kind: string
  title: string
  href: string
  readAt: number | null
  createdAt: number
}

export type NotificationsPayload = {
  unread: number
  items: NotificationItem[]
  /** Null when no bot is set up. */
  telegram: TelegramLink | null
}

// --- Global Search ---

export type GlobalSearchItem = {
  id: string
  kind: 'workflow' | 'page' | 'run' | 'dataset'
  label: string
  description: string
  href: string
}

export type GlobalSearchPayload = {
  items: GlobalSearchItem[]
}

// --- Reports & Saved Views ---

export type ReportRunRow = {
  id: number
  workflowId: number
  workflowTitle: string
  workflowEmoji: string
  versionNo: number
  title: string
  status: RunStatus
  startedBy: number
  startedByName: string
  dueAt: number | null
  completedAt: number | null
  totalTasks: number
  completedTasks: number
  createdAt: number
  updatedAt: number
  fields: Record<string, string>
}

export type ReportFieldOption = {
  key: string
  label: string
  type: FormFieldType
}

export type SavedView = {
  id: number
  ownerId: number
  scope: LibraryScope
  name: string
  queryString: string
  columns: string[]
  canDelete: boolean
  createdAt: number
  updatedAt: number
}

export type SavedViewInput = {
  scope: LibraryScope
  name: string
  queryString: string
  columns: string[]
}

export function parseSavedViewInput(body: unknown): SavedViewInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const obj = body as Record<string, unknown>
  const scope: LibraryScope = obj.scope === 'private' ? 'private' : obj.scope === 'org' ? 'org' : ('' as LibraryScope)
  if (!scope) return null
  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  if (!name || name.length > 120) return null
  const queryString = typeof obj.queryString === 'string' ? obj.queryString.trim().slice(0, 2000) : ''
  const columns = Array.isArray(obj.columns)
    ? [...new Set(obj.columns.filter((c): c is string => typeof c === 'string' && FIELD_KEY_RE.test(c.trim())).map((c) => c.trim()))].slice(0, 10)
    : []
  return { scope, name, queryString, columns }
}

// --- Activity Log ---

export type ActivityLogItem = {
  id: number
  actorId: number | null
  actorLabel: string
  action: string
  entityType: string
  entityId: number | null
  summary: string
  createdAt: number
}

/** What a person reads for each kind of block and field, in the builder and in the comparison with the published version. */
export const CONTENT_LABELS: Record<ContentWidgetType, string> = {
  text: 'Teks',
  image: 'Gambar dari internet',
  file: 'File lampiran',
  video: 'Video dari internet',
  subtasks: 'Daftar sub-tugas',
  embed: 'Sematan (YouTube, Figma, Loom, Google Docs)',
  snippet: 'Teks otomatis dari isian',
  page: 'Halaman SOP',
  send_email: 'Kirim email',
}

export const FIELD_LABELS: Record<FormFieldType, string> = {
  short_text: 'Teks singkat',
  long_text: 'Teks panjang',
  email: 'Email',
  website: 'Alamat web',
  file_upload: 'Unggah file',
  date: 'Tanggal',
  numbers: 'Angka',
  dropdown: 'Pilihan tunggal',
  multi_choice: 'Pilihan ganda',
  user: 'Pengguna',
  table: 'Tabel',
  hidden: 'Isian tersembunyi',
}

export const APPROVAL_MODE_LABELS: Record<ApprovalMode, string> = {
  single: 'Satu tahap',
  sequential: 'Bertahap, satu per satu',
  parallel: 'Semua tahap sekaligus',
}
