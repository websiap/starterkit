// Payment settings and bank accounts (SPEC 9). Runs only inside the Durable Object. Copied from shopkit's payments.ts.
import { mailEnabled } from '@/features/mail/server'
import { getSetting, putSetting } from '@/features/settings/server'
import type { BankAccount, PaymentSettings, PaymentSettingsView, ShopState } from './order'

export function listBankAccounts(sql: SqlStorage): BankAccount[] {
  return sql.exec<BankAccount>('SELECT id, bank, name, number FROM kios_bank_accounts ORDER BY position, id').toArray()
}

export function paymentSettings(sql: SqlStorage): PaymentSettingsView {
  return { accounts: listBankAccounts(sql), uniqueCode: getSetting(sql, 'kios.uniqueCode'), expiryHours: getSetting(sql, 'kios.expiryHours'), mailReady: mailEnabled(sql) }
}

/** Saves a checked form (`readPaymentSettings`). Accounts keep their ids; one left out is removed. */
export function savePaymentSettings(sql: SqlStorage, actorId: number | null, input: PaymentSettings): PaymentSettingsView {
  putSetting(sql, 'kios.uniqueCode', input.uniqueCode, actorId)
  putSetting(sql, 'kios.expiryHours', input.expiryHours, actorId)
  const kept = input.accounts.map((a) => a.id).filter((id): id is number => id !== null)
  sql.exec('DELETE FROM kios_bank_accounts WHERE id NOT IN (SELECT value FROM json_each(?))', JSON.stringify(kept))
  input.accounts.forEach((account, position) => {
    const updated = account.id !== null && sql.exec('UPDATE kios_bank_accounts SET position = ?, bank = ?, name = ?, number = ? WHERE id = ? RETURNING id',
      position, account.bank, account.name, account.number, account.id).toArray().length > 0
    if (!updated) sql.exec('INSERT INTO kios_bank_accounts (position, bank, name, number) VALUES (?, ?, ?, ?)', position, account.bank, account.name, account.number)
  })
  return paymentSettings(sql)
}

/** Whether the shop takes orders (email set up, SPEC 8) and which methods it offers. Duitku arrives in phase 5. */
export function shopState(sql: SqlStorage): ShopState {
  return {
    open: mailEnabled(sql),
    transfer: sql.exec('SELECT 1 FROM kios_bank_accounts LIMIT 1').toArray().length > 0,
    online: false,
    uniqueCode: getSetting(sql, 'kios.uniqueCode'),
  }
}
