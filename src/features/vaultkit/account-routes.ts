import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { camelKeys, cipherInput, folderOf, knownRevision } from './cipher-routes'
import { isEncString, isPasswordHash, isWrappedKey, MAX_IMPORT_BYTES, MAX_ITEM_BYTES, parseKdf, type Account, type KdfParams, type NewSecret, type Proof } from './contract'
import { hashPassword, verifyPassword } from './crypto'
import { bearerAccount, cipherData, errorModel, limitedBody, tooLarge, unauthorized } from './http'
import type { Rotation } from './server'

// Bitwarden API calls that change the account itself. Each asks for the master password (its hash) again, and changes only the
// row that hash was checked against.

type Json = Record<string, unknown>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
const list = (value: unknown): unknown[] | null => value === undefined || value === null ? [] : Array.isArray(value) ? value : null

/**
 * Checks the token and the master password, then runs `run` with what was checked. Wrong passwords share the counter of the web
 * unlock. `hash` names the body's field; `read` says why a body is refused before a try is counted.
 */
export async function withPassword<T>(c: Context<Env>, read: (body: Json, account: Account) => T | string, run: (account: Account, proof: Proof, input: T) => Promise<Response>, hash = 'masterPasswordHash') {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const raw = await limitedBody(c, MAX_IMPORT_BYTES)
  if (raw === 'too-large') return tooLarge(c)
  const body = camelKeys(raw ?? {}) as Json
  const input = read(body, account)
  if (typeof input === 'string') return errorModel(c, input)
  const db = database(c.env)
  const proof = await db.vaultkitProofAttempt(account.id)
  if ('limited' in proof) return errorModel(c, proof.limited, 429)
  if (proof.stamp !== account.security_stamp) return unauthorized(c)
  if (!isPasswordHash(body[hash]) || !await verifyPassword(body[hash], proof.passwordHash)) return errorModel(c, 'Master password salah.')
  return run(account, proof, input)
}

const sameKdf = (a: KdfParams, b: KdfParams) => a.kdf === b.kdf && a.kdfIterations === b.kdfIterations && a.kdfMemory === b.kdfMemory && a.kdfParallelism === b.kdfParallelism
export const storedKdf = ({ kdf, kdfIterations, kdfMemory, kdfParallelism }: KdfParams): KdfParams => ({ kdf, kdfIterations, kdfMemory, kdfParallelism })

/** The new hash, wrapped key, and KDF of a password or KDF change: Bitwarden's new shape, or the older flat one. */
export function readSecret(body: Json, account: Account, changesKdf: boolean): { hash: string; key: string; kdf: KdfParams } | string {
  let hash: unknown = body.newMasterPasswordHash
  let key: unknown = body.key
  let kdf: KdfParams | string = changesKdf ? body.kdfIterations === undefined ? 'Iterasi KDF tidak valid.' : parseKdf(body) : storedKdf(account)
  if (body.authenticationData || body.unlockData) {
    const [proves, unlocks] = [object(body.authenticationData), object(body.unlockData)]
    const read = (value: unknown) => { const { kdfType, iterations, memory, parallelism } = object(value); return parseKdf({ kdf: kdfType ?? -1, kdfIterations: iterations ?? -1, kdfMemory: memory ?? null, kdfParallelism: parallelism ?? null }) }
    const [first, second] = [read(proves.kdf), read(unlocks.kdf)]
    if (typeof first === 'string') return first
    if (typeof second === 'string' || !sameKdf(first, second)) return 'Pengaturan KDF di permintaan ini tidak sama.'
    if ([proves.salt, unlocks.salt].some(salt => salt !== account.email.toLowerCase())) return 'Salt harus email akun ini.'
    hash = proves.masterPasswordAuthenticationHash
    key = unlocks.masterKeyWrappedUserKey
    kdf = first
  }
  if (typeof kdf === 'string') return kdf
  if (changesKdf ? kdf.kdf !== 0 : !sameKdf(kdf, account)) return changesKdf ? 'VaultKit hanya mendukung PBKDF2. Argon2id belum bisa dibuka di web.' : 'KDF tidak bisa diganti bersama master password.'
  if (!isPasswordHash(hash)) return 'Hash master password baru tidak valid.'
  if (hash === body.masterPasswordHash) return 'Master password baru harus berbeda dari yang sekarang.'
  return isWrappedKey(key) ? { hash, key, kdf } : 'Kunci terenkripsi tidak valid.'
}
export const newSecret = async ({ hash, key, kdf }: { hash: string; key: string; kdf: KdfParams }): Promise<NewSecret> => ({ ...kdf, key, passwordHash: await hashPassword(hash) })
export const CHANGED = 'Akun ini berubah di saat yang sama, jadi tidak ada yang disimpan. Coba lagi.'

/** A key rotation as clients send it, or why all of it is refused. The database checks that it covers every item and folder. */
export function readRotation(body: Json, account: Account): Omit<Rotation, 'passwordHash'> & { hash: string } | string {
  const unlock = object(object(body.accountUnlockData).masterPasswordUnlockData)
  const keys = object(body.accountKeys)
  const pair = object(keys.publicKeyEncryptionKeyPair)
  const data = object(body.accountData)
  const [ciphers, folders, sends] = [list(data.ciphers), list(data.folders), list(data.sends)]
  if (!body.accountData || !ciphers || !folders || !sends) return 'Isi rotasi kunci tidak lengkap.'
  if (sends.length) return 'Send belum didukung.'
  const kdf = parseKdf({ kdf: unlock.kdfType ?? -1, kdfIterations: unlock.kdfIterations ?? -1, kdfMemory: unlock.kdfMemory ?? null, kdfParallelism: unlock.kdfParallelism ?? null })
  if (typeof kdf === 'string' || !sameKdf(kdf, account)) return 'KDF tidak bisa diganti bersama rotasi kunci.'
  const email = account.email.toLowerCase()
  if (String(unlock.email ?? '').toLowerCase() !== email || (unlock.masterPasswordSalt ?? email) !== email) return 'Email di permintaan ini bukan email akun.'
  if (!isPasswordHash(unlock.masterKeyAuthenticationHash) || !isWrappedKey(unlock.masterKeyEncryptedUserKey)) return 'Kunci baru tidak valid.'
  if (keys.signatureKeyPair) return 'Jenis kunci akun ini belum didukung.'
  const privateKey = keys.userKeyEncryptedAccountPrivateKey ?? pair.wrappedPrivateKey
  const publicKey = keys.accountPublicKey ?? pair.publicKey
  if (!isEncString(privateKey) || typeof publicKey !== 'string') return 'Pasangan kunci akun tidak valid.'
  const userKeyId = body.newUserKeyId ?? unlock.containedKeyId ?? null
  if (userKeyId !== null && (typeof userKeyId !== 'string' || !/^[0-9a-f]{32}$/.test(userKeyId))) return 'Id kunci tidak valid.'
  const next: Omit<Rotation, 'passwordHash'> & { hash: string } = { ...kdf, hash: unlock.masterKeyAuthenticationHash, key: unlock.masterKeyEncryptedUserKey, privateKey, publicKey, userKeyId, ciphers: [], folders: [] }
  for (const [index, raw] of ciphers.entries()) {
    const cipher = cipherInput(object(raw))
    if (typeof cipher === 'string') return `Item ke-${index + 1} tidak valid: ${cipher}.`
    const id = object(raw).id
    const known = knownRevision(cipher, false)
    const json = cipherData(cipher)
    if (typeof id !== 'string' || typeof known === 'string' || json.length > MAX_ITEM_BYTES) return `Item ke-${index + 1} tidak valid.`
    next.ciphers.push({ id, folderId: folderOf(cipher), data: json, known })
  }
  for (const [index, raw] of folders.entries()) {
    const { id, name } = object(raw)
    if (typeof id !== 'string' || !isEncString(name)) return `Folder ke-${index + 1} tidak valid.`
    next.folders.push({ id, name })
  }
  return next
}
