// Payment settings and bank accounts. Runs only inside the Durable Object.
import { getSetting, putSetting } from '@/features/settings/server'
import { duitkuMode } from './duitku'
import type { BankAccount, PaymentSettings, PaymentSettingsView, UniqueCodeMode } from './payment'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

export function listBankAccounts(sql: SqlStorage): BankAccount[] {
  return sql.exec<BankAccount>('SELECT id, bank, name, number FROM shopkit_bank_accounts ORDER BY position, id').toArray()
}

export function paymentSettings(sql: SqlStorage): PaymentSettingsView {
  return {
    bankTransfer: getSetting(sql, 'shopkit.bankTransfer'),
    instructions: getSetting(sql, 'shopkit.transferInstructions'),
    uniqueCode: getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode,
    uniqueCodeMax: getSetting(sql, 'shopkit.uniqueCodeMax'),
    accounts: listBankAccounts(sql),
    cod: getSetting(sql, 'shopkit.cod'),
    codNote: getSetting(sql, 'shopkit.codNote'),
    online: getSetting(sql, 'shopkit.online'),
    duitku: duitkuMode(sql),
  }
}

/** Saves a checked form (parsePaymentSettings). Accounts keep their ids; one left out is removed. */
export function savePaymentSettings(storage: Storage, actorId: number, input: PaymentSettings): PaymentSettingsView {
  const { sql } = storage
  storage.transactionSync(() => {
    putSetting(sql, 'shopkit.bankTransfer', input.bankTransfer, actorId)
    putSetting(sql, 'shopkit.transferInstructions', input.instructions, actorId)
    putSetting(sql, 'shopkit.uniqueCode', input.uniqueCode, actorId)
    putSetting(sql, 'shopkit.uniqueCodeMax', input.uniqueCodeMax, actorId)
    putSetting(sql, 'shopkit.cod', input.cod, actorId)
    putSetting(sql, 'shopkit.codNote', input.codNote, actorId)
    putSetting(sql, 'shopkit.online', input.online, actorId)
    const kept = input.accounts.map((a) => a.id).filter((id): id is number => id !== null)
    sql.exec('DELETE FROM shopkit_bank_accounts WHERE id NOT IN (SELECT value FROM json_each(?))', JSON.stringify(kept))
    input.accounts.forEach((account, position) => {
      const updated = account.id !== null && sql.exec('UPDATE shopkit_bank_accounts SET position = ?, bank = ?, name = ?, number = ? WHERE id = ? RETURNING id',
        position, account.bank, account.name, account.number, account.id).toArray().length > 0
      if (!updated) sql.exec('INSERT INTO shopkit_bank_accounts (position, bank, name, number) VALUES (?, ?, ?, ?)', position, account.bank, account.name, account.number)
    })
  })
  return paymentSettings(sql)
}
