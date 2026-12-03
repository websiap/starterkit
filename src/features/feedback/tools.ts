import { defineTool, toolError, type ToolConsent, type ToolDb, type ToolSchema } from '@/server/tool'
import { LIMITS, POST_LIMITS, POST_SORTS, POST_STATUSES, parseBoard, parseCommentInput, parsePostInput, parsePostQuery, parseStaffPostPatch,
  type Board, type BoardInput, type Comment, type CommentInput, type PostDetail, type PostFailure, type PostInput, type PostPage, type PostQuery,
  type StaffPostPatch } from './contract'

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
const productMissing = () => toolError('not_found', 'Produk tidak ditemukan.')

/** The id of a live product by slug, or null. */
async function productId(db: ToolDb, slug: string): Promise<number | null> {
  return (await db.feedbackProductSummaries()).find(product => product.slug === slug)?.id ?? null
}

const record = (args: unknown) => (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
const slugOf = (args: unknown) => { const { product } = record(args); return typeof product === 'string' ? product : null }
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

export const consent: ToolConsent = {
  read: 'Membaca produk, papan, masukan, komentar, dan catatan internal tim.',
  write: 'Membuat dan mengubah masukan (status, papan, judul, isi), menggabungkannya, menulis komentar sebagai tim, dan membuat papan.',
}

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
}
