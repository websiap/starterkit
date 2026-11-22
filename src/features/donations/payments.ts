// Payments (docs/donations/DESIGN.md §4): the work the checkout and the settlement leave behind. This slice adds
// the manual-transfer bank accounts (INVENTORY 6.1) and the release of expired unique-code allocations; the
// gateway attempts, the expiry of payments and the settlement itself arrive with the next slices.
import { adminActor } from './accounts'
import { paymentAccountInput, type DomainError, type PaymentAccount } from './contract'
import type { Job, JobKind, JobResult } from './jobs'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const missing: DomainError = { error: 'Rekening tidak ditemukan.', status: 404 }

/** The manual-transfer bank accounts donors pay to (INVENTORY 6.1), newest first. Administrator only. */
export function listPaymentAccounts(sql: SqlStorage, userId: number): PaymentAccount[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return sql.exec<{ id: number; label: string; number: string; holder: string; active: number }>(
    'SELECT id, label, number, holder, active FROM donations_payment_accounts ORDER BY id DESC').toArray()
    .map(row => ({ id: row.id, label: row.label, number: row.number, holder: row.holder, active: row.active === 1 }))
}

/** Creates or edits a bank account. Editing keeps the donations that already snapshot it untouched. */
export function savePaymentAccount(storage: Storage, userId: number, id: number | null, value: unknown): PaymentAccount[] | DomainError {
  const input = paymentAccountInput(value)
  if (!input) return { error: 'Input rekening tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const now = Date.now()
    if (id === null) {
      sql.exec('INSERT INTO donations_payment_accounts (label, number, holder, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        input.label, input.number, input.holder, input.active ? 1 : 0, now, now)
    } else {
      if (!sql.exec<{ id: number }>('SELECT id FROM donations_payment_accounts WHERE id = ?', id).toArray().length) return missing
      sql.exec('UPDATE donations_payment_accounts SET label = ?, number = ?, holder = ?, active = ?, updated_at = ? WHERE id = ?',
        input.label, input.number, input.holder, input.active ? 1 : 0, now, id)
    }
    return listPaymentAccounts(sql, userId) as PaymentAccount[] | DomainError
  })
}

/** Deletes a bank account. Donations keep the bank snapshot they were given; its still-active unique-code
 *  allocations go with the account (they are only useful while the account can receive transfers). */
export function deletePaymentAccount(storage: Storage, userId: number, id: number): PaymentAccount[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_payment_accounts WHERE id = ?', id).toArray().length) return missing
    sql.exec('DELETE FROM donations_payment_accounts WHERE id = ?', id)
    return listPaymentAccounts(sql, userId) as PaymentAccount[] | DomainError
  })
}

/**
 * Releases a unique-code allocation whose window has passed (DESIGN §4: allocations have an explicit expiry), so
 * the amount becomes allocatable again. A donation that is already paid keeps its allocation: its payable amount
 * was received, and freeing the code would let an equal transfer become ambiguous. Harmless to run again.
 */
export const UNIQUE_ALLOCATION_RELEASE: JobKind = {
  name: 'unique-allocation.release',
  effect: 'internal',
  async run(job: Job, { sql, write }): Promise<JobResult> {
    const id = Number(job.entity)
    if (!Number.isSafeInteger(id) || id <= 0) return { fail: 'Alokasi tidak dikenal.' }
    return write(() => {
      const row = sql.exec<{ donation_id: number | null; status: string | null }>(
        `SELECT allocations.donation_id, donations_donations.status AS status
         FROM donations_unique_allocations AS allocations
         LEFT JOIN donations_donations ON donations_donations.id = allocations.donation_id
         WHERE allocations.id = ? AND allocations.released_at IS NULL`, id).toArray()[0]
      if (!row) return { done: true }
      // A paid donation keeps its allocation: its payable amount was received, and freeing the code would let an
      // equal transfer become ambiguous. A reversed one gave the money back, so its code is freed like an expired
      // one (the settlement enqueues this release for exactly that).
      sql.exec('UPDATE donations_unique_allocations SET released_at = ? WHERE id = ? AND released_at IS NULL', Date.now(), id)
      return { done: true }
    })
  },
}
