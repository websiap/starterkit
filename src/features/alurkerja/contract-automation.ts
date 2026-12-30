// Phase 5 contract: schedules, public links, bulk starts, API keys, and webhooks. Shared by the browser, the routes, and
// the Durable Object; pure TypeScript.

import { parsePrincipalRef, type FormFieldWidgetV1, type PrincipalRef, type RunValues } from './contract'

type Parsed<T> = { ok: true; data: T } | { ok: false; error: string }
type Raw = Record<string, unknown>

const isObject = (value: unknown): value is Raw => !!value && typeof value === 'object' && !Array.isArray(value)
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

function parseRoleMap(raw: unknown): Record<string, PrincipalRef> | null {
  if (raw === undefined || raw === null) return {}
  if (!isObject(raw)) return null
  const out: Record<string, PrincipalRef> = {}
  for (const [key, value] of Object.entries(raw)) {
    const ref = parsePrincipalRef(value)
    if (!ref || !/^[a-zA-Z0-9_-]{1,64}$/.test(key)) return null
    out[key] = ref
  }
  return out
}

/** A real calendar day written as `YYYY-MM-DD`. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// --- Schedules ---

export type ScheduleUnit = 'day' | 'week' | 'month'

/** Every `every` days, weeks (on `weekdays`, 0 = Sunday), or months (on `monthDay`, or its last day), from `startDate`. */
export type ScheduleRule = {
  unit: ScheduleUnit
  every: number
  weekdays: number[]
  monthDay: number
  /** `HH:MM` in the organization's timezone. */
  time: string
  startDate: string
}

export const MAX_EVERY: Record<ScheduleUnit, number> = { day: 365, week: 52, month: 24 }

export type ScheduleInput = {
  workflowId: number
  /** Title of the runs; `{{tanggal}}` becomes the day the run starts. Empty: the workflow's title and the day. */
  title: string
  roleMap: Record<string, PrincipalRef>
  rule: ScheduleRule
  active: boolean
}

export type Schedule = ScheduleInput & {
  id: number
  workflowTitle: string
  workflowEmoji: string
  ownerId: number
  ownerName: string
  nextRunAt: number | null
  lastRunAt: number | null
  lastRunId: number | null
  lastError: string | null
}

export const WEEKDAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']

export function describeRule(rule: ScheduleRule): string {
  const every = rule.every > 1
  if (rule.unit === 'day') return `${every ? `Setiap ${rule.every} hari` : 'Setiap hari'} pukul ${rule.time}`
  if (rule.unit === 'week') {
    const days = [...rule.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_LABELS[d]).join(', ')
    return `${every ? `Setiap ${rule.every} minggu` : 'Setiap minggu'} (${days}) pukul ${rule.time}`
  }
  return `${every ? `Setiap ${rule.every} bulan` : 'Setiap bulan'} tanggal ${rule.monthDay} pukul ${rule.time}`
}

export function parseScheduleInput(body: unknown): Parsed<ScheduleInput> {
  const bad = (error: string) => ({ ok: false as const, error })
  if (!isObject(body) || !isId(body.workflowId)) return bad('Pilih alur kerja untuk jadwal ini.')
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (title.length > 160) return bad('Judul eksekusi maksimal 160 karakter.')
  const roleMap = parseRoleMap(body.roleMap)
  if (!roleMap) return bad('Penugasan peran tidak valid.')

  const rule = body.rule
  if (!isObject(rule) || (rule.unit !== 'day' && rule.unit !== 'week' && rule.unit !== 'month')) return bad('Pola jadwal tidak valid.')
  const unit = rule.unit
  if (!isInt(rule.every, 1, MAX_EVERY[unit])) return bad(`Jarak pengulangan harus 1 sampai ${MAX_EVERY[unit]}.`)
  if (typeof rule.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) return bad('Jam harus berformat JJ:MM.')
  if (!isIsoDate(rule.startDate)) return bad('Tanggal mulai tidak valid.')
  const weekdays = Array.isArray(rule.weekdays) ? [...new Set(rule.weekdays)] : []
  if (!weekdays.every((d): d is number => isInt(d, 0, 6))) return bad('Hari tidak valid.')
  if (unit === 'week' && !weekdays.length) return bad('Pilih minimal satu hari.')
  const monthDay = rule.monthDay ?? 1
  if (!isInt(monthDay, 1, 31)) return bad('Tanggal dalam bulan harus 1 sampai 31.')

  return {
    ok: true,
    data: {
      workflowId: body.workflowId,
      title,
      roleMap,
      rule: { unit, every: rule.every, weekdays, monthDay, time: rule.time, startDate: rule.startDate },
      active: body.active !== false,
    },
  }
}

// --- Public links and incoming triggers ---

export const LINK_KINDS = ['form', 'hook', 'task'] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export type LinkInput = {
  kind: LinkKind
  label: string
  workflowId?: number
  runId?: number
  taskKey?: string
  /** Last day the link works (organization's timezone), or null. */
  expiresOn: string | null
}

export type ShareLink = {
  id: number
  kind: LinkKind
  label: string
  workflowId: number
  workflowTitle: string
  runId: number | null
  runTitle: string | null
  taskKey: string | null
  createdByName: string
  createdAt: number
  expiresAt: number | null
  revokedAt: number | null
  useCount: number
  lastUsedAt: number | null
}

/** A new secret is in an answer once, right after it was made: only its hash is stored. */
export type NewLink = { link: ShareLink; url: string }

export function parseLinkInput(body: unknown): Parsed<LinkInput> {
  const bad = (error: string) => ({ ok: false as const, error })
  if (!isObject(body) || !(LINK_KINDS as readonly unknown[]).includes(body.kind)) return bad('Jenis tautan tidak valid.')
  const kind = body.kind as LinkKind
  const label = typeof body.label === 'string' ? body.label.trim() : ''
  if (label.length > 120) return bad('Nama tautan maksimal 120 karakter.')
  const expiresOn = body.expiresOn === undefined || body.expiresOn === null || body.expiresOn === '' ? null : body.expiresOn
  if (expiresOn !== null && !isIsoDate(expiresOn)) return bad('Tanggal kedaluwarsa tidak valid.')
  if (kind === 'task') {
    if (!isId(body.runId) || typeof body.taskKey !== 'string' || !body.taskKey || body.taskKey.length > 64) return bad('Pilih tugas yang akan dibagikan.')
    return { ok: true, data: { kind, label, runId: body.runId, taskKey: body.taskKey, expiresOn } }
  }
  if (!isId(body.workflowId)) return bad('Pilih alur kerja untuk tautan ini.')
  return { ok: true, data: { kind, label, workflowId: body.workflowId, expiresOn } }
}

/** Field types a person without an account can fill in: no uploads, no list of accounts, no hidden values. */
export const PUBLIC_FIELD_TYPES = ['short_text', 'long_text', 'email', 'website', 'date', 'numbers', 'dropdown', 'multi_choice'] as const

export type PublicForm = {
  title: string
  description: string
  /** Fields to show now, given `values`. */
  fields: FormFieldWidgetV1[]
  values: RunValues
}

export type PublicFormResult =
  | { status: 'open'; form: PublicForm; error?: string }
  | { status: 'done'; title: string }

// --- Run Multiple ---

export const BATCH_MAX_ROWS = 200
export const BATCH_FIELD_TYPES = [...PUBLIC_FIELD_TYPES, 'hidden'] as const
export type BatchRow = Record<string, string>
export type BatchInput = { workflowId: number; roleMap: Record<string, PrincipalRef>; rows: BatchRow[] }
export type BatchIssue = { row: number; field?: string; message: string }
/** Column of a bulk start that holds the run's title. No field key can have this name. */
export const BATCH_TITLE = '_title'

export function parseBatchInput(body: unknown): Parsed<BatchInput> {
  if (!isObject(body) || !isId(body.workflowId)) return { ok: false, error: 'Data eksekusi massal tidak valid.' }
  const roleMap = parseRoleMap(body.roleMap)
  if (!roleMap) return { ok: false, error: 'Penugasan peran tidak valid.' }
  if (!Array.isArray(body.rows) || !body.rows.length) return { ok: false, error: 'Tidak ada baris untuk dijalankan.' }
  if (body.rows.length > BATCH_MAX_ROWS) return { ok: false, error: `Maksimal ${BATCH_MAX_ROWS} baris sekali jalan.` }
  const rows: BatchRow[] = []
  for (const row of body.rows) {
    if (!isObject(row) || !Object.values(row).every((cell) => typeof cell === 'string')) return { ok: false, error: 'Baris eksekusi massal tidak valid.' }
    rows.push(row as BatchRow)
  }
  return { ok: true, data: { workflowId: body.workflowId, roleMap, rows } }
}

// --- API keys ---

export const API_SCOPES = ['read', 'write'] as const
export type ApiScope = (typeof API_SCOPES)[number]

export type ApiKey = {
  id: number
  name: string
  prefix: string
  scopes: ApiScope[]
  createdByName: string
  createdAt: number
  lastUsedAt: number | null
  revokedAt: number | null
}

export type ApiKeyInput = { name: string; write: boolean }

export function parseApiKeyInput(body: unknown): ApiKeyInput | null {
  if (!isObject(body)) return null
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  return name && name.length <= 80 ? { name, write: body.write === true } : null
}

// --- Outgoing webhooks ---

export const WEBHOOK_EVENTS = ['run.started', 'run.completed', 'task.completed', 'approval.approved', 'approval.rejected'] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export const WEBHOOK_EVENT_LABELS: Record<WebhookEvent | 'ping', string> = {
  'run.started': 'Eksekusi dimulai',
  'run.completed': 'Eksekusi selesai',
  'task.completed': 'Tugas selesai',
  'approval.approved': 'Persetujuan disetujui',
  'approval.rejected': 'Persetujuan ditolak',
  ping: 'Uji kirim',
}

export type Webhook = {
  id: number
  name: string
  url: string
  events: WebhookEvent[]
  active: boolean
  createdAt: number
}

export type WebhookInput = { name: string; url: string; events: WebhookEvent[]; active: boolean }

export type WebhookDelivery = {
  id: number
  webhookId: number
  event: WebhookEvent | 'ping'
  status: 'pending' | 'sent' | 'failed'
  attempts: number
  responseStatus: number | null
  lastError: string | null
  createdAt: number
  nextAttemptAt: number | null
}

const BLOCKED_HOST = /^(localhost|metadata|instance-data)$|\.(localhost|local|internal)$/

/** An https address on a public host name, or null. Addresses written as a number (IPv4, IPv6) are refused altogether. */
export function webhookUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  // `hostname` is normalized by the URL parser: 0x7f.1 and 2130706433 read as 127.0.0.1 here.
  const host = url.hostname.replace(/\.$/, '')
  if (url.protocol !== 'https:' || url.username || url.password) return null
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.') || BLOCKED_HOST.test(host)) return null
  return url.href
}

export function parseWebhookInput(body: unknown): Parsed<WebhookInput> {
  if (!isObject(body)) return { ok: false, error: 'Data webhook tidak valid.' }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) return { ok: false, error: 'Nama webhook wajib diisi (maksimal 80 karakter).' }
  const url = webhookUrl(body.url)
  if (!url) return { ok: false, error: 'Alamat tujuan webhook harus diawali https:// dan bisa dibuka dari internet.' }
  const events = WEBHOOK_EVENTS.filter((event) => Array.isArray(body.events) && body.events.includes(event))
  if (!events.length) return { ok: false, error: 'Pilih minimal satu kejadian.' }
  return { ok: true, data: { name, url, events, active: body.active !== false } }
}

// --- Telegram ---

export type TelegramBot = {
  botId: string
  username: string
  /** Address of this app when the bot was set up: links in messages start with it. */
  origin: string
  linked: number
  lastError: string | null
  lastErrorAt: number | null
}

/** The bot, and the name of the linked chat (null: not linked). */
export type TelegramLink = { bot: string; chat: string | null }

/** How long a link to connect a chat works. */
export const TELEGRAM_CODE_MINUTES = 15

/** What @BotFather gives: the bot's number, a colon, and a secret part. */
const BOT_TOKEN = /^(\d{1,20}):[A-Za-z0-9_-]{30,100}$/

export function parseBotToken(body: unknown): Parsed<{ token: string; botId: string }> {
  const token = isObject(body) && typeof body.token === 'string' ? body.token.trim() : ''
  const match = BOT_TOKEN.exec(token)
  return match
    ? { ok: true, data: { token, botId: match[1]! } }
    : { ok: false, error: 'Token bot tidak benar. Salin dari @BotFather; bentuknya 123456:ABC-DEF...' }
}
