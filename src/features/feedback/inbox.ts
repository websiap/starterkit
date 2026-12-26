// Widget conversations and the shared Inbox (docs/feedback/SPEC.md, "Widget and Inbox"). Runs only inside the Durable
// Object. Every change bumps the conversation's `last_seq` and records it for the live sockets (`changed`); messages
// carry their `seq`, so a client asking `after=<seq>` never misses one. A visitor sees only their own conversations in
// their own product; another one answers like a missing one. Until the AI agent (phase 4) every conversation waits for
// people: it starts `open` with the line "Tim kami akan membalas di sini."
import { AI_LIMIT, MESSAGE_LIMITS, TEAM_REPLIES_HERE, readSettings, subjectOf, type ConversationFailure, type ConversationStatus, type InboxCounts,
  type InboxFilter, type InboxItem, type InboxPage, type InboxThread, type Message, type MessageInput, type MessageCard, type MessageRole, type StaffMessageInput,
  type StartInput, type VisitorConversation, type VisitorPanel, type VisitorThread } from './contract'
import { dropConversationJobs, setConversationJob, type JobHandler } from './jobs'
import { changed } from './live'
import { likePattern } from './search'
import { staffName, type StaffAccount } from './staff-name'
import { beginTurn, cancelRuns, hasRunningRun } from './turns'
import { ensureVisitor, findVisitor } from './visitors'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
export type Fail = { error: ConversationFailure | 'guests-off' }
export const fail = (error: Fail['error']): Fail => ({ error })

export type ConversationRow = {
  id: number; product_id: number; visitor_id: number; status: ConversationStatus; subject: string; last_seq: number; last_message_at: number
  last_visitor_seq: number; visitor_read_seq: number; staff_read_seq: number; snooze_until: number | null; handoff_reason: string | null
  page_url: string | null; page_title: string | null; created_at: number; closed_at: number | null
  takeover_by: number | null; takeover_pending_since: number | null; handoff_rule_id: number | null
}

type MessageRow = Omit<Message, 'cards' | 'author'> & StaffAccount & { cards: string }
const MESSAGE_COLUMNS = `m.id, m.conversation_id, m.seq, m.role, m.client_id, m.body, m.cards, m.created_at,
  u.username, u.display_name`
const MESSAGE_FROM = 'fb_messages m LEFT JOIN users u ON u.id = m.author_user_id'
/** `forVisitorsOf`: the product's name when a visitor reads, null for staff (`staffName`). */
function toMessage({ cards, username, display_name, ...row }: MessageRow, forVisitorsOf: string | null): Message {
  let parsed: MessageCard[] = []
  try { parsed = JSON.parse(cards) } catch { /* stored by us; never malformed */ }
  const author = row.role === 'staff' || row.role === 'note' ? staffName({ username, display_name }, forVisitorsOf) : null
  return { ...row, author, cards: parsed }
}
const productName = (sql: SqlStorage, productId: number) => sql.exec<{ name: string }>('SELECT name FROM fb_products WHERE id = ?', productId).one().name

/** The roles a visitor reads: everything but internal notes. Unread for them: what the AI, the team, or the system wrote. */
const VISIBLE = "m.role != 'note'"
const FOR_VISITOR = "m.role IN ('ai', 'staff', 'system')"

export const conversation = (sql: SqlStorage, id: number) =>
  sql.exec<ConversationRow>('SELECT * FROM fb_conversations WHERE id = ?', id).toArray()[0] ?? null

/** Adds a message as the conversation's next `seq` and marks the conversation changed. */
export function appendMessage(sql: SqlStorage, row: Pick<ConversationRow, 'id'>, role: MessageRole, body: string, now: number,
  extra: { userId?: number | null; clientId?: string | null; cards?: MessageCard[] } = {}): number {
  const seq = sql.exec<{ seq: number }>('SELECT last_seq + 1 AS seq FROM fb_conversations WHERE id = ?', row.id).one().seq
  sql.exec(`INSERT INTO fb_messages (conversation_id, seq, role, author_user_id, client_id, body, cards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id, seq, role, extra.userId ?? null, extra.clientId ?? null, body, JSON.stringify(extra.cards ?? []), now)
  sql.exec(`UPDATE fb_conversations SET last_seq = ?, last_message_at = CASE WHEN ? = 'note' THEN last_message_at ELSE ? END,
      last_visitor_seq = CASE WHEN ? = 'visitor' THEN ? ELSE last_visitor_seq END WHERE id = ?`, seq, role, now, role, seq, row.id)
  changed(sql, row.id)
  return seq
}

/** Changes a conversation's state (status, snooze, close) with a new `seq`, so clients refetch. */
export function bump(sql: SqlStorage, id: number, set: string, ...values: (string | number | null)[]) {
  sql.exec(`UPDATE fb_conversations SET ${set}, last_seq = last_seq + 1 WHERE id = ?`, ...values, id)
  changed(sql, id)
}

/**
 * Back to people: a snoozed conversation wakes quietly; a closed one (or one the AI no longer handles) says so with
 * `line`.
 */
function reopen(sql: SqlStorage, row: ConversationRow, now: number, line = TEAM_REPLIES_HERE) {
  if (row.status === 'open') return
  dropConversationJobs(sql, row.id)
  bump(sql, row.id, "status = 'open', snooze_until = NULL, closed_at = NULL")
  if (row.status !== 'snoozed') appendMessage(sql, row, 'system', line, now)
}

/** A snoozed conversation whose time came goes back to Perlu dibalas (the `snooze_wake` job). */
export const wakeSnoozed: JobHandler = (sql, { conversation: id }, now) => {
  const woke = sql.exec(`UPDATE fb_conversations SET status = 'open', snooze_until = NULL, last_seq = last_seq + 1
    WHERE id = ? AND status = 'snoozed' AND snooze_until <= ? RETURNING id`, id, now).toArray().length
  if (woke) changed(sql, id)
}

const messageByClient = (sql: SqlStorage, conversationId: number, clientId: string) =>
  sql.exec<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM ${MESSAGE_FROM} WHERE m.conversation_id = ? AND m.client_id = ?`, conversationId, clientId).toArray()[0]

/** A message as staff read it. */
export const messageBySeq = (sql: SqlStorage, conversationId: number, seq: number) =>
  toMessage(sql.exec<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM ${MESSAGE_FROM} WHERE m.conversation_id = ? AND m.seq = ?`, conversationId, seq).one(), null)

// ---- Visitor side (the widget) ----

type VisitorConversationRow = Omit<VisitorConversation, 'last_message'> & { last_role: MessageRole | null; last_body: string | null }
const VISITOR_CONVERSATION = `SELECT c.id, c.status, c.subject, c.last_seq, c.last_message_at,
    (SELECT COUNT(*) FROM fb_messages m WHERE m.conversation_id = c.id AND ${FOR_VISITOR} AND m.seq > c.visitor_read_seq) AS unread,
    l.role AS last_role, l.body AS last_body
  FROM fb_conversations c
  LEFT JOIN fb_messages l ON l.id = (SELECT m.id FROM fb_messages m WHERE m.conversation_id = c.id AND ${VISIBLE} ORDER BY m.seq DESC LIMIT 1)`
const toVisitorConversation = ({ last_role, last_body, ...row }: VisitorConversationRow): VisitorConversation =>
  ({ ...row, last_message: last_role ? { role: last_role, body: last_body!.slice(0, 200) } : null })

/** The conversation `id` of the token's visitor in this product, or null. */
function ownConversation(sql: SqlStorage, productId: number, tokenHash: string | null, id: number): ConversationRow | null {
  if (!tokenHash) return null
  const visitor = findVisitor(sql, productId, tokenHash)
  if (!visitor) return null
  return sql.exec<ConversationRow>('SELECT * FROM fb_conversations WHERE id = ? AND product_id = ? AND visitor_id = ?', id, productId, visitor.id).toArray()[0] ?? null
}

/** The visitor's conversations in this product, newest first. Empty without a token. */
export function visitorConversations(sql: SqlStorage, productId: number, tokenHash: string | null): VisitorConversation[] {
  const visitor = tokenHash ? findVisitor(sql, productId, tokenHash) : null
  if (!visitor) return []
  return sql.exec<VisitorConversationRow>(`${VISITOR_CONVERSATION} WHERE c.product_id = ? AND c.visitor_id = ? ORDER BY c.last_message_at DESC, c.id DESC LIMIT ?`,
    productId, visitor.id, MESSAGE_LIMITS.list).toArray().map(toVisitorConversation)
}

/** One of the visitor's conversations with its messages after `after` (internal notes left out), or null. */
export function visitorThread(sql: SqlStorage, productId: number, tokenHash: string | null, id: number, after = 0): VisitorThread | null {
  const row = ownConversation(sql, productId, tokenHash, id)
  if (!row) return null
  const summary = toVisitorConversation(sql.exec<VisitorConversationRow>(`${VISITOR_CONVERSATION} WHERE c.id = ?`, id).one())
  const name = productName(sql, productId)
  const messages = sql.exec<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM ${MESSAGE_FROM} WHERE m.conversation_id = ? AND ${VISIBLE} AND m.seq > ? ORDER BY m.seq`,
    id, after).toArray().map(message => toMessage(message, name))
  return { conversation: summary, messages }
}

/** What the visitor has not read, over all their conversations (the launcher's badge). */
export function visitorUnread(sql: SqlStorage, productId: number, tokenHash: string | null): { unread: number } {
  const visitor = tokenHash ? findVisitor(sql, productId, tokenHash) : null
  if (!visitor) return { unread: 0 }
  return sql.exec<{ unread: number }>(`SELECT COUNT(*) AS unread FROM fb_messages m JOIN fb_conversations c ON c.id = m.conversation_id
    WHERE c.product_id = ? AND c.visitor_id = ? AND ${FOR_VISITOR} AND m.seq > c.visitor_read_seq`, productId, visitor.id).one()
}

/** The live product's settings, or null when it is missing or archived. */
const liveSettings = (sql: SqlStorage, productId: number) => {
  const row = sql.exec<{ settings: string }>('SELECT settings FROM fb_products WHERE id = ? AND archived_at IS NULL', productId).toArray()[0]
  return row ? readSettings(row.settings) : null
}

/**
 * Starts a conversation with its first message. With the AI available (`ai`, decided by the route from the product
 * and the provider settings) it starts in `ai` with a running turn (`runId`), unless a limit is reached; otherwise it
 * waits for people. A retry of the same send (the same `clientId` from this visitor) returns the conversation the
 * first one made, and starts nothing.
 */
export function startConversation(storage: Storage, productId: number, tokenHash: string, input: StartInput, ai = false, now = Date.now()):
  { thread: VisitorThread; runId: number | null } | Fail {
  const { sql } = storage
  const settings = liveSettings(sql, productId)
  if (!settings) return fail('missing')
  const found = findVisitor(sql, productId, tokenHash)
  if (!settings.allowGuests && found?.kind !== 'sso') return fail('guests-off')
  if (found) {
    const retry = sql.exec<{ id: number }>(`SELECT c.id FROM fb_messages m JOIN fb_conversations c ON c.id = m.conversation_id
      WHERE c.product_id = ? AND c.visitor_id = ? AND m.client_id = ? AND m.seq = 1`, productId, found.id, input.clientId).toArray()[0]
    if (retry) return { thread: visitorThread(sql, productId, tokenHash, retry.id)!, runId: null }
  }
  return storage.transactionSync(() => {
    const visitor = ensureVisitor(sql, productId, tokenHash, now)
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_conversations (product_id, visitor_id, status, subject, last_message_at, page_url, page_title, created_at)
      VALUES (?, ?, 'open', ?, ?, ?, ?, ?) RETURNING id`, productId, visitor.id, subjectOf(input.body), now, input.pageUrl, input.pageTitle, now).one()
    const row = conversation(sql, id)!
    appendMessage(sql, row, 'visitor', input.body, now, { clientId: input.clientId })
    const runId = ai ? beginTurn(sql, row, now) : null
    if (runId === null) {
      const seq = appendMessage(sql, row, 'system', ai ? AI_LIMIT : TEAM_REPLIES_HERE, now)
      sql.exec('UPDATE fb_conversations SET visitor_read_seq = ? WHERE id = ?', seq, id)
    } else {
      bump(sql, id, "status = 'ai'")
    }
    return { thread: visitorThread(sql, productId, tokenHash, id)!, runId }
  })
}

/**
 * A visitor's next message. In `ai` (or `closed` with the AI available) it starts a turn (`runId`); while a turn runs
 * it is refused ('busy') and nothing is saved. In `ai` with the AI no longer available, or over a limit, it goes to
 * people with a system line. In `open` or `snoozed` it reaches people only (a snoozed conversation wakes). A retry of
 * the same send returns the saved message and starts nothing.
 */
export function addVisitorMessage(storage: Storage, productId: number, tokenHash: string, id: number, input: MessageInput, ai = false, now = Date.now()):
  { message: Message; runId: number | null } | Fail {
  const { sql } = storage
  const row = ownConversation(sql, productId, tokenHash, id)
  if (!row || !liveSettings(sql, productId)) return fail('missing')
  const retry = messageByClient(sql, id, input.clientId)
  if (retry) return { message: toMessage(retry, productName(sql, productId)), runId: null }
  if (row.status === 'ai' && hasRunningRun(sql, id)) return fail('busy')
  return storage.transactionSync(() => {
    ensureVisitor(sql, productId, tokenHash, now)
    const seq = appendMessage(sql, row, 'visitor', input.body, now, { clientId: input.clientId })
    let runId: number | null = null
    if (ai && (row.status === 'ai' || row.status === 'closed')) {
      runId = beginTurn(sql, row, now)
      if (runId !== null && row.status === 'closed') bump(sql, id, "status = 'ai', closed_at = NULL, handoff_reason = NULL, handoff_rule_id = NULL, takeover_by = NULL")
      if (runId === null) reopen(sql, { ...row, status: 'closed' }, now, AI_LIMIT)
    } else {
      reopen(sql, row, now)
    }
    return { message: messageBySeq(sql, id, seq), runId }
  })
}

/** The visitor read their conversation up to `seq`. */
export function markVisitorRead(sql: SqlStorage, productId: number, tokenHash: string, id: number, seq: number): { read: number } | null {
  const row = ownConversation(sql, productId, tokenHash, id)
  if (!row) return null
  const read = Math.max(row.visitor_read_seq, Math.min(seq, row.last_seq))
  if (read !== row.visitor_read_seq) sql.exec('UPDATE fb_conversations SET visitor_read_seq = ? WHERE id = ?', read, id)
  return { read }
}

// ---- Staff side (the Inbox) ----

type InboxRow = Omit<InboxItem, 'unread' | 'visitor'> & { unread: number; visitor_id: number; visitor_name: string; visitor_kind: 'guest' | 'sso' }
const INBOX_COLUMNS = `c.id, c.product_id, c.status, c.subject, c.last_seq, c.last_message_at, c.snooze_until,
  c.last_visitor_seq > c.staff_read_seq AS unread, c.visitor_id, v.name AS visitor_name, v.kind AS visitor_kind,
  COALESCE((SELECT substr(m.body, 1, 160) FROM fb_messages m WHERE m.conversation_id = c.id AND m.role NOT IN ('system', 'note') ORDER BY m.seq DESC LIMIT 1), '') AS excerpt`
const INBOX_FROM = 'fb_conversations c JOIN fb_visitors v ON v.id = c.visitor_id JOIN fb_products p ON p.id = c.product_id'
const visitorName = (name: string, kind: 'guest' | 'sso') => name || (kind === 'guest' ? 'Tamu' : 'Pengguna')
const toItem = ({ unread, visitor_id, visitor_name, visitor_kind, ...row }: InboxRow): InboxItem =>
  ({ ...row, unread: unread === 1, visitor: { id: visitor_id, name: visitorName(visitor_name, visitor_kind), kind: visitor_kind } })

/**
 * The Inbox list: one product or all live ones, by filter, newest activity first, searched by subject and visitor.
 * `cursor` is the last row's `<last_message_at>.<id>`.
 */
export function inboxList(sql: SqlStorage, productId: number | null, filter: InboxFilter, q: string, cursor: string | null): InboxPage {
  const where: string[] = productId === null ? ['p.archived_at IS NULL'] : ['c.product_id = ?']
  const values: (string | number)[] = productId === null ? [] : [productId]
  if (filter !== 'all') { where.push('c.status = ?'); values.push(filter) }
  if (q.trim()) {
    where.push("(c.subject LIKE ? ESCAPE '\\' OR v.name LIKE ? ESCAPE '\\' OR v.email LIKE ? ESCAPE '\\')")
    const pattern = likePattern(q)
    values.push(pattern, pattern, pattern)
  }
  const at = cursor?.match(/^(\d{1,16})\.(\d{1,16})$/)
  if (at) { where.push('(c.last_message_at < ? OR (c.last_message_at = ? AND c.id < ?))'); values.push(Number(at[1]), Number(at[1]), Number(at[2])) }
  const rows = sql.exec<InboxRow>(`SELECT ${INBOX_COLUMNS} FROM ${INBOX_FROM} WHERE ${where.join(' AND ')}
    ORDER BY c.last_message_at DESC, c.id DESC LIMIT ?`, ...values, MESSAGE_LIMITS.list + 1).toArray()
  const items = rows.slice(0, MESSAGE_LIMITS.list).map(toItem)
  const last = items[items.length - 1]
  return { items, next: rows.length > MESSAGE_LIMITS.list && last ? `${last.last_message_at}.${last.id}` : null }
}

/** Conversations waiting for a reply the team has not read (Perlu dibalas), in total and per live product. */
export function inboxCounts(sql: SqlStorage): InboxCounts {
  const rows = sql.exec<{ product_id: number; count: number }>(`SELECT c.product_id, COUNT(*) AS count FROM ${INBOX_FROM}
    WHERE p.archived_at IS NULL AND c.status = 'open' AND c.last_visitor_seq > c.staff_read_seq GROUP BY c.product_id`).toArray()
  return { total: rows.reduce((sum, row) => sum + row.count, 0), products: Object.fromEntries(rows.map(row => [row.product_id, row.count])) }
}

/** Who a conversation's visitor is, with their other conversations, posts, and votes. */
function visitorPanel(sql: SqlStorage, visitorId: number): VisitorPanel {
  const visitor = sql.exec<Omit<VisitorPanel, 'conversations' | 'posts' | 'votes'>>(`SELECT id, kind, name, email, external_id, created_at, last_seen_at
    FROM fb_visitors WHERE id = ?`, visitorId).one()
  return {
    ...visitor,
    name: visitorName(visitor.name, visitor.kind),
    conversations: sql.exec<VisitorPanel['conversations'][number]>(`SELECT id, subject, status, last_message_at FROM fb_conversations
      WHERE visitor_id = ? ORDER BY last_message_at DESC LIMIT 20`, visitorId).toArray(),
    posts: sql.exec<VisitorPanel['posts'][number]>(`SELECT id, slug, title, status, vote_count FROM fb_posts
      WHERE author_visitor_id = ? ORDER BY created_at DESC LIMIT 20`, visitorId).toArray(),
    votes: sql.exec<VisitorPanel['votes'][number]>(`SELECT p.id, p.slug, p.title, p.status FROM fb_votes x JOIN fb_posts p ON p.id = x.post_id
      WHERE x.visitor_id = ? ORDER BY x.created_at DESC LIMIT 20`, visitorId).toArray(),
  }
}

/** A conversation as staff see it (every product: all staff work on all products), or null. */
export function staffThread(sql: SqlStorage, id: number, after = 0): InboxThread | null {
  const row = sql.exec<InboxRow & ConversationRow & { handoff_rule: string | null }>(`SELECT ${INBOX_COLUMNS}, c.page_url, c.page_title, c.handoff_reason,
      (SELECT title FROM fb_rules WHERE id = c.handoff_rule_id) AS handoff_rule, c.takeover_pending_since, c.created_at, c.closed_at, c.staff_read_seq
    FROM ${INBOX_FROM} WHERE c.id = ?`, id).toArray()[0]
  if (!row) return null
  const { page_url, page_title, handoff_reason, handoff_rule, created_at, closed_at, staff_read_seq } = row
  const takeover_pending = row.takeover_pending_since !== null
  const messages = sql.exec<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM ${MESSAGE_FROM} WHERE m.conversation_id = ? AND m.seq > ? ORDER BY m.seq`, id, after).toArray().map(message => toMessage(message, null))
  return { ...toItem(row), page_url, page_title, handoff_reason, handoff_rule, takeover_pending, created_at, closed_at, staff_read_seq, visitor_panel: visitorPanel(sql, row.visitor_id), messages }
}

/**
 * A staff reply or internal note. A reply on a snoozed or closed conversation opens it again; while the AI handles
 * it, staff take over first ('ai'). Writing marks the conversation read for the team. A retry returns the saved one.
 */
export function staffReply(storage: Storage, userId: number, id: number, input: StaffMessageInput, now = Date.now()): Message | Fail {
  const { sql } = storage
  const row = conversation(sql, id)
  if (!row) return fail('missing')
  const retry = messageByClient(sql, id, input.clientId)
  if (retry) return toMessage(retry, null)
  if (!input.internal && row.status === 'ai') return fail('ai')
  return storage.transactionSync(() => {
    if (!input.internal && (row.status === 'snoozed' || row.status === 'closed')) {
      dropConversationJobs(sql, id)
      bump(sql, id, "status = 'open', snooze_until = NULL, closed_at = NULL")
    }
    const seq = appendMessage(sql, row, input.internal ? 'note' : 'staff', input.body, now, { userId, clientId: input.clientId })
    sql.exec('UPDATE fb_conversations SET staff_read_seq = MAX(staff_read_seq, last_visitor_seq) WHERE id = ?', id)
    return messageBySeq(sql, id, seq)
  })
}

/** The team read a conversation (one mark for everyone). Live: other tabs drop it from their unread counts. */
export function markStaffRead(sql: SqlStorage, id: number): { read: number } | null {
  const row = conversation(sql, id)
  if (!row) return null
  if (row.staff_read_seq < row.last_visitor_seq) {
    sql.exec('UPDATE fb_conversations SET staff_read_seq = last_visitor_seq WHERE id = ?', id)
    changed(sql, id)
  }
  return { read: row.last_visitor_seq }
}

/** Snoozes an open conversation until `until`; the alarm wakes it (`fb_jobs`). Snoozing again moves the time. */
export function snoozeConversation(storage: Storage, id: number, until: number): InboxItem | Fail {
  const { sql } = storage
  const row = conversation(sql, id)
  if (!row) return fail('missing')
  if (row.status === 'ai') return fail('ai')
  if (row.status === 'closed') return fail('closed')
  return storage.transactionSync(() => {
    bump(sql, id, "status = 'snoozed', snooze_until = ?, staff_read_seq = last_visitor_seq", until)
    setConversationJob(sql, 'snooze_wake', row.product_id, id, until)
    return inboxItem(sql, id)
  })
}

/** Closes a conversation (Selesai). A visitor writing again opens it. */
export function closeConversation(storage: Storage, id: number, now = Date.now()): InboxItem | Fail {
  const { sql } = storage
  const row = conversation(sql, id)
  if (!row) return fail('missing')
  if (row.status === 'closed') return inboxItem(sql, id)
  return storage.transactionSync(() => {
    dropConversationJobs(sql, id)
    cancelRuns(sql, id, now)
    bump(sql, id, "status = 'closed', closed_at = ?, snooze_until = NULL, takeover_pending_since = NULL, staff_read_seq = last_visitor_seq", now)
    return inboxItem(sql, id)
  })
}

const inboxItem = (sql: SqlStorage, id: number) => toItem(sql.exec<InboxRow>(`SELECT ${INBOX_COLUMNS} FROM ${INBOX_FROM} WHERE c.id = ?`, id).one())
