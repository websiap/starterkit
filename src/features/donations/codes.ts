// Reverse WhatsApp number verification (docs/donations/DESIGN.md §2). Without an outgoing channel, a number is
// verified in reverse: the member asks for a short-lived code, sends it from their own WhatsApp to the organization's
// number (a `wa.me` compose link — opening it is not a send and is never recorded as one), and CS records the match.
// `verify` proves the number the login already uses; `change` proves a new number, which then becomes the login.
// The code is stored only as a keyed hash; matching consumes it (replay prevention). Runs inside the Durable Object.
import { getSetting } from '@/features/settings/read'
import { clearAttemptKeys, reserveAttemptKeys, validPassword, verifyPassword } from '@/features/auth/server'
import type { CodePurpose, DomainError, MyCode, PendingCode } from './contract'
import { actorOf, canOperate, signedOut } from './accounts'
import { whatsappNumber } from './whatsapp'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const CODE_LIFETIME = 30 * 60 * 1000
const noProfile: DomainError = { error: 'Lengkapi profil terlebih dahulu.', status: 409 }
const missing: DomainError = { error: 'Kode tidak ditemukan. Mungkin sudah dipakai atau diganti.', status: 404 }
const noChannel: DomainError = { error: 'Verifikasi nomor sedang ditutup. Hubungi CS.', status: 409 }

/** HMAC-SHA256 of a code with the auth pepper, so a leaked database does not give away 6-digit codes by brute force. */
async function codeHash(pepper: string, partyId: number, purpose: CodePurpose, code: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`donations-code:${partyId}:${purpose}:${code}`))
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** A fresh 6-digit code, uniform over 100000–999999. */
const newCode = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900000))

/** The organization's WhatsApp number, as digits for a `wa.me` link, or null while the setting is empty. */
export const organizationNumber = (sql: SqlStorage): string | null => {
  const typed = getSetting(sql, 'donations.csWhatsapp').trim()
  return typed ? whatsappNumber(typed) : null
}

const composeLink = (organization: string, code: string) =>
  `https://wa.me/${organization}?text=${encodeURIComponent(`Kode verifikasi akun: ${code}`)}`

const openCodes = (sql: SqlStorage, partyId: number) =>
  sql.exec<{ id: number; purpose: CodePurpose; number: string; created_at: number; expires_at: number }>(
    'SELECT id, purpose, number, created_at, expires_at FROM donations_contact_codes WHERE party_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id',
    partyId, Date.now()).toArray()

const toMyCode = (row: { id: number; purpose: CodePurpose; number: string; created_at: number; expires_at: number }): MyCode =>
  ({ id: row.id, purpose: row.purpose, number: row.number, createdAt: row.created_at, expiresAt: row.expires_at })

/** The caller's own open codes, for the profile page. */
export function myCodes(sql: SqlStorage, userId: number): MyCode[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return actor.partyId === null ? [] : openCodes(sql, actor.partyId).map(toMyCode)
}

/** Cancels the caller's own open codes (a stale code the member no longer has on screen). */
export function cancelMyCodes(storage: Storage, userId: number): { success: true } | DomainError {
  return storage.transactionSync(() => {
    const actor = actorOf(storage.sql, userId)
    if (!actor) return signedOut
    if (actor.partyId !== null) storage.sql.exec('DELETE FROM donations_contact_codes WHERE party_id = ? AND used_at IS NULL', actor.partyId)
    return { success: true }
  })
}

/**
 * Issues a code. `verify` needs a profile whose number is not verified yet; `change` reasks the current password
 * (DESIGN §2: sensitive changes reauthenticate) and proves a new number, which must be free (it becomes the login).
 * Counted per party and per client against the attempt limit, so codes cannot be requested in bulk.
 */
export async function requestCode(storage: Storage, pepper: string, userId: number, input: { purpose: CodePurpose; number?: string; password?: string }, clientKey: string): Promise<MyCode & { code: string; link: string } | DomainError> {
  const preflight = storage.transactionSync((): { partyId: number; number: string } | DomainError => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (actor.partyId === null) return noProfile
    const limited = reserveAttemptKeys(sql, [`code:${actor.partyId}`, `code:client:${clientKey}`])
    if (limited) return limited as DomainError
    if (!organizationNumber(sql)) return noChannel
    if (input.purpose === 'verify') {
      const party = sql.exec<{ whatsapp: string | null; whatsapp_verified_at: number | null }>('SELECT whatsapp, whatsapp_verified_at FROM donations_parties WHERE id = ?', actor.partyId).one()
      if (!party.whatsapp) return noProfile
      if (party.whatsapp_verified_at !== null) return { error: 'Nomor Anda sudah terverifikasi.', status: 409 }
      return { partyId: actor.partyId, number: party.whatsapp }
    }
    // Changing the number: the new one becomes the login, so it must be free and proved from its own WhatsApp.
    const number = whatsappNumber(input.number ?? '')
    if (!number) return { error: 'Isi nomor WhatsApp baru yang valid, misalnya 0812 3456 7890.', status: 400 }
    if (!validPassword(input.password)) return { error: 'Isi kata sandi Anda saat ini.', status: 400 }
    const party = sql.exec<{ whatsapp: string | null }>('SELECT whatsapp FROM donations_parties WHERE id = ?', actor.partyId).one()
    if (party.whatsapp === number) return { error: 'Itu nomor Anda sekarang. Isi nomor yang baru.', status: 400 }
    if (sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ? AND id != ?', number, userId).toArray().length
      || sql.exec<{ id: number }>('SELECT id FROM donations_parties WHERE whatsapp = ? AND id != ?', number, actor.partyId).toArray().length) {
      return { error: 'Nomor itu sudah dipakai akun lain.', status: 409 }
    }
    return { partyId: actor.partyId, number }
  })
  if ('error' in preflight) return preflight
  let verifiedHash: string | null = null
  if (input.purpose === 'change') {
    // The password is checked outside the lock; the writing transaction proves the check is still current.
    const row = storage.sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId).toArray()[0]
    if (!row) return signedOut
    const { ok } = await verifyPassword(input.password!, row.password_hash, pepper)
    if (!ok) return { error: 'Kata sandi salah.', status: 403 }
    verifiedHash = row.password_hash
  }
  const code = newCode()
  const hash = await codeHash(pepper, preflight.partyId, input.purpose, code)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor || actor.partyId !== preflight.partyId) return signedOut
    if (!organizationNumber(sql)) return noChannel
    if (input.purpose === 'change') {
      const current = sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ? AND active = 1', userId).toArray()[0]
      if (!current || current.password_hash !== verifiedHash) return { error: 'Kata sandi salah.', status: 403 } as DomainError
      if (sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ? AND id != ?', preflight.number, userId).toArray().length
        || sql.exec<{ id: number }>('SELECT id FROM donations_parties WHERE whatsapp = ? AND id != ?', preflight.number, actor.partyId).toArray().length) {
        return { error: 'Nomor itu sudah dipakai akun lain.', status: 409 } as DomainError
      }
    } else if (sql.exec<{ whatsapp_verified_at: number | null }>('SELECT whatsapp_verified_at FROM donations_parties WHERE id = ?', actor.partyId).one().whatsapp_verified_at !== null) {
      return { error: 'Nomor Anda sudah terverifikasi.', status: 409 } as DomainError
    }
    // One open code per purpose: issuing a new one replaces the old (the member cannot see both).
    sql.exec('DELETE FROM donations_contact_codes WHERE party_id = ? AND purpose = ? AND used_at IS NULL', actor.partyId, input.purpose)
    const now = Date.now()
    const row = sql.exec<{ id: number; created_at: number; expires_at: number }>(
      `INSERT INTO donations_contact_codes (party_id, purpose, number, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, created_at, expires_at`,
      actor.partyId, input.purpose, preflight.number, hash, now + CODE_LIFETIME, now).one()
    return { ...toMyCode({ ...row, purpose: input.purpose, number: preflight.number }), code, link: composeLink(organizationNumber(sql)!, code) }
  })
}

const readHash = (sql: SqlStorage, userId: number) => sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId).one().password_hash

/** The queue CS works from: every open, unexpired code, oldest first. */
export function listCodes(sql: SqlStorage, userId: number): PendingCode[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  if (!canOperate(actor)) return { error: 'Hanya CS atau admin.', status: 403 }
  return sql.exec<{ id: number; name: string; whatsapp: string | null; number: string; purpose: CodePurpose; created_at: number; expires_at: number }>(
    `SELECT donations_contact_codes.id, coalesce(donations_parties.name, '') AS name, donations_parties.whatsapp,
      donations_contact_codes.number, donations_contact_codes.purpose, donations_contact_codes.created_at, donations_contact_codes.expires_at
     FROM donations_contact_codes JOIN donations_parties ON donations_parties.id = donations_contact_codes.party_id
     WHERE donations_contact_codes.used_at IS NULL AND donations_contact_codes.expires_at > ? ORDER BY donations_contact_codes.id`, Date.now())
    .toArray().map(row => ({ id: row.id, name: row.name, whatsapp: row.whatsapp, number: row.number, purpose: row.purpose, createdAt: row.created_at, expiresAt: row.expires_at }))
}

/**
 * CS records what arrived at the organization's WhatsApp: the code matches (consumes the code and completes its
 * purpose) or no message came (cancels it). Match attempts are counted per reviewer, so the 6-digit code cannot be
 * guessed through this screen. Nobody records a match for their own number. The hash is computed outside the write
 * lock; the writing transaction proves the code is still open and unchanged.
 */
export async function actOnCode(storage: Storage, pepper: string, userId: number, id: number, action: 'match' | 'cancel', code: unknown): Promise<{ success: true } | DomainError> {
  if (action === 'match' && (typeof code !== 'string' || !/^[0-9]{6}$/.test(code.trim()))) return { error: 'Isi kode 6 angka dari pesan yang masuk.', status: 400 }
  type Row = { party_id: number; purpose: CodePurpose; number: string; code_hash: string; expires_at: number; user_id: number | null }
  const probe = storage.transactionSync((): Row | DomainError => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (!canOperate(actor)) return { error: 'Hanya CS atau admin.', status: 403 }
    if (action === 'match') {
      const limited = reserveAttemptKeys(sql, [`codematch:${actor.userId}`])
      if (limited) return limited as DomainError
    }
    const row = sql.exec<Row & { used_at: number | null }>(
      `SELECT donations_contact_codes.party_id, donations_contact_codes.purpose, donations_contact_codes.number, donations_contact_codes.code_hash,
        donations_contact_codes.expires_at, donations_contact_codes.used_at, donations_parties.user_id
       FROM donations_contact_codes JOIN donations_parties ON donations_parties.id = donations_contact_codes.party_id
       WHERE donations_contact_codes.id = ?`, id).toArray()[0]
    if (!row || row.used_at !== null) return missing
    if (action === 'match' && row.user_id === actor.userId) return { error: 'Nomor Anda sendiri diverifikasi CS lain.', status: 403 }
    const { used_at: _unused, ...kept } = row
    return kept
  })
  if ('error' in probe) return probe
  if (action === 'cancel') {
    return storage.transactionSync(() => {
      const deleted = storage.sql.exec('DELETE FROM donations_contact_codes WHERE id = ? AND used_at IS NULL RETURNING id', id).toArray().length
      return deleted ? { success: true } : missing
    })
  }
  const hash = await codeHash(pepper, probe.party_id, probe.purpose, code as string)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor || !canOperate(actor)) return signedOut
    const row = sql.exec<Row>(
      `SELECT donations_contact_codes.party_id, donations_contact_codes.purpose, donations_contact_codes.number, donations_contact_codes.code_hash,
        donations_contact_codes.expires_at, donations_parties.user_id
       FROM donations_contact_codes JOIN donations_parties ON donations_parties.id = donations_contact_codes.party_id
       WHERE donations_contact_codes.id = ? AND donations_contact_codes.used_at IS NULL`, id).toArray()[0]
    if (!row || row.code_hash !== probe.code_hash) return missing
    if (row.user_id === actor.userId) return { error: 'Nomor Anda sendiri diverifikasi CS lain.', status: 403 } as DomainError
    if (row.expires_at <= Date.now()) return { error: 'Kode sudah kedaluwarsa. Minta member mengirim kode baru.', status: 409 } as DomainError
    if (row.code_hash !== hash) return { error: 'Kode tidak cocok dengan pesan yang masuk. Periksa lagi, atau tandai tidak ada pesan.', status: 400 } as DomainError
    const now = Date.now()
    sql.exec('UPDATE donations_contact_codes SET used_at = ?, used_by = ? WHERE id = ?', now, actor.userId, id)
    if (row.purpose === 'verify') {
      sql.exec('UPDATE donations_parties SET whatsapp_verified_at = ?, updated_at = ? WHERE id = ?', now, now, row.party_id)
    } else {
      // The proven new number becomes the login. The change was free when the code was issued; recheck inside this write.
      if (sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ? AND id != ?', row.number, row.user_id).toArray().length
        || sql.exec<{ id: number }>('SELECT id FROM donations_parties WHERE whatsapp = ? AND id != ?', row.number, row.party_id).toArray().length) {
        return { error: 'Nomor baru sudah dipakai akun lain. Minta member mengajukan ulang.', status: 409 } as DomainError
      }
      sql.exec('UPDATE users SET username = ? WHERE id = ?', row.number, row.user_id)
      sql.exec('UPDATE donations_parties SET whatsapp = ?, whatsapp_verified_at = ?, updated_at = ? WHERE id = ?', row.number, now, now, row.party_id)
    }
    clearAttemptKeys(sql, [`code:${row.party_id}`])
    return { success: true }
  })
}
