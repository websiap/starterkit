import { defineTool, toolError, type ToolConsent, type ToolDb, type ToolSchema } from '@/server/tool'
import { ARTICLE_STATUSES, CHANGELOG_LIMITS, HELP_LIMITS, LIMITS, POST_LIMITS, POST_SORTS, POST_STATUSES, parseArticle, parseBoard, parseChangelog,
  parseCommentInput, parsePostInput, parsePostQuery, parseStaffPostPatch, type Article, type ArticleInput, type Board, type BoardInput, type ChangelogEntry,
  type ChangelogInput, type Comment, type CommentInput, type HelpFailure, type HelpHit, type PostDetail, type PostFailure, type PostInput, type PostPage,
  type PostQuery, type StaffPostPatch, INBOX_FILTERS, type InboxFilter, type InboxPage } from './contract'

// Tools of the feedback plugin (docs/feedback/SPEC.md, "MCP tools"). Each calls the same RPC methods as the staff routes,
// acting as the signed-in account (source `mcp`). Every tool but `list_products` takes `product`, a product's slug.

const productField = { type: 'string', minLength: 2, maxLength: LIMITS.slug, description: 'Slug of the product (from feedback.list_products).' } as const
const postIdField = { type: 'integer', minimum: 1, description: 'ID of a post of that product.' } as const
const object = { type: 'object' } as const
const strict = (properties: Record<string, unknown>, required: string[] = Object.keys(properties)): ToolSchema => ({ type: 'object', properties, required, additionalProperties: false })

const postSummary = { ...object, description: 'id, board_id, slug, title, excerpt, status, pinned, vote_count, comment_count, source, merged_into, created_at, status_changed_at (ms).' }
const postDetailSchema = strict({
  id: { type: 'integer' }, product_id: { type: 'integer' }, board_id: { type: 'integer' }, slug: { type: 'string' }, title: { type: 'string' },
  excerpt: { type: 'string' }, body: { type: 'string', description: 'Markdown.' }, status: { type: 'string', enum: POST_STATUSES }, pinned: { type: 'boolean' },
  vote_count: { type: 'integer', description: 'Distinct visitors who voted on it or on a post merged into it.' }, comment_count: { type: 'integer' },
  source: { type: 'string' }, merged_into: { type: ['integer', 'null'] }, created_at: { type: 'integer' }, status_changed_at: { type: 'integer' },
  voted: { type: 'boolean' }, author: { type: ['object', 'null'] }, board: object, merged: { type: 'array', items: object },
  merged_into_post: { type: ['object', 'null'] }, comments: { type: 'array', items: object, description: 'Comments and internal notes (internal: true), oldest first.' },
  editable: { type: 'boolean' },
})
const commentSchema = strict({
  id: { type: 'integer' }, post_id: { type: 'integer' }, parent_id: { type: ['integer', 'null'] }, author: object, body: { type: 'string' },
  internal: { type: 'boolean' }, created_at: { type: 'integer' }, edited_at: { type: ['integer', 'null'] }, deleted: { type: 'boolean' }, mine: { type: 'boolean' },
})
const boardSchema = strict({
  id: { type: 'integer' }, product_id: { type: 'integer' }, slug: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' },
  position: { type: 'integer' }, is_public: { type: 'boolean' }, accepts_posts: { type: 'boolean' }, post_count: { type: 'integer' },
})

const FAILURES: Record<PostFailure, [string, string]> = {
  missing: ['not_found', 'Masukan tidak ditemukan.'],
  board: ['not_found', 'Papan tidak ditemukan.'],
  'closed-board': ['invalid', 'Papan ini tidak menerima masukan baru.'],
  'guests-off': ['forbidden', 'Produk ini tidak menerima tamu.'],
  'too-late': ['forbidden', 'Sudah tidak bisa diubah.'],
  same: ['invalid', 'Tidak bisa digabungkan ke masukan yang sama atau ke masukan yang digabung ke sini.'],
  parent: ['not_found', 'Komentar yang dibalas tidak ditemukan.'],
}
const fail = (error: PostFailure) => toolError(...FAILURES[error])
const HELP_FAILURES: Record<HelpFailure, [string, string]> = {
  missing: ['not_found', 'Tidak ditemukan.'],
  collection: ['not_found', 'Koleksi tidak ditemukan.'],
  'has-articles': ['conflict', 'Koleksi masih berisi artikel.'],
  order: ['invalid', 'Urutan tidak cocok.'],
  published: ['conflict', 'Catatan rilis ini sudah terbit.'],
  posts: ['not_found', 'Ada masukan tertaut yang tidak ditemukan di produk ini.'],
  admin: ['forbidden', 'Catatan rilis yang sudah terbit hanya bisa diubah Pengelola.'],
}
const helpFail = (error: HelpFailure) => toolError(...HELP_FAILURES[error])
const productMissing = () => toolError('not_found', 'Produk tidak ditemukan.')

/** The id of a live product by slug, or null. */
async function productId(db: ToolDb, slug: string): Promise<number | null> {
  return (await db.feedbackProductSummaries()).find(product => product.slug === slug)?.id ?? null
}

const record = (args: unknown) => (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
const slugOf = (args: unknown) => { const { product } = record(args); return typeof product === 'string' ? product : null }
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

export const consent: ToolConsent = {
  read: 'Membaca produk, papan, masukan, komentar, catatan internal tim, artikel bantuan (draf juga), catatan rilis, dan percakapan di Inbox, termasuk nama dan email pengunjung.',
  write: 'Membuat dan mengubah masukan, menggabungkannya, menulis komentar sebagai tim, membuat papan, menulis artikel bantuan, dan menyusun serta menerbitkan catatan rilis.',
}

const articleSchema = strict({
  id: { type: 'integer' }, product_id: { type: 'integer' }, collection_id: { type: 'integer' }, slug: { type: 'string' }, title: { type: 'string' },
  summary: { type: 'string' }, body: { type: 'string', description: 'Markdown.' }, status: { type: 'string', enum: ARTICLE_STATUSES }, ai_allowed: { type: 'boolean' },
  position: { type: 'integer' }, helpful_yes: { type: 'integer' }, helpful_no: { type: 'integer' }, updated_at: { type: 'integer' },
  published_at: { type: ['integer', 'null'] }, collection: object, helpful: { type: ['boolean', 'null'] },
})
const entrySchema = strict({
  id: { type: 'integer' }, product_id: { type: 'integer' }, slug: { type: 'string' }, version: { type: 'string' }, title: { type: 'string' },
  body: { type: 'string', description: 'Markdown.' }, status: { type: 'string', enum: ARTICLE_STATUSES }, published_at: { type: ['integer', 'null'] },
  author: { type: ['string', 'null'] }, created_at: { type: 'integer' }, updated_at: { type: 'integer' },
  posts: { type: 'array', items: object, description: 'Linked root posts: id, slug, title, status, vote_count, is_public.' },
})
const articleFields = {
  collection_id: { type: 'integer', minimum: 1, description: 'Collection id (feedback.search_help results and get_article show it; every product has "Mulai").' },
  title: { type: 'string', minLength: HELP_LIMITS.titleMin, maxLength: HELP_LIMITS.title },
  summary: { type: 'string', maxLength: HELP_LIMITS.summary, description: 'One sentence shown in lists and search results.' },
  body: { type: 'string', maxLength: HELP_LIMITS.body, description: 'Markdown. Sections start with ## or ### (each becomes a search piece for the AI). No HTML, no images.' },
  status: { type: 'string', enum: ARTICLE_STATUSES, description: 'published: on the portal and widget at once. Default draft.' },
  ai_allowed: { type: 'boolean', description: 'The AI assistant may answer from it. Default true.' },
} as const
const changelogFields = {
  version: { type: 'string', maxLength: CHANGELOG_LIMITS.version, description: 'Optional, e.g. "Versi 2.15".' },
  title: { type: 'string', minLength: 1, maxLength: CHANGELOG_LIMITS.title },
  body: { type: 'string', maxLength: CHANGELOG_LIMITS.body, description: 'Markdown.' },
  post_ids: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: CHANGELOG_LIMITS.posts, description: 'Root posts this release ships (usually status done or progress).' },
} as const
/** An article as the editor sends it, from MCP's snake_case arguments over `base`. */
const articleInput = (raw: Record<string, unknown>, base: Partial<ArticleInput> = {}) => parseArticle({
  collectionId: raw.collection_id ?? base.collectionId, title: raw.title ?? base.title, summary: raw.summary ?? base.summary,
  body: raw.body ?? base.body, status: raw.status ?? base.status, aiAllowed: raw.ai_allowed ?? base.aiAllowed,
})

type ListArgs = { product: string; query: PostQuery }
type PostArgs = { product: string; id: number }

export default {
  'feedback.list_products': defineTool<Record<string, never>, { items: { id: number; slug: string; name: string; portal_path: string }[] }>({
    description: 'List the products of this team that are not archived, with their slug (every other feedback tool takes it) and the path of their public portal. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({}),
    outputSchema: strict({ items: { type: 'array', items: object } }),
    parse: () => ({}),
    async run(db) {
      const items = (await db.feedbackProductSummaries()).map(({ id, slug, name }) => ({ id, slug, name, portal_path: `/p/${slug}` }))
      return { data: { items } }
    },
  }),

  'feedback.list_boards': defineTool<{ product: string }, { items: Board[] }>({
    description: 'List the boards of a product in order, private ones included (is_public false: only the team sees them). Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField }),
    outputSchema: strict({ items: { type: 'array', items: object } }),
    parse: args => { const product = slugOf(args); return product ? { product } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      const boards = id === null ? null : await db.feedbackBoards(id)
      return boards ? { data: { items: boards } } : productMissing()
    },
  }),

  'feedback.list_posts': defineTool<ListArgs, PostPage>({
    description: `List root posts of a product (merged posts are counted in their root), ${POST_LIMITS.page} per page. Filter by board id, status, or a search over titles and bodies; sort by votes, newest, or trending (votes in the last 14 days). Pass "cursor" from the previous page's "next". Read-only.`,
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({
      product: productField,
      board_id: { type: 'integer', minimum: 1, description: 'Only posts on this board.' },
      status: { type: 'string', enum: POST_STATUSES, description: 'review = Ditinjau, planned = Direncanakan, progress = Dikerjakan, done = Selesai, closed = Ditutup.' },
      sort: { type: 'string', enum: POST_SORTS },
      search: { type: 'string', maxLength: POST_LIMITS.query },
      cursor: { type: 'string', maxLength: 6 },
    }, ['product']),
    outputSchema: strict({ posts: { type: 'array', items: postSummary }, next: { type: ['string', 'null'] } }),
    parse(args) {
      const product = slugOf(args)
      const raw = record(args)
      if (!product || (raw.board_id !== undefined && !isId(raw.board_id))) return null
      const query = parsePostQuery({
        board: raw.board_id === undefined ? undefined : String(raw.board_id), status: raw.status as string | undefined,
        sort: raw.sort as string | undefined, q: raw.search as string | undefined, cursor: raw.cursor as string | undefined,
      })
      return 'error' in query ? null : { product, query }
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      const page = id === null ? null : await db.feedbackPosts(id, args.query, { kind: 'staff' })
      return page ? { data: page } : productMissing()
    },
  }),

  'feedback.get_post': defineTool<PostArgs, PostDetail>({
    description: 'Read one post with its body, the posts merged into it, and every comment, internal notes of the team included. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField, id: postIdField }),
    outputSchema: postDetailSchema,
    parse: args => { const product = slugOf(args); const { id } = record(args); return product && isId(id) ? { product, id } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const post = await db.feedbackPost(id, { id: args.id }, { kind: 'staff' })
      return post ? { data: post } : fail('missing')
    },
  }),

  'feedback.create_post': defineTool<{ product: string; input: PostInput }, PostDetail>({
    description: 'Create a post on a board of a product, written by the team (source "mcp", no votes). A post on a public board is visible on the public portal at once. Not idempotent: calling twice creates two posts.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({
      product: productField,
      board_id: { type: 'integer', minimum: 1 },
      title: { type: 'string', minLength: POST_LIMITS.titleMin, maxLength: POST_LIMITS.title },
      body: { type: 'string', maxLength: POST_LIMITS.body, description: 'Markdown.' },
    }, ['product', 'board_id', 'title']),
    outputSchema: postDetailSchema,
    parse(args) {
      const product = slugOf(args)
      const raw = record(args)
      const parsed = parsePostInput({ boardId: raw.board_id, title: raw.title, body: raw.body })
      return product && 'input' in parsed ? { product, input: parsed.input } : null
    },
    async run(db, user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const post = await db.feedbackCreatePost(id, { kind: 'staff', userId: user.id, source: 'mcp' }, args.input)
      return 'error' in post ? fail(post.error) : { data: post }
    },
  }),

  'feedback.update_post': defineTool<PostArgs & { patch: StaffPostPatch }, PostDetail>({
    description: 'Change a post: status, board, pin, title, or body (only the fields given). A status change shows on the public portal and roadmap at once. The slug stays when the title changes.',
    kind: 'write',
    hints: { destructive: false, idempotent: true },
    inputSchema: strict({
      product: productField, id: postIdField,
      status: { type: 'string', enum: POST_STATUSES }, board_id: { type: 'integer', minimum: 1 }, pinned: { type: 'boolean' },
      title: { type: 'string', minLength: POST_LIMITS.titleMin, maxLength: POST_LIMITS.title }, body: { type: 'string', maxLength: POST_LIMITS.body },
    }, ['product', 'id']),
    outputSchema: postDetailSchema,
    parse(args) {
      const product = slugOf(args)
      const { id, product: _product, board_id, ...rest } = record(args)
      const parsed = parseStaffPostPatch({ ...rest, ...(board_id === undefined ? {} : { boardId: board_id }) })
      return product && isId(id) && 'patch' in parsed ? { product, id, patch: parsed.patch } : null
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const post = await db.feedbackStaffUpdatePost(id, args.id, args.patch)
      return 'error' in post ? fail(post.error) : { data: post }
    },
  }),

  'feedback.merge_posts': defineTool<{ product: string; duplicate_id: number; target_id: number }, PostDetail>({
    description: 'Merge a duplicate post into another post of the same product. Votes and comments stay on the duplicate and count toward the target (a visitor who voted on both counts once); the duplicate\'s portal page redirects to the target. Merging into a merged post uses its root. Returns the root.',
    kind: 'write',
    hints: { destructive: false, idempotent: true },
    inputSchema: strict({ product: productField, duplicate_id: postIdField, target_id: postIdField }),
    outputSchema: postDetailSchema,
    parse(args) {
      const product = slugOf(args)
      const { duplicate_id, target_id } = record(args)
      return product && isId(duplicate_id) && isId(target_id) ? { product, duplicate_id, target_id } : null
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const post = await db.feedbackMergePost(id, args.duplicate_id, args.target_id)
      return 'error' in post ? fail(post.error) : { data: post }
    },
  }),

  'feedback.add_comment': defineTool<PostArgs & { input: CommentInput }, Comment>({
    description: 'Comment on a post as the team (shown on the public portal with a "Tim" badge), or add an internal note only the team sees (internal: true). parent_id replies to a comment (one level).',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({
      product: productField, id: postIdField,
      body: { type: 'string', minLength: 1, maxLength: POST_LIMITS.comment },
      internal: { type: 'boolean', description: 'true: an internal note, never shown to visitors.' },
      parent_id: { type: 'integer', minimum: 1 },
    }, ['product', 'id', 'body']),
    outputSchema: commentSchema,
    parse(args) {
      const product = slugOf(args)
      const { id, body, internal, parent_id } = record(args)
      const parsed = parseCommentInput({ body, internal, parentId: parent_id })
      return product && isId(id) && 'input' in parsed ? { product, id, input: parsed.input } : null
    },
    async run(db, user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const comment = await db.feedbackAddComment(id, { kind: 'staff', userId: user.id, source: 'mcp' }, args.id, args.input)
      return 'error' in comment ? fail(comment.error) : { data: comment }
    },
  }),

  'feedback.create_board': defineTool<{ product: string; input: BoardInput }, Board>({
    description: 'Create a board at the end of a product\'s boards. A public board (is_public true, the default) shows on the portal. Admins only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({
      product: productField,
      name: { type: 'string', minLength: 1, maxLength: LIMITS.boardName },
      description: { type: 'string', maxLength: LIMITS.boardDescription },
      is_public: { type: 'boolean' }, accepts_posts: { type: 'boolean' },
    }, ['product', 'name']),
    outputSchema: boardSchema,
    parse(args) {
      const product = slugOf(args)
      const { name, description, is_public, accepts_posts } = record(args)
      const parsed = parseBoard({ name, description, isPublic: is_public, acceptsPosts: accepts_posts })
      return product && 'input' in parsed ? { product, input: parsed.input } : null
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      const board = id === null ? null : await db.feedbackCreateBoard(id, args.input)
      return board ? { data: board } : productMissing()
    },
  }),

  'feedback.search_help': defineTool<{ product: string; query: string }, { hits: HelpHit[] }>({
    description: `Search a product's help articles, drafts and private collections included (the team's view), best match first, one hit per article: article_id, slug, title, collection, the matching section, and an excerpt. Read-only.`,
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField, query: { type: 'string', minLength: 1, maxLength: HELP_LIMITS.query } }),
    outputSchema: strict({ hits: { type: 'array', items: object } }),
    parse: args => { const product = slugOf(args); const { query } = record(args); return product && typeof query === 'string' && query.trim() ? { product, query } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      return id === null ? productMissing() : { data: { hits: await db.feedbackSearchHelp(id, args.query, 'staff') } }
    },
  }),

  'feedback.get_article': defineTool<{ product: string; id: number }, Article>({
    description: 'Read one help article with its Markdown body, status, AI permission, helpful counts, and collection. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField, id: { type: 'integer', minimum: 1, description: 'Article id (from feedback.search_help).' } }),
    outputSchema: articleSchema,
    parse: args => { const product = slugOf(args); const { id } = record(args); return product && isId(id) ? { product, id } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const article = await db.feedbackArticle(id, { id: args.id }, 'staff', null)
      return article ? { data: article } : helpFail('missing')
    },
  }),

  'feedback.create_article': defineTool<{ product: string; input: ArticleInput }, Article>({
    description: 'Write a help article in a collection of a product (last in its collection). A published article shows on the portal and widget at once; with ai_allowed the AI assistant answers from it. Not idempotent.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({ product: productField, ...articleFields }, ['product', 'collection_id', 'title']),
    outputSchema: articleSchema,
    parse(args) {
      const product = slugOf(args)
      const parsed = articleInput(record(args))
      return product && 'input' in parsed ? { product, input: parsed.input } : null
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const article = await db.feedbackCreateArticle(id, args.input)
      return 'error' in article ? helpFail(article.error) : { data: article }
    },
  }),

  'feedback.update_article': defineTool<{ product: string; id: number; raw: Record<string, unknown> }, Article>({
    description: 'Change a help article: only the fields given (collection, title, summary, body, status, AI permission). The slug stays. Publishing or unpublishing shows on the portal and widget at once.',
    kind: 'write',
    hints: { destructive: false, idempotent: true },
    inputSchema: strict({ product: productField, id: { type: 'integer', minimum: 1 }, ...articleFields }, ['product', 'id']),
    outputSchema: articleSchema,
    parse: args => { const product = slugOf(args); const raw = record(args); return product && isId(raw.id) ? { product, id: raw.id, raw } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const current = await db.feedbackArticle(id, { id: args.id }, 'staff', null)
      if (!current) return helpFail('missing')
      const parsed = articleInput(args.raw, { collectionId: current.collection_id, title: current.title, summary: current.summary, body: current.body, status: current.status, aiAllowed: current.ai_allowed })
      if ('errors' in parsed) return toolError('invalid', Object.values(parsed.errors)[0]!)
      const article = await db.feedbackUpdateArticle(id, args.id, parsed.input)
      return 'error' in article ? helpFail(article.error) : { data: article }
    },
  }),

  'feedback.list_changelog': defineTool<{ product: string }, { items: ChangelogEntry[] }>({
    description: 'List the changelog entries of a product: drafts first, then published ones newest first, each with its linked posts. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField }),
    outputSchema: strict({ items: { type: 'array', items: entrySchema } }),
    parse: args => { const product = slugOf(args); return product ? { product } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      const items = id === null ? null : await db.feedbackChangelog(id, 'staff')
      return items ? { data: { items } } : productMissing()
    },
  }),

  'feedback.draft_changelog': defineTool<{ product: string; id: number | null; input: ChangelogInput }, ChangelogEntry>({
    description: 'Write a changelog draft for a product, or replace an existing draft (pass id): version, title, Markdown body, and the root posts it ships. Publishing is feedback.publish_changelog (admins).',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({ product: productField, id: { type: 'integer', minimum: 1, description: 'An existing draft to replace.' }, ...changelogFields }, ['product', 'title']),
    outputSchema: entrySchema,
    parse(args) {
      const product = slugOf(args)
      const raw = record(args)
      if (raw.id !== undefined && !isId(raw.id)) return null
      const parsed = parseChangelog({ version: raw.version, title: raw.title, body: raw.body, postIds: raw.post_ids })
      return product && 'input' in parsed ? { product, id: (raw.id as number | undefined) ?? null, input: parsed.input } : null
    },
    async run(db, user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const entry = args.id === null
        ? await db.feedbackCreateChangelog(id, user.id, args.input)
        : await db.feedbackUpdateChangelog(id, args.id, args.input, user.role === 'admin')
      return 'error' in entry ? helpFail(entry.error) : { data: entry }
    },
  }),

  'feedback.publish_changelog': defineTool<{ product: string; id: number; markDone: boolean }, ChangelogEntry>({
    description: 'Publish a changelog draft on the product\'s portal. mark_done (default true) sets its linked posts to done (Selesai) in the same step, which shows on the portal and roadmap. Admins only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: false },
    inputSchema: strict({ product: productField, id: { type: 'integer', minimum: 1 }, mark_done: { type: 'boolean' } }, ['product', 'id']),
    outputSchema: entrySchema,
    parse(args) {
      const product = slugOf(args)
      const { id, mark_done } = record(args)
      if (!product || !isId(id) || (mark_done !== undefined && typeof mark_done !== 'boolean')) return null
      return { product, id, markDone: (mark_done ?? true) as boolean }
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const entry = await db.feedbackPublishChangelog(id, args.id, args.markDone)
      return 'error' in entry ? helpFail(entry.error) : { data: entry }
    },
  }),

  'feedback.list_conversations': defineTool<{ product: string; filter: InboxFilter; search: string; cursor: string | null }, InboxPage>({
    description: 'List the support conversations of a product from the widget, newest activity first. filter: open = needs a reply (default), ai = the AI assistant is handling it, snoozed, closed, all. Pass "cursor" from the previous page\'s "next". Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({
      product: productField,
      filter: { type: 'string', enum: INBOX_FILTERS },
      search: { type: 'string', maxLength: 200, description: 'Words in the subject, the messages, or the visitor\'s name or email.' },
      cursor: { type: 'string', maxLength: 64 },
    }, ['product']),
    outputSchema: strict({ items: { type: 'array', items: { ...object, description: 'id, status, subject, last_message_at (ms), unread, snooze_until, visitor {id, name, kind}, excerpt.' } }, next: { type: ['string', 'null'] } }),
    parse(args) {
      const product = slugOf(args)
      const { filter = 'open', search = '', cursor = null } = record(args)
      if (!product || !(INBOX_FILTERS as readonly unknown[]).includes(filter) || typeof search !== 'string' || (cursor !== null && typeof cursor !== 'string')) return null
      return { product, filter: filter as InboxFilter, search: search.trim().slice(0, 200), cursor: cursor as string | null }
    },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      return id === null ? productMissing() : { data: await db.feedbackInbox(id, args.filter, args.search, args.cursor) }
    },
  }),

  'feedback.get_conversation': defineTool<{ product: string; id: number }, ConversationOutput>({
    description: 'Read one support conversation: its status, the page it started on, why it left the AI (handoff_reason), the visitor, and every message in order (internal notes of the team included; role: visitor, ai, staff, note, system). Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: strict({ product: productField, id: { type: 'integer', minimum: 1, description: 'ID of a conversation of that product.' } }),
    outputSchema: strict({
      id: { type: 'integer' }, status: { type: 'string' }, subject: { type: 'string' }, page_url: { type: ['string', 'null'] },
      handoff_reason: { type: ['string', 'null'] }, handoff_rule: { type: ['string', 'null'] },
      visitor: { ...object, description: 'name, kind (guest or sso), email.' },
      messages: { type: 'array', items: { ...object, description: 'seq, role, author, body, created_at (ms), cards (sources and feedback posts the AI used).' } },
    }),
    parse: args => { const product = slugOf(args); const { id } = record(args); return product && isId(id) ? { product, id } : null },
    async run(db, _user, args) {
      const id = await productId(db, args.product)
      if (id === null) return productMissing()
      const thread = await db.feedbackConversation(args.id, 0)
      if (!thread || thread.product_id !== id) return toolError('not_found', 'Percakapan tidak ditemukan.')
      return { data: {
        id: thread.id, status: thread.status, subject: thread.subject, page_url: thread.page_url, handoff_reason: thread.handoff_reason, handoff_rule: thread.handoff_rule,
        visitor: { name: thread.visitor_panel.name, kind: thread.visitor_panel.kind, email: thread.visitor_panel.email },
        messages: thread.messages.map(({ seq, role, author, body, created_at, cards }) => ({ seq, role, author, body, created_at, cards })),
      } }
    },
  }),
}

type ConversationOutput = {
  id: number; status: string; subject: string; page_url: string | null; handoff_reason: string | null; handoff_rule: string | null
  visitor: { name: string; kind: 'guest' | 'sso'; email: string }
  messages: Pick<import('./contract').Message, 'seq' | 'role' | 'author' | 'body' | 'created_at' | 'cards'>[]
}
