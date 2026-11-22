import { getSetting } from '@/features/settings/read'
import { LOCAL_PART, type IncomingEmail, type ResolvedRecipient } from './contract'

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
