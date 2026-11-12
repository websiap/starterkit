import { sessionHash } from '@/features/auth/server'

/**
 * Single-use download tickets (docs/backup/SPEC.md, "Download flow"). Only the SHA-256 of a ticket is
 * kept, in memory: a Durable Object restart drops every ticket and the admin repeats the download.
 */
export class BackupTickets {
  #byHash = new Map<string, { userId: number; expiresAt: number }>()

  constructor(readonly ttlMs = 30_000) {}

  get size() { return this.#byHash.size }

  /** A new ticket for `userId`: 64 hex characters, valid for `ttlMs`. Drops expired tickets first. */
  async issue(userId: number, now = Date.now()): Promise<string> {
    for (const [hash, entry] of this.#byHash) if (entry.expiresAt <= now) this.#byHash.delete(hash)
    let ticket = ''
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) ticket += byte.toString(16).padStart(2, '0')
    this.#byHash.set((await sessionHash(ticket))!, { userId, expiresAt: now + this.ttlMs })
    return ticket
  }

  /** True once for a ticket issued to `userId` and not expired. Any use removes the ticket. */
  async redeem(ticket: unknown, userId: number, now = Date.now()): Promise<boolean> {
    const hash = typeof ticket === 'string' ? await sessionHash(ticket) : null
    const entry = hash ? this.#byHash.get(hash) : undefined
    if (!hash || !entry) return false
    this.#byHash.delete(hash)
    return entry.userId === userId && entry.expiresAt > now
  }
}
