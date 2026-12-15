// The help center: collections, articles, their chunks, search, and "Apakah ini membantu?" (docs/feedback/SPEC.md,
// "Help center and changelog"). Runs only inside the Durable Object. Every query takes the product id: a record of
// another product answers like a missing one. An article's chunks are replaced in the same write as the article.
import { HELP_LIMITS, type Article, type ArticleInput, type ArticleSummary, type Collection, type CollectionInput, type HelpFailure,
  type HelpHit, type HelpScope } from './contract'
import { plainText } from './markdown'
import { freeSlug } from './products'
import { ftsQuery, likePattern } from './search'
import { ensureVisitor, findVisitor } from './visitors'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Fail = { error: HelpFailure }
const fail = (error: HelpFailure): Fail => ({ error })

const productExists = (sql: SqlStorage, productId: number, live = false) =>
  sql.exec(`SELECT 1 FROM fb_products WHERE id = ? ${live ? 'AND archived_at IS NULL' : ''}`, productId).toArray().length > 0

/** Who may see an article: the portal and widget (published, public collection), the AI (published, allowed), staff (all). */
export function visibleArticle(scope: HelpScope): string {
  if (scope === 'public') return "AND a.status = 'published' AND c.is_public = 1 AND pr.archived_at IS NULL"
  if (scope === 'ai') return "AND a.status = 'published' AND a.ai_allowed = 1 AND pr.archived_at IS NULL"
  return ''
}
export const ARTICLE_JOINS = 'JOIN fb_collections c ON c.id = a.collection_id JOIN fb_products pr ON pr.id = a.product_id'

// ---- Chunks ----

/**
 * An article split for search and the agent: at `##` and `###` headings (outside code blocks), each section in pieces
 * of at most about 1 200 characters cut at paragraphs. A chunk's heading names the article and its section.
 */
export function chunkArticle(title: string, body: string, max: number = HELP_LIMITS.chunk): { heading: string; text: string }[] {
  const sections: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }]
  let fence = false
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const match = fence ? null : /^#{2,3}\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) sections.push({ heading: match[1]!, lines: [] })
    else sections.at(-1)!.lines.push(line)
  }
  const chunks: { heading: string; text: string }[] = []
  for (const section of sections) {
    const text = section.lines.join('\n').trim()
    if (!text && !section.heading) continue
    const heading = section.heading ? `${title} › ${section.heading}` : title
    for (const piece of pieces(text || section.heading, max)) chunks.push({ heading, text: piece })
  }
  return chunks.length ? chunks : [{ heading: title, text: title }]
}

/** Text in pieces of at most `max` characters: whole paragraphs where they fit, a long paragraph cut at a space. */
function pieces(text: string, max: number): string[] {
  const out: string[] = []
  let current = ''
  const push = () => { if (current.trim()) out.push(current.trim()); current = '' }
  for (let paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length + 2 > max) push()
    while (paragraph.length > max) {
      push()
      const cut = paragraph.lastIndexOf(' ', max)
      const at = cut > max * 0.5 ? cut : max
      out.push(paragraph.slice(0, at).trim())
      paragraph = paragraph.slice(at).trimStart()
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph
  }
  push()
  return out
}

/** Replaces an article's chunks (the FTS rows follow through triggers). Call it inside the write that saves the article. */
function writeChunks(sql: SqlStorage, productId: number, articleId: number, title: string, body: string) {
  sql.exec("DELETE FROM fb_chunks WHERE product_id = ? AND source = 'article' AND source_id = ?", productId, articleId)
  chunkArticle(title, body).forEach((chunk, index) => sql.exec(`INSERT INTO fb_chunks (product_id, source, source_id, heading, text, position)
    VALUES (?, 'article', ?, ?, ?, ?)`, productId, articleId, chunk.heading, chunk.text, index + 1))
}

// ---- Collections ----

type CollectionRow = Omit<Collection, 'is_public'> & { is_public: number }
const toCollection = ({ is_public, ...row }: CollectionRow): Collection => ({ ...row, is_public: is_public === 1 })
const COLLECTION_SELECT = `SELECT c.id, c.product_id, c.slug, c.name, c.description, c.position, c.is_public,
    (SELECT COUNT(*) FROM fb_articles a WHERE a.collection_id = c.id) AS article_count,
    (SELECT COUNT(*) FROM fb_articles a WHERE a.collection_id = c.id AND a.status = 'published') AS published_count
  FROM fb_collections c`

export function listCollections(sql: SqlStorage, productId: number): Collection[] | null {
  if (!productExists(sql, productId)) return null
  return sql.exec<CollectionRow>(`${COLLECTION_SELECT} WHERE c.product_id = ? ORDER BY c.position, c.id`, productId).toArray().map(toCollection)
}

const getCollection = (sql: SqlStorage, productId: number, id: number) =>
  sql.exec<CollectionRow>(`${COLLECTION_SELECT} WHERE c.product_id = ? AND c.id = ?`, productId, id).toArray().map(toCollection)[0] ?? null

export function createCollection(sql: SqlStorage, productId: number, input: CollectionInput, now = Date.now()): Collection | null {
  if (!productExists(sql, productId)) return null
  const position = sql.exec<{ next: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM fb_collections WHERE product_id = ?', productId).one().next
  const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_collections (product_id, slug, name, description, position, is_public, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`, productId, freeSlug(sql, 'fb_collections', productId, input.name, 'koleksi'), input.name,
  input.description, position, Number(input.isPublic), now).one()
  return getCollection(sql, productId, id)
}

/** Renames or changes a collection; its slug stays (portal links keep working). */
export function updateCollection(sql: SqlStorage, productId: number, id: number, input: CollectionInput): Collection | null {
  const changed = sql.exec('UPDATE fb_collections SET name = ?, description = ?, is_public = ? WHERE product_id = ? AND id = ? RETURNING id',
    input.name, input.description, Number(input.isPublic), productId, id).toArray().length
  return changed ? getCollection(sql, productId, id) : null
}

/** Deletes an empty collection; one that still has articles is refused (move or delete them first). */
export function deleteCollection(sql: SqlStorage, productId: number, id: number): { deleted: true } | Fail {
  if (!getCollection(sql, productId, id)) return fail('missing')
  if (sql.exec('SELECT 1 FROM fb_articles WHERE collection_id = ? LIMIT 1', id).toArray().length) return fail('has-articles')
  sql.exec('DELETE FROM fb_collections WHERE product_id = ? AND id = ?', productId, id)
  return { deleted: true }
}

/** Sets the order of a product's collections; `ids` must be exactly its collections. */
export function orderCollections(storage: Storage, productId: number, ids: number[]): Collection[] | Fail {
  const collections = listCollections(storage.sql, productId)
  if (!collections) return fail('missing')
  if (!sameIds(collections.map(item => item.id), ids)) return fail('order')
  storage.transactionSync(() => ids.forEach((id, index) => storage.sql.exec('UPDATE fb_collections SET position = ? WHERE product_id = ? AND id = ?', index + 1, productId, id)))
  return listCollections(storage.sql, productId)!
}

const sameIds = (current: number[], given: number[]) => {
  const a = [...current].sort((x, y) => x - y)
  const b = [...given].sort((x, y) => x - y)
  return a.length === b.length && a.every((id, index) => id === b[index])
}

// ---- Articles ----

type SummaryRow = Omit<ArticleSummary, 'ai_allowed'> & { ai_allowed: number }
const toSummary = ({ ai_allowed, ...row }: SummaryRow): ArticleSummary => ({ ...row, ai_allowed: ai_allowed === 1 })
const SUMMARY_COLUMNS = `a.id, a.product_id, a.collection_id, a.slug, a.title, a.summary, a.status, a.ai_allowed, a.position, a.helpful_yes,
  a.helpful_no, a.updated_at, a.published_at`

/** Staff: every collection of a product with its articles (no bodies), in order. Null when the product is missing. */
export function helpCenter(sql: SqlStorage, productId: number): { collections: Collection[]; articles: ArticleSummary[] } | null {
  const collections = listCollections(sql, productId)
  if (!collections) return null
  const articles = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} FROM fb_articles a JOIN fb_collections c ON c.id = a.collection_id
    WHERE a.product_id = ? ORDER BY c.position, c.id, a.position, a.id`, productId).toArray().map(toSummary)
  return { collections, articles }
}

/** The portal's help center: public collections that have published articles, each with them in order. */
import { feedbackCacheOf, setBounded } from './cache'

export function publicHelp(sql: SqlStorage, productId: number): (Collection & { articles: ArticleSummary[] })[] | null {
  const cache = feedbackCacheOf(sql)
  if (cache.help.has(productId)) return cache.help.get(productId)!
  if (!productExists(sql, productId, true)) {
    setBounded(cache.help, productId, null)
    return null
  }
  const articles = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} FROM fb_articles a ${ARTICLE_JOINS}
    WHERE a.product_id = ? ${visibleArticle('public')} ORDER BY a.position, a.id`, productId).toArray().map(toSummary)
  const result = sql.exec<CollectionRow>(`${COLLECTION_SELECT} WHERE c.product_id = ? AND c.is_public = 1 ORDER BY c.position, c.id`, productId).toArray()
    .map(row => ({ ...toCollection(row), articles: articles.filter(article => article.collection_id === row.id) }))
    .filter(collection => collection.articles.length > 0)
  setBounded(cache.help, productId, result)
  return result
}

type ArticleRow = SummaryRow & { body: string; c_slug: string; c_name: string; c_public: number }

/** One article as `scope` sees it, by id or slug; `tokenHash` adds the visitor's own helpful answer. */
export function getArticle(sql: SqlStorage, productId: number, ref: { id: number } | { slug: string }, scope: HelpScope, tokenHash: string | null = null): Article | null {
  const [column, value] = 'id' in ref ? ['a.id', ref.id] : ['a.slug', ref.slug]
  const row = sql.exec<ArticleRow>(`SELECT ${SUMMARY_COLUMNS}, a.body, c.slug AS c_slug, c.name AS c_name, c.is_public AS c_public
    FROM fb_articles a ${ARTICLE_JOINS} WHERE a.product_id = ? AND ${column} = ? ${visibleArticle(scope)}`, productId, value).toArray()[0]
  if (!row) return null
  const { body, c_slug, c_name, c_public, ...summary } = row
  const visitor = tokenHash ? findVisitor(sql, productId, tokenHash) : null
  const answer = visitor
    ? sql.exec<{ helpful: number }>('SELECT helpful FROM fb_article_votes WHERE article_id = ? AND visitor_id = ?', row.id, visitor.id).toArray()[0]
    : undefined
  return {
    ...toSummary(summary), body, collection: { id: row.collection_id, slug: c_slug, name: c_name, is_public: c_public === 1 },
    helpful: answer === undefined ? null : answer.helpful === 1,
  }
}

const collectionOf = (sql: SqlStorage, productId: number, id: number) =>
  sql.exec('SELECT 1 FROM fb_collections WHERE product_id = ? AND id = ?', productId, id).toArray().length > 0
const nextPosition = (sql: SqlStorage, collectionId: number) =>
  sql.exec<{ next: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM fb_articles WHERE collection_id = ?', collectionId).one().next

/** A new article at the end of its collection, with its chunks. */
export function createArticle(storage: Storage, productId: number, input: ArticleInput, now = Date.now()): Article | Fail {
  const { sql } = storage
  if (!productExists(sql, productId)) return fail('missing')
  if (!collectionOf(sql, productId, input.collectionId)) return fail('collection')
  return storage.transactionSync(() => {
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_articles (product_id, collection_id, slug, title, summary, body, status, ai_allowed, position,
        created_at, updated_at, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    productId, input.collectionId, freeSlug(sql, 'fb_articles', productId, input.title, 'artikel'), input.title, input.summary, input.body, input.status,
    Number(input.aiAllowed), nextPosition(sql, input.collectionId), now, now, input.status === 'published' ? now : null).one()
    writeChunks(sql, productId, id, input.title, input.body)
    return getArticle(sql, productId, { id }, 'staff')!
  })
}

/** Saves an article (every field); the slug stays. Moving it to another collection puts it last there. */
export function updateArticle(storage: Storage, productId: number, id: number, input: ArticleInput, now = Date.now()): Article | Fail {
  const { sql } = storage
  const current = sql.exec<{ collection_id: number; position: number; published_at: number | null }>('SELECT collection_id, position, published_at FROM fb_articles WHERE product_id = ? AND id = ?',
    productId, id).toArray()[0]
  if (!current) return fail('missing')
  if (!collectionOf(sql, productId, input.collectionId)) return fail('collection')
  return storage.transactionSync(() => {
    const position = input.collectionId === current.collection_id ? current.position : nextPosition(sql, input.collectionId)
    const publishedAt = input.status === 'published' ? current.published_at ?? now : current.published_at
    sql.exec(`UPDATE fb_articles SET collection_id = ?, title = ?, summary = ?, body = ?, status = ?, ai_allowed = ?, position = ?, updated_at = ?,
      published_at = ? WHERE id = ?`, input.collectionId, input.title, input.summary, input.body, input.status, Number(input.aiAllowed), position, now, publishedAt, id)
    writeChunks(sql, productId, id, input.title, input.body)
    return getArticle(sql, productId, { id }, 'staff')!
  })
}

/** Deletes an article with its chunks and helpful answers. */
export function deleteArticle(storage: Storage, productId: number, id: number): { deleted: true } | Fail {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM fb_articles WHERE product_id = ? AND id = ?', productId, id).toArray().length) return fail('missing')
  storage.transactionSync(() => {
    sql.exec("DELETE FROM fb_chunks WHERE product_id = ? AND source = 'article' AND source_id = ?", productId, id)
    sql.exec('DELETE FROM fb_articles WHERE id = ?', id)
  })
  return { deleted: true }
}

/** Sets the order of the articles of one collection; `ids` must be exactly its articles. */
export function orderArticles(storage: Storage, productId: number, collectionId: number, ids: number[]): ArticleSummary[] | Fail {
  const { sql } = storage
  if (!collectionOf(sql, productId, collectionId)) return fail('collection')
  const current = sql.exec<{ id: number }>('SELECT id FROM fb_articles WHERE product_id = ? AND collection_id = ?', productId, collectionId).toArray().map(row => row.id)
  if (!sameIds(current, ids)) return fail('order')
  storage.transactionSync(() => ids.forEach((id, index) => sql.exec('UPDATE fb_articles SET position = ? WHERE id = ?', index + 1, id)))
  return sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS} FROM fb_articles a WHERE a.product_id = ? AND a.collection_id = ? ORDER BY a.position, a.id`,
    productId, collectionId).toArray().map(toSummary)
}

// ---- Search ----

type HitRow = HelpHit & { chunk_id: number }

/**
 * Searches the chunks of the articles `scope` may see, best first. Every word must match; when none does, any word
 * may; a query with no word of 3 characters matches titles. `perArticle`: one hit per article (portal, widget); the
 * agent gets several pieces of one article.
 */
export function searchHelp(sql: SqlStorage, productId: number, query: string, scope: HelpScope, limit: number = HELP_LIMITS.results, perArticle = scope !== 'ai'): HelpHit[] {
  const trimmed = query.trim().slice(0, HELP_LIMITS.query)
  if (!trimmed || !productExists(sql, productId, scope !== 'staff')) return []
  const select = (match: string) => sql.exec<HitRow>(`SELECT ch.id AS chunk_id, a.id AS article_id, a.slug, a.title, c.name AS collection, ch.heading,
      snippet(fb_chunks_fts, 1, '', '', '…', 24) AS excerpt
    FROM fb_chunks_fts f JOIN fb_chunks ch ON ch.id = f.rowid JOIN fb_articles a ON a.id = ch.source_id AND ch.source = 'article' ${ARTICLE_JOINS}
    WHERE fb_chunks_fts MATCH ? AND f.product_id = ? AND ch.product_id = ? AND a.product_id = ? ${visibleArticle(scope)}
    ORDER BY bm25(fb_chunks_fts, 3.0, 1.0), a.position LIMIT ?`, match, productId, productId, productId, limit * 4).toArray()
  const all = ftsQuery(trimmed)
  let rows: HitRow[] = []
  if (all) {
    rows = select(all)
    const any = ftsQuery(trimmed, true)
    if (!rows.length && any && any !== all) rows = select(any)
  } else {
    rows = sql.exec<HitRow>(`SELECT 0 AS chunk_id, a.id AS article_id, a.slug, a.title, c.name AS collection, a.title AS heading, a.summary AS excerpt
      FROM fb_articles a ${ARTICLE_JOINS} WHERE a.product_id = ? AND a.title LIKE ? ESCAPE '\\' ${visibleArticle(scope)}
      ORDER BY a.position LIMIT ?`, productId, likePattern(trimmed), limit).toArray()
  }
  const seen = new Set<number>()
  const hits: HelpHit[] = []
  for (const { chunk_id: _chunk, ...row } of rows) {
    if (perArticle && seen.has(row.article_id)) continue
    seen.add(row.article_id)
    hits.push({ ...row, excerpt: plainText(row.excerpt, 240) })
    if (hits.length === limit) break
  }
  return hits
}

// ---- "Apakah ini membantu?" ----

/** Sets an article's helpful counts from its answers. */
export function recountArticle(sql: SqlStorage, articleId: number) {
  sql.exec(`UPDATE fb_articles SET helpful_yes = (SELECT COUNT(*) FROM fb_article_votes WHERE article_id = ? AND helpful = 1),
    helpful_no = (SELECT COUNT(*) FROM fb_article_votes WHERE article_id = ? AND helpful = 0) WHERE id = ?`, articleId, articleId, articleId)
}

/** A visitor's answer on a public article: one per visitor, a new answer replaces the old one. */
export function answerHelpful(storage: Storage, productId: number, tokenHash: string, articleId: number, helpful: boolean, now = Date.now()):
  { helpful: boolean; helpful_yes: number; helpful_no: number } | Fail {
  const { sql } = storage
  if (!getArticle(sql, productId, { id: articleId }, 'public')) return fail('missing')
  return storage.transactionSync(() => {
    const visitor = ensureVisitor(sql, productId, tokenHash, now)
    sql.exec(`INSERT INTO fb_article_votes (article_id, visitor_id, helpful, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(article_id, visitor_id) DO UPDATE SET helpful = excluded.helpful, created_at = excluded.created_at`, articleId, visitor.id, Number(helpful), now)
    recountArticle(sql, articleId)
    const counts = sql.exec<{ helpful_yes: number; helpful_no: number }>('SELECT helpful_yes, helpful_no FROM fb_articles WHERE id = ?', articleId).one()
    return { helpful, ...counts }
  })
}
