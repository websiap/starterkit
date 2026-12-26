import { getSetting } from '@/features/settings/read'
import {
  LOCAL_PART, PAGE_SIZE, encodeCursor,
  type AliasInfo, type AliasInput, type AliasList, type AliasPatch, type Caller, type CountedFolder, type EmailPage, type EmailPatch,
  type EmailSummary, type Folder, type IncomingEmail, type LabelInfo, type LabelInput, type LabelStat, type MailCounts, type MailQuery, type OpenedEmail,
  type ResolvedRecipient, type SetupStatus,
} from './contract'

// Runs inside the Db Durable Object. Each exported function runs within one RPC method, without an `await`, so its
// checks and writes are one atomic step. The mailbox is one shared inbox (docs/mailbox/SPEC.md): every signed-in user
// reaches all of it; only the aliases are managed by admins, which is checked here from the caller's role.

const DAY = 24 * 60 * 60
// The refusal reasons go to the sending server, in English like any SMTP reply.
const NOT_FOUND = 'Address not found'
const TOO_MANY = 'Too many new addresses today, try again later'

const now = () => Math.floor(Date.now() / 1000)

/**
 * Where mail for `local@domain` goes (docs/mailbox/SPEC.md "Inbound mail"). An existing alias decides by itself: a
 * disabled one is refused, never revived. An unknown address on the mail domain becomes an auto-created alias, while
 * the catch-all is on, the local part is valid, and today's budget lasts.
 */
export function resolveRecipient(sql: SqlStorage, local: string, domain: string, at = now()): ResolvedRecipient {
  const found = sql.exec<{ id: string; is_enabled: number }>('SELECT id, is_enabled FROM mailbox_aliases WHERE local_part = ? AND domain = ?', local, domain).toArray()[0]
  if (found) return found.is_enabled ? { ok: true, aliasId: found.id } : { ok: false, reason: NOT_FOUND }

  const mailDomain = getSetting(sql, 'mailbox.domain').trim().toLowerCase()
  if (!mailDomain || domain !== mailDomain || !getSetting(sql, 'mailbox.catchAll') || !LOCAL_PART.test(local)) return { ok: false, reason: NOT_FOUND }
  const { n } = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mailbox_aliases WHERE is_auto = 1 AND created_at > ?', at - DAY).one()
  if (n >= getSetting(sql, 'mailbox.autoAliasDailyLimit')) return { ok: false, reason: TOO_MANY }

  const id = crypto.randomUUID()
  sql.exec('INSERT INTO mailbox_aliases (id, local_part, domain, is_auto, created_at) VALUES (?, ?, ?, 1, ?)', id, local, domain, at)
  return { ok: true, aliasId: id }
}

/**
 * Stores a received message and its attachments in one transaction. False when the alias is gone (deleted while the
 * message was being parsed): the caller removes the files.
 */
export function storeEmail(storage: DurableObjectStorage, email: IncomingEmail): boolean {
  return storage.transactionSync(() => {
    if (!storage.sql.exec('SELECT 1 FROM mailbox_aliases WHERE id = ?', email.aliasId).toArray().length) return false
    storage.sql.exec(`INSERT INTO mailbox_emails (id, alias_id, message_id, from_address, from_name, to_address, subject, body_text, snippet,
        raw_key, html_key, has_attachments, size_bytes, received_at, blocked_images)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      email.id, email.aliasId, email.messageId, email.fromAddress, email.fromName, email.toAddress, email.subject, email.bodyText,
      email.snippet, email.rawKey, email.htmlKey, email.attachments.length ? 1 : 0, email.sizeBytes, email.receivedAt, email.blockedImages)
    for (const file of email.attachments) {
      storage.sql.exec('INSERT INTO mailbox_attachments (id, email_id, filename, content_type, size_bytes, r2_key, content_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        file.id, email.id, file.filename, file.contentType, file.size, file.key, file.contentId)
    }
    return true
  })
}

// ---- Reading and organising mail ----

type Param = string | number | null

const FOLDER_WHERE: Record<Folder, string> = {
  inbox: 'e.is_trashed = 0 AND e.is_archived = 0',
  starred: 'e.is_trashed = 0 AND e.is_starred = 1',
  archive: 'e.is_trashed = 0 AND e.is_archived = 1',
  trash: 'e.is_trashed = 1',
  all: 'e.is_trashed = 0',
}

type SummaryRow = Omit<EmailSummary, 'is_read' | 'is_starred' | 'is_archived' | 'is_trashed' | 'has_attachments' | 'labels'> &
  Record<'is_read' | 'is_starred' | 'is_archived' | 'is_trashed' | 'has_attachments', number>
const SUMMARY_COLUMNS = `e.id, e.alias_id, a.local_part || '@' || a.domain AS alias, e.from_address, e.from_name,
  e.to_address, e.subject, e.snippet, e.is_read, e.is_starred, e.is_archived, e.is_trashed, e.has_attachments, e.received_at`
const FROM_EMAILS = 'FROM mailbox_emails e JOIN mailbox_aliases a ON a.id = e.alias_id'
const summary = (row: SummaryRow, labels: LabelInfo[] = []): EmailSummary => ({
  ...row, is_read: !!row.is_read, is_starred: !!row.is_starred, is_archived: !!row.is_archived, is_trashed: !!row.is_trashed, has_attachments: !!row.has_attachments, labels,
})

/** The labels on each email, for up to a page of emails. */
function withLabels(sql: SqlStorage, rows: SummaryRow[]): EmailSummary[] {
  const byEmail = new Map<string, LabelInfo[]>()
  if (rows.length) {
    for (const row of sql.exec<LabelInfo & { email_id: string }>(
      `SELECT el.email_id, l.id, l.name, l.color FROM mailbox_email_labels el JOIN mailbox_labels l ON l.id = el.label_id
       WHERE el.email_id IN (${rows.map(() => '?').join(', ')}) ORDER BY l.name COLLATE NOCASE`, ...rows.map(row => row.id))) {
      byEmail.set(row.email_id, [...byEmail.get(row.email_id) ?? [], { id: row.id, name: row.name, color: row.color }])
    }
  }
  return rows.map(row => summary(row, byEmail.get(row.id)))
}

/** `"word"*` for each word, all required: a prefix search over sender, subject, and text. */
const ftsQuery = (words: string[]) => words.map(word => `"${word}"*`).join(' ')

/** One page of a folder, newest first, narrowed by alias, label, and search words. */
export function listEmails(sql: SqlStorage, query: MailQuery): EmailPage {
  const where = [FOLDER_WHERE[query.folder]]
  const params: Param[] = []
  if (query.alias) { where.push('e.alias_id = ?'); params.push(query.alias) }
  if (query.label) { where.push('e.id IN (SELECT email_id FROM mailbox_email_labels WHERE label_id = ?)'); params.push(query.label) }
  if (query.search) {
    if (!query.search.length) where.push('0 = 1')
    else { where.push('e.id IN (SELECT email_id FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH ?)'); params.push(ftsQuery(query.search)) }
  }
  if (query.cursor) { where.push('(e.received_at < ? OR (e.received_at = ? AND e.id < ?))'); params.push(query.cursor.at, query.cursor.at, query.cursor.id) }
  const rows = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} ${FROM_EMAILS} WHERE ${where.join(' AND ')} ORDER BY e.received_at DESC, e.id DESC LIMIT ?`, ...params, PAGE_SIZE + 1).toArray()
  const page = rows.slice(0, PAGE_SIZE)
  const last = page.at(-1)
  return { items: withLabels(sql, page), next: rows.length > PAGE_SIZE && last ? encodeCursor({ at: last.received_at, id: last.id }) : null }
}

/**
 * An email with its attachments. Opening it marks it read for everyone (the inbox is shared); `marked_read` is true
 * only on the call that did, which is what tells the other open tabs to refresh. A write, so the RPC method is wrapped
 * in `write`.
 */
export function openEmail(sql: SqlStorage, id: string): OpenedEmail | null {
  const row = sql.exec<SummaryRow & { message_id: string | null; body_text: string; has_html: number; blocked_images: number; size_bytes: number; raw_key: string; html_key: string | null }>(
    `SELECT ${SUMMARY_COLUMNS}, e.message_id, e.body_text, e.html_key IS NOT NULL AS has_html, e.blocked_images, e.size_bytes, e.raw_key, e.html_key ${FROM_EMAILS} WHERE e.id = ?`, id).toArray()[0]
  if (!row) return null
  const marked = !row.is_read
  if (marked) {
    sql.exec('UPDATE mailbox_emails SET is_read = 1 WHERE id = ?', id)
    row.is_read = 1
  }
  const { message_id, body_text, has_html, blocked_images, size_bytes, raw_key, html_key, ...rest } = row
  const files = sql.exec<OpenedEmail['attachments'][number] & { r2_key: string }>('SELECT id, filename, content_type, size_bytes, content_id, r2_key FROM mailbox_attachments WHERE email_id = ? ORDER BY rowid', id).toArray()
  return {
    ...withLabels(sql, [rest])[0]!, message_id, body_text, has_html: !!has_html, blocked_images, size_bytes, marked_read: marked,
    attachments: files.map(({ r2_key: _, ...file }) => file),
    keys: { raw: raw_key, ...(html_key ? { html: html_key } : {}), ...Object.fromEntries(files.map(file => [file.id, file.r2_key])) },
  }
}

const labelExists = (sql: SqlStorage, id: string) => sql.exec('SELECT 1 FROM mailbox_labels WHERE id = ?', id).toArray().length > 0

/**
 * Changes an email's flags and labels. Trashing stamps `trashed_at` (the purge reads it) and restoring clears it.
 * 'unknown-label' when a label id does not exist (nothing changes); null when the email does not.
 */
export function updateEmail(sql: SqlStorage, id: string, patch: EmailPatch, at = now()): EmailSummary | 'unknown-label' | null {
  if (!sql.exec('SELECT 1 FROM mailbox_emails WHERE id = ?', id).toArray().length) return null
  for (const label of [patch.addLabel, patch.removeLabel]) if (label !== undefined && !labelExists(sql, label)) return 'unknown-label'
  const set: string[] = []
  const params: Param[] = []
  if (patch.read !== undefined) { set.push('is_read = ?'); params.push(+patch.read) }
  if (patch.starred !== undefined) { set.push('is_starred = ?'); params.push(+patch.starred) }
  if (patch.archived !== undefined) { set.push('is_archived = ?'); params.push(+patch.archived) }
  if (patch.trashed === true) { set.push('is_trashed = 1', 'trashed_at = COALESCE(trashed_at, ?)'); params.push(at) }
  if (patch.trashed === false) set.push('is_trashed = 0', 'trashed_at = NULL')
  if (set.length) sql.exec(`UPDATE mailbox_emails SET ${set.join(', ')} WHERE id = ?`, ...params, id)
  if (patch.addLabel) sql.exec('INSERT OR IGNORE INTO mailbox_email_labels (email_id, label_id) VALUES (?, ?)', id, patch.addLabel)
  if (patch.removeLabel) sql.exec('DELETE FROM mailbox_email_labels WHERE email_id = ? AND label_id = ?', id, patch.removeLabel)
  return withLabels(sql, [sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} ${FROM_EMAILS} WHERE e.id = ?`, id).one()])[0]!
}

/**
 * The same change for up to MAX_BULK emails. A missing id is skipped; returns how many changed, or 'unknown-label'
 * (checked first, so nothing changes).
 */
export function bulkUpdate(sql: SqlStorage, ids: string[], patch: EmailPatch): { updated: number } | 'unknown-label' {
  for (const label of [patch.addLabel, patch.removeLabel]) if (label !== undefined && !labelExists(sql, label)) return 'unknown-label'
  let updated = 0
  for (const id of ids) if (updateEmail(sql, id, patch)) updated++
  return { updated }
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
export function deleteEmail(sql: SqlStorage, id: string): string[] | 'not-trashed' | null {
  const row = sql.exec<{ is_trashed: number }>('SELECT is_trashed FROM mailbox_emails WHERE id = ?', id).toArray()[0]
  if (!row) return null
  if (!row.is_trashed) return 'not-trashed'
  const keys = emailKeys(sql, 'e.id = ?', id)
  sql.exec('DELETE FROM mailbox_emails WHERE id = ?', id)
  return keys
}

/** Deletes the trashed ones of `ids` for good. Returns how many, and the R2 keys the caller must delete. */
export function bulkDelete(sql: SqlStorage, ids: string[]): { deleted: number; keys: string[] } {
  const keys: string[] = []
  let deleted = 0
  for (const id of ids) {
    const result = deleteEmail(sql, id)
    if (Array.isArray(result)) { keys.push(...result); deleted++ }
  }
  return { deleted, keys }
}

export type InlineFile = { content_id: string; content_type: string; size_bytes: number; r2_key: string }

/** What serving an email's body needs: the HTML key (null when the message has none) and the files its `cid:` images name. */
export function bodyFiles(sql: SqlStorage, id: string): { html_key: string | null; inline: InlineFile[] } | null {
  const row = sql.exec<{ html_key: string | null }>('SELECT html_key FROM mailbox_emails WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const inline = sql.exec<InlineFile>("SELECT content_id, content_type, size_bytes, r2_key FROM mailbox_attachments WHERE email_id = ? AND content_id != ''", id).toArray()
  return { html_key: row.html_key, inline }
}

export function rawFile(sql: SqlStorage, id: string): { raw_key: string } | null {
  return sql.exec<{ raw_key: string }>('SELECT raw_key FROM mailbox_emails WHERE id = ?', id).toArray()[0] ?? null
}

export function attachmentFile(sql: SqlStorage, id: string): { r2_key: string; filename: string; content_type: string } | null {
  return sql.exec<{ r2_key: string; filename: string; content_type: string }>('SELECT r2_key, filename, content_type FROM mailbox_attachments WHERE id = ?', id).toArray()[0] ?? null
}

/** Unread mail per folder, per alias (inbox mail only), and per label (outside the trash). */
export function mailCounts(sql: SqlStorage): MailCounts {
  const sums = sql.exec<Record<CountedFolder, number | null>>(
    `SELECT sum(${FOLDER_WHERE.inbox}) AS inbox, sum(${FOLDER_WHERE.starred}) AS starred, sum(${FOLDER_WHERE.archive}) AS archive, sum(${FOLDER_WHERE.trash}) AS trash
     FROM mailbox_emails e WHERE e.is_read = 0`).one()
  const aliases: Record<string, number> = {}
  for (const row of sql.exec<{ alias_id: string; n: number }>(
    `SELECT e.alias_id, count(*) AS n FROM mailbox_emails e WHERE e.is_read = 0 AND ${FOLDER_WHERE.inbox} GROUP BY e.alias_id`)) aliases[row.alias_id] = row.n
  const labels: Record<string, number> = {}
  for (const row of sql.exec<{ label_id: string; n: number }>(
    `SELECT el.label_id, count(*) AS n FROM mailbox_email_labels el JOIN mailbox_emails e ON e.id = el.email_id
     WHERE e.is_read = 0 AND ${FOLDER_WHERE.all} GROUP BY el.label_id`)) labels[row.label_id] = row.n
  return { folders: { inbox: sums.inbox ?? 0, starred: sums.starred ?? 0, archive: sums.archive ?? 0, trash: sums.trash ?? 0 }, aliases, labels }
}

// ---- Aliases (read by everyone, managed by admins) ----

type AliasRow = Omit<AliasInfo, 'is_enabled' | 'is_auto'> & { is_enabled: number; is_auto: number }
const ALIAS_SELECT = `SELECT a.id, a.local_part, a.domain, a.local_part || '@' || a.domain AS address, a.label, a.note,
  a.is_enabled, a.is_auto, a.created_at, (SELECT count(*) FROM mailbox_emails e WHERE e.alias_id = a.id) AS email_count
  FROM mailbox_aliases a`
const aliasInfo = (row: AliasRow): AliasInfo => ({ ...row, is_enabled: !!row.is_enabled, is_auto: !!row.is_auto })

export function listAliases(sql: SqlStorage): AliasList {
  return {
    domain: getSetting(sql, 'mailbox.domain').trim().toLowerCase(),
    items: sql.exec<AliasRow>(`${ALIAS_SELECT} ORDER BY a.local_part`).toArray().map(aliasInfo),
  }
}

const aliasById = (sql: SqlStorage, id: string) => aliasInfo(sql.exec<AliasRow>(`${ALIAS_SELECT} WHERE a.id = ?`, id).one())
const aliasExists = (sql: SqlStorage, id: string) => sql.exec('SELECT 1 FROM mailbox_aliases WHERE id = ?', id).toArray().length > 0

/** Creates an alias on the mail domain. 'forbidden' for a non-admin; 'taken' for an address already in use. */
export function createAlias(sql: SqlStorage, caller: Caller, input: AliasInput, at = now()): AliasInfo | 'forbidden' | 'no-domain' | 'taken' {
  if (!caller.admin) return 'forbidden'
  const domain = getSetting(sql, 'mailbox.domain').trim().toLowerCase()
  if (!domain) return 'no-domain'
  if (sql.exec('SELECT 1 FROM mailbox_aliases WHERE local_part = ? AND domain = ?', input.local, domain).toArray().length) return 'taken'
  const id = crypto.randomUUID()
  sql.exec('INSERT INTO mailbox_aliases (id, created_by, local_part, domain, label, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, caller.id, input.local, domain, input.label, input.note, at)
  return aliasById(sql, id)
}

export function updateAlias(sql: SqlStorage, caller: Caller, id: string, patch: AliasPatch): AliasInfo | 'forbidden' | null {
  if (!caller.admin) return 'forbidden'
  if (!aliasExists(sql, id)) return null
  const set: string[] = []
  const params: Param[] = []
  if (patch.label !== undefined) { set.push('label = ?'); params.push(patch.label) }
  if (patch.note !== undefined) { set.push('note = ?'); params.push(patch.note) }
  if (patch.enabled !== undefined) { set.push('is_enabled = ?'); params.push(+patch.enabled) }
  if (set.length) sql.exec(`UPDATE mailbox_aliases SET ${set.join(', ')} WHERE id = ?`, ...params, id)
  return aliasById(sql, id)
}

/** Deletes an alias with its mail (cascade). Returns the R2 keys of that mail for the caller to delete, 'forbidden', or null when missing. */
export function deleteAlias(sql: SqlStorage, caller: Caller, id: string): string[] | 'forbidden' | null {
  if (!caller.admin) return 'forbidden'
  if (!aliasExists(sql, id)) return null
  const keys = emailKeys(sql, 'e.alias_id = ?', id)
  sql.exec('DELETE FROM mailbox_aliases WHERE id = ?', id)
  return keys
}

// ---- Labels (shared by everyone) ----

export function listLabels(sql: SqlStorage): LabelStat[] {
  return sql.exec<LabelStat>(`SELECT l.id, l.name, l.color, (SELECT count(*) FROM mailbox_email_labels el WHERE el.label_id = l.id) AS email_count
    FROM mailbox_labels l ORDER BY l.name COLLATE NOCASE`).toArray()
}

const labelById = (sql: SqlStorage, id: string) => sql.exec<LabelStat>(
  'SELECT l.id, l.name, l.color, (SELECT count(*) FROM mailbox_email_labels el WHERE el.label_id = l.id) AS email_count FROM mailbox_labels l WHERE l.id = ?', id).one()

/** 'taken' when a label of that name exists (any case). */
export function createLabel(sql: SqlStorage, input: LabelInput, at = now()): LabelStat | 'taken' {
  if (sql.exec('SELECT 1 FROM mailbox_labels WHERE name = ?', input.name).toArray().length) return 'taken'
  const id = crypto.randomUUID()
  sql.exec('INSERT INTO mailbox_labels (id, name, color, created_at) VALUES (?, ?, ?, ?)', id, input.name, input.color ?? '#2563eb', at)
  return labelById(sql, id)
}

export function updateLabel(sql: SqlStorage, id: string, patch: Partial<LabelInput>): LabelStat | 'taken' | null {
  if (!labelExists(sql, id)) return null
  if (patch.name !== undefined && sql.exec('SELECT 1 FROM mailbox_labels WHERE name = ? AND id != ?', patch.name, id).toArray().length) return 'taken'
  if (patch.name !== undefined) sql.exec('UPDATE mailbox_labels SET name = ? WHERE id = ?', patch.name, id)
  if (patch.color !== undefined) sql.exec('UPDATE mailbox_labels SET color = ? WHERE id = ?', patch.color, id)
  return labelById(sql, id)
}

/** Deletes the label and its links (cascade); the emails stay. */
export function deleteLabel(sql: SqlStorage, id: string): boolean {
  if (!labelExists(sql, id)) return false
  sql.exec('DELETE FROM mailbox_labels WHERE id = ?', id)
  return true
}

// ---- Trash purge ----

export const PURGE_BATCH = 50

/**
 * Deletes up to PURGE_BATCH emails trashed before `cutoff` (Unix seconds), oldest first. Returns their R2 keys and
 * whether the batch was full (there may be more). The database goes first: a failed R2 delete leaves an orphan file.
 */
export function purgeTrash(sql: SqlStorage, cutoff: number): { keys: string[]; more: boolean } {
  const due = 'e.id IN (SELECT id FROM mailbox_emails WHERE is_trashed = 1 AND trashed_at < ? ORDER BY trashed_at, id LIMIT ?)'
  const keys = emailKeys(sql, due, cutoff, PURGE_BATCH)
  const { n } = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mailbox_emails e WHERE ' + due, cutoff, PURGE_BATCH).one()
  sql.exec('DELETE FROM mailbox_emails WHERE id IN (SELECT id FROM mailbox_emails WHERE is_trashed = 1 AND trashed_at < ? ORDER BY trashed_at, id LIMIT ?)', cutoff, PURGE_BATCH)
  return { keys, more: n >= PURGE_BATCH }
}

/** The retention setting, in seconds. */
export const retentionSeconds = (sql: SqlStorage) => getSetting(sql, 'mailbox.trashRetentionDays') * DAY

// ---- Setup guide ----

/** The setup so far. A received message is the only proof that Email Routing reaches the Worker. */
export function setupStatus(sql: SqlStorage): SetupStatus {
  const { n, last } = sql.exec<{ n: number; last: number | null }>('SELECT count(*) AS n, max(received_at) AS last FROM mailbox_emails').one()
  return {
    domain: getSetting(sql, 'mailbox.domain').trim().toLowerCase(),
    catchAll: !!getSetting(sql, 'mailbox.catchAll'),
    aliases: sql.exec<{ n: number }>('SELECT count(*) AS n FROM mailbox_aliases').one().n,
    emails: n,
    lastReceivedAt: last,
  }
}
