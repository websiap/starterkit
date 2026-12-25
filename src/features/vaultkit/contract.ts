// Types shared by the vaultkit routes (Worker) and server.ts (Durable Object). The vault is zero-knowledge: every
// `key`, `name`, `notes`, and cipher field is an EncString the server stores and returns without reading.

export type KdfParams = { kdf: 0 | 1; kdfIterations: number; kdfMemory: number | null; kdfParallelism: number | null }

export type Account = KdfParams & {
  id: string
  email: string
  name: string
  /** Server-side PBKDF2 of the client's master-password hash (`<salt b64>$<digest b64>`). */
  password_hash: string
  key: string
  private_key: string
  public_key: string
  security_stamp: string
  revision_date: string
  created_at: string
  user_key_id: string | null
}

export type RegisterInput = KdfParams & {
  email: string
  name: string
  passwordHash: string
  key: string
  privateKey: string
  publicKey: string
}

/** What `/app` sends to turn a vault on: the client-made keys of RegisterInput, without email and name. */
export type SetupInput = Omit<RegisterInput, 'email' | 'name'>

/** The vault keys in a setup body (Bitwarden's register shape), or why they are refused. PBKDF2 only (SPEC). */
export function parseSetup(body: Record<string, unknown> | null): SetupInput | string {
  if (!body) return 'Body tidak valid.'
  const keys = (body.keys ?? {}) as Record<string, unknown>
  const passwordHash = body.masterPasswordHash
  if (typeof passwordHash !== 'string' || passwordHash.length < 20 || passwordHash.length > 200) return 'Hash kata sandi utama tidak valid.'
  if (!isEncString(body.key) || !isEncString(keys.encryptedPrivateKey)) return 'Kunci terenkripsi tidak valid.'
  if (typeof keys.publicKey !== 'string' || !/^[A-Za-z0-9+/=]{100,2000}$/.test(keys.publicKey)) return 'Kunci publik tidak valid.'
  const kdf = parseKdf(body)
  if (typeof kdf === 'string') return kdf
  if (kdf.kdf !== 0) return 'Brankas hanya mendukung PBKDF2.'
  return { ...kdf, passwordHash, key: body.key, privateKey: keys.encryptedPrivateKey, publicKey: keys.publicKey }
}

/** The client's master-password hash (base64 of 32 bytes; some room for other clients). */
export const isPasswordHash = (value: unknown): value is string => typeof value === 'string' && value.length >= 20 && value.length <= 200
/** A user key wrapped by a master password: AES-CBC with a MAC. Anything else could not be opened again. */
export const isWrappedKey = (value: unknown): value is string => isEncString(value) && /^2\.[^|]+\|[^|]+\|[^|]+$/.test(value)

/** The body of POST /api/vaultkit/password, or why it is refused. */
export function parsePasswordChange(body: Record<string, unknown> | null): { currentHash: string; newHash: string; key: string; kdf: KdfParams } | string {
  if (!body) return 'Body tidak valid.'
  const { currentPasswordHash, newPasswordHash, key } = body
  if (!isPasswordHash(currentPasswordHash)) return 'Master password sekarang salah.'
  if (!isPasswordHash(newPasswordHash)) return 'Hash master password baru tidak valid.'
  if (newPasswordHash === currentPasswordHash) return 'Master password baru harus berbeda dari yang sekarang.'
  if (!isWrappedKey(key)) return 'Kunci terenkripsi tidak valid.'
  if (body.kdfIterations === undefined) return 'Iterasi KDF tidak valid.'
  const kdf = parseKdf(body)
  if (typeof kdf === 'string') return kdf
  if (kdf.kdf !== 0) return 'Brankas hanya mendukung PBKDF2.'
  return { currentHash: currentPasswordHash, newHash: newPasswordHash, key, kdf }
}

/** `GET /api/vaultkit/status`: whether the signed-in account has a vault, and what it holds. */
export type VaultStatus = { exists: false } | {
  exists: true; disabled: boolean; email: string; kdf: KdfParams; createdAt: string; revisionDate: string; items: number; folders: number; apps: number
}

/** Why a session route of the web vault refuses: `missing` also for another account's record. */
export type WebRefusal = 'no-vault' | 'disabled' | 'missing' | 'stale' | 'not-trashed' | 'relock' | 'full'

/** Limits of one account (SPEC "Limits per account"); the trash counts too. */
export const MAX_ITEMS = 10_000
export const MAX_FOLDERS = 2_000
/** The JSON of one item, and of one import or key rotation (a call to the Durable Object carries at most 32 MB). */
export const MAX_ITEM_BYTES = 512 * 1024
export const MAX_IMPORT_BYTES = 24 * 1024 * 1024
/** How long the trash keeps an item. */
export const TRASH_MS = 30 * 24 * 3600 * 1000

/** Folders (their names) and items to add. `folder`: the place in `folders`, `folderId`: a folder the vault already has. */
export type ImportInput = { folders: string[]; ciphers: { folder: number | null; folderId: string | null; data: string }[] }

/** What proves a master password and what it replaces: the account's row as it was when the password was checked. */
export type Proof = { passwordHash: string; key: string; stamp: string }
/** What a new master password or KDF stores. */
export type NewSecret = KdfParams & { passwordHash: string; key: string }

/**
 * The revision a save was made from. `exact` (the web, which sends back the date it read) refuses any other; a Bitwarden
 * client may be up to a second off, the official server's rule.
 */
export type KnownRevision = { date: number; exact: boolean }

export type CipherRow = { id: string; folder_id: string | null; data: string; created_at: string; updated_at: string; deleted_at: string | null }
export type FolderRow = { id: string; name: string; created_at: string; updated_at: string }

/** EncString `<type>.<b64>|<b64>[|<b64>]`. A shape check only: the server cannot decrypt it. */
export function isEncString(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.[A-Za-z0-9+/=]+(\|[A-Za-z0-9+/=]+){0,2}$/.test(value.trim()) && value.length <= 100_000
}

export const DEFAULT_KDF: KdfParams = { kdf: 0, kdfIterations: 600_000, kdfMemory: null, kdfParallelism: null }

/** The KDF a registering client picked, or an error message. Bounds follow Bitwarden's minimums. */
export function parseKdf(body: Record<string, unknown>): KdfParams | string {
  const kdf = body.kdf ?? 0
  const iterations = body.kdfIterations ?? DEFAULT_KDF.kdfIterations
  if (kdf !== 0 && kdf !== 1) return 'KDF tidak didukung.'
  if (typeof iterations !== 'number' || !Number.isSafeInteger(iterations)) return 'Iterasi KDF tidak valid.'
  if (kdf === 0) {
    if (iterations < 100_000 || iterations > 2_000_000) return 'Iterasi PBKDF2 harus 100.000–2.000.000.'
    return { kdf, kdfIterations: iterations, kdfMemory: null, kdfParallelism: null }
  }
  const memory = body.kdfMemory
  const parallelism = body.kdfParallelism
  if (iterations < 2 || iterations > 10) return 'Iterasi Argon2id harus 2–10.'
  if (typeof memory !== 'number' || memory < 16 || memory > 1024) return 'Memori Argon2id harus 16–1024 MiB.'
  if (typeof parallelism !== 'number' || parallelism < 1 || parallelism > 16) return 'Paralelisme Argon2id harus 1–16.'
  return { kdf, kdfIterations: iterations, kdfMemory: memory, kdfParallelism: parallelism }
}
