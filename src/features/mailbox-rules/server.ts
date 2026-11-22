import { getSetting } from '@/features/settings/read'
import { MAX_RULES, matches, type Envelope, type RuleInfo, type RuleInput, type RuleList, type Verdict } from './contract'

// Runs inside the Db Durable Object, one function per RPC method and no `await`, so checks and writes are one step.
// Rules are the admins' (their routes live under /api/admin); the email handler only asks for a verdict.

type Row = {
  id: string; position: number; name: string; field: RuleInfo['field']; match: RuleInfo['match']; value: string; action: RuleInfo['action']
  forward_to: string; keep_copy: number; telegram: number; telegram_format: RuleInfo['telegramFormat']; telegram_rich: number
  is_enabled: number; hits: number; last_hit_at: number | null
}

const now = () => Math.floor(Date.now() / 1000)
const toInfo = (row: Row): RuleInfo => ({
  id: row.id, position: row.position, name: row.name, field: row.field, match: row.match, value: row.value, action: row.action,
  forwardTo: row.forward_to, keepCopy: row.keep_copy === 1,
  telegram: row.telegram === 1, telegramFormat: row.telegram_format, telegramRich: row.telegram_rich === 1, enabled: row.is_enabled === 1, hits: row.hits, last_hit_at: row.last_hit_at,
})
const rows = (sql: SqlStorage) => sql.exec<Row>('SELECT * FROM mailbox_rules ORDER BY position').toArray()
const one = (sql: SqlStorage, id: string) => sql.exec<Row>('SELECT * FROM mailbox_rules WHERE id = ?', id).toArray()[0]
const mailDomain = (sql: SqlStorage) => getSetting(sql, 'mailbox.domain').trim().toLowerCase()

export type Refusal = 'loop' | 'full'

/** Forwarding to the mail domain itself would bring the message back to this Worker, again and again. */
const loops = (sql: SqlStorage, input: RuleInput) => {
  const domain = mailDomain(sql)
  return input.action === 'forward' && !!domain && (input.forwardTo.endsWith(`@${domain}`) || input.forwardTo.endsWith(`.${domain}`))
}

export function listRules(sql: SqlStorage): RuleList {
  return { domain: mailDomain(sql), items: rows(sql).map(toInfo) }
}

export function createRule(sql: SqlStorage, input: RuleInput): RuleInfo | Refusal {
  if (loops(sql, input)) return 'loop'
  const { n, last } = sql.exec<{ n: number; last: number | null }>('SELECT count(*) AS n, max(position) AS last FROM mailbox_rules').one()
  if (n >= MAX_RULES) return 'full'
  const id = crypto.randomUUID()
  sql.exec(`INSERT INTO mailbox_rules (id, position, name, field, match, value, action, forward_to, keep_copy, telegram, telegram_format, telegram_rich, is_enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  id, (last ?? 0) + 1, input.name, input.field, input.match, input.value, input.action, input.forwardTo, input.keepCopy ? 1 : 0,
  input.telegram ? 1 : 0, input.telegramFormat, input.telegramRich ? 1 : 0, input.enabled ? 1 : 0, now())
  return toInfo(one(sql, id)!)
}

/** Replaces the rule's condition and action; its place and hit count stay. Null: no such rule. */
export function updateRule(sql: SqlStorage, id: string, input: RuleInput): RuleInfo | Refusal | null {
  if (!one(sql, id)) return null
  if (loops(sql, input)) return 'loop'
  sql.exec(`UPDATE mailbox_rules SET name = ?, field = ?, match = ?, value = ?, action = ?, forward_to = ?, keep_copy = ?,
    telegram = ?, telegram_format = ?, telegram_rich = ?, is_enabled = ? WHERE id = ?`,
  input.name, input.field, input.match, input.value, input.action, input.forwardTo, input.keepCopy ? 1 : 0,
  input.telegram ? 1 : 0, input.telegramFormat, input.telegramRich ? 1 : 0, input.enabled ? 1 : 0, id)
  return toInfo(one(sql, id)!)
}

export function deleteRule(sql: SqlStorage, id: string): boolean {
  return sql.exec('DELETE FROM mailbox_rules WHERE id = ?', id).rowsWritten > 0
}

/** Swaps the rule with its neighbour above (`up`) or below. False: no such rule; at the edge nothing changes. */
export function moveRule(sql: SqlStorage, id: string, direction: 'up' | 'down'): boolean {
  const rule = one(sql, id)
  if (!rule) return false
  const neighbour = sql.exec<{ id: string; position: number }>(direction === 'up'
    ? 'SELECT id, position FROM mailbox_rules WHERE position < ? ORDER BY position DESC LIMIT 1'
    : 'SELECT id, position FROM mailbox_rules WHERE position > ? ORDER BY position LIMIT 1', rule.position).toArray()[0]
  if (!neighbour) return true
  sql.exec('UPDATE mailbox_rules SET position = ? WHERE id = ?', neighbour.position, rule.id)
  sql.exec('UPDATE mailbox_rules SET position = ? WHERE id = ?', rule.position, neighbour.id)
  return true
}

/** The first enabled rule, in order, whose condition holds; it counts the hit. Null: no rule matched (store as usual). */
export function verdict(sql: SqlStorage, envelope: Envelope): Verdict | null {
  const rule = sql.exec<Row>('SELECT * FROM mailbox_rules WHERE is_enabled = 1 ORDER BY position').toArray().find(row => matches(row, envelope))
  if (!rule) return null
  sql.exec('UPDATE mailbox_rules SET hits = hits + 1, last_hit_at = ? WHERE id = ?', now(), rule.id)
  return {
    ruleId: rule.id, action: rule.action, forwardTo: rule.forward_to, keepCopy: rule.keep_copy === 1,
    telegram: rule.telegram === 1 ? { format: rule.telegram_format, rich: rule.telegram_rich === 1 } : null,
  }
}
