// Bank rules: the SQL. Runs inside the Db Durable Object. A rule only categorizes: its conditions pick statement lines
// (rules.ts) and each picked line becomes a money-in or money-out transaction through `categorizeLines`, so every refusal
// of that (a locked date, an inactive account) applies to a rule too. Rules run in `position` order and the first that
// fits a line wins.
import { LedgerError } from '@/features/ledger/posting'
import { categorizeLines } from './categorize'
import type { BankRule, BankRuleInput, RuleApplied, RuleCondition, RulePreview } from './contract'
import { firstRule, ruleFits, type RuleShape } from './rules'
import { EFFECTIVE_STATUS } from './statement-sql'
import { refuseMoneyCounter } from './transactions'

const missing = () => new LedgerError('Aturan tidak ditemukan.', undefined, 404)

type Row = Omit<BankRule, 'conditions' | 'auto_apply' | 'active'> & { conditions: string; auto_apply: number; active: number }

const RULES = `SELECT r.id, r.name, r.position, r.account_id, CASE WHEN a.id IS NULL THEN NULL ELSE a.code || ' ' || a.name END AS account_name, r.direction, r.match, r.conditions,
    r.counter_account_id, o.code || ' ' || o.name AS counter_account_name, r.contact_id, c.display_name AS contact_name, r.memo, r.auto_apply, r.active,
    (SELECT count(*) FROM statement_lines e WHERE e.rule_id = r.id AND e.status = 'categorized' AND ${EFFECTIVE_STATUS} = 'categorized') AS applied
  FROM bank_rules r LEFT JOIN accounts a ON a.id = r.account_id JOIN accounts o ON o.id = r.counter_account_id LEFT JOIN contacts c ON c.id = r.contact_id`

const toRule = (row: Row): BankRule => ({ ...row, conditions: JSON.parse(row.conditions) as RuleCondition[], auto_apply: row.auto_apply === 1, active: row.active === 1 })

/** Every rule in the order they run. */
export function listRules(sql: SqlStorage): BankRule[] {
  return sql.exec<Row>(`${RULES} ORDER BY r.position, r.id`).toArray().map(toRule)
}

function getRule(sql: SqlStorage, id: number): BankRule | null {
  const row = sql.exec<Row>(`${RULES} WHERE r.id = ?`, id).toArray()[0]
  return row ? toRule(row) : null
}

/** Creates (`id` undefined, last in order) or updates a rule. Throws LedgerError; run inside `posting(...)`. */
export function saveRule(sql: SqlStorage, input: BankRuleInput, id?: number): { rule: BankRule } {
  const stored = id === undefined ? undefined : getRule(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (input.accountId !== null) {
    const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', input.accountId).toArray()[0]
    if (!account) throw new LedgerError('Akun tidak ditemukan.', 'accountId')
    if (account.type !== 'cash' && account.type !== 'bank') throw new LedgerError('Pilih akun kas atau bank, atau kosongkan untuk semua akun.', 'accountId')
  }
  const counter = sql.exec<{ type: string; active: number; children: number }>('SELECT type, active, (SELECT count(*) FROM accounts c WHERE c.parent_id = accounts.id) AS children FROM accounts WHERE id = ?', input.counterAccountId).toArray()[0]
  if (!counter) throw new LedgerError('Akun tidak ditemukan.', 'counterAccountId')
  if (counter.children > 0) throw new LedgerError('Akun induk tidak bisa dipakai. Pilih sub-akunnya.', 'counterAccountId')
  if (!counter.active && stored?.counter_account_id !== input.counterAccountId) throw new LedgerError('Akun itu nonaktif.', 'counterAccountId')
  refuseMoneyCounter(counter.type)
  if (input.contactId !== null) {
    const contact = sql.exec<{ active: number }>('SELECT active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
    if (!contact) throw new LedgerError('Kontak tidak ditemukan.', 'contactId')
    if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Kontak itu nonaktif.', 'contactId')
  }
  const values = [input.name, input.accountId, input.direction, input.match, JSON.stringify(input.conditions), input.counterAccountId, input.contactId, input.memo, input.autoApply ? 1 : 0, input.active ? 1 : 0] as const
  if (stored) {
    sql.exec(`UPDATE bank_rules SET name = ?, account_id = ?, direction = ?, match = ?, conditions = ?, counter_account_id = ?, contact_id = ?, memo = ?, auto_apply = ?, active = ? WHERE id = ?`, ...values, stored.id)
    return { rule: getRule(sql, stored.id)! }
  }
  const position = sql.exec<{ n: number }>('SELECT coalesce(max(position), 0) + 1 AS n FROM bank_rules').one().n
  const created = sql.exec<{ id: number }>(`INSERT INTO bank_rules (name, account_id, direction, match, conditions, counter_account_id, contact_id, memo, auto_apply, active, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...values, position).one().id
  return { rule: getRule(sql, created)! }
}

/** Deletes a rule. Lines it categorized stay categorized (their transactions are untouched) but no longer name it. */
export function deleteRule(sql: SqlStorage, id: number): { deleted: true } {
  if (!getRule(sql, id)) throw missing()
  sql.exec('UPDATE statement_lines SET rule_id = NULL WHERE rule_id = ?', id)
  sql.exec('DELETE FROM bank_rules WHERE id = ?', id)
  return { deleted: true }
}

/** Moves a rule one place up or down (the order they run in); the first cannot go up nor the last down, which changes nothing. */
export function moveRule(sql: SqlStorage, id: number, direction: 'up' | 'down'): { rules: BankRule[] } {
  const ids = sql.exec<{ id: number }>('SELECT id FROM bank_rules ORDER BY position, id').toArray().map((row) => row.id)
  const at = ids.indexOf(id)
  if (at < 0) throw missing()
  const to = direction === 'up' ? at - 1 : at + 1
  if (to >= 0 && to < ids.length) [ids[at], ids[to]] = [ids[to]!, ids[at]!]
  ids.forEach((ruleId, index) => sql.exec('UPDATE bank_rules SET position = ? WHERE id = ?', index + 1, ruleId))
  return { rules: listRules(sql) }
}

/** Turns a rule on or off. */
export function setRuleActive(sql: SqlStorage, id: number, active: boolean): { rule: BankRule } {
  if (!getRule(sql, id)) throw missing()
  sql.exec('UPDATE bank_rules SET active = ? WHERE id = ?', active ? 1 : 0, id)
  return { rule: getRule(sql, id)! }
}

type NewLine = { id: number; account_id: number; account_name: string; date: string; description: string; reference: string; amount: number }
const NEW_LINES = `SELECT e.id, e.account_id, a.code || ' ' || a.name AS account_name, e.date, e.description, e.reference, e.amount
  FROM statement_lines e JOIN accounts a ON a.id = e.account_id WHERE ${EFFECTIVE_STATUS} = 'new'`

const PREVIEW_LINES = 8

/** What a rule's conditions would catch among the lines still new (its account, direction, and conditions only; rules before it are not taken into account). Writes nothing. */
export function previewRule(sql: SqlStorage, input: Pick<BankRuleInput, 'accountId' | 'direction' | 'match' | 'conditions'>): RulePreview {
  const rule: RuleShape = { account_id: input.accountId, direction: input.direction, match: input.match, conditions: input.conditions }
  const fitting = sql.exec<NewLine>(`${NEW_LINES} ORDER BY e.date DESC, e.id DESC`).toArray().filter((line) => ruleFits(rule, line))
  return { total: fitting.length, lines: fitting.slice(0, PREVIEW_LINES).map(({ reference: _reference, ...line }) => line) }
}

/**
 * Categorizes the new lines of one account (or one paste of it) by the active rules in order, the first that fits a line
 * deciding; `autoOnly` leaves out rules without "terapkan otomatis" (what a paste does). A line whose rule cannot post
 * (a locked date, an account gone inactive) is skipped and counted, not fatal: its own change is undone, the rest stand.
 */
export function applyRules(storage: DurableObjectStorage, userId: number, scope: { accountId: number; batchId?: number }, autoOnly: boolean): RuleApplied {
  const sql = storage.sql
  const rules = listRules(sql).filter((rule) => rule.active && (!autoOnly || rule.auto_apply))
  const result: RuleApplied = { categorized: 0, skipped: 0, reasons: [] }
  if (rules.length === 0) return result
  const lines = sql.exec<NewLine>(`${NEW_LINES} AND e.account_id = ?${scope.batchId === undefined ? '' : ' AND e.batch_id = ?'} ORDER BY e.date, e.id`,
    ...(scope.batchId === undefined ? [scope.accountId] : [scope.accountId, scope.batchId])).toArray()
  for (const line of lines) {
    const rule = firstRule(rules, line)
    if (!rule) continue
    try {
      storage.transactionSync(() => categorizeLines(sql, userId, { lineIds: [line.id], counterAccountId: rule.counter_account_id, contactId: rule.contact_id, memo: rule.memo, ruleId: rule.id }))
      result.categorized++
    } catch (error) {
      if (!(error instanceof LedgerError)) throw error
      result.skipped++
      if (result.reasons.length < 3 && !result.reasons.includes(error.message)) result.reasons.push(error.message)
    }
  }
  return result
}
