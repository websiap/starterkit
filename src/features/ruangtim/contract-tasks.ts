// Types and input parsing for rooms and tasks (phase 1), shared by routes, server files, and the browser. Pure.
import { isOverrideRole, type CompanyRole, type OverrideRole } from './access'
import { FEATURES, LIMITS, positiveId, sendId, type Failure, type Feature, type RoomKind } from './contract'
import type { RecurrenceInfo } from './contract-schedule'
import { parseRich, type RichDoc, type RichText } from './richtext'

export const TASK_LIMITS = {
  cardName: 200,
  listName: 80,
  labelName: 40,
  labelsPerBoard: 30,
  checklistName: 120,
  checklistItems: 100,
  description: 50_000,
  comment: 10_000,
  roomDescription: 500,
  fileName: 200,
  cheer: 16,
} as const

// ---- Rooms ----

export const ROOM_COLORS = ['green', 'blue', 'purple', 'orange', 'red', 'teal', 'yellow', 'gray'] as const
export type RoomColor = (typeof ROOM_COLORS)[number]

export const FEATURE_LABELS: Record<Feature, string> = {
  summary: 'Ringkasan', tasks: 'Tugas', chat: 'Chat Grup', posts: 'Pengumuman', events: 'Jadwal', checkins: 'Pertanyaan', docs: 'Dokumen & File',
}
/** Each feature's page under /app/ruang/:roomId. */
export const FEATURE_PATHS: Record<Feature, string> = {
  summary: '', tasks: '/tugas', chat: '/chat', posts: '/pengumuman', events: '/jadwal', checkins: '/pertanyaan', docs: '/dokumen',
}
export const DEFAULT_TABS = ['summary', 'tasks', 'chat', 'posts'] as const
export type DefaultTab = (typeof DEFAULT_TABS)[number]

export type ListType = 'todo' | 'done' | 'blocked'
export const LIST_TYPES: readonly ListType[] = ['todo', 'done', 'blocked']
export const LIST_TYPE_LABELS: Record<ListType, string> = { todo: 'Biasa', done: 'Selesai', blocked: 'Batal' }

/** Board templates (SPEC "Board templates"). */
export const TEMPLATES = {
  blank: { label: 'Kosong', description: 'Tanpa list; buat sendiri.', lists: [] },
  daily: {
    label: 'Kerja harian', description: 'Antrean → Dikerjakan → Selesai, plus Batal.',
    lists: [['Antrean', 'todo'], ['Dikerjakan', 'todo'], ['Selesai', 'done'], ['Batal', 'blocked']],
  },
  approval: {
    label: 'Alur persetujuan', description: 'Cuti, anggaran, request konten.',
    lists: [['Pengajuan', 'todo'], ['Review atasan', 'todo'], ['Review HR/Finance', 'todo'], ['Disetujui', 'done'], ['Ditolak', 'blocked']],
  },
  client: {
    label: 'Alur proyek klien', description: 'Dari desain sampai serah terima.',
    lists: [['Antrean', 'todo'], ['Desain & konsep', 'todo'], ['Anggaran & approval', 'todo'], ['Pengadaan', 'todo'], ['Pelaksanaan lapangan', 'todo'], ['Verifikasi & serah terima', 'todo'], ['Selesai', 'done']],
  },
  donor: {
    label: 'Program donor', description: 'Dari desain program sampai laporan ke donor.',
    lists: [['Antrean', 'todo'], ['Desain program', 'todo'], ['Anggaran & approval donor', 'todo'], ['Pengadaan logistik', 'todo'], ['Implementasi lapangan', 'todo'], ['Laporan & pertanggungjawaban', 'todo'], ['Selesai', 'done']],
  },
} as const satisfies Record<string, { label: string; description: string; lists: readonly (readonly [string, ListType])[] }>
export type TemplateId = keyof typeof TEMPLATES
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[]

/** "Tim kamu kerja seperti apa?" in the owner's setup: each choice makes one room with its board. */
export const WORK_STYLES = {
  divisions: { label: 'Kerja harian per divisi', room: 'Tim Operasional', kind: 'team', template: 'daily' },
  clients: { label: 'Proyek klien lintas divisi', room: 'Proyek Klien', kind: 'project', template: 'client' },
  programs: { label: 'Program / donor', room: 'Program Donor', kind: 'project', template: 'donor' },
  approvals: { label: 'Persetujuan (cuti, anggaran, request konten)', room: 'Persetujuan', kind: 'team', template: 'approval' },
} as const satisfies Record<string, { label: string; room: string; kind: Exclude<RoomKind, 'hq'>; template: TemplateId }>
export type WorkStyle = keyof typeof WORK_STYLES

/** A room as Semua ruang lists it. */
export type RoomCard = {
  id: number
  defaultTab: DefaultTab
  kind: RoomKind
  name: string
  description: string
  color: string
  member: boolean
  archived: boolean
  members: { id: number; fullName: string }[]
  memberCount: number
  openCards: number
  createdAt: number
  updatedAt: number
}

export type RoomInput = { name: string; kind: Exclude<RoomKind, 'hq'>; description: string; color: RoomColor; template: TemplateId; memberIds: number[]; clientId?: string }

export type RoomChange = {
  name?: string
  description?: string
  color?: RoomColor
  features?: Feature[]
  defaultTab?: DefaultTab
  archived?: boolean
}

export type RoomMemberChange = { role: OverrideRole | null }

// ---- Boards ----

export const LABEL_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const
export type LabelColor = (typeof LABEL_COLORS)[number]

export const WORKLOAD_UNITS = ['hour', 'day', 'point'] as const
export type WorkloadUnit = (typeof WORKLOAD_UNITS)[number]
export const WORKLOAD_LABELS: Record<WorkloadUnit, string> = { hour: 'jam', day: 'hari', point: 'poin' }

export type BoardList = { id: number; name: string; completeType: ListType; position: number; clientId?: string }
export type Label = { id: number; name: string; color: LabelColor }

/** A card as boards, lists, and Tugas Saya show it. */
export type CardSummary = {
  id: number
  /** Correlation ID, visible only to the actor that created this row. */
  clientId?: string
  roomId: number
  listId: number
  name: string
  position: number
  startAt: number | null
  dueAt: number | null
  completeType: ListType
  secret: boolean
  labels: number[]
  members: number[]
  checklist: { total: number; completed: number }
  comments: number
  attachments: number
  /** The cover image's file id. */
  cover: number | null
  createdBy: number | null
}

export type Board = {
  boardId: number
  lists: BoardList[]
  labels: Label[]
  cards: CardSummary[]
  /** My effective role in the room, for what the page offers. */
  myRole: CompanyRole
}

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'archive' | 'other'
export type FileInfo = {
  id: number
  name: string
  kind: FileKind
  mimeType: string
  size: number
  createdBy: { id: number; fullName: string } | null
  createdAt: number
  cheers: CheerSummary[]
}

export type CheerSummary = { content: string; count: number; mine: boolean; names: string[] }

export type ChecklistItem = {
  id: number
  clientId?: string
  checklistId: number
  name: string
  completed: boolean
  startAt: number | null
  dueAt: number | null
  members: number[]
  position: number
  files: FileInfo[]
}
export type Checklist = { id: number; name: string; position: number; total: number; completed: number; items: ChecklistItem[]; clientId?: string }

export type CardDetail = CardSummary & {
  roomName: string
  boardId: number
  listName: string
  description: RichDoc | null
  workload: { value: number; unit: WorkloadUnit } | null
  createdByName: string | null
  createdAt: number
  updatedAt: number
  archived: boolean
  checklists: Checklist[]
  files: FileInfo[]
  cheers: CheerSummary[]
  seenBy: { id: number; fullName: string; at: number }[]
  /** Ulangi: the card repeats with this rule. */
  recurrence: RecurrenceInfo | null
  /** The repeating card this one was made from. */
  repeatOf: { id: number; name: string } | null
  /** What I may do on this card. */
  allowed: { edit: boolean; move: boolean; comment: boolean }
}

export type Comment = {
  id: number
  /** Correlation ID, visible only to the sender. */
  clientId?: string
  parentId: number | null
  content: RichDoc | null
  author: { id: number; fullName: string } | null
  createdAt: number
  updatedAt: number
  cheers: CheerSummary[]
  replies: Comment[]
  mine: boolean
  canDelete: boolean
}

/** What moving a card to another room keeps and drops (shown before the move). */
export type MovePreview = { droppedLabels: string[]; droppedMembers: string[] }

/** One of my open cards or checklist items (Tugas Saya, Beranda). */
export type MyWork = {
  /** `started`: the card sits in an open list after the board's first one ("Sedang dikerjakan"). */
  cards: (CardSummary & { roomName: string; listName: string; started: boolean; labelList: Label[] })[]
  items: { id: number; cardId: number; cardName: string; roomId: number; roomName: string; name: string; dueAt: number | null; startAt: number | null }[]
}

export type ArchivedCard = { id: number; name: string; listName: string; archivedAt: number }
export type ArchivedList = { id: number; name: string; cards: number; archivedAt: number }

export type ActivityTarget = 'room' | 'list' | 'card' | 'checklist' | 'comment' | 'file' | 'label' | 'post' | 'message' | 'folder' | 'doc' | 'event' | 'checkin'

// ---- Input parsing ----

const textOf = (value: unknown, max: number, min = 1): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null
}
const longText = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length <= max ? trimmed : null
}
const bad = (error: string): Failure => ({ error, status: 400 })
const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.includes(value as T)

/** A list of positive ids (people, labels), at most `max`, without duplicates. */
export function idList(value: unknown, max = 200): number[] | null {
  if (!Array.isArray(value) || value.length > max) return null
  const ids = value.map(positiveId)
  return ids.some(id => id === null) ? null : [...new Set(ids as number[])]
}

/** A time in milliseconds, or null to clear it. Undefined when invalid. */
function timeValue(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 32_503_680_000_000 ? value : undefined
}

export function roomInput(body: Record<string, unknown>): RoomInput | Failure {
  const name = textOf(body.name, LIMITS.roomName)
  if (!name) return bad(`Nama ruang wajib diisi, paling banyak ${LIMITS.roomName} karakter.`)
  if (!oneOf(['team', 'project'] as const, body.kind)) return bad('Jenis ruang tidak valid.')
  const description = longText(body.description ?? '', TASK_LIMITS.roomDescription)
  if (description === null) return bad(`Deskripsi paling banyak ${TASK_LIMITS.roomDescription} karakter.`)
  const color = body.color ?? 'green'
  if (!oneOf(ROOM_COLORS, color)) return bad('Warna tidak valid.')
  const template = body.template ?? 'daily'
  if (!oneOf(TEMPLATE_IDS, template)) return bad('Template tidak valid.')
  const memberIds = idList(body.memberIds ?? [])
  if (!memberIds) return bad('Daftar anggota tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { name, kind: body.kind, description, color, template, memberIds, clientId }
}

export function roomChange(body: Record<string, unknown>): RoomChange | Failure {
  const change: RoomChange = {}
  if ('name' in body) {
    const name = textOf(body.name, LIMITS.roomName)
    if (!name) return bad(`Nama ruang wajib diisi, paling banyak ${LIMITS.roomName} karakter.`)
    change.name = name
  }
  if ('description' in body) {
    const description = longText(body.description, TASK_LIMITS.roomDescription)
    if (description === null) return bad(`Deskripsi paling banyak ${TASK_LIMITS.roomDescription} karakter.`)
    change.description = description
  }
  if ('color' in body) {
    if (!oneOf(ROOM_COLORS, body.color)) return bad('Warna tidak valid.')
    change.color = body.color
  }
  if ('features' in body) {
    if (!Array.isArray(body.features) || body.features.some(feature => !oneOf(FEATURES, feature))) return bad('Fitur tidak valid.')
    const chosen = new Set(body.features as Feature[])
    if (!chosen.size) return bad('Pilih minimal satu fitur.')
    change.features = FEATURES.filter(feature => chosen.has(feature))
  }
  if ('defaultTab' in body) {
    if (!oneOf(DEFAULT_TABS, body.defaultTab)) return bad('Tab utama tidak valid.')
    change.defaultTab = body.defaultTab
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return bad('Status arsip tidak valid.')
    change.archived = body.archived
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export function roomMembersInput(body: Record<string, unknown>): { userIds: number[]; role: OverrideRole | null } | Failure {
  const userIds = idList(body.userIds)
  if (!userIds?.length) return bad('Pilih minimal satu orang.')
  const role = body.role ?? null
  if (role !== null && !isOverrideRole(role)) return bad('Peran tidak valid.')
  return { userIds, role }
}

export function roomMemberChange(body: Record<string, unknown>): RoomMemberChange | Failure {
  const role = body.role ?? null
  if (role !== null && !isOverrideRole(role)) return bad('Peran tidak valid.')
  return { role }
}

export function workStylesInput(body: Record<string, unknown>): WorkStyle[] | Failure {
  const styles = body.styles
  if (!Array.isArray(styles) || !styles.length || styles.some(style => !oneOf(Object.keys(WORK_STYLES) as WorkStyle[], style))) return bad('Pilih minimal satu cara kerja.')
  return [...new Set(styles as WorkStyle[])]
}

export type ListInput = { name: string; completeType: ListType; clientId?: string }
export function listInput(body: Record<string, unknown>): ListInput | Failure {
  const name = textOf(body.name, TASK_LIMITS.listName)
  if (!name) return bad(`Nama list wajib diisi, paling banyak ${TASK_LIMITS.listName} karakter.`)
  const completeType = body.completeType ?? 'todo'
  if (!oneOf(LIST_TYPES, completeType)) return bad('Jenis list tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { name, completeType, ...(clientId ? { clientId } : {}) }
}

export type ListChange = { name?: string; completeType?: ListType; index?: number; archived?: boolean }
export function listChange(body: Record<string, unknown>): ListChange | Failure {
  const change: ListChange = {}
  if ('name' in body) {
    const name = textOf(body.name, TASK_LIMITS.listName)
    if (!name) return bad(`Nama list wajib diisi, paling banyak ${TASK_LIMITS.listName} karakter.`)
    change.name = name
  }
  if ('completeType' in body) {
    if (!oneOf(LIST_TYPES, body.completeType)) return bad('Jenis list tidak valid.')
    change.completeType = body.completeType
  }
  if ('index' in body) {
    if (typeof body.index !== 'number' || !Number.isSafeInteger(body.index) || body.index < 0) return bad('Posisi tidak valid.')
    change.index = body.index
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return bad('Status arsip tidak valid.')
    change.archived = body.archived
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type LabelInput = { name: string; color: LabelColor }
export function labelInput(body: Record<string, unknown>): LabelInput | Failure {
  const name = textOf(body.name, TASK_LIMITS.labelName)
  if (!name) return bad(`Nama label wajib diisi, paling banyak ${TASK_LIMITS.labelName} karakter.`)
  if (!oneOf(LABEL_COLORS, body.color)) return bad('Warna label tidak valid.')
  return { name, color: body.color }
}

export type CardInput = { listId: number; name: string; index: number | null; memberIds: number[]; dueAt: number | null; labelIds: number[]; labelNames?: string[]; clientId?: string }
export function cardInput(body: Record<string, unknown>): CardInput | Failure {
  const listId = positiveId(body.listId)
  if (!listId) return bad('List tidak valid.')
  const name = textOf(body.name, TASK_LIMITS.cardName)
  if (!name) return bad(`Nama tugas wajib diisi, paling banyak ${TASK_LIMITS.cardName} karakter.`)
  const index = body.index ?? null
  if (index !== null && (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)) return bad('Posisi tidak valid.')
  const memberIds = idList(body.memberIds ?? [])
  const labelIds = idList(body.labelIds ?? [], TASK_LIMITS.labelsPerBoard)
  if (!memberIds || !labelIds) return bad('Anggota atau label tidak valid.')
  const dueAt = timeValue(body.dueAt ?? null)
  if (dueAt === undefined) return bad('Tenggat tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  const names = body.labelNames === undefined ? [] : body.labelNames
  if (!Array.isArray(names) || names.length > TASK_LIMITS.labelsPerBoard) return bad('Label tidak valid.')
  const labelNames: string[] = []
  for (const value of names) {
    const name = textOf(value, TASK_LIMITS.labelName)
    if (!name) return bad(`Nama label wajib diisi, paling banyak ${TASK_LIMITS.labelName} karakter.`)
    if (!labelNames.some(label => label.toLowerCase() === name.toLowerCase())) labelNames.push(name)
  }
  return { listId, name, index, memberIds, dueAt, labelIds, labelNames, ...(clientId ? { clientId } : {}) }
}

export type CardChange = {
  ifUpdatedAt?: number
  name?: string
  description?: RichText
  startAt?: number | null
  dueAt?: number | null
  workload?: { value: number; unit: WorkloadUnit } | null
  cover?: number | null
  labelIds?: number[]
  memberIds?: number[]
  secret?: boolean
  archived?: boolean
}
export function cardChange(body: Record<string, unknown>): CardChange | Failure {
  const change: CardChange = {}
  if ('name' in body) {
    const name = textOf(body.name, TASK_LIMITS.cardName)
    if (!name) return bad(`Nama tugas wajib diisi, paling banyak ${TASK_LIMITS.cardName} karakter.`)
    change.name = name
  }
  if ('description' in body) {
    const description = parseRich(body.description, TASK_LIMITS.description)
    if (!description) return bad('Catatan tidak valid atau terlalu panjang.')
    change.description = description
  }
  for (const key of ['startAt', 'dueAt'] as const) {
    if (key in body) {
      const value = timeValue(body[key])
      if (value === undefined) return bad('Tanggal tidak valid.')
      change[key] = value
    }
  }
  if (change.startAt && change.dueAt && change.startAt > change.dueAt) return bad('Tanggal mulai harus sebelum tenggat.')
  if ('workload' in body) {
    const workload = body.workload as { value?: unknown; unit?: unknown } | null
    if (workload === null) change.workload = null
    else if (typeof workload?.value === 'number' && workload.value > 0 && workload.value <= 10_000 && oneOf(WORKLOAD_UNITS, workload.unit)) change.workload = { value: workload.value, unit: workload.unit }
    else return bad('Bobot kerja tidak valid.')
  }
  if ('cover' in body) {
    const cover = body.cover === null ? null : positiveId(body.cover)
    if (cover === undefined || (body.cover !== null && cover === null)) return bad('Sampul tidak valid.')
    change.cover = cover
  }
  if ('labelIds' in body) {
    const ids = idList(body.labelIds, TASK_LIMITS.labelsPerBoard)
    if (!ids) return bad('Label tidak valid.')
    change.labelIds = ids
  }
  if ('memberIds' in body) {
    const ids = idList(body.memberIds)
    if (!ids) return bad('Anggota tidak valid.')
    change.memberIds = ids
  }
  for (const key of ['secret', 'archived'] as const) {
    if (key in body) {
      if (typeof body[key] !== 'boolean') return bad('Nilai tidak valid.')
      change[key] = body[key] as boolean
    }
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  if ('ifUpdatedAt' in body) {
    const stamp = positiveId(body.ifUpdatedAt)
    if (!stamp) return bad('Versi tugas tidak valid.')
    change.ifUpdatedAt = stamp
  }
  return change
}

export type CardMove = { listId: number; index: number | null; ifUpdatedAt?: number; roomId?: number }
export function cardMove(body: Record<string, unknown>): CardMove | Failure {
  const listId = positiveId(body.listId)
  if (!listId) return bad('List tujuan tidak valid.')
  const index = body.index === 'top' ? 0 : body.index === 'bottom' ? null : body.index ?? null
  if (index !== null && (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)) return bad('Posisi tidak valid.')
  const move: CardMove = { listId, index }
  for (const key of ['ifUpdatedAt', 'roomId'] as const) {
    if (!(key in body)) continue
    const id = positiveId(body[key])
    if (!id) return bad('Versi atau ruang tugas tidak valid.')
    move[key] = id
  }
  return move
}

export const COPY_PARTS = ['labels', 'members', 'checklists', 'itemMembers', 'itemDates', 'attachments'] as const
export type CopyPart = (typeof COPY_PARTS)[number]
export const COPY_LABELS: Record<CopyPart, string> = {
  labels: 'Label', members: 'Anggota', checklists: 'Ceklis', itemMembers: 'Anggota item ceklis', itemDates: 'Tanggal item ceklis', attachments: 'Lampiran',
}
export type CardCopy = { listId: number; name: string; keep: CopyPart[]; position: 'top' | 'bottom'; clientId?: string }
export function cardCopy(body: Record<string, unknown>): CardCopy | Failure {
  const listId = positiveId(body.listId)
  if (!listId) return bad('List tujuan tidak valid.')
  const name = textOf(body.name, TASK_LIMITS.cardName)
  if (!name) return bad(`Nama tugas wajib diisi, paling banyak ${TASK_LIMITS.cardName} karakter.`)
  const keep = body.keep ?? []
  if (!Array.isArray(keep) || keep.some(part => !oneOf(COPY_PARTS, part))) return bad('Pilihan salinan tidak valid.')
  const position = body.position ?? 'bottom'
  if (position !== 'top' && position !== 'bottom') return bad('Posisi tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { listId, name, keep: [...new Set(keep as CopyPart[])], position, ...(clientId ? { clientId } : {}) }
}

export function checklistName(body: Record<string, unknown>): string | Failure {
  return textOf(body.name, TASK_LIMITS.checklistName) ?? bad(`Nama ceklis wajib diisi, paling banyak ${TASK_LIMITS.checklistName} karakter.`)
}

export type ChecklistChange = { name?: string; index?: number }
export function checklistChange(body: Record<string, unknown>): ChecklistChange | Failure {
  const change: ChecklistChange = {}
  if ('name' in body) {
    const name = checklistName(body)
    if (typeof name !== 'string') return name
    change.name = name
  }
  if ('index' in body) {
    if (typeof body.index !== 'number' || !Number.isSafeInteger(body.index) || body.index < 0) return bad('Posisi tidak valid.')
    change.index = body.index
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type ItemChange = {
  name?: string
  completed?: boolean
  startAt?: number | null
  dueAt?: number | null
  memberIds?: number[]
  /** Move to a checklist of the same card, at `index`. */
  checklistId?: number
  index?: number
}
export function itemChange(body: Record<string, unknown>): ItemChange | Failure {
  const change: ItemChange = {}
  if ('name' in body) {
    const name = textOf(body.name, TASK_LIMITS.cardName)
    if (!name) return bad(`Nama item wajib diisi, paling banyak ${TASK_LIMITS.cardName} karakter.`)
    change.name = name
  }
  if ('completed' in body) {
    if (typeof body.completed !== 'boolean') return bad('Nilai tidak valid.')
    change.completed = body.completed
  }
  for (const key of ['startAt', 'dueAt'] as const) {
    if (key in body) {
      const value = timeValue(body[key])
      if (value === undefined) return bad('Tanggal tidak valid.')
      change[key] = value
    }
  }
  if ('memberIds' in body) {
    const ids = idList(body.memberIds)
    if (!ids) return bad('Anggota tidak valid.')
    change.memberIds = ids
  }
  if ('checklistId' in body) {
    const id = positiveId(body.checklistId)
    if (!id) return bad('Ceklis tujuan tidak valid.')
    change.checklistId = id
  }
  if ('index' in body) {
    if (typeof body.index !== 'number' || !Number.isSafeInteger(body.index) || body.index < 0) return bad('Posisi tidak valid.')
    change.index = body.index
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type CommentInput = { content: RichText; parentId: number | null; clientId?: string }
export function commentInput(body: Record<string, unknown>): CommentInput | Failure {
  const content = parseRich(body.content, TASK_LIMITS.comment)
  if (!content || !content.doc) return bad(`Komentar wajib diisi, paling banyak ${TASK_LIMITS.comment} karakter.`)
  const parentId = body.parentId === undefined || body.parentId === null ? null : positiveId(body.parentId)
  if (parentId === null && body.parentId !== undefined && body.parentId !== null) return bad('Komentar induk tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { content, parentId, ...(clientId ? { clientId } : {}) }
}

export const CHEER_TARGETS = ['card', 'comment', 'file', 'message', 'post', 'doc', 'checkin_answer'] as const
export type CheerTarget = (typeof CHEER_TARGETS)[number]
export type CheerInput = { targetType: CheerTarget; targetId: number; content: string; on?: boolean }
export function cheerInput(body: Record<string, unknown>): CheerInput | Failure {
  if (!oneOf(CHEER_TARGETS, body.targetType)) return bad('Sasaran tidak valid.')
  const targetId = positiveId(body.targetId)
  if (!targetId) return bad('Sasaran tidak valid.')
  const content = textOf(body.content, TASK_LIMITS.cheer)
  if (!content) return bad(`Cheers paling banyak ${TASK_LIMITS.cheer} karakter.`)
  if (body.on !== undefined && typeof body.on !== 'boolean') return bad('Status apresiasi tidak valid.')
  return { targetType: body.targetType, targetId, content, on: body.on }
}

/** What an upload attaches to: a card, a checklist item, an announcement, a document, or a folder (`room`: the root of
 * Dokumen & File). Chat files go through their conversation's own route. */
export const FILE_TARGETS = ['card', 'checklist_item', 'post', 'doc', 'folder', 'room', 'event', 'checkin_answer'] as const
export type FileTarget = (typeof FILE_TARGETS)[number]
export function fileTarget(type: unknown, id: unknown): { targetType: FileTarget; targetId: number } | Failure {
  const targetId = positiveId(id)
  if (!oneOf(FILE_TARGETS, type) || !targetId) return bad('Sasaran lampiran tidak valid.')
  return { targetType: type, targetId }
}

/** A file's name, made safe for storage and headers: no path, no control characters. */
export function fileName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"]/g, '').replace(/\s+/g, ' ').trim()
  return name && name.length <= TASK_LIMITS.fileName ? name : null
}

/** The kind of a file from its type and name (the stored type decides how it is served). */
export function fileKind(mimeType: string, name: string): FileKind {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (/^image\/(png|jpeg|gif|webp)$/.test(mimeType)) return 'image'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'audio'
  if (mimeType === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (['zip', 'rar', '7z', 'gz', 'tar'].includes(ext)) return 'archive'
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'txt', 'csv', 'rtf', 'md'].includes(ext)) return 'document'
  return 'other'
}

/** A new R2 key for a file of a room: `rooms/<roomId>/<random>/<name>` (letters, digits, dot, dash, underscore). */
export function fileKey(roomId: number, name: string): string {
  return objectKey(`rooms/${roomId}`, name)
}

/** A new R2 key under `prefix`: `<prefix>/<random>/<safe name>`. */
export function objectKey(prefix: string, name: string): string {
  const random = [...crypto.getRandomValues(new Uint8Array(12))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const safe = name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'berkas'
  return `${prefix}/${random}/${safe}`
}
