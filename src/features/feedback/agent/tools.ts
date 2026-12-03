// The agent's tools (docs/feedback/SPEC.md, "Tools"): definitions for the model, argument checks, and execution through
// `Db` RPC methods scoped to the conversation's product. A bad call returns an error to the model, never to the visitor.
// Article, page, and post text goes back wrapped as untrusted data. Runs in `FeedbackAgent`.
import type { database } from '@/server/db'
import { parsePostInput, type MessageCard } from '../contract'
import type { ToolDefinition } from './client'
import { untrusted } from './prompt'

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDefinition =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } })

export const TOOLS: ToolDefinition[] = [
  fn('search_help', 'Search the help center and the product\'s website. Give 1 to 4 short queries (keywords or a question). Results name an article_id or a page_id.',
    { queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 } }, ['queries']),
  fn('read_article', 'Read the full text of a help article by id.', { id: { type: 'integer' } }, ['id']),
  fn('read_page', 'Read the text of a website page by id (page_id from search_help).', { id: { type: 'integer' } }, ['id']),
  fn('search_feedback', 'Search existing feedback posts (feature requests, bug reports) before creating one.', { query: { type: 'string' } }, ['query']),
  fn('create_feedback', 'Record new feedback for the visitor. At most once per message.', { board_id: { type: 'integer' }, title: { type: 'string' }, body: { type: 'string' } }, ['board_id', 'title', 'body']),
  fn('vote_feedback', 'Add the visitor\'s vote to an existing feedback post.', { post_id: { type: 'integer' } }, ['post_id']),
  fn('comment_feedback', 'Add the visitor\'s new details to an existing feedback post.', { post_id: { type: 'integer' }, body: { type: 'string' } }, ['post_id', 'body']),
  fn('cite_sources', 'Name the 1 to 3 articles and website pages (read in this turn) that support your final answer: article ids in ids, page ids in page_ids.',
    { ids: { type: 'array', items: { type: 'integer' }, maxItems: 3 }, page_ids: { type: 'array', items: { type: 'integer' }, maxItems: 3 } }, []),
  fn('handoff_to_human', 'Pass the conversation to the team. Only after an explicit request, an accepted offer, or a matching support rule. Call it alone.',
    { reason: { type: 'string' }, rule_id: { type: ['integer', 'null'] }, customer_notice: { type: 'string' } }, ['reason', 'customer_notice']),
]

/** The status line the widget shows while a tool runs. */
export const TOOL_STATUS: Record<string, string> = {
  search_help: 'Mencari di pusat bantuan…', read_article: 'Membaca artikel…', read_page: 'Membaca halaman situs…', search_feedback: 'Mencari masukan serupa…',
  create_feedback: 'Mencatat masukanmu…', vote_feedback: 'Menambahkan dukunganmu…', comment_feedback: 'Menambahkan detailmu…',
  handoff_to_human: 'Meneruskan ke tim…',
}

/** What a turn collects across its tool calls. */
export type TurnState = {
  read: Map<number, { slug: string; title: string }>
  readPages: Map<number, { url: string; title: string }>
  cited: number[]
  citedPages: number[]
  cards: MessageCard[]
  handoff: { reason: string; ruleId: number | null; notice: string } | null
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const text = (value: unknown, max: number) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null

/** Runs one tool call and returns what the model reads back (JSON text). */
export async function runTool(db: ReturnType<typeof database>, productId: number, runId: number, name: string, rawArgs: string, state: TurnState, onCard: (card: MessageCard) => void): Promise<string> {
  let args: Record<string, unknown>
  try { args = JSON.parse(rawArgs || '{}') } catch { return JSON.stringify({ error: 'Arguments must be a JSON object.' }) }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return JSON.stringify({ error: 'Arguments must be a JSON object.' })
  const card = (value: MessageCard | { error: string }) => {
    if ('error' in value) return JSON.stringify(value)
    if (!state.cards.some(item => item.type === 'post' && value.type === 'post' && item.post_id === value.post_id && item.action === value.action)) {
      state.cards.push(value)
      onCard(value)
    }
    return JSON.stringify({ ok: true, post: value })
  }
  switch (name) {
    case 'search_help': {
      const queries = Array.isArray(args.queries) ? args.queries.map(query => text(query, 200)).filter((query): query is string => query !== null).slice(0, 4) : []
      if (!queries.length) return JSON.stringify({ error: 'Give 1 to 4 queries.' })
      const seen = new Set<string>()
      const hits = []
      for (const query of queries) {
        for (const hit of await db.feedbackSearchHelp(productId, query, 'ai', 5)) {
          const key = `${hit.article_id}:${hit.heading}`
          if (seen.has(key)) continue
          seen.add(key)
          hits.push({ article_id: hit.article_id, title: hit.title, heading: hit.heading, excerpt: untrusted(`article ${hit.article_id}`, hit.excerpt) })
        }
      }
      const pages = []
      for (const query of queries) {
        for (const hit of await db.feedbackSearchWeb(productId, query)) {
          const key = `page:${hit.page_id}`
          if (seen.has(key)) continue
          seen.add(key)
          pages.push({ page_id: hit.page_id, title: hit.title, url: hit.url, heading: hit.heading, excerpt: untrusted(`page ${hit.page_id}`, hit.excerpt) })
        }
      }
      return JSON.stringify({ results: [...hits.slice(0, 10), ...pages.slice(0, 6)] })
    }
    case 'read_article': {
      if (!isId(args.id)) return JSON.stringify({ error: 'id must be an article id.' })
      const article = await db.feedbackArticle(productId, { id: args.id }, 'ai', null)
      if (!article) return JSON.stringify({ error: 'Article not found.' })
      state.read.set(article.id, { slug: article.slug, title: article.title })
      return JSON.stringify({ id: article.id, title: article.title, body: untrusted(`article ${article.id}`, article.body) })
    }
    case 'read_page': {
      if (!isId(args.id)) return JSON.stringify({ error: 'id must be a page id.' })
      const page = await db.feedbackWebPage(productId, args.id)
      if (!page) return JSON.stringify({ error: 'Page not found.' })
      state.readPages.set(page.id, { url: page.url, title: page.title })
      return JSON.stringify({ id: page.id, title: page.title, url: page.url, text: untrusted(`page ${page.id}`, page.text) })
    }
    case 'search_feedback': {
      const query = text(args.query, 200)
      if (!query) return JSON.stringify({ error: 'query is required.' })
      const posts = await db.feedbackSimilarPosts(productId, query, 'public')
      return JSON.stringify({ results: posts.map(post => ({ post_id: post.id, title: untrusted(`post ${post.id}`, post.title), status: post.status, votes: post.vote_count })) })
    }
    case 'create_feedback': {
      const parsed = parsePostInput({ boardId: args.board_id, title: args.title, body: args.body ?? '' })
      if ('errors' in parsed) return JSON.stringify({ error: Object.values(parsed.errors).join(' ') })
      return card(await db.feedbackAgentCreatePost(runId, parsed.input))
    }
    case 'vote_feedback':
      return isId(args.post_id) ? card(await db.feedbackAgentVote(runId, args.post_id)) : JSON.stringify({ error: 'post_id is required.' })
    case 'comment_feedback': {
      const body = text(args.body, 2000)
      if (!isId(args.post_id) || !body) return JSON.stringify({ error: 'post_id and body are required.' })
      return card(await db.feedbackAgentComment(runId, args.post_id, body))
    }
    case 'cite_sources': {
      const ids = Array.isArray(args.ids) ? args.ids.filter(isId).slice(0, 3) : []
      const pageIds = Array.isArray(args.page_ids) ? args.page_ids.filter(isId).slice(0, 3) : []
      if (!ids.length && !pageIds.length) return JSON.stringify({ error: 'Give article ids in ids or page ids in page_ids.' })
      state.cited = ids
      state.citedPages = pageIds
      return JSON.stringify({ ok: true })
    }
    case 'handoff_to_human': {
      const reason = text(args.reason, 200)
      const notice = text(args.customer_notice, 1000)
      if (!reason || !notice) return JSON.stringify({ error: 'reason and customer_notice are required.' })
      state.handoff = { reason, ruleId: isId(args.rule_id) ? args.rule_id : null, notice }
      return JSON.stringify({ ok: true })
    }
    default:
      return JSON.stringify({ error: `Unknown tool ${name}.` })
  }
}

/** Source cards: cited articles and pages the turn really read (others are dropped silently), at most three. */
export const sourceCards = (state: TurnState): MessageCard[] => [
  ...state.cited.filter((id, index, ids) => ids.indexOf(id) === index && state.read.has(id))
    .map(id => ({ type: 'source' as const, article_id: id, ...state.read.get(id)! })),
  ...state.citedPages.filter((id, index, ids) => ids.indexOf(id) === index && state.readPages.has(id))
    .map(id => ({ type: 'page' as const, page_id: id, ...state.readPages.get(id)! })),
].slice(0, 3)
