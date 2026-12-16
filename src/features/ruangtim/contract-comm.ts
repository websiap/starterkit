// Types and input parsing for communication (phase 2): chats, announcements, documents and folders, notifications.
// Shared by routes, server files, and the browser. Pure.
import { NOTIFICATION_KINDS, positiveId, sendId, type Failure, type NotificationKind } from './contract'
import { idList, type CheerSummary, type FileInfo } from './contract-tasks'
import type { CheckinSummary, EventOccurrence } from './contract-schedule'
import { parseRich, type RichDoc, type RichText } from './richtext'

export const COMM_LIMITS = {
  message: 4000,
  messagesPage: 50,
  postTitle: 200,
  postBody: 50_000,
  closeDays: 365,
  docTitle: 200,
  docBody: 200_000,
  folderName: 120,
  docVersions: 20,
  /** Days a document version is kept. */
  versionDays: 30,
  notificationsPage: 50,
} as const

const bad = (error: string): Failure => ({ error, status: 400 })

function textOf(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text && text.length <= max ? text : null
}

const optionalId = (value: unknown): number | null | undefined =>
  value === undefined || value === null ? null : positiveId(value) ?? undefined

// ---- Chats ----

export type MessageKind = 'text' | 'file' | 'voice' | 'system'

export type Message = {
  id: number
  /** Correlation ID, visible only to the sender. */
  clientId?: string
  kind: MessageKind
  text: string
  author: { id: number; fullName: string } | null
  createdAt: number
  editedAt: number | null
  deleted: boolean
  replyTo: { id: number; authorName: string | null; text: string; deleted: boolean } | null
  file: FileInfo | null
  /** What a system line points at ("membuat tugas … dari pesan ini"). */
  ref: { type: 'card' | 'post'; id: number; name: string; roomId: number } | null
  mentions: number[]
  cheers: CheerSummary[]
  mine: boolean
}

export type ConversationInfo = {
  id: number
  kind: 'room' | 'direct'
  roomId: number | null
  /** Room name, or the other person's name. */
  title: string
  /** The other person of a direct chat. */
  other: { id: number; fullName: string; active: boolean } | null
  /** Room archived, the other person gone, or chat turned off: read only. */
  readOnly: boolean
}

export type MessagePage = {
  conversation: ConversationInfo
  messages: Message[]
  /** Older messages exist before the first one. */
  hasMore: boolean
  /** Each other member's last read message ("Dibaca N"). */
  reads: { userId: number; fullName: string; lastRead: number }[]
  myLastRead: number
}

export type ConversationSummary = {
  id: number
  kind: 'room' | 'direct'
  roomId: number | null
  title: string
  other: { id: number; fullName: string } | null
  last: { text: string; authorName: string | null; at: number; mine: boolean } | null
  unread: number
}

export type MessageInput = { text: string; replyToId: number | null; mentions: number[]; clientId?: string }

export function messageInput(body: Record<string, unknown>): MessageInput | Failure {
  const text = textOf(body.text, COMM_LIMITS.message)
  if (!text) return bad(`Pesan wajib diisi, paling banyak ${COMM_LIMITS.message} karakter.`)
  const replyToId = optionalId(body.replyToId)
  if (replyToId === undefined) return bad('Pesan yang dibalas tidak valid.')
  const mentions = body.mentions === undefined ? [] : idList(body.mentions, 50)
  if (!mentions) return bad('Sebutan tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { text, replyToId, mentions, ...(clientId ? { clientId } : {}) }
}

/** The caption and options sent with a file or voice note (multipart fields). */
export type MessageFileInput = { text: string; replyToId: number | null; voice: boolean }

export function messageFileInput(form: FormData): MessageFileInput | Failure {
  const caption = form.get('text')
  const text = typeof caption === 'string' ? caption.trim() : ''
  if (text.length > COMM_LIMITS.message) return bad(`Keterangan paling banyak ${COMM_LIMITS.message} karakter.`)
  const reply = form.get('replyToId')
  const replyToId = reply === null || reply === '' ? null : positiveId(reply)
  if (replyToId === null && reply !== null && reply !== '') return bad('Pesan yang dibalas tidak valid.')
  return { text, replyToId, voice: form.get('voice') === '1' }
}

/** "Jadikan tugas": a card from a message. */
export type MessageTaskInput = { listId: number; name: string; memberIds: number[]; dueAt: number | null; clientId?: string }

export function messageTaskInput(body: Record<string, unknown>): MessageTaskInput | Failure {
  const listId = positiveId(body.listId)
  if (!listId) return bad('Pilih list tujuan.')
  const name = textOf(body.name, 200)
  if (!name) return bad('Nama tugas wajib diisi, paling banyak 200 karakter.')
  const memberIds = body.memberIds === undefined ? [] : idList(body.memberIds)
  if (!memberIds) return bad('Anggota tidak valid.')
  const dueAt = body.dueAt === undefined || body.dueAt === null ? null : typeof body.dueAt === 'number' && Number.isFinite(body.dueAt) && body.dueAt > 0 ? Math.round(body.dueAt) : undefined
  if (dueAt === undefined) return bad('Tenggat tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { listId, name, memberIds, dueAt, ...(clientId ? { clientId } : {}) }
}

// ---- Announcements ----

export type PostClose = { kind: 'never' } | { kind: 'days'; days: number } | { kind: 'date'; at: number }

export type PostInput = {
  clientId?: string
  roomId: number
  title: string
  body: RichText
  close: PostClose
  /** null: everyone in the room. */
  recipientIds: number[] | null
  secret: boolean
  sourceMessageId: number | null
}

function postClose(value: unknown): PostClose | null {
  if (value === undefined || value === null) return { kind: 'never' }
  if (typeof value !== 'object') return null
  const close = value as Record<string, unknown>
  if (close.kind === 'never') return { kind: 'never' }
  if (close.kind === 'days' && Number.isInteger(close.days) && (close.days as number) >= 1 && (close.days as number) <= COMM_LIMITS.closeDays) return { kind: 'days', days: close.days as number }
  if (close.kind === 'date' && typeof close.at === 'number' && Number.isFinite(close.at) && close.at > 0) return { kind: 'date', at: Math.round(close.at) }
  return null
}

export function postInput(body: Record<string, unknown>): PostInput | Failure {
  const roomId = positiveId(body.roomId)
  if (!roomId) return bad('Pilih ruang.')
  const title = textOf(body.title, COMM_LIMITS.postTitle)
  if (!title) return bad(`Judul wajib diisi, paling banyak ${COMM_LIMITS.postTitle} karakter.`)
  const rich = body.body === undefined || body.body === null ? { doc: null, text: '', mentions: [] } : parseRich(body.body, COMM_LIMITS.postBody)
  if (!rich) return bad('Isi pengumuman tidak valid.')
  const close = postClose(body.close)
  if (!close) return bad('Waktu selesai tidak valid.')
  const recipientIds = body.recipientIds === undefined || body.recipientIds === null ? null : idList(body.recipientIds, 500)
  if (body.recipientIds !== undefined && body.recipientIds !== null && !recipientIds) return bad('Penerima tidak valid.')
  if (recipientIds && !recipientIds.length) return bad('Pilih paling sedikit satu penerima.')
  const sourceMessageId = optionalId(body.sourceMessageId)
  if (sourceMessageId === undefined) return bad('Pesan asal tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { roomId, title, body: rich, close, recipientIds, secret: body.secret === true, sourceMessageId, clientId }
}

export type PostChange = { title?: string; body?: RichText; close?: PostClose; recipientIds?: number[]; secret?: boolean; closed?: boolean; archived?: boolean }

export function postChange(body: Record<string, unknown>): PostChange | Failure {
  const change: PostChange = {}
  if (body.title !== undefined) {
    const title = textOf(body.title, COMM_LIMITS.postTitle)
    if (!title) return bad(`Judul wajib diisi, paling banyak ${COMM_LIMITS.postTitle} karakter.`)
    change.title = title
  }
  if (body.body !== undefined) {
    const rich = parseRich(body.body, COMM_LIMITS.postBody)
    if (!rich) return bad('Isi pengumuman tidak valid.')
    change.body = rich
  }
  if (body.close !== undefined) {
    const close = postClose(body.close)
    if (!close) return bad('Waktu selesai tidak valid.')
    change.close = close
  }
  if (body.recipientIds !== undefined) {
    const ids = idList(body.recipientIds, 500)
    if (!ids?.length) return bad('Pilih paling sedikit satu penerima.')
    change.recipientIds = ids
  }
  for (const key of ['secret', 'closed', 'archived'] as const) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'boolean') return bad('Perubahan tidak valid.')
    change[key] = body[key] as boolean
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type PostSummary = {
  id: number
  roomId: number
  title: string
  author: { id: number; fullName: string } | null
  createdAt: number
  recipients: number
  comments: number
  secret: boolean
  /** Active, or finished (closed by hand or by its date). */
  closed: boolean
  closesAt: number | null
  archived: boolean
  /** I am a recipient and have not opened it. */
  unread: boolean
}

export type PostDetail = PostSummary & {
  body: RichDoc | null
  files: FileInfo[]
  cheers: CheerSummary[]
  /** Recipients and whether each has read it ("Diterima oleh N anggota"). */
  readers: { id: number; fullName: string; readAt: number | null }[]
  recipientIds: number[]
  sourceMessageId: number | null
  allowed: { edit: boolean; comment: boolean }
}

// ---- Documents and files ----

export type DocInput = { roomId: number; folderId: number | null; title: string; body: RichText; secret: boolean; clientId?: string }

export function docInput(body: Record<string, unknown>): DocInput | Failure {
  const roomId = positiveId(body.roomId)
  if (!roomId) return bad('Pilih ruang.')
  const folderId = optionalId(body.folderId)
  if (folderId === undefined) return bad('Folder tidak valid.')
  const title = textOf(body.title, COMM_LIMITS.docTitle)
  if (!title) return bad(`Judul wajib diisi, paling banyak ${COMM_LIMITS.docTitle} karakter.`)
  const rich = body.body === undefined || body.body === null ? { doc: null, text: '', mentions: [] } : parseRich(body.body, COMM_LIMITS.docBody)
  if (!rich) return bad('Isi dokumen tidak valid.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { roomId, folderId, title, body: rich, secret: body.secret === true, clientId }
}

export type DocChange = { title?: string; body?: RichText; folderId?: number | null; secret?: boolean; archived?: boolean }

export function docChange(body: Record<string, unknown>): DocChange | Failure {
  const change: DocChange = {}
  if (body.title !== undefined) {
    const title = textOf(body.title, COMM_LIMITS.docTitle)
    if (!title) return bad(`Judul wajib diisi, paling banyak ${COMM_LIMITS.docTitle} karakter.`)
    change.title = title
  }
  if (body.body !== undefined) {
    const rich = body.body === null ? { doc: null, text: '', mentions: [] } : parseRich(body.body, COMM_LIMITS.docBody)
    if (!rich) return bad('Isi dokumen tidak valid.')
    change.body = rich
  }
  if (body.folderId !== undefined) {
    const folderId = optionalId(body.folderId)
    if (folderId === undefined) return bad('Folder tidak valid.')
    change.folderId = folderId
  }
  for (const key of ['secret', 'archived'] as const) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'boolean') return bad('Perubahan tidak valid.')
    change[key] = body[key] as boolean
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type FolderInput = { roomId: number; parentId: number | null; name: string; clientId?: string }

export function folderInput(body: Record<string, unknown>): FolderInput | Failure {
  const roomId = positiveId(body.roomId)
  if (!roomId) return bad('Pilih ruang.')
  const parentId = optionalId(body.parentId)
  if (parentId === undefined) return bad('Folder induk tidak valid.')
  const name = textOf(body.name, COMM_LIMITS.folderName)
  if (!name) return bad(`Nama folder wajib diisi, paling banyak ${COMM_LIMITS.folderName} karakter.`)
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { roomId, parentId, name, clientId }
}

export type FolderChange = { name?: string; parentId?: number | null; archived?: boolean }

export function folderChange(body: Record<string, unknown>): FolderChange | Failure {
  const change: FolderChange = {}
  if (body.name !== undefined) {
    const name = textOf(body.name, COMM_LIMITS.folderName)
    if (!name) return bad(`Nama folder wajib diisi, paling banyak ${COMM_LIMITS.folderName} karakter.`)
    change.name = name
  }
  if (body.parentId !== undefined) {
    const parentId = optionalId(body.parentId)
    if (parentId === undefined) return bad('Folder induk tidak valid.')
    change.parentId = parentId
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== 'boolean') return bad('Perubahan tidak valid.')
    change.archived = body.archived
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export type DocEntry =
  | { type: 'folder'; id: number; name: string; updatedAt: number; items: number; clientId?: string }
  | { type: 'doc'; id: number; name: string; updatedAt: number; secret: boolean; author: string | null }
  | { type: 'file'; id: number; name: string; updatedAt: number; file: FileInfo }

export type FolderPage = {
  roomId: number
  folder: { id: number; name: string; parentId: number | null } | null
  /** From the root to the folder's parent. */
  path: { id: number; name: string }[]
  entries: DocEntry[]
  allowed: { create: boolean }
}

export type DocDetail = {
  id: number
  roomId: number
  folderId: number | null
  title: string
  body: RichDoc | null
  secret: boolean
  author: { id: number; fullName: string } | null
  updatedBy: string | null
  createdAt: number
  updatedAt: number
  archived: boolean
  files: FileInfo[]
  cheers: CheerSummary[]
  seenBy: { id: number; fullName: string; at: number }[]
  path: { id: number; name: string }[]
  allowed: { edit: boolean; comment: boolean }
}

export type DocVersion = { id: number; title: string; savedBy: string | null; savedAt: number }

// ---- Notifications ----

export const NOTIFICATION_LABELS: Record<NotificationKind, string> = {
  assigned: 'Ditugaskan ke tugas atau item ceklis',
  mention: 'Disebut (@nama)',
  comment: 'Komentar di tugas, pengumuman, atau dokumenmu',
  reply: 'Balasan untuk komentarmu',
  cheer: 'Cheers untukmu',
  direct: 'Pesan pribadi baru',
  post: 'Pengumuman untukmu',
  room: 'Ditambahkan ke ruang',
  event: 'Diundang ke jadwal',
  event_reminder: 'Pengingat jadwal',
  checkin: 'Pertanyaan rutin yang menunggu jawaban',
  due: 'Tugas akan dimulai, mendekati tenggat, atau terlambat',
}

export type Notification = {
  id: number
  kind: NotificationKind
  actor: { id: number; fullName: string } | null
  /** One line: "Budi menyebutmu di *Pengadaan material*". */
  text: string
  link: string
  roomName: string | null
  createdAt: number
  read: boolean
}

export type NotificationPage = { items: Notification[]; unread: number; hasMore: boolean; through: number }

// ---- Beranda ----

/** Where an inline "Balas" goes: a comment thread (or a new comment) on an item, or a chat. */
export type ReplyTarget =
  | { type: 'comment'; targetType: 'card' | 'post' | 'doc' | 'event' | 'checkin_answer'; targetId: number; parentId: number | null; occurrenceAt?: number | null }
  | { type: 'message'; conversationId: number; messageId: number }

/** A mention or a reply to my comment that I have not answered. */
export type HomeMention = { notificationId: number; kind: 'mention' | 'reply'; text: string; quote: string; link: string; at: number; reply: ReplyTarget | null }

export type HomePost = { id: number; roomId: number; roomName: string; title: string; author: string | null; link: string; cheered: boolean }

/** A check-in round waiting for my answer. */
export type HomeRound = { checkinId: number; roomId: number; roomName: string; question: string; roundId: number; opensAt: number }

/** An invitation to an event I have not opened. */
export type HomeInvite = { notificationId: number; text: string; link: string; at: number }

/** Beranda's sources besides tasks (those come from Tugas Saya's query). */
export type HomeFeed = {
  mentions: HomeMention[]
  posts: HomePost[]
  chats: ConversationSummary[]
  rounds: HomeRound[]
  /** My events today that have not ended. */
  events: EventOccurrence[]
  invites: HomeInvite[]
  /** Leaders: overdue cards of other people in the rooms they are in (SPEC "A leader's week"). */
  teamOverdue: TeamCard[]
}

/** A card of someone else, for a leader. */
export type TeamCard = { id: number; name: string; roomId: number; roomName: string; dueAt: number | null; owners: string[] }

/** "Rencana minggu ini" (leaders): each member of my rooms with their open cards due this week, and how many are late. */
export type WeekPlan = {
  from: string
  to: string
  rooms: {
    id: number
    name: string
    people: { id: number; fullName: string; week: { id: number; name: string; dueAt: number }[]; overdue: number }[]
  }[]
}

/** The ids of a mark-read call. */
export type ReadSelection = number[] | 'all' | { through: number }
export function notificationIds(body: Record<string, unknown>): ReadSelection | Failure {
  if (body.all === true) {
    if (body.through === undefined) return 'all'
    const through = positiveId(body.through)
    return through ? { through } : bad('Batas notifikasi tidak valid.')
  }
  const ids = idList(body.ids, 200)
  return ids?.length ? ids : bad('Pilih notifikasi.')
}

export { NOTIFICATION_KINDS, type NotificationKind }

// ---- Ringkasan ----

/** A room's summary: the latest of each enabled feature. */
export type RoomOverview = {
  cards: { id: number; name: string; listName: string; dueAt: number | null; completeType: 'todo' | 'done' | 'blocked' }[]
  openCards: number
  lastMessage: { authorName: string | null; text: string; at: number } | null
  unreadChat: number
  post: PostSummary | null
  docs: { type: 'doc' | 'file'; id: number; name: string; updatedAt: number }[]
  nextEvent: EventOccurrence | null
  checkin: CheckinSummary | null
}
