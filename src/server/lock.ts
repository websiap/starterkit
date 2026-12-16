import { t } from '@/locale'
/**
 * The backup write lock (docs/backup/SPEC.md, "Consistency"). Writes share the lock, a backup holds it
 * alone. A write waits while a backup runs; a backup waits for running writes to finish, because write
 * methods `await` (password hashing) before their transaction. State is in memory: if the object
 * restarts, the backup stream breaks and the lock goes with it.
 */

export const BUSY_MESSAGE = t('Sedang membuat backup database. Coba lagi sebentar.')

/**
 * Thrown by a write that waited too long. It crosses RPC as a plain Error with this message. Keep the
 * default `name`: RPC prefixes a custom name to the message ("DbBusy: …"), which `isBusy` would miss.
 */
export class DbBusy extends Error {
  constructor() { super(BUSY_MESSAGE) }
}

/** True for a `DbBusy`, also after it crossed RPC (where only the message survives). */
export const isBusy = (error: unknown) => error instanceof Error && error.message === BUSY_MESSAGE

/**
 * `backupMs` and `bufferBytes` are enforced by the backup stream (features/backup/server.ts); they live
 * here so tests can lower them per object. `bufferBytes`: how much of the dump the object generates ahead
 * of the reader. A dump that fits is generated at once and the lock is released, however slowly the
 * admin downloads it; a bigger one holds the lock until the reader has caught up to the rest.
 */
export type LockLimits = { writeWaitMs: number; startWaitMs: number; backupMs: number; bufferBytes: number }
export const LOCK_LIMITS: LockLimits = { writeWaitMs: 10_000, startWaitMs: 10_000, backupMs: 60_000, bufferBytes: 32 * 1024 * 1024 }

export type Held = { release: () => void }
export type LockError = { error: string; status: 409 | 503 }

export class WriteLock {
  writers = 0
  held = false
  readonly limits: LockLimits
  #waiting = new Set<() => void>()
  #afterWrite: () => void

  /** `afterWrite` runs after every write, also one that threw (it may have written before throwing). */
  constructor(limits: LockLimits = LOCK_LIMITS, afterWrite: () => void = () => {}) {
    this.limits = { ...limits }
    this.#afterWrite = afterWrite
  }

  /** Runs `fn` as a write: after any running backup, and counted so a backup waits for it. */
  async write<T>(fn: () => T | Promise<T>): Promise<T> {
    const deadline = Date.now() + this.limits.writeWaitMs
    // Re-check after every wake-up: a new backup may take the lock between the wake-up and this
    // continuation. The check and `writers++` run in one synchronous step, so nothing slips in.
    while (this.held) {
      if (!(await this.#until(() => !this.held, deadline - Date.now()))) throw new DbBusy()
    }
    this.writers++
    try {
      return await fn()
    } finally {
      this.#afterWrite()
      this.writers--
      this.#wake()
    }
  }

  /** Takes the lock for a backup: 409 if another backup runs, 503 if running writes do not finish in time. */
  async acquire(): Promise<Held | LockError> {
    if (this.held) return { error: t('Backup lain sedang berjalan.'), status: 409 }
    this.held = true
    if (!(await this.#until(() => this.writers === 0, this.limits.startWaitMs))) {
      this.held = false
      this.#wake()
      return { error: BUSY_MESSAGE, status: 503 }
    }
    let released = false
    return {
      release: () => {
        if (released) return
        released = true
        this.held = false
        this.#wake()
      },
    }
  }

  /**
   * Resolves true once `ready()` held at a wake-up, false after `ms`. The condition may have changed
   * again by the time the caller continues, so callers re-check it (see `write`). `acquire` needs no
   * re-check: while `held` is true no write can start, so `writers` cannot grow again.
   */
  #until(ready: () => boolean, ms: number): Promise<boolean> {
    if (ready()) return Promise.resolve(true)
    if (ms <= 0) return Promise.resolve(false)
    return new Promise(resolve => {
      const check = () => { if (ready()) finish(true) }
      const finish = (value: boolean) => {
        clearTimeout(timer)
        this.#waiting.delete(check)
        resolve(value)
      }
      const timer = setTimeout(() => finish(ready()), ms)
      this.#waiting.add(check)
    })
  }

  #wake() {
    for (const check of [...this.#waiting]) check()
  }
}
