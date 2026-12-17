// Types and input parsing shared by the routes, the server files, and the browser. Pure: no SQL, React, or Hono.
import { isCompanyRole, type CompanyRole, type OverrideRole } from './access'

export type Failure = { error: string; status: number }
export type Ok = { success: true }

/** Optional UUID used to correlate a text send and its retries. Null and malformed IDs are rejected. */
export function sendId(value: unknown): string | undefined | Failure {
  if (value === undefined) return undefined
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase() : { error: 'ID pengiriman tidak valid.', status: 400 }
}

/** Sizes and limits (SPEC "Server shape"). */
export const LIMITS = {
  fullName: 80,
  status: 120,
  roomName: 80,
  invitationsAtOnce: 15,
  invitationText: 15 * 340,
  /** Recently opened rooms kept per person; more than shown, because favorites and archived rooms are left out. */
  recentRooms: 20,
  recentRoomsShown: 5,
  tipId: 40,
  tipsSeen: 100,
} as const

export const ROOM_KINDS = ['hq', 'team', 'project'] as const
export type RoomKind = (typeof ROOM_KINDS)[number]
export const ROOM_KIND_LABELS: Record<RoomKind, string> = { hq: 'HQ', team: 'Tim', project: 'Proyek' }

/** The features a room can have, in tab order. */
export const FEATURES = ['summary', 'tasks', 'chat', 'posts', 'events', 'checkins', 'docs'] as const
export type Feature = (typeof FEATURES)[number]

/**
 * Shown wherever the company name, the short name, or the logo is edited: they become the installed app's name and
 * icon, which phones do not refresh reliably (Android after days, iOS never). Meant to be set once, before sharing.
 */
export const APP_IDENTITY_NOTE = 'Nama dan logo ini menjadi nama dan ikon aplikasi saat Ruang Tim dipasang di HP atau komputer. Atur sekali saat persiapan, sebelum tim mulai memasang aplikasinya: di Android perubahan baru muncul setelah beberapa hari, dan di iPhone/iPad aplikasi yang sudah terpasang tidak ikut berubah (harus dipasang ulang).'

/** The logo's PNG sizes, made in the browser from the uploaded image: `any` icons (transparent), `maskable` and
 * `apple` (on the chosen background, inside the safe zone). Stored in R2 as `company/logo-<name>.png`. */
export const LOGO_SIZES = { 'icon-192': 192, 'icon-512': 512, 'maskable-512': 512, 'apple-180': 180 } as const
export type LogoName = keyof typeof LOGO_SIZES
export const isLogoName = (value: string): value is LogoName => Object.hasOwn(LOGO_SIZES, value)

/** Time zones offered for the company (Indonesia's three). */
export const TIME_ZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' },
  { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' },
  { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' },
] as const

// ---- People ----

/** A person of the company, as Anggota and the room member pickers show them. */
export type Member = {
  id: number
  email: string
  fullName: string
  role: CompanyRole
  active: boolean
  /** A short line the person sets ("Cuti sampai Senin"). */
  status: string
  joinedAt: number
  lastActiveAt: number | null
  /** How many rooms besides HQ the person belongs to. */
  rooms: number
}

/** Kinds of notifications (SPEC "Notifications"); each can be turned off per person. */
export const NOTIFICATION_KINDS = ['assigned', 'mention', 'comment', 'reply', 'cheer', 'direct', 'post', 'room', 'event', 'event_reminder', 'checkin', 'due'] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export const TEXT_SIZES = ['small', 'normal', 'large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

/** The signed-in person's own settings (rt_user_prefs). */
export type Prefs = {
  favorites: number[]
  recent: number[]
  tipsSeen: string[]
  setupDismissed: boolean
  /** Quick create's last room and list. */
  lastCreate: { roomId: number; listId: number } | null
  /** Notification kinds turned off. */
  muted: NotificationKind[]
  /** Text size of chats. */
  textSize: TextSize
}
export const EMPTY_PREFS: Prefs = { favorites: [], recent: [], tipsSeen: [], setupDismissed: false, lastCreate: null, muted: [], textSize: 'normal' }

export type RoomSummary = {
  id: number; kind: RoomKind; name: string; color: string; member: boolean; archived: boolean
  /** The tab a link to the room opens. */
  defaultTab: 'summary' | 'tasks' | 'chat' | 'posts'
}

/** Everything the /app layout needs once: who I am, the company, and the rooms I can open. */
export type Me = {
  id: number
  email: string
  fullName: string
  role: CompanyRole
  status: string
  prefs: Prefs
  /** `people`: accounts in the company, deactivated ones included. */
  /** `mail`: an SMTP server is set up (Pengaturan > Email), so invitations can also go by email. */
  /** `sample`: the workspace holds sample data (sample.ts) until the owner removes it. */
  company: { name: string; timeZone: string; configured: boolean; people: number; mail: boolean; sample: boolean }
  rooms: RoomSummary[]
}

export type Room = RoomSummary & {
  description: string
  features: Feature[]
  /** My effective role in this room. */
  myRole: CompanyRole
  /** `role`: effective in this room; `roomRole`: the room's override, if any. */
  members: { id: number; fullName: string; role: CompanyRole; companyRole: CompanyRole; roomRole: OverrideRole | null }[]
  createdAt: number
  /** The room's chat. */
  conversationId: number | null
}

// ---- Invitations ----

export type InvitationStatus = 'pending' | 'expired' | 'accepted' | 'revoked'

export type Invitation = {
  id: number
  email: string
  fullName: string
  role: CompanyRole
  rooms: { id: number; name: string }[]
  invitedBy: string
  createdAt: number
  expiresAt: number
  status: InvitationStatus
  /** The invitation email of the latest link: null when none was sent. */
  mail: { status: 'pending' | 'sending' | 'sent' | 'failed'; error: string | null } | null
}

/** A new or resent invitation: its link is shown once (only its hash is stored). */
export type IssuedInvitation = Invitation & { link: string }

export type CreateInvitationsResult = {
  created: IssuedInvitation[]
  /** Lines that did not become an invitation, with the reason. */
  skipped: { line: string; reason: string }[]
}

/** What /gabung/<token> shows before the person joins. */
export type InvitationPreview = {
  company: string
  invitedBy: string
  email: string
  fullName: string
  role: CompanyRole
  rooms: string[]
  status: InvitationStatus
  /** The email already has an account: sign in instead. */
  hasAccount: boolean
}

// ---- Input parsing ----

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed.length <= max ? trimmed : null
}

/** A person's full name: 1–80 characters, spaces collapsed. */
export const fullNameValue = (value: unknown): string | null => {
  const name = text(value, LIMITS.fullName)
  return name ? name : null
}

export const positiveId = (value: unknown): number | null => {
  const id = typeof value === 'string' && /^\d{1,15}$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null
}

const EMAIL = /[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/

/**
 * One invitation line: an email, with an optional name before or after it ("Budi Santoso budi@x.co",
 * "Budi <budi@x.co>", "budi@x.co, Budi"). Null when the line has no email.
 */
export function invitationLine(line: string): { email: string; fullName: string } | null {
  const match = EMAIL.exec(line)
  if (!match) return null
  const email = match[0].toLowerCase()
  const fullName = (line.slice(0, match.index) + ' ' + line.slice(match.index + match[0].length))
    .replace(/[<>()[\],;:"'|-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIMITS.fullName)
  return { email, fullName }
}

/** `sendEmail`: also email each link (only when mail is set up). */
export type InvitationInput = { lines: string[]; role: CompanyRole; roomIds: number[]; sendEmail: boolean }

export function invitationInput(body: Record<string, unknown>): InvitationInput | Failure {
  if (typeof body.text !== 'string' || body.text.length > LIMITS.invitationText) return { error: 'Daftar email tidak valid.', status: 400 }
  const lines = body.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!lines.length) return { error: 'Tulis minimal satu email.', status: 400 }
  if (lines.length > LIMITS.invitationsAtOnce) return { error: `Paling banyak ${LIMITS.invitationsAtOnce} orang sekali undang.`, status: 400 }
  const role = body.role ?? 'member'
  if (!isCompanyRole(role) || role === 'owner') return { error: 'Peran tidak valid.', status: 400 }
  const rawRooms = body.roomIds ?? []
  if (!Array.isArray(rawRooms) || rawRooms.length > 50) return { error: 'Daftar ruang tidak valid.', status: 400 }
  const roomIds = rawRooms.map(positiveId)
  if (roomIds.some(id => id === null)) return { error: 'Daftar ruang tidak valid.', status: 400 }
  return { lines, role, roomIds: [...new Set(roomIds as number[])], sendEmail: body.sendEmail === true }
}

export type AcceptInput = { fullName: string; password: string }

export type ProfileInput = { fullName?: string; status?: string }

export function profileInput(body: Record<string, unknown>): ProfileInput | Failure {
  const result: ProfileInput = {}
  if ('fullName' in body) {
    const name = fullNameValue(body.fullName)
    if (!name) return { error: `Nama wajib diisi, paling banyak ${LIMITS.fullName} karakter.`, status: 400 }
    result.fullName = name
  }
  if ('status' in body) {
    const status = text(body.status, LIMITS.status)
    if (status === null) return { error: `Status paling banyak ${LIMITS.status} karakter.`, status: 400 }
    result.status = status
  }
  if (!Object.keys(result).length) return { error: 'Tidak ada perubahan.', status: 400 }
  return result
}

/** One change to my own settings. */
export type PrefsChange =
  | { tipSeen: string }
  | { favorite: { roomId: number; on: boolean } }
  | { opened: number }
  | { setupDismissed: boolean }
  | { lastCreate: { roomId: number; listId: number } }
  | { muted: NotificationKind[] }
  | { textSize: TextSize }

export function prefsChange(body: Record<string, unknown>): PrefsChange | Failure {
  if (typeof body.tipSeen === 'string' && /^[a-z0-9-]{1,40}$/.test(body.tipSeen)) return { tipSeen: body.tipSeen }
  if (body.favorite && typeof body.favorite === 'object') {
    const { roomId, on } = body.favorite as Record<string, unknown>
    const id = positiveId(roomId)
    if (id && typeof on === 'boolean') return { favorite: { roomId: id, on } }
  }
  if ('opened' in body) {
    const id = positiveId(body.opened)
    if (id) return { opened: id }
  }
  if (typeof body.setupDismissed === 'boolean') return { setupDismissed: body.setupDismissed }
  if (body.lastCreate && typeof body.lastCreate === 'object') {
    const { roomId, listId } = body.lastCreate as Record<string, unknown>
    const room = positiveId(roomId)
    const list = positiveId(listId)
    if (room && list) return { lastCreate: { roomId: room, listId: list } }
  }
  if (Array.isArray(body.muted) && body.muted.length <= NOTIFICATION_KINDS.length && body.muted.every(kind => NOTIFICATION_KINDS.includes(kind as NotificationKind))) {
    return { muted: [...new Set(body.muted as NotificationKind[])] }
  }
  if (TEXT_SIZES.includes(body.textSize as TextSize)) return { textSize: body.textSize as TextSize }
  return { error: 'Perubahan tidak valid.', status: 400 }
}

export type CompanyInput = { name: string; timeZone: string }

export function companyInput(body: Record<string, unknown>): CompanyInput | Failure {
  const name = text(body.name, LIMITS.roomName)
  if (!name) return { error: `Nama perusahaan wajib diisi, paling banyak ${LIMITS.roomName} karakter.`, status: 400 }
  if (!TIME_ZONES.some(zone => zone.value === body.timeZone)) return { error: 'Zona waktu tidak valid.', status: 400 }
  return { name, timeZone: body.timeZone as string }
}

export type MemberChange = { role?: CompanyRole; active?: boolean }

export function memberChange(body: Record<string, unknown>): MemberChange | Failure {
  const result: MemberChange = {}
  if ('role' in body) {
    if (!isCompanyRole(body.role) || body.role === 'owner') return { error: 'Peran tidak valid.', status: 400 }
    result.role = body.role
  }
  if ('active' in body) {
    if (typeof body.active !== 'boolean') return { error: 'Status aktif tidak valid.', status: 400 }
    result.active = body.active
  }
  if (!Object.keys(result).length) return { error: 'Tidak ada perubahan.', status: 400 }
  return result
}
