// Invitations: a link per person (/gabung/<token>) that an admin or manager shares through WhatsApp or copies. Only
// the token's hash is stored, so a link is shown once (when made or resent). Joining creates the account with the
// invitation's role, puts the person in HQ and the invitation's rooms, and ends the invitation. Runs inside the
// Durable Object.
import { validPassword, hashPassword } from '@/features/auth/server'
import { APP_NAME, PASSWORD_MIN } from '@/app.config'
import { enqueueMail, mailEnabled, mailStatus } from '@/features/mail/server'
import { can, canSeeRoom, effectiveRole, invitableRoles, isOverrideRole, makesAdmin, ROLE_LABELS, starterRole, type CompanyRole } from './access'
import { fullNameValue, invitationLine, type CreateInvitationsResult, type Failure, type Invitation, type InvitationInput, type InvitationPreview, type InvitationStatus, type IssuedInvitation, type Ok } from './contract'
import { confirmPlan, type OwnPassword } from './own-password'
import { personOf, type Person } from './person'
import { changed } from './realtime'
import { timeZoneOf } from './members'
import { hqId, joinRoom } from './rooms'
import { newToken, tokenHash } from './tokens'
import { isSampleMode } from './sample'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

type InvitationRow = {
  id: number; email: string; full_name: string; role: CompanyRole; room_ids: string; invited_by: number | null
  inviter: string | null; created_at: number; expires_at: number; accepted_at: number | null; revoked_at: number | null
}

const DAY = 24 * 60 * 60 * 1000
/** Answer to inviting while sample data is there. */
const SAMPLE_HOLD: Failure = { error: 'Hapus data contoh dulu sebelum mengundang tim.', status: 409 }
const forbidden: Failure = { error: 'Kamu tidak punya akses untuk mengundang orang.', status: 403 }
const notFound: Failure = { error: 'Undangan tidak ditemukan.', status: 404 }

const SELECT = `SELECT i.*, m.full_name AS inviter FROM rt_invitations i LEFT JOIN rt_members m ON m.user_id = i.invited_by`

export const linkTo = (origin: string, token: string) => new URL(`/gabung/${token}`, origin).toString()

function statusOf(row: InvitationRow, now = Date.now()): InvitationStatus {
  if (row.accepted_at !== null) return 'accepted'
  if (row.revoked_at !== null) return 'revoked'
  return row.expires_at <= now ? 'expired' : 'pending'
}

function roomNames(sql: SqlStorage, ids: number[]) {
  if (!ids.length) return []
  return sql.exec<{ id: number; name: string }>(`SELECT id, name FROM rt_rooms WHERE id IN (${ids.map(() => '?').join(', ')}) AND archived_at IS NULL
    ORDER BY name COLLATE NOCASE`, ...ids).toArray().map(row => ({ id: row.id, name: row.name }))
}

const mailRef = (id: number) => `ruangtim:invitation:${id}`

function invitationOf(sql: SqlStorage, row: InvitationRow): Invitation {
  const mail = mailStatus(sql, mailRef(row.id))
  return {
    mail: mail && { status: mail.status, error: mail.lastError },
    id: row.id, email: row.email, fullName: row.full_name, role: row.role, rooms: roomNames(sql, JSON.parse(row.room_ids) as number[]),
    invitedBy: row.inviter ?? 'Mantan anggota', createdAt: row.created_at, expiresAt: row.expires_at, status: statusOf(row),
  }
}

const inviteDays = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.inviteDays'").toArray()[0]
  const days = row ? Number(JSON.parse(row.value)) : 7
  return Number.isInteger(days) && days >= 1 && days <= 30 ? days : 7
}

/**
 * Queues the invitation email for a new link, in the transaction that made it (`mail` plugin; the alarm delivers it).
 * The link is in the body, so the outbox keeps it until it is sent; the outbox is left out of backups.
 */
function queueInvitationMail(sql: SqlStorage, invitation: IssuedInvitation) {
  const company = companyOf(sql, APP_NAME)
  const until = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: timeZoneOf(sql) }).format(invitation.expiresAt)
  const rooms = invitation.rooms.map(room => room.name)
  const text = [
    invitation.fullName ? `Halo ${invitation.fullName},` : 'Halo,',
    '',
    `${invitation.invitedBy} mengundangmu ke ruang kerja ${company} sebagai ${ROLE_LABELS[invitation.role]}.`,
    ...(rooms.length ? [`Kamu juga langsung masuk ke ruang: ${rooms.join(', ')}.`] : []),
    '',
    `Buka tautan ini untuk bergabung (berlaku sampai ${until}):`,
    invitation.link,
    '',
    `Tautan ini khusus untuk ${invitation.email}. Jika kamu tidak mengenal pengundangnya, abaikan email ini.`,
  ].join('\n')
  enqueueMail(sql, { to: invitation.email, subject: `Undangan bergabung ke ${company}`, text, ref: mailRef(invitation.id) })
}

/**
 * Whether `person` may add people to room `roomId`: they see it and their effective role there manages members.
 * HQ is left out: everyone joins it anyway.
 */
function mayAddTo(sql: SqlStorage, person: Person, roomId: number): boolean {
  const room = sql.exec<{ kind: string; archived_at: number | null; member: number; room_role: string | null }>(`SELECT r.kind, r.archived_at,
    (rm.user_id IS NOT NULL) AS member, rm.role AS room_role FROM rt_rooms r
    LEFT JOIN rt_room_members rm ON rm.room_id = r.id AND rm.user_id = ? WHERE r.id = ?`, person.id, roomId).toArray()[0]
  if (!room || room.kind === 'hq' || room.archived_at !== null || !canSeeRoom(person.role, room.member === 1)) return false
  return can(effectiveRole(person.role, isOverrideRole(room.room_role) ? room.room_role : null), 'room.members')
}

/** Who may see and change an invitation: Super User and Administrator all of them, a Manager the ones they sent. */
const mayHandle = (person: Person, row: InvitationRow) => can(person.role, 'members.manage') || (can(person.role, 'company.invite') && row.invited_by === person.id)

/**
 * One invitation per line (an email with an optional name). Lines without an email, repeated emails, and emails that
 * already have an account are skipped and reported. An earlier open invitation to the same email is revoked. A link for
 * an Administrator opens an admin account to whoever holds it, so making one asks for the acting admin's own password
 * (own-password.ts).
 */
export async function createInvitations(storage: Storage, pepper: string, userId: number, own: OwnPassword, origin: string, input: InvitationInput): Promise<CreateInvitationsResult | Failure> {
  const checked = await confirmPlan(storage, pepper, own, () => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.invite')) return forbidden
    if (!invitableRoles(person.role).includes(input.role)) return { error: 'Kamu tidak bisa mengundang dengan peran ini.', status: 403 }
    if (input.roomIds.some(id => !mayAddTo(storage.sql, person, id))) return { error: 'Ada ruang yang tidak bisa kamu tambahi anggota.', status: 403 }
    // Real people never join sample data: removing it would remove them too.
    if (isSampleMode(storage.sql)) return SAMPLE_HOLD
    return { person, opensAdmin: makesAdmin(null, input.role) }
  })
  if ('error' in checked) return checked
  const tokens = await Promise.all(input.lines.map(() => newToken()))
  return storage.transactionSync(() => {
    const plan = checked()
    if ('error' in plan) return plan
    const { person } = plan
    const now = Date.now()
    const expiresAt = now + inviteDays(storage.sql) * DAY
    const result: CreateInvitationsResult = { created: [], skipped: [] }
    const sendEmail = input.sendEmail && mailEnabled(storage.sql)
    const seen = new Set<string>()
    input.lines.forEach((line, index) => {
      const parsed = invitationLine(line)
      if (!parsed) return result.skipped.push({ line, reason: 'Tidak ada email yang valid.' })
      if (seen.has(parsed.email)) return result.skipped.push({ line, reason: 'Email ini sudah ada di daftar.' })
      seen.add(parsed.email)
      if (storage.sql.exec('SELECT 1 FROM users WHERE email = ?', parsed.email).toArray().length) {
        return result.skipped.push({ line, reason: 'Email ini sudah punya akun.' })
      }
      storage.sql.exec('UPDATE rt_invitations SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL', now, parsed.email)
      const token = tokens[index]!
      const row = storage.sql.exec<InvitationRow>(`INSERT INTO rt_invitations (token_hash, email, full_name, role, room_ids, invited_by, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`, token.hash, parsed.email, parsed.fullName, input.role, JSON.stringify(input.roomIds), person.id, now, expiresAt).one()
      const issued: IssuedInvitation = { ...invitationOf(storage.sql, { ...row, inviter: person.fullName }), link: linkTo(origin, token.raw) }
      if (sendEmail) {
        queueInvitationMail(storage.sql, issued)
        issued.mail = { status: 'pending', error: null }
      }
      result.created.push(issued)
    })
    return result
  })
}

/** Open and expired invitations (not joined, not revoked), newest first. */
export function listInvitations(storage: Storage, userId: number): Invitation[] | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.invite')) return forbidden
    return storage.sql.exec<InvitationRow>(`${SELECT} WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC, i.id DESC LIMIT 200`).toArray()
      .filter(row => mayHandle(person, row))
      .map(row => invitationOf(storage.sql, row))
  })
}

function handled(sql: SqlStorage, person: Person, id: number): InvitationRow | Failure {
  const row = sql.exec<InvitationRow>(`${SELECT} WHERE i.id = ?`, id).toArray()[0]
  if (!row || !mayHandle(person, row)) return notFound
  if (row.accepted_at !== null || row.revoked_at !== null) return { error: 'Undangan ini sudah tidak berlaku.', status: 409 }
  return row
}

export function revokeInvitation(storage: Storage, userId: number, id: number): Ok | Failure {
  return storage.transactionSync(() => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.invite')) return forbidden
    const row = handled(storage.sql, person, id)
    if ('error' in row) return row
    storage.sql.exec('UPDATE rt_invitations SET revoked_at = ? WHERE id = ?', Date.now(), id)
    return { success: true }
  })
}

/**
 * A new link (the old one stops working) and a new expiry. With `sendEmail`, also emailed when mail is set up. The same
 * limits as a new invitation: a role one may give, and one's own password for an Administrator.
 */
export async function resendInvitation(storage: Storage, pepper: string, userId: number, own: OwnPassword, origin: string, id: number, sendEmail = false): Promise<IssuedInvitation | Failure> {
  const checked = await confirmPlan(storage, pepper, own, () => {
    const person = personOf(storage.sql, userId)
    if ('error' in person) return person
    if (!can(person.role, 'company.invite')) return forbidden
    const row = handled(storage.sql, person, id)
    if ('error' in row) return row
    // Somebody demoted to Manager still handles the invitations they sent before, but gives no role above their own.
    if (!invitableRoles(person.role).includes(row.role)) return { error: 'Kamu tidak bisa mengundang dengan peran ini.', status: 403 }
    return { row, opensAdmin: makesAdmin(null, row.role) }
  })
  if ('error' in checked) return checked
  const token = await newToken()
  return storage.transactionSync(() => {
    const plan = checked()
    if ('error' in plan) return plan
    const { row } = plan
    const expiresAt = Date.now() + inviteDays(storage.sql) * DAY
    storage.sql.exec('UPDATE rt_invitations SET token_hash = ?, expires_at = ? WHERE id = ?', token.hash, expiresAt, id)
    const issued: IssuedInvitation = { ...invitationOf(storage.sql, { ...row, expires_at: expiresAt }), link: linkTo(origin, token.raw) }
    if (sendEmail && mailEnabled(storage.sql)) {
      queueInvitationMail(storage.sql, issued)
      issued.mail = { status: 'pending', error: null }
    }
    return issued
  })
}

const companyOf = (sql: SqlStorage, appName: string) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'site.title'").toArray()[0]
  return row ? JSON.parse(row.value) as string : appName
}

/** What /gabung/<token> shows. An unknown token answers 404; a used, revoked, or expired one says so. */
export async function previewInvitation(storage: Storage, token: unknown, appName: string): Promise<InvitationPreview | Failure> {
  const hash = await tokenHash(token)
  if (!hash) return notFound
  return storage.transactionSync(() => {
    const row = storage.sql.exec<InvitationRow>(`${SELECT} WHERE i.token_hash = ?`, hash).toArray()[0]
    if (!row) return notFound
    const invitation = invitationOf(storage.sql, row)
    return {
      company: companyOf(storage.sql, appName), invitedBy: invitation.invitedBy, email: row.email, fullName: row.full_name, role: row.role,
      rooms: invitation.rooms.map(room => room.name), status: invitation.status,
      hasAccount: storage.sql.exec('SELECT 1 FROM users WHERE email = ?', row.email).toArray().length > 0,
    }
  })
}

/**
 * Joins through an invitation: creates the account (the person then signs in with the starter's login), puts them in
 * HQ and the invitation's rooms that still exist, and ends the invitation. Returns the room to open first.
 */
export async function acceptInvitation(storage: Storage, pepper: string, token: unknown, fullNameInput: unknown, password: unknown): Promise<{ email: string; roomId: number } | Failure> {
  const fullName = fullNameValue(fullNameInput)
  if (!fullName) return { error: 'Isi nama lengkapmu.', status: 400 }
  if (!validPassword(password)) return { error: `Kata sandi harus ${PASSWORD_MIN}–128 karakter.`, status: 400 }
  const hash = await tokenHash(token)
  if (!hash) return notFound
  const passwordHash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const row = storage.sql.exec<InvitationRow>(`${SELECT} WHERE i.token_hash = ?`, hash).toArray()[0]
    if (!row) return notFound
    const status = statusOf(row)
    if (status !== 'pending') return { error: status === 'expired' ? 'Tautan undangan ini sudah kedaluwarsa.' : 'Tautan undangan ini sudah tidak berlaku.', status: 410 }
    if (storage.sql.exec('SELECT 1 FROM users WHERE email = ?', row.email).toArray().length) {
      return { error: 'Email ini sudah punya akun. Silakan masuk.', status: 409 }
    }
    const now = Date.now()
    const user = storage.sql.exec<{ id: number }>(`INSERT INTO users (username, email, password_hash, role, must_change_password, active, created_at)
      VALUES (?, ?, ?, ?, 0, 1, ?) RETURNING id`, crypto.randomUUID(), row.email, passwordHash, starterRole(row.role), new Date(now).toISOString()).one()
    storage.sql.exec('INSERT INTO rt_members (user_id, full_name, role, joined_at) VALUES (?, ?, ?, ?)', user.id, fullName, row.role, now)
    const hq = hqId(storage.sql)
    joinRoom(storage.sql, hq, user.id, now)
    const rooms = roomNames(storage.sql, JSON.parse(row.room_ids) as number[])
    for (const room of rooms) joinRoom(storage.sql, room.id, user.id, now)
    storage.sql.exec('UPDATE rt_invitations SET accepted_at = ?, accepted_user_id = ? WHERE id = ?', now, user.id, row.id)
    changed(storage.sql, { t: 'people' })
    for (const roomId of [hq, ...rooms.map(room => room.id)]) changed(storage.sql, { t: 'room', roomId, what: 'room' })
    const first = (JSON.parse(row.room_ids) as number[]).find(id => rooms.some(room => room.id === id))
    return { email: row.email, roomId: first ?? hq }
  })
}
