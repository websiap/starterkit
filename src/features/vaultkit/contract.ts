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
