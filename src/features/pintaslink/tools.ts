import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from '@/features/list/contract'
import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import { DIMENSIONS, isDay, LINK_LIMITS, LINK_STATES, parseLinkInput, parseLinkPatch, STATS_MAX_DAYS, type Link, type LinkInput, type LinkPatch, type LinkState, type Stats } from './contract'

// Tools of the pintaslink plugin (docs/mcp/SPEC.md 5), over the same RPC methods as the API. There is no delete tool:
// deleting also ends printed QR codes and cannot be undone, so it stays in the app.

type LinkView = Pick<Link, 'id' | 'code' | 'destination' | 'title' | 'state' | 'tags' | 'clicks' | 'scans' | 'created_at'> & { short_url: string }
type Database = Parameters<ReturnType<typeof defineTool>['run']>[0]

/** Short links start with the domain setting; without one only the path is known here. */
const viewer = async (db: Database) => {
  const base = String((await db.publicSettings())['pintaslink.baseUrl'] ?? '')
  return ({ id, code, destination, title, state, tags, clicks, scans, created_at }: Link): LinkView =>
    ({ id, code, short_url: `${base}/${code}`, destination, title, state, tags: [...tags], clicks, scans, created_at })
}

const linkProperties = {
  id: { type: 'integer' },
  code: { type: 'string' },
  short_url: { type: 'string', description: 'The short link. Only a path such as "/promo" when the owner has not set a short domain.' },
  destination: { type: 'string' },
  title: { type: 'string' },
  state: { type: 'string', enum: LINK_STATES },
  tags: { type: 'array', items: { type: 'string' } },
  clicks: { type: 'integer' },
  scans: { type: 'integer', description: 'Visits through the QR code.' },
  created_at: { type: 'string' },
} as const
const linkSchema = { type: 'object', properties: linkProperties, required: Object.keys(linkProperties), additionalProperties: false } as const satisfies ToolSchema

const idField = { type: 'integer', minimum: 1, description: 'ID of a link, from pintaslink.list.' } as const
const fields = {
  destination: { type: 'string', minLength: 1, maxLength: LINK_LIMITS.destination, description: 'Address the link leads to, http or https.' },
  title: { type: 'string', maxLength: LINK_LIMITS.title, description: 'Title in the app. Empty: the host of the destination.' },
  tags: { type: 'array', items: { type: 'string', maxLength: LINK_LIMITS.tag }, description: `At most ${LINK_LIMITS.tags} tags.` },
} as const

const notFound = () => toolError('not_found', 'Link tidak ditemukan.')
const refused = ({ error, status }: { error: string; status: number }) => toolError(status === 404 ? 'not_found' : status === 409 ? 'conflict' : 'invalid_input', error)
const inRange = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max

type ListArgs = { q?: string; state?: LinkState; tag?: string; page?: number; size?: number }
function parseList(args: unknown): ListArgs | null {
  const { q, state, tag, page, size } = args as Record<string, unknown>
  if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return null
  if (state !== undefined && !(LINK_STATES as readonly unknown[]).includes(state)) return null
  if (tag !== undefined && (typeof tag !== 'string' || tag.length > LINK_LIMITS.tag)) return null
  if (page !== undefined && !inRange(page, MAX_PAGE)) return null
  if (size !== undefined && !inRange(size, MAX_PAGE_SIZE)) return null
  return { q, state, tag, page, size } as ListArgs
}

type StatsArgs = { id?: number; from?: string; to?: string }
function parseStats(args: unknown): StatsArgs | null {
  const { id, from, to } = args as Record<string, unknown>
  if (id !== undefined && !inRange(id, Number.MAX_SAFE_INTEGER)) return null
  if (from !== undefined && !isDay(from)) return null
  if (to !== undefined && !isDay(to)) return null
  return { id, from, to } as StatsArgs
}

export const consent: ToolConsent = {
  read: 'Membaca daftar link pendek beserta statistik kunjungannya.',
  write: 'Membuat link pendek serta mengubah tujuan, judul, tag, dan statusnya. Perubahan tujuan langsung berlaku untuk link dan QR yang sudah dibagikan.',
}

const totals = { clicks: { type: 'integer' }, scans: { type: 'integer' }, visitors: { type: 'integer', description: 'Distinct visitors per link and day, added up over the days.' } } as const
const shares = { type: 'array', items: { type: 'object', properties: { value: { type: 'string', description: 'Empty when unknown; "~other" sums the rest.' }, visits: { type: 'integer' } }, required: ['value', 'visits'], additionalProperties: false } } as const

export default {
  'pintaslink.list': defineTool<ListArgs, { items: LinkView[]; total: number }>({
    description: 'List short links, newest first, with their click and QR scan counts. Archived links are left out unless state is "archived". Read-only.',
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', maxLength: MAX_SEARCH_LENGTH, description: 'Only links whose code, title or destination contains this text.' },
        state: { type: 'string', enum: LINK_STATES, description: 'Only links in this state.' },
        tag: { type: 'string', maxLength: LINK_LIMITS.tag, description: 'Only links with exactly this tag.' },
        page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Page number, starting at 1.' },
        size: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, description: `Links per page (default ${DEFAULT_PAGE_SIZE}).` },
      },
      additionalProperties: false,
    },
    outputSchema: { type: 'object', properties: { items: { type: 'array', items: linkSchema }, total: { type: 'integer' } }, required: ['items', 'total'], additionalProperties: false },
    parse: parseList,
    async run(db, _user, args) {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(args)) if (value !== undefined) params.set(key, String(value))
      const page = await db.pintaslinkList(params.toString())
      return { data: { items: page.items.map(await viewer(db)), total: page.total } }
    },
  }),

  'pintaslink.create': defineTool<LinkInput, LinkView>({
    description: 'Create a short link. Leave out code for an automatic one; a code cannot be changed later or used again after deletion. Not idempotent: calling twice makes two links.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: false },
    inputSchema: {
      type: 'object',
      properties: { ...fields, code: { type: 'string', maxLength: LINK_LIMITS.codeMax, description: `${LINK_LIMITS.codeMin}-${LINK_LIMITS.codeMax} letters, digits, "-" or "_"; stored in lower case.` } },
      required: ['destination'],
      additionalProperties: false,
    },
    outputSchema: linkSchema,
    parse: args => { const read = parseLinkInput(args); return read.ok ? read.value : null },
    async run(db, _user, args) {
      const result = await db.pintaslinkCreate(args, '')
      return 'error' in result ? refused(result) : { data: (await viewer(db))(result.link) }
    },
  }),

  'pintaslink.update': defineTool<{ id: number; patch: LinkPatch }, LinkView>({
    description: 'Change the destination, title, tags or state of a short link; fields left out stay as they are. A new destination takes effect at once for shared links and printed QR codes. State "off" makes the link answer "not active"; "archived" only hides it from the list.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: true },
    inputSchema: { type: 'object', properties: { id: idField, ...fields, state: { type: 'string', enum: LINK_STATES, description: 'New state.' } }, required: ['id'], additionalProperties: false },
    outputSchema: linkSchema,
    parse: args => {
      const { id, ...rest } = args as Record<string, unknown>
      const read = parseLinkPatch(rest)
      return inRange(id, Number.MAX_SAFE_INTEGER) && read.ok ? { id, patch: read.value } : null
    },
    async run(db, _user, { id, patch }) {
      const result = await db.pintaslinkUpdate(id, patch, '')
      return 'error' in result ? refused(result) : { data: (await viewer(db))(result.link) }
    },
  }),

  'pintaslink.stats': defineTool<StatsArgs, Omit<Stats, 'days' | 'today'>>({
    description: `Visit statistics of one link (with id) or of all links (without), for a period of at most ${STATS_MAX_DAYS} days, the last 30 by default: totals, top links, and breakdowns by country, city, device, browser and referrer. Read-only.`,
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { id: idField, from: { type: 'string', description: 'First day, YYYY-MM-DD.' }, to: { type: 'string', description: 'Last day, YYYY-MM-DD.' } },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string' },
        to: { type: 'string' },
        totals: { type: 'object', properties: totals, required: Object.keys(totals), additionalProperties: false },
        breakdown: { type: 'object', properties: Object.fromEntries(DIMENSIONS.map(dimension => [dimension, shares])), required: [...DIMENSIONS], additionalProperties: false },
        top: {
          type: 'array',
          items: { type: 'object', properties: { id: { type: 'integer' }, code: { type: 'string' }, title: { type: 'string' }, visits: { type: 'integer' } }, required: ['id', 'code', 'title', 'visits'], additionalProperties: false },
        },
      },
      required: ['from', 'to', 'totals', 'breakdown', 'top'],
      additionalProperties: false,
    },
    parse: parseStats,
    async run(db, _user, { id, from, to }) {
      const stats = await db.pintaslinkStats(id ?? null, from ?? null, to ?? null)
      if (!stats) return notFound()
      return { data: { from: stats.from, to: stats.to, totals: stats.totals, breakdown: stats.breakdown, top: stats.top } }
    },
  }),
}
