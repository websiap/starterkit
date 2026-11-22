import { getSetting } from '@/features/settings/read'
import {
  LOCAL_PART, PAGE_SIZE, encodeCursor,
  type Account, type AliasInfo, type AliasList, type AliasInput, type AliasPatch, type Caller, type EmailDetail, type EmailPage, type EmailPatch,
  type EmailSummary, type Folder, type IncomingEmail, type MailCounts, type MailQuery, type ResolvedRecipient,
} from './contract'

// Runs inside the Db Durable Object. Each exported function runs within one RPC method, without an `await`, so its
// checks and writes are one atomic step.

const DAY = 24 * 60 * 60
// The refusal reasons go to the sending server, in English like any SMTP reply.
const NOT_FOUND = 'Address not found'
const TOO_MANY = 'Too many new addresses today, try again later'

const now = () => Math.floor(Date.now() / 1000)

/** The account that owns auto-created aliases: the setting's username if active, else the first active admin. */
function catchAllOwner(sql: SqlStorage): number | null {
  const name = getSetting(sql, 'mailbox.catchAllOwner').trim().toLowerCase()
  const named = name ? sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ? AND active = 1', name).toArray()[0] : undefined
  return named?.id ?? sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1").toArray()[0]?.id ?? null
}

/**
 * Where mail for `local@domain` goes (docs/mailbox/SPEC.md "Inbound mail"). An existing alias decides by itself: a
 * disabled one is refused, never revived. An unknown address on the mail domain becomes an auto-created alias of the
 * catch-all owner, while the catch-all is on, the local part is valid, and today's budget lasts.
 */
export function resolveRecipient(sql: SqlStorage, local: string, domain: string, at = now()): ResolvedRecipient {
  const found = sql.exec<{ id: string; user_id: number; is_enabled: number }>(
    'SELECT id, user_id, is_enabled FROM mailbox_aliases WHERE local_part = ? AND domain = ?', local, domain).toArray()[0]
  if (found) return found.is_enabled ? { ok: true, aliasId: found.id, userId: found.user_id } : { ok: false, reason: NOT_FOUND }

  const mailDomain = getSetting(sql, 'mailbox.domain').trim().toLowerCase()
  if (!mailDomain || domain !== mailDomain || !getSetting(sql, 'mailbox.catchAll') || !LOCAL_PART.test(local)) return { ok: false, reason: NOT_FOUND }
  const { n } = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mailbox_aliases WHERE is_auto = 1 AND created_at > ?', at - DAY).one()
  if (n >= getSetting(sql, 'mailbox.autoAliasDailyLimit')) return { ok: false, reason: TOO_MANY }
  const owner = catchAllOwner(sql)
  if (owner === null) return { ok: false, reason: NOT_FOUND }

  const id = crypto.randomUUID()
  sql.exec('INSERT INTO mailbox_aliases (id, user_id, local_part, domain, is_auto, created_at) VALUES (?, ?, ?, ?, 1, ?)', id, owner, local, domain, at)
  return { ok: true, aliasId: id, userId: owner }
}

/**
 * Stores a received message and its attachments in one transaction. The owner is read from the alias, not taken from
 * the caller. Returns false when the alias is gone (deleted while the message was being parsed).
 */
export function storeEmail(storage: DurableObjectStorage, email: IncomingEmail): boolean {
  return storage.transactionSync(() => {
    const alias = storage.sql.exec<{ user_id: number }>('SELECT user_id FROM mailbox_aliases WHERE id = ?', email.aliasId).toArray()[0]
    if (!alias) return false
    storage.sql.exec(`INSERT INTO mailbox_emails (id, alias_id, user_id, message_id, from_address, from_name, to_address, subject, body_text, snippet,
        raw_key, html_key, has_attachments, size_bytes, received_at, blocked_images)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      email.id, email.aliasId, alias.user_id, email.messageId, email.fromAddress, email.fromName, email.toAddress, email.subject, email.bodyText,
      email.snippet, email.rawKey, email.htmlKey, email.attachments.length ? 1 : 0, email.sizeBytes, email.receivedAt, email.blockedImages)
    for (const file of email.attachments) {
      storage.sql.exec('INSERT INTO mailbox_attachments (id, email_id, filename, content_type, size_bytes, r2_key, content_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        file.id, email.id, file.filename, file.contentType, file.size, file.key, file.contentId)
    }
    return true
  })
}

// ---- Reading and organising mail ----
// Ownership lives here (docs/mailbox/SPEC.md "Data model"): a member reaches only their own aliases and mail, an admin
// reaches every account's. A record out of reach answers like a missing one (null), so its existence does not leak.

type Param = string | number | null
type Scope = { where: string; params: number[] }

/** The rows the caller may reach, by the owner column `column`: all for an admin, their own for a member. */
const reach = (caller: Caller, column: string): Scope => (caller.admin ? { where: '1 = 1', params: [] } : { where: `${column} = ?`, params: [caller.id] })

/** The accounts a list covers. A member always gets their own, whatever they ask for. */
function covered(caller: Caller, account: Account, column: string): Scope {
  if (!caller.admin || account === 'me') return { where: `${column} = ?`, params: [caller.id] }
  return account === 'all' ? { where: '1 = 1', params: [] } : { where: `${column} = ?`, params: [account] }
}

const FOLDER_WHERE: Record<Folder, string> = {
  inbox: 'e.is_trashed = 0 AND e.is_archived = 0',
  starred: 'e.is_trashed = 0 AND e.is_starred = 1',
  archive: 'e.is_trashed = 0 AND e.is_archived = 1',
  trash: 'e.is_trashed = 1',
}

type SummaryRow = Omit<EmailSummary, 'is_read' | 'is_starred' | 'is_archived' | 'is_trashed' | 'has_attachments'> &
  Record<'is_read' | 'is_starred' | 'is_archived' | 'is_trashed' | 'has_attachments', number>
const SUMMARY_COLUMNS = `e.id, e.alias_id, a.local_part || '@' || a.domain AS alias, e.user_id, u.username AS owner, e.from_address, e.from_name,
  e.to_address, e.subject, e.snippet, e.is_read, e.is_starred, e.is_archived, e.is_trashed, e.has_attachments, e.received_at`
const FROM_EMAILS = 'FROM mailbox_emails e JOIN mailbox_aliases a ON a.id = e.alias_id JOIN users u ON u.id = e.user_id'
const summary = (row: SummaryRow): EmailSummary => ({
  ...row, is_read: !!row.is_read, is_starred: !!row.is_starred, is_archived: !!row.is_archived, is_trashed: !!row.is_trashed, has_attachments: !!row.has_attachments,
})

/** One page of a folder, newest first. `query.account` and `query.alias` narrow it inside what the caller may reach. */
export function listEmails(sql: SqlStorage, caller: Caller, query: MailQuery): EmailPage {
  const scope = covered(caller, query.account, 'e.user_id')
  const where = [scope.where, FOLDER_WHERE[query.folder]]
  const params: Param[] = [...scope.params]
  if (query.alias) { where.push('e.alias_id = ?'); params.push(query.alias) }
  if (query.cursor) { where.push('(e.received_at < ? OR (e.received_at = ? AND e.id < ?))'); params.push(query.cursor.at, query.cursor.at, query.cursor.id) }
  const rows = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} ${FROM_EMAILS} WHERE ${where.join(' AND ')} ORDER BY e.received_at DESC, e.id DESC LIMIT ?`, ...params, PAGE_SIZE + 1).toArray()
  const page = rows.slice(0, PAGE_SIZE)
  const last = page.at(-1)
  return { items: page.map(summary), next: rows.length > PAGE_SIZE && last ? encodeCursor({ at: last.received_at, id: last.id }) : null }
}

/**
 * An email with its attachments. Opening it marks it read for its owner only: an admin looking at another account's
 * mail leaves it unread. A write, so the RPC method is wrapped in `write`.
 */
export function openEmail(sql: SqlStorage, caller: Caller, id: string): EmailDetail | null {
  const scope = reach(caller, 'e.user_id')
  const row = sql.exec<SummaryRow & { message_id: string | null; body_text: string; has_html: number; blocked_images: number; size_bytes: number }>(
    `SELECT ${SUMMARY_COLUMNS}, e.message_id, e.body_text, e.html_key IS NOT NULL AS has_html, e.blocked_images, e.size_bytes ${FROM_EMAILS} WHERE e.id = ? AND ${scope.where}`,
    id, ...scope.params).toArray()[0]
  if (!row) return null
  if (row.user_id === caller.id && !row.is_read) {
    sql.exec('UPDATE mailbox_emails SET is_read = 1 WHERE id = ?', id)
    row.is_read = 1
  }
  const { message_id, body_text, has_html, blocked_images, size_bytes, ...rest } = row
  return {
    ...summary(rest), message_id, body_text, has_html: !!has_html, blocked_images, size_bytes,
    attachments: sql.exec<EmailDetail['attachments'][number]>('SELECT id, filename, content_type, size_bytes, content_id FROM mailbox_attachments WHERE email_id = ? ORDER BY rowid', id).toArray(),
  }
}

/**
 * Changes an email's flags. Trashing stamps `trashed_at` (the purge reads it) and restoring clears it. `read` applies
 * to the owner only: read state stays the owner's, so an admin's `read` on another account's email is left out.
 */
export function updateEmail(sql: SqlStorage, caller: Caller, id: string, patch: EmailPatch, at = now()): EmailSummary | null {
  const scope = reach(caller, 'e.user_id')
  const row = sql.exec<{ user_id: number }>(`SELECT e.user_id FROM mailbox_emails e WHERE e.id = ? AND ${scope.where}`, id, ...scope.params).toArray()[0]
  if (!row) return null
  const set: string[] = []
  const params: Param[] = []
  if (patch.read !== undefined && row.user_id === caller.id) { set.push('is_read = ?'); params.push(+patch.read) }
  if (patch.starred !== undefined) { set.push('is_starred = ?'); params.push(+patch.starred) }
  if (patch.archived !== undefined) { set.push('is_archived = ?'); params.push(+patch.archived) }
  if (patch.trashed === true) { set.push('is_trashed = 1', 'trashed_at = COALESCE(trashed_at, ?)'); params.push(at) }
  if (patch.trashed === false) set.push('is_trashed = 0', 'trashed_at = NULL')
  if (set.length) sql.exec(`UPDATE mailbox_emails SET ${set.join(', ')} WHERE id = ?`, ...params, id)
  return summary(sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} ${FROM_EMAILS} WHERE e.id = ?`, id).one())
}

/** The R2 keys of an email: its raw message, its HTML body, and its attachments. */
function emailKeys(sql: SqlStorage, where: string, ...params: Param[]): string[] {
  return sql.exec<{ key: string }>(
    `SELECT e.raw_key AS key FROM mailbox_emails e WHERE ${where}
     UNION ALL SELECT e.html_key FROM mailbox_emails e WHERE e.html_key IS NOT NULL AND ${where}
     UNION ALL SELECT f.r2_key FROM mailbox_attachments f JOIN mailbox_emails e ON e.id = f.email_id WHERE ${where}`,
    ...params, ...params, ...params).toArray().map(row => row.key)
}

/**
 * Deletes an email for good, from the trash only. Returns the R2 keys the caller must delete (the database goes first,
 * so a failed R2 delete leaves an orphan file, never a row pointing at nothing), 'not-trashed', or null when missing.
 */
export function deleteEmail(sql: SqlStorage, caller: Caller, id: string): string[] | 'not-trashed' | null {
  const scope = reach(caller, 'e.user_id')
  const row = sql.exec<{ is_trashed: number }>(`SELECT e.is_trashed FROM mailbox_emails e WHERE e.id = ? AND ${scope.where}`, id, ...scope.params).toArray()[0]
  if (!row) return null
  if (!row.is_trashed) return 'not-trashed'
  const keys = emailKeys(sql, 'e.id = ?', id)
  sql.exec('DELETE FROM mailbox_emails WHERE id = ?', id)
  return keys
}

export type InlineFile = { content_id: string; content_type: string; size_bytes: number; r2_key: string }

/** What serving an email's body needs: the HTML key (null when the message has none) and the files its `cid:` images name. */
export function bodyFiles(sql: SqlStorage, caller: Caller, id: string): { html_key: string | null; inline: InlineFile[] } | null {
  const scope = reach(caller, 'e.user_id')
  const row = sql.exec<{ html_key: string | null }>(`SELECT e.html_key FROM mailbox_emails e WHERE e.id = ? AND ${scope.where}`, id, ...scope.params).toArray()[0]
  if (!row) return null
  const inline = sql.exec<InlineFile>("SELECT content_id, content_type, size_bytes, r2_key FROM mailbox_attachments WHERE email_id = ? AND content_id != ''", id).toArray()
  return { html_key: row.html_key, inline }
}

export function rawFile(sql: SqlStorage, caller: Caller, id: string): { raw_key: string } | null {
  const scope = reach(caller, 'e.user_id')
  return sql.exec<{ raw_key: string }>(`SELECT e.raw_key FROM mailbox_emails e WHERE e.id = ? AND ${scope.where}`, id, ...scope.params).toArray()[0] ?? null
}

export function attachmentFile(sql: SqlStorage, caller: Caller, id: string): { r2_key: string; filename: string; content_type: string } | null {
  const scope = reach(caller, 'e.user_id')
  return sql.exec<{ r2_key: string; filename: string; content_type: string }>(
    `SELECT f.r2_key, f.filename, f.content_type FROM mailbox_attachments f JOIN mailbox_emails e ON e.id = f.email_id WHERE f.id = ? AND ${scope.where}`,
    id, ...scope.params).toArray()[0] ?? null
}

/** Unread mail per folder and per alias (inbox mail only), inside the accounts the caller asked for. */
export function mailCounts(sql: SqlStorage, caller: Caller, account: Account): MailCounts {
  const scope = covered(caller, account, 'e.user_id')
  const sums = sql.exec<Record<Folder, number | null>>(
    `SELECT sum(${FOLDER_WHERE.inbox}) AS inbox, sum(${FOLDER_WHERE.starred}) AS starred, sum(${FOLDER_WHERE.archive}) AS archive, sum(${FOLDER_WHERE.trash}) AS trash
     FROM mailbox_emails e WHERE e.is_read = 0 AND ${scope.where}`, ...scope.params).one()
  const aliases: Record<string, number> = {}
  for (const row of sql.exec<{ alias_id: string; n: number }>(
    `SELECT e.alias_id, count(*) AS n FROM mailbox_emails e WHERE e.is_read = 0 AND ${FOLDER_WHERE.inbox} AND ${scope.where} GROUP BY e.alias_id`, ...scope.params)) aliases[row.alias_id] = row.n
  return { folders: { inbox: sums.inbox ?? 0, starred: sums.starred ?? 0, archive: sums.archive ?? 0, trash: sums.trash ?? 0 }, aliases }
}

// ---- Aliases ----

type AliasRow = Omit<AliasInfo, 'is_enabled' | 'is_auto'> & { is_enabled: number; is_auto: number }
const ALIAS_SELECT = `SELECT a.id, a.user_id, u.username AS owner, a.local_part, a.domain, a.local_part || '@' || a.domain AS address, a.label, a.note,
  a.is_enabled, a.is_auto, a.created_at, (SELECT count(*) FROM mailbox_emails e WHERE e.alias_id = a.id) AS email_count
  FROM mailbox_aliases a JOIN users u ON u.id = a.user_id`
const aliasInfo = (row: AliasRow): AliasInfo => ({ ...row, is_enabled: !!row.is_enabled, is_auto: !!row.is_auto })

export function listAliases(sql: SqlStorage, caller: Caller, account: Account): AliasList {
  const scope = covered(caller, account, 'a.user_id')
  return {
    domain: getSetting(sql, 'mailbox.domain').trim().toLowerCase(),
    items: sql.exec<AliasRow>(`${ALIAS_SELECT} WHERE ${scope.where} ORDER BY a.local_part`, ...scope.params).toArray().map(aliasInfo),
  }
}

const aliasById = (sql: SqlStorage, id: string) => aliasInfo(sql.exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ?`, id).one())

/**
 * Creates an alias on the mail domain. A member's is their own; an admin may name the owner (`input.account`).
 * 'no-account' is an owner that does not exist or is not the caller's to name; 'taken' an address already in use.
 */
export function createAlias(sql: SqlStorage, caller: Caller, input: AliasInput, at = now()): AliasInfo | 'no-domain' | 'no-account' | 'taken' {
  const domain = getSetting(sql, 'mailbox.domain').trim().toLowerCase()
  if (!domain) return 'no-domain'
  const owner = input.account ?? caller.id
  if (!caller.admin && owner !== caller.id) return 'no-account'
  if (!sql.exec('SELECT 1 FROM users WHERE id = ? AND active = 1', owner).toArray().length) return 'no-account'
  if (sql.exec('SELECT 1 FROM mailbox_aliases WHERE local_part = ? AND domain = ?', input.local, domain).toArray().length) return 'taken'
  const id = crypto.randomUUID()
  sql.exec('INSERT INTO mailbox_aliases (id, user_id, local_part, domain, label, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, owner, input.local, domain, input.label, input.note, at)
  return aliasById(sql, id)
}

export function updateAlias(sql: SqlStorage, caller: Caller, id: string, patch: AliasPatch): AliasInfo | null {
  const scope = reach(caller, 'a.user_id')
  if (!sql.exec(`SELECT 1 FROM mailbox_aliases a WHERE a.id = ? AND ${scope.where}`, id, ...scope.params).toArray().length) return null
  const set: string[] = []
  const params: Param[] = []
  if (patch.label !== undefined) { set.push('label = ?'); params.push(patch.label) }
  if (patch.note !== undefined) { set.push('note = ?'); params.push(patch.note) }
  if (patch.enabled !== undefined) { set.push('is_enabled = ?'); params.push(+patch.enabled) }
  if (set.length) sql.exec(`UPDATE mailbox_aliases SET ${set.join(', ')} WHERE id = ?`, ...params, id)
  return aliasById(sql, id)
}

/** Deletes an alias with its mail (cascade). Returns the R2 keys of that mail for the caller to delete, or null when missing. */
export function deleteAlias(sql: SqlStorage, caller: Caller, id: string): string[] | null {
  const scope = reach(caller, 'a.user_id')
  if (!sql.exec(`SELECT 1 FROM mailbox_aliases a WHERE a.id = ? AND ${scope.where}`, id, ...scope.params).toArray().length) return null
  const keys = emailKeys(sql, 'e.alias_id = ?', id)
  sql.exec('DELETE FROM mailbox_aliases WHERE id = ?', id)
  return keys
}
