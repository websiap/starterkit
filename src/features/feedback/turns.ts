// AI turns as `Db` keeps them (docs/feedback/SPEC.md, "AI agent"): whether a turn runs is decided here, in the write
// that saves the visitor's message (`fb_agent_runs`, at most one `running` per conversation); `FeedbackAgent` only runs
// the turn it is given and saves through the methods below, each of which does nothing for a run that is no longer
// `running`. Also takeover, hand-off, support rules, usage, and model prices. Runs inside the Durable Object.
import { AI_FAILED, HANDED_OFF, RULE_LIMITS, readSettings, type AiPrice, type AiPriceInput, type AiUsagePeriod, type AiUsageReport, type AiUsageRow, type MessageCard, type PostInput, type PostStatus, type Rule,
  type RuleInput } from './contract'
import { appendMessage, bump, conversation, fail, messageBySeq, type ConversationRow, type Fail } from './inbox'
import { dropConversationJobs, setConversationJob, type JobHandler } from './jobs'
import { recount } from './posts'
import { freeSlug } from './products'
import { staffName, type StaffAccount } from './staff-name'
import { findVisitor } from './visitors'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** A run that has not ended after this long is failed by the `run_timeout` job (stuck-run recovery). */
export const RUN_TIMEOUT_MS = 3 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

type RunRow = { id: number; product_id: number; conversation_id: number; status: 'running' | 'done' | 'failed' | 'cancelled'; post_id: number | null }

export const hasRunningRun = (sql: SqlStorage, conversationId: number) =>
  sql.exec("SELECT 1 FROM fb_agent_runs WHERE conversation_id = ? AND status = 'running'", conversationId).toArray().length > 0

const runningRun = (sql: SqlStorage, runId: number) =>
  sql.exec<RunRow>("SELECT id, product_id, conversation_id, status, post_id FROM fb_agent_runs WHERE id = ? AND status = 'running'", runId).toArray()[0] ?? null

/**
 * Starts a turn for the conversation's latest visitor message: a `running` run and its timeout job. Null when the
 * visitor's or the product's daily AI limit is reached (the last 24 hours). Call inside the write that saved the
 * message, after checking no run is running.
 */
export function beginTurn(sql: SqlStorage, row: Pick<ConversationRow, 'id' | 'product_id' | 'visitor_id'>, now: number): number | null {
  const settings = readSettings(sql.exec<{ settings: string }>('SELECT settings FROM fb_products WHERE id = ?', row.product_id).one().settings)
  const since = now - DAY_MS
  const product = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_agent_runs WHERE product_id = ? AND started_at > ?', row.product_id, since).one().n
  const visitor = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM fb_agent_runs r JOIN fb_conversations c ON c.id = r.conversation_id
    WHERE c.visitor_id = ? AND r.started_at > ?`, row.visitor_id, since).one().n
  if (product >= settings.aiTurnsPerDay || visitor >= settings.aiMessagesPerVisitorDay) return null
  const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_agent_runs (product_id, conversation_id, status, started_at) VALUES (?, ?, 'running', ?) RETURNING id`,
    row.product_id, row.id, now).one()
  setConversationJob(sql, 'run_timeout', row.product_id, row.id, now + RUN_TIMEOUT_MS, { run: id })
  return id
}

/** Cancels a conversation's running run (staff closed it). */
export function cancelRuns(sql: SqlStorage, conversationId: number, now: number) {
  sql.exec("UPDATE fb_agent_runs SET status = 'cancelled', ended_at = ? WHERE conversation_id = ? AND status = 'running'", now, conversationId)
  sql.exec("DELETE FROM fb_jobs WHERE kind = 'run_timeout' AND json_extract(payload, '$.conversation') = ?", conversationId)
}

/** Ends a run and leaves `ai` for people (an AI error, a timeout, or a hand-off); a pending takeover completes too. */
function toPeople(sql: SqlStorage, row: ConversationRow, reason: string, ruleId: number | null, line: string, now: number) {
  bump(sql, row.id, `status = 'open', handoff_reason = ?, handoff_rule_id = ?, takeover_pending_since = NULL, snooze_until = NULL`, reason, ruleId)
  appendMessage(sql, row, 'system', line, now)
}

// ---- What the agent reads ----

export type AgentContext = {
  run: { id: number; conversation_id: number }
  product: { id: number; slug: string; name: string; assistantName: string; instructions: string; model: string | null }
  rules: { id: number; title: string; when_text: string; instruction: string }[]
  boards: { id: number; name: string; description: string }[]
  articles: { id: number; title: string; summary: string }[]
  /** `posts`: what an AI reply recorded for the visitor (its post cards), so a later turn does not record it again. */
  history: { role: 'visitor' | 'ai' | 'staff' | 'system'; body: string; posts: { post_id: number; title: string; action: string }[] }[]
  visitor: { kind: 'guest' | 'sso'; name: string }
  page: { url: string; title: string | null } | null
}

const HISTORY_MESSAGES = 20
export const HISTORY_CHARS = 12_000

/**
 * What the agent knows of a product, for a visitor's turn or an admin's test: null for a missing product, and for an
 * archived one unless `archived` (a turn already started there still finishes).
 */
export type ProductContext = Pick<AgentContext, 'product' | 'rules' | 'boards' | 'articles'>

export function productContext(sql: SqlStorage, productId: number, archived = false): ProductContext | null {
  const product = sql.exec<{ id: number; slug: string; name: string; settings: string; ai_model: string | null }>(
    `SELECT id, slug, name, settings, ai_model FROM fb_products WHERE id = ?${archived ? '' : ' AND archived_at IS NULL'}`, productId).toArray()[0]
  if (!product) return null
  const settings = readSettings(product.settings)
  return {
    product: { id: product.id, slug: product.slug, name: product.name, assistantName: settings.assistantName, instructions: settings.aiInstructions.slice(0, 2000), model: product.ai_model },
    rules: sql.exec<AgentContext['rules'][number]>('SELECT id, title, when_text, instruction FROM fb_rules WHERE product_id = ? AND enabled = 1 ORDER BY position, id', product.id).toArray(),
    boards: sql.exec<AgentContext['boards'][number]>('SELECT id, name, description FROM fb_boards WHERE product_id = ? AND is_public = 1 AND accepts_posts = 1 ORDER BY position', product.id).toArray(),
    articles: sql.exec<AgentContext['articles'][number]>(`SELECT id, title, summary FROM fb_articles WHERE product_id = ? AND status = 'published' AND ai_allowed = 1
      ORDER BY position, id LIMIT 200`, product.id).toArray(),
  }
}

/** Everything a turn needs, in one read; null when the run is no longer running. */
export function agentContext(sql: SqlStorage, runId: number): AgentContext | null {
  const run = runningRun(sql, runId)
  if (!run) return null
  const row = conversation(sql, run.conversation_id)!
  const recent = sql.exec<{ role: AgentContext['history'][number]['role']; body: string; cards: string }>(`SELECT role, body, cards FROM fb_messages
    WHERE conversation_id = ? AND role != 'note' ORDER BY seq DESC LIMIT ?`, row.id, HISTORY_MESSAGES).toArray()
  const history: AgentContext['history'] = []
  let chars = 0
  for (const message of recent) {
    chars += message.body.length
    if (chars > HISTORY_CHARS && history.length) break
    const posts = (JSON.parse(message.cards) as MessageCard[]).flatMap(card => card.type === 'post' ? [{ post_id: card.post_id, title: card.title, action: card.action }] : [])
    history.unshift({ role: message.role, body: message.body, posts })
  }
  const visitor = sql.exec<{ kind: 'guest' | 'sso'; name: string }>('SELECT kind, name FROM fb_visitors WHERE id = ?', row.visitor_id).one()
  const product = productContext(sql, run.product_id, true)!
  return {
    run: { id: run.id, conversation_id: row.id },
    ...product,
    history,
    visitor: { kind: visitor.kind, name: visitor.name },
    page: row.page_url ? { url: row.page_url, title: row.page_title } : null,
  }
}

// ---- What the agent writes (tools) ----

type PostCard = Extract<MessageCard, { type: 'post' }>
type ToolFail = { error: string }

/** A public, live post of the run's product (the root when it was merged), as a card. */
export function postCard(sql: SqlStorage, productId: number, postId: number, action: PostCard['action']): PostCard | null {
  const row = sql.exec<{ id: number; slug: string; title: string; status: PostStatus; merged_into: number | null }>(`SELECT p.id, p.slug, p.title, p.status, p.merged_into
    FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id WHERE p.product_id = ? AND p.id = ? AND b.is_public = 1`, productId, postId).toArray()[0]
  if (!row) return null
  if (row.merged_into !== null) return postCard(sql, productId, row.merged_into, action)
  return { type: 'post', post_id: row.id, slug: row.slug, title: row.title, status: row.status, action }
}

function runVisitor(sql: SqlStorage, run: RunRow) {
  return sql.exec<{ id: number; visitor_id: number }>('SELECT id, visitor_id FROM fb_conversations WHERE id = ?', run.conversation_id).one()
}

/** `create_feedback`: a post by the visitor (source `agent`), linked to the conversation and voted. Once per run. */
export function agentCreatePost(storage: Storage, runId: number, input: PostInput, now = Date.now()): PostCard | ToolFail {
  const { sql } = storage
  const run = runningRun(sql, runId)
  if (!run) return { error: 'The turn has ended.' }
  if (run.post_id !== null) {
    const card = postCard(sql, run.product_id, run.post_id, 'created')
    if (card) return card
  }
  const board = sql.exec('SELECT 1 FROM fb_boards WHERE product_id = ? AND id = ? AND is_public = 1 AND accepts_posts = 1', run.product_id, input.boardId).toArray()
  if (!board.length) return { error: 'Board not found.' }
  return storage.transactionSync(() => {
    const { id: conversationId, visitor_id: visitorId } = runVisitor(sql, run)
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_posts (product_id, board_id, slug, title, body, status_changed_at, author_visitor_id, source,
        conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'agent', ?, ?, ?) RETURNING id`,
    run.product_id, input.boardId, freeSlug(sql, 'fb_posts', run.product_id, input.title, 'masukan'), input.title, input.body, now, visitorId, conversationId, now, now).one()
    sql.exec('INSERT INTO fb_votes (post_id, visitor_id, created_at) VALUES (?, ?, ?)', id, visitorId, now)
    recount(sql, id)
    sql.exec('UPDATE fb_agent_runs SET post_id = ? WHERE id = ?', id, runId)
    return postCard(sql, run.product_id, id, 'created')!
  })
}

/** A tool call that changed nothing, told to the model (no card). */
type ToolNote = { note: string }

/**
 * `vote_feedback`: the visitor's vote on a public post (on the root of a merged one). A post the visitor already voted
 * for (their own posts included) keeps its one vote and answers with a note instead of a card.
 */
export function agentVote(storage: Storage, runId: number, postId: number, now = Date.now()): PostCard | ToolFail | ToolNote {
  const { sql } = storage
  const run = runningRun(sql, runId)
  if (!run) return { error: 'The turn has ended.' }
  const card = postCard(sql, run.product_id, postId, 'voted')
  if (!card) return { error: 'Post not found.' }
  return storage.transactionSync(() => {
    const voted = sql.exec('INSERT OR IGNORE INTO fb_votes (post_id, visitor_id, created_at) VALUES (?, ?, ?)', card.post_id, runVisitor(sql, run).visitor_id, now).rowsWritten > 0
    if (!voted) return { note: 'The visitor had already voted for this post (or wrote it); nothing changed. Do not say you added a vote.' }
    recount(sql, card.post_id)
    return card
  })
}

/** `comment_feedback`: the visitor's new details as a comment on a public post. */
export function agentComment(storage: Storage, runId: number, postId: number, body: string, now = Date.now()): PostCard | ToolFail {
  const { sql } = storage
  const run = runningRun(sql, runId)
  if (!run) return { error: 'The turn has ended.' }
  const card = postCard(sql, run.product_id, postId, 'commented')
  if (!card) return { error: 'Post not found.' }
  return storage.transactionSync(() => {
    sql.exec(`INSERT INTO fb_comments (post_id, author_kind, author_visitor_id, body, created_at) VALUES (?, 'visitor', ?, ?, ?)`,
      card.post_id, runVisitor(sql, run).visitor_id, body, now)
    recount(sql, card.post_id)
    return card
  })
}

// ---- The end of a turn ----

export type AiReply = {
  text: string
  cards: MessageCard[]
  model: string
  usage: { input: number; output: number }
  toolCalls: number
  handoff: { reason: string; ruleId: number | null } | null
}

/**
 * Saves a finished turn: the AI's message, its usage, and a hand-off or a pending takeover. A run that is no longer
 * running (closed, timed out) saves nothing.
 */
export function saveAiReply(storage: Storage, runId: number, reply: AiReply, now = Date.now()): { saved: false } | { saved: true; message: ReturnType<typeof messageBySeq> } {
  const { sql } = storage
  const run = runningRun(sql, runId)
  if (!run) return { saved: false }
  return storage.transactionSync(() => {
    const row = conversation(sql, run.conversation_id)!
    sql.exec(`UPDATE fb_agent_runs SET status = 'done', ended_at = ?, model = ?, tokens_in = ?, tokens_out = ?, tool_calls = ?, handoff = ? WHERE id = ?`,
      now, reply.model, reply.usage.input, reply.usage.output, reply.toolCalls, Number(reply.handoff !== null), runId)
    dropConversationJobs(sql, row.id)
    const seq = appendMessage(sql, row, 'ai', reply.text || '…', now, { cards: reply.cards })
    if (reply.handoff) {
      const rule = reply.handoff.ruleId === null ? null
        : sql.exec<{ id: number }>('SELECT id FROM fb_rules WHERE id = ? AND product_id = ?', reply.handoff.ruleId, run.product_id).toArray()[0]?.id ?? null
      toPeople(sql, row, reply.handoff.reason.slice(0, 200) || 'handoff', rule, HANDED_OFF, now)
    } else if (row.takeover_pending_since !== null) {
      completeTakeover(sql, row, now)
    }
    return { saved: true as const, message: messageBySeq(sql, row.id, seq) }
  })
}

/** A turn that failed (model error, timeout): the conversation goes to people with an apology. */
export function failRun(storage: Storage, runId: number, error: string, now = Date.now()): { failed: boolean } {
  const { sql } = storage
  const run = runningRun(sql, runId)
  if (!run) return { failed: false }
  storage.transactionSync(() => {
    sql.exec("UPDATE fb_agent_runs SET status = 'failed', ended_at = ?, error = ? WHERE id = ?", now, error.slice(0, 500), runId)
    dropConversationJobs(sql, run.conversation_id)
    const row = conversation(sql, run.conversation_id)!
    if (row.status === 'ai') toPeople(sql, row, 'ai_error', null, AI_FAILED, now)
  })
  return { failed: true }
}

/** Stuck-run recovery (the `run_timeout` job): a run still running fails like an AI error. */
export const timeoutRun: JobHandler = (sql, { run: runId }, now) => {
  if (runId === undefined) return
  failRun({ sql, transactionSync: <T>(fn: () => T) => fn() }, runId, 'Timed out.', now)
}

// ---- Takeover and hand-off ----

/** Who took over, for the team's internal note. */
function takerName(sql: SqlStorage, userId: number | null): string {
  const account = userId === null ? undefined : sql.exec<StaffAccount>('SELECT username, display_name FROM users WHERE id = ?', userId).toArray()[0]
  return account ? staffName(account, null) : 'Tim'
}

function completeTakeover(sql: SqlStorage, row: ConversationRow, now: number) {
  bump(sql, row.id, "status = 'open', takeover_pending_since = NULL, handoff_reason = 'takeover'")
  appendMessage(sql, row, 'note', `${takerName(sql, row.takeover_by)} mengambil alih dari asisten.`, now, { userId: row.takeover_by })
}

/**
 * "Ambil alih": a staff member stops the AI. With no running turn the conversation is theirs at once; with one, the
 * takeover waits for the turn to save (or fail).
 */
export function takeover(storage: Storage, userId: number, id: number, now = Date.now()): { pending: boolean } | Fail {
  const { sql } = storage
  const row = conversation(sql, id)
  if (!row) return fail('missing')
  if (row.status !== 'ai') return fail('closed')
  return storage.transactionSync(() => {
    sql.exec('UPDATE fb_conversations SET takeover_by = ? WHERE id = ?', userId, id)
    if (hasRunningRun(sql, id)) {
      bump(sql, id, 'takeover_pending_since = ?', now)
      return { pending: true }
    }
    completeTakeover(sql, { ...row, takeover_by: userId }, now)
    return { pending: false }
  })
}

/**
 * "Bicara dengan tim" in the widget: the conversation leaves the AI for people. While a turn runs it is refused
 * ('busy': the widget waits for the answer to finish). Outside `ai` nothing changes.
 */
export function requestHandoff(storage: Storage, productId: number, tokenHash: string, id: number, now = Date.now()): { status: string } | Fail {
  const { sql } = storage
  const visitor = findVisitor(sql, productId, tokenHash)
  const row = visitor && sql.exec<ConversationRow>('SELECT * FROM fb_conversations WHERE id = ? AND product_id = ? AND visitor_id = ?', id, productId, visitor.id).toArray()[0]
  if (!row) return fail('missing')
  if (row.status !== 'ai') return { status: row.status }
  if (hasRunningRun(sql, id)) return fail('busy')
  storage.transactionSync(() => toPeople(sql, row, 'visitor', null, HANDED_OFF, now))
  return { status: 'open' }
}

// ---- Support rules ----

type RuleRow = Omit<Rule, 'enabled'> & { enabled: number }
const toRule = ({ enabled, ...row }: RuleRow): Rule => ({ ...row, enabled: enabled === 1 })

export const listRules = (sql: SqlStorage, productId: number): Rule[] =>
  sql.exec<RuleRow>('SELECT id, product_id, title, when_text, instruction, enabled, position FROM fb_rules WHERE product_id = ? ORDER BY position, id', productId).toArray().map(toRule)

export function createRule(sql: SqlStorage, productId: number, input: RuleInput, now = Date.now()): Rule | { error: 'missing' | 'limit' } {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return { error: 'missing' }
  const { n, next } = sql.exec<{ n: number; next: number }>('SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) + 1 AS next FROM fb_rules WHERE product_id = ?', productId).one()
  if (n >= RULE_LIMITS.count) return { error: 'limit' }
  const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_rules (product_id, title, when_text, instruction, enabled, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    productId, input.title, input.whenText, input.instruction, Number(input.enabled), next, now).one()
  return listRules(sql, productId).find(rule => rule.id === id)!
}

export function updateRule(sql: SqlStorage, productId: number, id: number, input: RuleInput): Rule | null {
  const done = sql.exec('UPDATE fb_rules SET title = ?, when_text = ?, instruction = ?, enabled = ? WHERE id = ? AND product_id = ? RETURNING id',
    input.title, input.whenText, input.instruction, Number(input.enabled), id, productId).toArray().length
  return done ? listRules(sql, productId).find(rule => rule.id === id)! : null
}

export const deleteRule = (sql: SqlStorage, productId: number, id: number): boolean =>
  sql.exec('DELETE FROM fb_rules WHERE id = ? AND product_id = ? RETURNING id', id, productId).toArray().length > 0

// ---- Usage ----

/** Turns, tokens, hand-offs, and failures per product per day (UTC) for the last `days` days. */
/**
 * The AI usage page's report: turns per local day, product, and model over `days` and the period before it (for the
 * change), each product's turns in the last 24 hours against its limit, the models in use, and their prices.
 * `offsetMinutes` is the browser's `Date.getTimezoneOffset()` (WIB is -420).
 */
export function aiUsageReport(sql: SqlStorage, days: AiUsagePeriod, offsetMinutes: number, now = Date.now()): AiUsageReport {
  const shift = offsetMinutes * 60_000
  const today = Math.floor((now - shift) / DAY_MS) * DAY_MS
  const day = (localMs: number) => new Date(localMs).toISOString().slice(0, 10)
  const since = today - (2 * days - 1) * DAY_MS + shift
  const rows = sql.exec<AiUsageRow>(`SELECT date((started_at - ?) / 1000, 'unixepoch') AS day, product_id, model, COUNT(*) AS turns,
      SUM(status = 'done' AND handoff = 0) AS answered, SUM(handoff) AS handoffs, SUM(status = 'failed') AS failures,
      SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out
    FROM fb_agent_runs WHERE started_at >= ? GROUP BY day, product_id, model ORDER BY day, product_id, model`, shift, since).toArray()
  const limits = sql.exec<{ product_id: number; last_24h: number; settings: string }>(`SELECT p.id AS product_id, p.settings,
      (SELECT COUNT(*) FROM fb_agent_runs r WHERE r.product_id = p.id AND r.started_at > ?) AS last_24h
    FROM fb_products p ORDER BY p.position, p.id`, now - DAY_MS).toArray()
    .map(({ settings, ...row }) => ({ ...row, limit: readSettings(settings).aiTurnsPerDay }))
  const tests = sql.exec<AiUsageReport['tests'][number]>(`SELECT product_id, model, COUNT(*) AS turns, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out
    FROM fb_ai_tests WHERE created_at >= ? GROUP BY product_id, model ORDER BY product_id, model`, today - (days - 1) * DAY_MS + shift).toArray()
  const prices = listAiPrices(sql)
  const used = sql.exec<{ model: string }>(`SELECT model FROM fb_agent_runs WHERE started_at > ? AND model != ''
    UNION SELECT model FROM fb_ai_tests WHERE created_at > ? AND model != ''`, now - 90 * DAY_MS, now - 90 * DAY_MS).toArray().map(row => row.model)
  const models = [...new Set([...used, ...prices.map(price => price.model)])].sort()
  return { days, from: day(today - (days - 1) * DAY_MS), to: day(today), rows, limits, tests, models, prices }
}

/** One admin's test answer: its tokens, for the usage page. */
export function recordAiTest(sql: SqlStorage, productId: number, model: string, usage: { input: number; output: number }, now = Date.now()) {
  sql.exec('INSERT INTO fb_ai_tests (product_id, model, tokens_in, tokens_out, created_at) SELECT id, ?, ?, ?, ? FROM fb_products WHERE id = ?',
    model.slice(0, 200), usage.input, usage.output, now, productId)
}

// ---- Model prices ----

export const listAiPrices = (sql: SqlStorage): AiPrice[] =>
  sql.exec<AiPrice>('SELECT model, input_per_m, output_per_m, updated_at FROM fb_ai_prices ORDER BY model').toArray()

/** Sets a model's price, replacing an earlier one. */
export function setAiPrice(sql: SqlStorage, input: AiPriceInput, now = Date.now()): AiPrice {
  return sql.exec<AiPrice>(`INSERT INTO fb_ai_prices (model, input_per_m, output_per_m, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (model) DO UPDATE SET input_per_m = excluded.input_per_m, output_per_m = excluded.output_per_m, updated_at = excluded.updated_at
    RETURNING model, input_per_m, output_per_m, updated_at`, input.model, input.inputPerM, input.outputPerM, now).one()
}

export const deleteAiPrice = (sql: SqlStorage, model: string): boolean =>
  sql.exec('DELETE FROM fb_ai_prices WHERE model = ? RETURNING model', model).toArray().length > 0

