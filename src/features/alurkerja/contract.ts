import type { DueBucket, DueDateAnchor, DueDateRule, DueDateUnit } from './dates'
import { parseRichDoc, type RichDoc } from './richtext'

// --- Phase 0: Org roles & groups ---

export const ORG_ROLES = ['admin', 'builder', 'user', 'guest'] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  admin: 'Admin',
  builder: 'Builder',
  user: 'User',
  guest: 'Guest',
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

// --- Phase 1: Library, Workflows, Versions, Runs, My Work ---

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

export const CONTENT_WIDGET_TYPES = ['text', 'image', 'video', 'subtasks', 'embed'] as const
export type ContentWidgetType = (typeof CONTENT_WIDGET_TYPES)[number]

export const FORM_FIELD_TYPES = [
  'short_text',
  'long_text',
  'email',
  'website',
  'date',
  'numbers',
  'dropdown',
  'multi_choice',
  'user',
  'hidden',
] as const
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number]

export type SubtaskItem = {
  key: string
  label: string
}

export type ContentWidgetV1 =
  | { kind: 'content'; type: 'text'; key: string; label?: string; doc: RichDoc }
  | { kind: 'content'; type: 'image'; key: string; label?: string; url: string; alt?: string }
  | { kind: 'content'; type: 'video'; key: string; label?: string; url: string }
  | { kind: 'content'; type: 'subtasks'; key: string; label?: string; items: SubtaskItem[] }
  | { kind: 'content'; type: 'embed'; key: string; label?: string; url: string }

export type FormFieldWidgetV1 = {
  kind: 'field'
  type: FormFieldType
  key: string
  label: string
  required?: boolean
  placeholder?: string
  helpText?: string
  options?: string[]
  defaultValue?: string
}

export type WorkflowWidgetV1 = ContentWidgetV1 | FormFieldWidgetV1

export type WorkflowTaskV1 = {
  key: string
  title: string
  kind: 'task' | 'approval'
  isStop: boolean
  roleSlotKey?: string | null
  defaultAssignees?: PrincipalRef[]
  dueRule?: DueDateRule | null
  widgets: WorkflowWidgetV1[]
}

export type WorkflowSchemaV1 = {
  schemaVersion: 1
  roleSlots: RoleSlot[]
  runDueRule?: DueDateRule | null
  tasks: WorkflowTaskV1[]
  /** Reserved for Phase 2 Conditional Logic AST rules; serializable over DO RPC. */
  rules: Array<Record<string, string | number | boolean | null>>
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

export type RunValues = Record<string, string | number | string[] | null>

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
  timezone: string
}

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
  isStop: boolean
  status: TaskRunStatus
  dueAt: number | null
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

// --- Phase 1 parsers ---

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
    return { ok: false, error: 'Struktur alur kerja tidak valid.' }
  }
  const obj = raw as Record<string, unknown>
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== 1) {
    return { ok: false, error: 'Versi skema alur kerja tidak didukung.' }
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
      return { ok: false, error: 'Slot peran tidak valid.' }
    }
    const slot = item as Record<string, unknown>
    const key = typeof slot.key === 'string' ? slot.key.trim() : ''
    const label = typeof slot.label === 'string' ? slot.label.trim() : ''
    if (!KEY_RE.test(key) || slotKeys.has(key) || !label || label.length > 80) {
      return { ok: false, error: 'Slot peran duplikat atau tidak valid.' }
    }
    let defaultAssignee: PrincipalRef | null = null
    if (slot.defaultAssignee !== undefined && slot.defaultAssignee !== null) {
      const parsed = parsePrincipalRef(slot.defaultAssignee)
      if (!parsed) return { ok: false, error: 'Penanggung jawab default peran tidak valid.' }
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
      return { ok: false, error: 'Kunci tugas duplikat atau tidak valid.' }
    }
    if (!title || title.length > 200) {
      return { ok: false, error: 'Judul tugas wajib diisi (maksimal 200 karakter).' }
    }
    const kind = t.kind === 'approval' ? 'approval' : 'task'
    const isStop = Boolean(t.isStop)
    const roleSlotKey = typeof t.roleSlotKey === 'string' && t.roleSlotKey.trim() ? t.roleSlotKey.trim() : null
    if (roleSlotKey && !slotKeys.has(roleSlotKey)) {
      return { ok: false, error: 'Slot peran pada tugas tidak ditemukan.' }
    }
    const defaultAssignees = t.defaultAssignees === undefined ? [] : parsePrincipalList(t.defaultAssignees)
    if (!defaultAssignees) {
      return { ok: false, error: 'Daftar penanggung jawab tugas tidak valid.' }
    }
    const dueRule = parseDueDateRule(t.dueRule)
    if (dueRule === undefined) {
      return { ok: false, error: 'Aturan tenggat tugas tidak valid.' }
    }

    const rawWidgets = t.widgets === undefined ? [] : t.widgets
    if (!Array.isArray(rawWidgets) || rawWidgets.length > 80) {
      return { ok: false, error: 'Daftar widget tugas tidak valid.' }
    }

    const widgets: WorkflowWidgetV1[] = []
    for (const rawWidget of rawWidgets) {
      if (!rawWidget || typeof rawWidget !== 'object' || Array.isArray(rawWidget)) {
        return { ok: false, error: 'Widget tidak valid.' }
      }
      const w = rawWidget as Record<string, unknown>
      if (w.kind === 'field') {
        const key = typeof w.key === 'string' ? w.key.trim() : ''
        if (!FIELD_KEY_RE.test(key) || fieldKeys.has(key)) {
          return { ok: false, error: 'Kunci field duplikat atau tidak valid.' }
        }
        const type = w.type as FormFieldType
        if (!(FORM_FIELD_TYPES as readonly string[]).includes(type)) {
          return { ok: false, error: 'Jenis form field tidak didukung.' }
        }
        const label = typeof w.label === 'string' ? w.label.trim() : ''
        if (!label || label.length > 160) {
          return { ok: false, error: 'Label form field wajib diisi.' }
        }
        const required = Boolean(w.required)
        const placeholder = typeof w.placeholder === 'string' ? w.placeholder.trim().slice(0, 200) : undefined
        const helpText = typeof w.helpText === 'string' ? w.helpText.trim().slice(0, 400) : undefined
        const defaultValue = typeof w.defaultValue === 'string' ? w.defaultValue.slice(0, 1000) : undefined
        let options: string[] | undefined
        if (type === 'dropdown' || type === 'multi_choice') {
          if (!Array.isArray(w.options)) {
            return { ok: false, error: 'Field pilihan membutuhkan daftar opsi.' }
          }
          options = w.options
            .filter((opt): opt is string => typeof opt === 'string')
            .map((opt) => opt.trim())
            .filter(Boolean)
            .slice(0, 200)
          if (!options.length) {
            return { ok: false, error: 'Tambahkan minimal satu opsi pada field pilihan.' }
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
          ...(options ? { options } : {}),
          ...(defaultValue !== undefined ? { defaultValue } : {}),
        })
      } else if (w.kind === 'content') {
        const key = typeof w.key === 'string' ? w.key.trim() : ''
        if (!KEY_RE.test(key) || widgetKeys.has(key)) {
          return { ok: false, error: 'Kunci widget duplikat atau tidak valid.' }
        }
        const type = w.type as ContentWidgetType
        if (!(CONTENT_WIDGET_TYPES as readonly string[]).includes(type)) {
          return { ok: false, error: 'Jenis widget konten tidak didukung.' }
        }
        const label = typeof w.label === 'string' && w.label.trim() ? w.label.trim().slice(0, 160) : undefined
        widgetKeys.add(key)

        if (type === 'text') {
          const doc = parseRichDoc(w.doc)
          if (!doc) return { ok: false, error: 'Format teks kaya tidak valid.' }
          widgets.push({ kind: 'content', type: 'text', key, ...(label ? { label } : {}), doc })
        } else if (type === 'image') {
          const url = safeHttpUrl(w.url)
          if (!url) return { ok: false, error: 'URL gambar harus berupa tautan http(s) yang valid.' }
          const alt = typeof w.alt === 'string' ? w.alt.trim().slice(0, 200) : undefined
          widgets.push({ kind: 'content', type: 'image', key, ...(label ? { label } : {}), url, ...(alt ? { alt } : {}) })
        } else if (type === 'video') {
          const url = safeHttpUrl(w.url)
          if (!url) return { ok: false, error: 'URL video harus berupa tautan http(s) yang valid.' }
          widgets.push({ kind: 'content', type: 'video', key, ...(label ? { label } : {}), url })
        } else if (type === 'embed') {
          const url = safeEmbedUrl(w.url)
          if (!url) return { ok: false, error: 'URL embed harus HTTPS dari penyedia yang diizinkan (YouTube, Vimeo, Loom, Figma, Google Docs/Drive, Miro, Canva).' }
          widgets.push({ kind: 'content', type: 'embed', key, ...(label ? { label } : {}), url })
        } else if (type === 'subtasks') {
          if (!Array.isArray(w.items) || w.items.length === 0 || w.items.length > 50) {
            return { ok: false, error: 'Widget sub-tugas membutuhkan minimal satu item.' }
          }
          const subKeys = new Set<string>()
          const items: SubtaskItem[] = []
          for (const rawItem of w.items) {
            if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
              return { ok: false, error: 'Item sub-tugas tidak valid.' }
            }
            const item = rawItem as Record<string, unknown>
            const subKey = typeof item.key === 'string' ? item.key.trim() : ''
            const subLabel = typeof item.label === 'string' ? item.label.trim() : ''
            if (!KEY_RE.test(subKey) || subKeys.has(subKey) || !subLabel || subLabel.length > 200) {
              return { ok: false, error: 'Item sub-tugas duplikat atau kosong.' }
            }
            subKeys.add(subKey)
            items.push({ key: subKey, label: subLabel })
          }
          widgets.push({ kind: 'content', type: 'subtasks', key, ...(label ? { label } : {}), items })
        }
      } else {
        return { ok: false, error: 'Jenis widget tidak dikenal.' }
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
      widgets,
    })
  }

  return {
    ok: true,
    schema: {
      schemaVersion: 1,
      roleSlots,
      runDueRule,
      tasks,
      rules: [],
    },
  }
}

export function parseWorkflowSaveInput(body: unknown): { ok: true; data: WorkflowSaveInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Input alur kerja tidak valid.' }
  }
  const data = body as Record<string, unknown>
  const title = typeof data.title === 'string' ? data.title.trim() : ''
  if (!title || title.length > 160) {
    return { ok: false, error: 'Judul alur kerja wajib diisi (maksimal 160 karakter).' }
  }
  const emoji = typeof data.emoji === 'string' ? data.emoji.trim().slice(0, 16) : ''
  const description = typeof data.description === 'string' ? data.description.trim().slice(0, 1000) : ''
  const scope: LibraryScope = data.scope === 'private' ? 'private' : data.scope === 'org' ? 'org' : ('' as LibraryScope)
  if (!scope) return { ok: false, error: 'Cakupan alur kerja harus org atau private.' }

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
  if (out.title === undefined && out.dueDate === undefined && out.status === undefined) return null
  return out
}

/** Validates and normalizes one form field value against its schema definition. */
export function validateFieldValue(
  field: FormFieldWidgetV1,
  raw: unknown,
): { ok: true; value: string | number | string[] | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: field.type === 'multi_choice' ? [] : null }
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
      if (typeof raw !== 'string') return { ok: false, error: `Format email pada "${field.label}" tidak valid.` }
      const v = raw.trim().toLowerCase()
      if (!v) return { ok: true, value: null }
      if (v.length > 254 || !EMAIL_RE.test(v)) return { ok: false, error: `Format email pada "${field.label}" tidak valid.` }
      return { ok: true, value: v }
    }
    case 'website': {
      const url = safeHttpUrl(raw)
      if (!url) return { ok: false, error: `URL pada "${field.label}" tidak valid.` }
      return { ok: true, value: url }
    }
    case 'date': {
      if (typeof raw !== 'string') return { ok: false, error: `Tanggal pada "${field.label}" harus YYYY-MM-DD.` }
      const v = raw.trim()
      if (!v) return { ok: true, value: null }
      if (!ISO_DATE_RE.test(v)) return { ok: false, error: `Tanggal pada "${field.label}" harus YYYY-MM-DD.` }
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
      if (field.options && !field.options.includes(v)) {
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
  }
}

export function isFieldEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  return false
}
