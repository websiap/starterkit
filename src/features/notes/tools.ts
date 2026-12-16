import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from '@/features/list/contract'
import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import { NOTE_LIMITS, parseNote, type Note, type NoteInput, type NoteStatus, type NoteSummary } from './contract'
import { t } from '@/locale'

// Tools of the notes plugin (docs/mcp/SPEC.md 5). Each calls the same RPC methods as the routes in routes/api/notes, with
// the signed-in user's ID, so ownership stays in server.ts: a note of someone else answers like a missing one.

const STATUSES = ['draft', 'published'] as const

const idField = { type: 'integer', minimum: 1, description: 'ID of one of your notes.' } as const
const noteFields = {
  title: { type: 'string', minLength: 1, maxLength: NOTE_LIMITS.title, description: 'Title of the note.' },
  content: { type: 'string', minLength: 1, maxLength: NOTE_LIMITS.content, description: 'Body of the note.' },
  status: { type: 'string', enum: STATUSES, description: '"draft" is private; "published" shows the note on a public page.' },
} as const

const summaryProperties = {
  id: { type: 'integer' },
  title: { type: 'string' },
  status: { type: 'string', enum: STATUSES },
  created_at: { type: 'string' },
  updated_at: { type: 'string' },
} as const
const summarySchema = { type: 'object', properties: summaryProperties, required: Object.keys(summaryProperties), additionalProperties: false } as const satisfies ToolSchema
const noteProperties = { ...summaryProperties, content: { type: 'string' } } as const
const noteSchema: ToolSchema = { type: 'object', properties: noteProperties, required: Object.keys(noteProperties), additionalProperties: false }

const notFound = () => toolError('not_found', t('Catatan tidak ditemukan.'))

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const isStatus = (value: unknown): value is NoteStatus => typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
const inRange = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

type ListArgs = { q?: string; status?: NoteStatus; page?: number; size?: number }

/** Strict, unlike the lenient list reader of the browser: a wrong `size` is an error, not a silent default. */
function parseListArgs(args: unknown): ListArgs | null {
  const { q, status, page, size } = args as Record<string, unknown>
  if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return null
  if (status !== undefined && !isStatus(status)) return null
  if (page !== undefined && !inRange(page, 1, MAX_PAGE)) return null
  if (size !== undefined && !inRange(size, 1, MAX_PAGE_SIZE)) return null
  return { q, status, page, size } as ListArgs
}

/** The note id plus the fields of `parseNote`: an update replaces the note, like PUT /api/notes/:id. */
function parseUpdate(args: unknown): (NoteInput & { id: number }) | null {
  const { id, ...fields } = args as Record<string, unknown>
  const note = parseNote(fields)
  return isId(id) && note ? { ...note, id } : null
}

const parseId = (args: unknown) => {
  const { id } = args as Record<string, unknown>
  return isId(id) ? { id } : null
}

/** The consent page's words for these tools (`ToolConsent`). */
export const consent: ToolConsent = {
  read: t('Membaca catatan Anda.'),
  write: t('Membuat, mengubah, dan menghapus catatan Anda, termasuk menerbitkannya agar bisa dibaca siapa saja.'),
}

export default {
  'notes.list': defineTool<ListArgs, { items: NoteSummary[]; total: number }>({
    description: 'List your own notes, newest first, without their body. Optional text search on the title, status filter and paging. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', maxLength: MAX_SEARCH_LENGTH, description: 'Only notes whose title contains this text.' },
        status: { type: 'string', enum: STATUSES, description: 'Only notes with this status.' },
        page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Page number, starting at 1.' },
        size: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, description: `Notes per page (default ${DEFAULT_PAGE_SIZE}).` },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { items: { type: 'array', items: summarySchema }, total: { type: 'integer', description: 'All notes that match, across pages.' } },
      required: ['items', 'total'],
      additionalProperties: false,
    },
    parse: parseListArgs,
    async run(db, user, args) {
      const params = new URLSearchParams()
      if (args.q) params.set('q', args.q)
      if (args.status) params.set('status', args.status)
      if (args.page) params.set('page', String(args.page))
      if (args.size) params.set('size', String(args.size))
      return { data: await db.listNotes(user.id, params.toString()) }
    },
  }),

  'notes.get': defineTool<{ id: number }, Note>({
    description: 'Read one of your own notes, with its body. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: { type: 'object', properties: { id: idField }, required: ['id'], additionalProperties: false },
    outputSchema: noteSchema,
    parse: parseId,
    async run(db, user, args) {
      const note = await db.getNote(user.id, args.id)
      return note ? { data: note } : notFound()
    },
  }),

  'notes.create': defineTool<NoteInput, Note>({
    description: 'Create a note owned by you. Status "published" makes it readable by anyone who has its public link, without signing in. Not idempotent: calling twice creates two notes.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: { type: 'object', properties: noteFields, required: ['title', 'content', 'status'], additionalProperties: false },
    outputSchema: noteSchema,
    parse: parseNote,
    async run(db, user, args) {
      const note = await db.saveNote(user.id, args)
      return note ? { data: note } : notFound()
    },
  }),

  'notes.update': defineTool<NoteInput & { id: number }, Note>({
    description: 'Replace the title, body and status of one of your own notes (all three are required; the old values are overwritten). Setting status "published" makes the note readable by anyone with its public link; setting "draft" hides it again.',
    kind: 'write',
    hints: { destructive: false, idempotent: true },
    inputSchema: { type: 'object', properties: { id: idField, ...noteFields }, required: ['id', 'title', 'content', 'status'], additionalProperties: false },
    outputSchema: noteSchema,
    parse: parseUpdate,
    async run(db, user, args) {
      const { id, ...input } = args
      const note = await db.saveNote(user.id, input, id)
      return note ? { data: note } : notFound()
    },
  }),

  'notes.delete': defineTool<{ id: number }, { deleted: true }>({
    description: 'Permanently delete one of your own notes. This cannot be undone, and a published note stops being readable at its public link.',
    kind: 'write',
    hints: { destructive: true, idempotent: true },
    inputSchema: { type: 'object', properties: { id: idField }, required: ['id'], additionalProperties: false },
    outputSchema: { type: 'object', properties: { deleted: { type: 'boolean', enum: [true] } }, required: ['deleted'], additionalProperties: false },
    parse: parseId,
    async run(db, user, args) {
      return await db.deleteNote(user.id, args.id) ? { data: { deleted: true } } : notFound()
    },
  }),
}
