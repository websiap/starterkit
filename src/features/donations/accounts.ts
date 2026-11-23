// Accounts, parties and the signed-in actor (docs/donations/DESIGN.md §2). Runs inside the Durable Object.
//
// A party is the person or organization behind a login and outlives it (`user_id` becomes NULL when the login is
// deleted). Core roles stay `admin | member`; domain permissions (CS staff, fundraiser) are added in later slices and
// never widen the core role. Every operation re-reads the account from SQL: active, not forced to change its password.
import { addSession, clearAttemptKeys, hashPassword, insertAccount, reserveAttemptKeys, sessionHash, validPassword, verifyPassword } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import type { BankInput, DomainError, Profile, ProfileInput, Region, SignupInput } from './contract'
import { regionInput } from './contract'
import { mediaPath } from './files'
import { whatsappNumber } from './whatsapp'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/**
 * Who is acting. `cs` is the CS capability (a member's, never an admin's: an admin can do everything CS can).
 * Fundraiser enrollment is per campaign and arrives with phase 6.
 */
/** The profile's name is the account's display name too: the shell's sidebar and greetings read `users.display_name`,
 *  which would otherwise keep showing the login number. Marked custom, as the starter does for a name the user typed. */
function syncDisplayName(sql: SqlStorage, userId: number, name: string) {
  sql.exec('UPDATE users SET display_name = ?, display_name_custom = 1 WHERE id = ?', name.slice(0, 200), userId)
}

export type Actor = { userId: number; role: 'admin' | 'member'; name: string; partyId: number | null; cs: { canMarkPaid: boolean } | null }

/** The account behind a request, re-read from SQL, or null when it is gone, inactive or must change its password. */
export function actorOf(sql: SqlStorage, userId: number): Actor | null {
  const row = sql.exec<{ id: number; role: 'admin' | 'member'; name: string; party_id: number | null; staff: number | null; can_mark_paid: number | null }>(
    `SELECT users.id, users.role, coalesce(donations_parties.name, nullif(users.display_name, ''), users.username) AS name,
            donations_parties.id AS party_id, donations_staff.user_id AS staff, donations_staff.can_mark_paid FROM users
     LEFT JOIN donations_parties ON donations_parties.user_id = users.id
     LEFT JOIN donations_staff ON donations_staff.user_id = users.id
     WHERE users.id = ? AND users.active = 1 AND users.must_change_password = 0`, userId).toArray()[0]
  if (!row) return null
  const cs = row.role === 'member' && row.staff !== null ? { canMarkPaid: row.can_mark_paid === 1 } : null
  return { userId: row.id, role: row.role, name: row.name, partyId: row.party_id, cs }
}

/** Administrators and CS: who may open operational screens. Row scope (assigned campaigns) is checked per query. */
export const canOperate = (actor: Actor) => actor.role === 'admin' || actor.cs !== null

export const signedOut: DomainError = { error: 'Silakan login.', status: 403 }
export const adminOnly: DomainError = { error: 'Hanya admin.', status: 403 }

/** The caller when they are an administrator: campaigns, staff and verification are administrator work. */
export function adminActor(sql: SqlStorage, userId: number): Actor | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return actor.role === 'admin' ? actor : adminOnly
}

/** Validates the signup form. The number is read the same way the login reads it. */
export function signupInput(value: unknown): SignupInput | DomainError {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const whatsapp = typeof input.whatsapp === 'string' ? whatsappNumber(input.whatsapp) : null
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (!name || name.length > 120) return { error: 'Isi nama (maks. 120 karakter).', status: 400 }
  if (!whatsapp) return { error: 'Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.', status: 400 }
  if (!validPassword(input.password)) return { error: 'Kata sandi belum memenuhi syarat panjang.', status: 400 }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { error: 'Email tidak valid. Kosongkan bila tidak ada.', status: 400 }
  return { name, whatsapp, password: input.password, email, consent: input.consent === true }
}

const closed: DomainError = { error: 'Pendaftaran akun sedang ditutup. Anda tetap bisa berdonasi tanpa akun.', status: 409 }

function signupRefusal(sql: SqlStorage, input: SignupInput): DomainError | null {
  if (!getSetting(sql, 'donations.signupOpen')) return closed
  if (getSetting(sql, 'donations.signupConsent').trim() && !input.consent) return { error: 'Centang persetujuan untuk mendaftar.', status: 400 }
  return null
}

/**
 * Creates a member account with its party and signs it in, in one transaction. Counted per client against the
 * starter's attempt limit, so the form cannot be used to probe numbers in bulk. A number already in use is refused
 * (it is the login), with the way back for its owner.
 */
export async function signup(storage: Storage, pepper: string, value: unknown, clientKey: string): Promise<{ userId: number; token: string } | DomainError> {
  const input = signupInput(value)
  if ('error' in input) return input
  const refused = storage.transactionSync(() => signupRefusal(storage.sql, input) ?? reserveAttemptKeys(storage.sql, [`signup:${clientKey}`]) as DomainError | null)
  if (refused) return refused
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const [hash, tokenHash] = await Promise.all([hashPassword(input.password, pepper), sessionHash(token)])
  return storage.transactionSync(() => {
    const sql = storage.sql
    const again = signupRefusal(sql, input)
    if (again) return again
    const created = insertAccount(sql, input.whatsapp, hash, 'member', false)
    if ('error' in created) {
      return created.status === 409
        ? { error: 'Nomor ini sudah terdaftar. Silakan masuk, atau hubungi CS bila lupa kata sandi.', status: 409 }
        : { error: created.error, status: 400 }
    }
    const now = Date.now()
    sql.exec(`INSERT INTO donations_parties (user_id, name, whatsapp, email, consent_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      created.user.id, input.name, input.whatsapp, input.email, input.consent ? now : null, now, now)
    syncDisplayName(sql, created.user.id, input.name)
    addSession(sql, created.user.id, tokenHash!)
    return { userId: created.user.id, token }
  })
}

type PartyRow = { id: number; name: string; salutation: string; whatsapp: string | null; whatsapp_verified_at: number | null; email: string; bio: string; address: string; region: string | null; bank_name: string; bank_account: string; bank_holder: string }

/** A saved region comes back as JSON; anything unreadable is simply absent. */
const toRegion = (json: string | null): Region | null => {
  if (!json) return null
  try { return regionInput(JSON.parse(json)) } catch { return null }
}

const toProfile = (row: PartyRow & { photo_key: string | null }): Profile => ({
  partyId: row.id, name: row.name, salutation: row.salutation, whatsapp: row.whatsapp, whatsappVerified: row.whatsapp_verified_at !== null,
  email: row.email, bio: row.bio, address: row.address, region: toRegion(row.region),
  photo: row.photo_key ? mediaPath(row.photo_key) : null,
  bank: row.bank_account ? { name: row.bank_name, account: row.bank_account, holder: row.bank_holder } : null,
})

/** The party row with its photo's object key, for `toProfile`. */
const partyWithPhoto = (sql: SqlStorage, where: string, value: number) =>
  sql.exec<PartyRow & { photo_key: string | null }>(
    `SELECT donations_parties.*, photo.object_key AS photo_key FROM donations_parties
     LEFT JOIN donations_assets AS photo ON photo.id = donations_parties.photo_asset_id WHERE donations_parties.${where} = ?`, value).one()

/** The caller's own profile, or null when the account has none yet (an administrator made by setup). */
export function myProfile(sql: SqlStorage, userId: number): Profile | null | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  if (actor.partyId === null) return null
  return toProfile(partyWithPhoto(sql, 'id', actor.partyId))
}

/** Saves the caller's profile, creating its party on first save (its number is the login). */
export function saveMyProfile(storage: Storage, userId: number, input: ProfileInput): Profile | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    const now = Date.now()
    if (actor.partyId === null) {
      const login = sql.exec<{ username: string }>('SELECT username FROM users WHERE id = ?', userId).one().username
      sql.exec(`INSERT INTO donations_parties (user_id, name, salutation, whatsapp, email, bio, address, region, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        userId, input.name, input.salutation, whatsappNumber(login), input.email, input.bio, input.address, input.region?.province ? JSON.stringify(input.region) : null, now, now)
    } else {
      sql.exec('UPDATE donations_parties SET name = ?, salutation = ?, email = ?, bio = ?, address = ?, region = ?, updated_at = ? WHERE id = ?',
        input.name, input.salutation, input.email, input.bio, input.address, input.region?.province ? JSON.stringify(input.region) : null, now, actor.partyId)
    }
    syncDisplayName(sql, userId, input.name)
    return toProfile(partyWithPhoto(sql, 'user_id', userId))
  })
}

/**
 * Changes the caller's payout bank account after checking their current password (DESIGN §2: sensitive changes ask
 * for it again). Counted against the attempt limit like a login.
 */
export async function saveMyBank(storage: Storage, pepper: string, userId: number, input: BankInput): Promise<Profile | DomainError> {
  const read = storage.transactionSync(() => {
    const actor = actorOf(storage.sql, userId)
    if (!actor) return signedOut
    if (actor.partyId === null) return { error: 'Lengkapi profil terlebih dahulu.', status: 409 } as DomainError
    const limited = reserveAttemptKeys(storage.sql, [`reauth:${userId}`])
    if (limited) return limited as DomainError
    return { partyId: actor.partyId, hash: storage.sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId).one().password_hash }
  })
  if ('error' in read) return read
  const { ok } = await verifyPassword(input.password, read.hash, pepper)
  if (!ok) return { error: 'Kata sandi salah.', status: 403 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    // The password may have changed while it was being checked: then this check proves nothing.
    const current = sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ? AND active = 1', userId).toArray()[0]
    if (!current || current.password_hash !== read.hash) return { error: 'Kata sandi salah.', status: 403 } as DomainError
    clearAttemptKeys(sql, [`reauth:${userId}`])
    sql.exec('UPDATE donations_parties SET bank_name = ?, bank_account = ?, bank_holder = ?, bank_changed_at = ?, updated_at = ? WHERE id = ?',
      input.name, input.account, input.holder, Date.now(), Date.now(), read.partyId)
    // A bank change is where diverted payouts would start: it leaves an audit row (the settlement's audit table).
    sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, ?, ?, ?, ?, ?)',
      Date.now(), userId, actor.name, 'bank.changed', `party:${read.partyId}`, 'Rekening payout diganti.')
    return toProfile(partyWithPhoto(sql, 'id', read.partyId))
  })
}

/** What the signed-in person may do in the domain, for the browser to choose menus (never an authorization). */
export function myRoles(sql: SqlStorage, userId: number): { admin: boolean; cs: { canMarkPaid: boolean } | null } | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return { admin: actor.role === 'admin', cs: actor.cs }
}
