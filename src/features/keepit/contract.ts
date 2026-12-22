// Shapes the Karakeep app sends and expects (docs/keepit/SPEC.md, "Procedures"), written from the spec. A parser takes
// what the app sent and throws an Error when it is not valid: tRPC answers BAD_REQUEST with its message. Also imported
// by our web pages, so this file stays free of server code.

import { countFilters, parseQuery, type Condition } from './query'

// ---- API keys

/** A new API key, with its secret: the only time it is shown. */
export type CreatedApiKey = { id: string; name: string; key: string; createdAt: Date; scopes: string[] }
/** A key as our own page lists it. */
export type ApiKeySummary = { id: string; name: string; created_at: string; last_used_at: string | null }
export const KEY_NAME_MAX = 200

// ---- Users and configuration

export type WhoAmI = { id: string; name: string | null; email: string; image: string | null; localUser: boolean }

/** What this server can do. The app hides what is off. */
export type ClientConfig = {
  publicUrl: string
  publicApiUrl: string
  auth: { disableSignups: boolean; disablePasswordAuth: boolean; oauthAutoRedirect: boolean }
  turnstile: null
  inference: { isConfigured: boolean; inferredTagLang: string; enableAutoTagging: boolean; enableAutoSummarization: boolean }
  chat: { enabled: boolean }
  search: { semanticSearchEnabled: boolean; warmOnFocus: boolean }
  stripe: { isConfigured: boolean }
  crawler: { videoDownloadOnDemand: boolean }
  revenueCat: { isConfigured: boolean; purchasePlatforms: ('ios' | 'android')[] }
  legal: { termsOfServiceUrl?: string; privacyPolicyUrl?: string }
  problemReports: { enabled: boolean }
  disableNewReleaseCheck: boolean
}

const TAG_STYLES = ['lowercase-hyphens', 'lowercase-spaces', 'lowercase-underscores', 'titlecase-spaces', 'titlecase-hyphens', 'camelCase', 'as-generated'] as const

/** Everything is stored and returned; the backup fields do nothing here yet. `null`: the app's own default. */
export type UserSettings = {
  bookmarkClickAction: 'open_original_link' | 'expand_bookmark_preview'
  archiveDisplayBehaviour: 'show' | 'hide'
  timezone: string
  backupsEnabled: boolean
  backupsFrequency: 'daily' | 'weekly'
  backupsRetentionDays: number
  readerFontSize: number | null
  readerLineHeight: number | null
  readerFontFamily: 'serif' | 'sans' | 'mono' | null
  autoTaggingEnabled: boolean | null
  autoSummarizationEnabled: boolean | null
  tagStyle: (typeof TAG_STYLES)[number]
  curatedTagIds: string[] | null
  inferredTagLang: string | null
}

export const DEFAULT_SETTINGS: UserSettings = {
  bookmarkClickAction: 'open_original_link', archiveDisplayBehaviour: 'show', timezone: 'UTC',
  backupsEnabled: false, backupsFrequency: 'weekly', backupsRetentionDays: 30,
  readerFontSize: null, readerLineHeight: null, readerFontFamily: null,
  autoTaggingEnabled: null, autoSummarizationEnabled: null, tagStyle: 'titlecase-spaces', curatedTagIds: null, inferredTagLang: null,
}

/** What a user's own rule for the model is about (`text`: also PDFs). */
const PROMPT_USES = ['all_tagging', 'text', 'images', 'summary'] as const
export type PromptUse = (typeof PROMPT_USES)[number]
export type Prompt = { id: string; text: string; enabled: boolean; appliesTo: PromptUse }
export type NewPrompt = Pick<Prompt, 'text' | 'appliesTo'>
export type PromptUpdate = { promptId: string } & Partial<Omit<Prompt, 'id'>>

/** For the admin's page about the AI. `left`: older bookmarks the model has not seen; `running`: it is going through them. `unindexed`: bookmarks without a vector of their present words. */
export type AiStatus = { enabled: boolean; used: number; perDay: number; exhausted: boolean; error: string | null; left: number; running: boolean; unindexed: number }

export type UserStats = {
  numBookmarks: number
  numFavorites: number
  numArchived: number
  numTags: number
  numLists: number
  numHighlights: number
  bookmarksByType: { link: number; text: number; asset: number }
  topDomains: { domain: string; count: number }[]
  totalAssetSize: number
  assetsByType: { type: string; count: number; totalSize: number }[]
  bookmarkingActivity: {
    thisWeek: number
    thisMonth: number
    thisYear: number
    byHour: { hour: number; count: number }[]
    byDayOfWeek: { day: number; count: number }[]
  }
  tagUsage: { name: string; count: number }[]
  bookmarksBySource: { source: BookmarkSource | null; count: number }[]
}

// ---- Bookmarks

export const TITLE_MAX = 1000
export const TEXT_MAX = 100_000
export const NOTE_MAX = 50_000
const URL_MAX = 8000
/** Descriptions, summaries, authors: the app sets no limit; a row must stay small. */
const FIELD_MAX = 50_000

export const SOURCES = ['api', 'web', 'cli', 'mobile', 'extension', 'singlefile', 'rss', 'import'] as const
export type BookmarkSource = (typeof SOURCES)[number]
export type Status = 'success' | 'failure' | 'pending'
export type AttachedBy = 'ai' | 'human'

export type LinkContent = {
  type: 'link'
  url: string
  title: string | null
  description: string | null
  imageUrl: string | null
  imageAssetId: string | null
  screenshotAssetId: string | null
  favicon: string | null
  /** Only in `getBookmark` with `includeContent`. */
  htmlContent: string | null
  crawledAt: Date | null
  crawlStatus: Status | null
  author: string | null
  publisher: string | null
  datePublished: Date | null
  dateModified: Date | null
}
export type TextContent = { type: 'text'; text: string; sourceUrl: string | null }
export type AssetContent = {
  type: 'asset'
  assetType: 'image' | 'pdf'
  assetId: string
  fileName: string | null
  sourceUrl: string | null
  size: number | null
  content: string | null
}
export type Bookmark = {
  id: string
  createdAt: Date
  modifiedAt: Date | null
  title: string | null
  archived: boolean
  favourited: boolean
  taggingStatus: Status | null
  summarizationStatus: Status | null
  embeddingStatus: Status | null
  note: string | null
  summary: string | null
  source: BookmarkSource | null
  userId: string
  tags: { id: string; name: string; attachedBy: AttachedBy }[]
  assets: { id: string; assetType: string; fileName: string | null; size: number | null }[]
  content: LinkContent | TextContent | AssetContent
}
export type Cursor = { createdAt: Date; id: string }
export type BookmarkPage = { bookmarks: Bookmark[]; nextCursor: Cursor | null }

/** The fields a bookmark of any type has. A missing one stays as it is (or empty, in a new bookmark). */
type CommonInput = {
  title?: string | null
  archived?: boolean
  favourited?: boolean
  note?: string | null
  summary?: string | null
  createdAt?: Date
}
export type NewBookmark = CommonInput & { source?: BookmarkSource } & (
  | { type: 'link'; url: string }
  | { type: 'text'; text: string; sourceUrl: string | null }
  | { type: 'asset'; assetType: 'image' | 'pdf'; assetId: string; fileName: string | null; sourceUrl: string | null }
)
export type LinkInput = {
  url?: string
  description?: string | null
  author?: string | null
  publisher?: string | null
  datePublished?: Date | null
  dateModified?: Date | null
}
export type BookmarkUpdate = { bookmarkId: string; common: CommonInput; link: LinkInput; text?: string }
export type BookmarkQuery = {
  archived?: boolean
  favourited?: boolean
  tagId?: string
  listId?: string
  limit: number
  cursor: Cursor | null
  sortOrder: 'asc' | 'desc'
}

// ---- Search

/** `mode`: by words (`fts`), by meaning (`semantic`), or both (`hybrid`). */
export type SearchQuery = { mode: 'fts' | 'semantic' | 'hybrid'; text: string; condition: Condition | null; limit: number; offset: number; sortOrder: 'relevance' | 'asc' | 'desc' }
export type SearchPage = { bookmarks: Bookmark[]; nextCursor: { ver: 1; offset: number } | null }

// ---- Files

export const UPLOAD_MAX = 20 * 1024 * 1024
export const FILE_NAME_MAX = 255
export type StoredFile = { contentType: string; size: number; fileName: string | null }
/** What an upload answers; the app then makes a bookmark of `assetId`. */
export type UploadedFile = { assetId: string; contentType: string; size: number; fileName: string }

// ---- Tags

export const TAG_MAX = 200
export type TagRef = { tagId?: string; tagName?: string; attachedBy: AttachedBy }
export type TagChanges = { bookmarkId: string; attach: TagRef[]; detach: TagRef[] }
export type Tag = { id: string; name: string }
export type TagWithCounts = Tag & { numBookmarks: number; numBookmarksByAttachedType: Record<AttachedBy, number> }
export type TagQuery = {
  nameContains?: string
  ids?: string[]
  attachedBy?: AttachedBy | 'none'
  sortBy: 'name' | 'usage' | 'relevance'
  page: number
  /** No limit: every tag. */
  limit?: number
}
export type TagPage = { tags: TagWithCounts[]; nextCursor: { page: number } | null }

// ---- Lists

const LIST_NAME_MAX = 100
const LIST_DESCRIPTION_MAX = 500
export type BookmarkList = {
  id: string
  name: string
  description: string | null
  icon: string
  parentId: string | null
  type: 'manual' | 'smart'
  query: string | null
  public: boolean
  hasCollaborators: boolean
  userRole: 'owner' | 'editor' | 'viewer' | 'public'
}
/** What a member of somebody else's list may do: see it, or also add their own bookmarks and take any out. */
export type ListRole = 'viewer' | 'editor'
export type Person = { id: string; name: string; email: string | null; image: string | null }
export type Collaborators = {
  /** `id`: of the invitation, while it is not accepted. */
  collaborators: { id: string; userId: string; role: ListRole; status: 'accepted' | 'pending' | 'declined'; addedAt: Date; invitedAt: Date; user: Person }[]
  owner: Person
}
export type Invitation = {
  id: string; listId: string; role: ListRole; invitedAt: Date
  list: { id: string; name: string; icon: string; description: string | null; owner: { id: string; name: string; email: string } }
}
export type NewCollaborator = { listId: string; email: string; role: ListRole }
/** `role` null: out of the list. */
export type MemberChange = { listId: string; memberId: number; role: ListRole | null }
export type NewList = { name: string; description: string | null; icon: string; parentId: string | null; query: string | null }
export type ListUpdate = { listId: string } & Partial<Omit<NewList, 'query'> & { query: string }>

// ---- Reading

export type ReadingProgress = { readingProgressOffset: number | null; readingProgressAnchor: string | null; readingProgressPercent: number | null }
export type ReadingProgressUpdate = { bookmarkId: string; offset: number; anchor: string | null; percent: number | null }

const COLORS = ['yellow', 'red', 'green', 'blue'] as const
export type NewHighlight = {
  bookmarkId: string; startOffset: number; endOffset: number; color: (typeof COLORS)[number]
  text: string | null; prefix: string | null; suffix: string | null; note: string | null
}
export type Highlight = NewHighlight & { id: string; userId: string; createdAt: Date }
export type HighlightUpdate = { highlightId: string; color?: Highlight['color']; note?: string | null }
export type HighlightQuery = { color?: Highlight['color']; limit: number; cursor: { createdAt: Date; id: string } | null }
export type HighlightPage = { highlights: (Highlight & { bookmark: { title: string | null; url: string | null } })[]; nextCursor: HighlightQuery['cursor'] }

// ---- Parsers

type Fields = Record<string, unknown>

function fields(input: unknown): Fields {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Expected an object.')
  return input as Fields
}

function text(value: unknown, name: string, max: number, min = 0): string {
  if (typeof value !== 'string') throw new Error(`${name} must be text.`)
  if (value.length < min) throw new Error(`${name} can't be empty.`)
  if (value.length > max) throw new Error(`${name} is at most ${max} characters.`)
  return value
}

function flag(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${name} must be true or false.`)
  return value
}

function oneOf<const T extends string>(value: unknown, name: string, options: readonly T[]): T {
  const found = options.find(option => option === value)
  if (found === undefined) throw new Error(`${name} must be one of: ${options.join(', ')}.`)
  return found
}

function number(value: unknown, name: string, min: number, max: number, whole = true): number {
  if (typeof value !== 'number' || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
    throw new Error(`${name} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}.`)
  }
  return value
}

/** A `Date`, or its text. Years 0 to 9999 only: outside them ISO text no longer sorts by time. */
function date(value: unknown, name: string): Date {
  const parsed = value instanceof Date || typeof value === 'string' ? new Date(value) : null
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().length !== 24) throw new Error(`${name} must be a date.`)
  return parsed
}

function list<T>(value: unknown, name: string, max: number, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`${name} must be a list of at most ${max}.`)
  return value.map(parse)
}

const id = (value: unknown, name: string) => text(value, name, 100, 1)
const optional = <T>(value: unknown, parse: (value: unknown) => T) => (value === undefined ? undefined : parse(value))
const nullable = <T>(value: unknown, parse: (value: unknown) => T) => (value === null ? null : parse(value))
/** The object without its undefined fields, so that a missing field is not one set to nothing. */
const defined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T

/** http and https only: a link is opened by whoever sees it. */
function url(value: unknown): string {
  const typed = text(value, 'url', URL_MAX, 1).trim()
  const parsed = URL.canParse(typed) ? new URL(typed) : null
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http and https URLs are allowed.')
  return typed
}

export const parseBookmarkId = (input: unknown) => ({ bookmarkId: id(fields(input).bookmarkId, 'bookmarkId') })
export const parseBookmarkRequest = (input: unknown) => ({ ...parseBookmarkId(input), includeContent: flag(fields(input).includeContent ?? false, 'includeContent') })
export const parseHighlightId = (input: unknown) => ({ highlightId: id(fields(input).highlightId, 'highlightId') })
export const parseTagId = (input: unknown) => ({ tagId: id(fields(input).tagId, 'tagId') })
export const parseListId = (input: unknown) => ({ listId: id(fields(input).listId, 'listId') })
export const parseId = (input: unknown) => ({ id: id(fields(input).id, 'id') })

/** The password is checked by the account code, which answers a wrong one and an impossible one alike. */
export function parseExchange(input: unknown) {
  const { keyName, email, password } = fields(input)
  return { name: parseKeyName(keyName), email: text(email, 'email', 1000), password: text(password, 'password', 1000) }
}

export function parseKeyName(value: unknown): string {
  return text(typeof value === 'string' ? value.trim() : value, 'Key name', KEY_NAME_MAX, 1)
}

export const parseApiKey = (input: unknown) => ({ apiKey: text(fields(input).apiKey, 'apiKey', 1000) })

const common = (input: Fields): CommonInput => defined({
  title: optional(input.title, value => nullable(value, title => text(title, 'title', TITLE_MAX))),
  archived: optional(input.archived, value => flag(value, 'archived')),
  favourited: optional(input.favourited, value => flag(value, 'favourited')),
  note: optional(input.note, value => nullable(value, note => text(note, 'note', NOTE_MAX))),
  summary: optional(input.summary, value => nullable(value, summary => text(summary, 'summary', FIELD_MAX))),
  createdAt: optional(input.createdAt, value => date(value, 'createdAt')),
})

export function parseNewBookmark(value: unknown): NewBookmark {
  const input = fields(value)
  const type = oneOf(input.type, 'type', ['link', 'text', 'asset'])
  const shared = defined({ ...common(input), source: optional(input.source, source => oneOf(source, 'source', SOURCES)) })
  if (type === 'link') return { ...shared, type, url: url(input.url) }
  const sourceUrl = nullable(input.sourceUrl ?? null, source => text(source, 'sourceUrl', URL_MAX))
  if (type === 'text') return { ...shared, type, text: text(input.text, 'text', TEXT_MAX), sourceUrl }
  return {
    ...shared, type, sourceUrl, assetType: oneOf(input.assetType, 'assetType', ['image', 'pdf']), assetId: id(input.assetId, 'assetId'),
    fileName: nullable(input.fileName ?? null, name => text(name, 'fileName', FILE_NAME_MAX)),
  }
}

export function parseBookmarkUpdate(value: unknown): BookmarkUpdate {
  const input = fields(value)
  if (input.assetContent !== undefined) throw new Error('The text of a file cannot be changed on this server.')
  const field = (name: 'description' | 'author' | 'publisher') => optional(input[name], given => nullable(given, filled => text(filled, name, FIELD_MAX)))
  const day = (name: 'datePublished' | 'dateModified') => optional(input[name], given => nullable(given, filled => date(filled, name)))
  return defined({
    bookmarkId: id(input.bookmarkId, 'bookmarkId'),
    common: common(input),
    link: defined({
      url: optional(input.url, url), description: field('description'), author: field('author'), publisher: field('publisher'),
      datePublished: day('datePublished'), dateModified: day('dateModified'),
    }),
    text: optional(input.text ?? undefined, given => text(given, 'text', TEXT_MAX)),
  })
}

/** Where a page of things sorted by time begins. */
const timeCursor = (value: unknown) => nullable(value ?? null, given => {
  const cursor = fields(given)
  return { createdAt: date(cursor.createdAt, 'cursor'), id: id(cursor.id, 'cursor') }
})

export function parseBookmarkQuery(value: unknown): BookmarkQuery {
  const input = fields(value)
  if (input.tagId !== undefined && input.listId !== undefined) throw new Error('Filter by a list or by a tag, not both.')
  return defined({
    archived: optional(input.archived, given => flag(given, 'archived')),
    favourited: optional(input.favourited, given => flag(given, 'favourited')),
    tagId: optional(input.tagId, given => id(given, 'tagId')),
    listId: optional(input.listId, given => id(given, 'listId')),
    limit: number(input.limit ?? 20, 'limit', 1, 100),
    cursor: timeCursor(input.cursor),
    sortOrder: oneOf(input.sortOrder ?? 'desc', 'sortOrder', ['asc', 'desc']),
  })
}

/** Each filter adds SQL and up to two bound values, and SQLite in a Durable Object binds at most 100. */
const FILTERS_MAX = 30

export function parseSearch(value: unknown): SearchQuery {
  const input = fields(value)
  const query = parseQuery(text(input.text, 'text', 1000))
  if (countFilters(query.condition) > FILTERS_MAX) throw new Error(`A search has at most ${FILTERS_MAX} filters.`)
  return {
    ...query,
    mode: oneOf(input.searchMode ?? 'fts', 'searchMode', ['fts', 'semantic', 'hybrid']),
    limit: number(input.limit ?? 20, 'limit', 1, 100),
    offset: nullable(input.cursor ?? null, given => number(fields(given).offset, 'cursor', 0, 1_000_000)) ?? 0,
    sortOrder: oneOf(input.sortOrder ?? 'relevance', 'sortOrder', ['relevance', 'asc', 'desc']),
  }
}

/** A missing password is a wrong one. */
export const parseDeleteAccount = (input: unknown) => ({ password: text(fields(input ?? {}).password ?? '', 'password', 1000) })

/** A tag name as it is stored: trimmed, without the leading `#`. */
const tagName = (value: string) => value.trim().replace(/^#+/, '').trim()

export function parseTagName(value: unknown): string {
  return text(tagName(text(value, 'Tag name', 1000)), 'Tag name', TAG_MAX, 1)
}

export function parseTagChanges(value: unknown): TagChanges {
  const input = fields(value)
  const tag = (given: unknown): TagRef => {
    const ref = fields(given)
    if (!ref.tagId && !ref.tagName) throw new Error('Give a tagId or a tagName.')
    return {
      ...(ref.tagId ? { tagId: id(ref.tagId, 'tagId') } : { tagName: parseTagName(ref.tagName) }),
      attachedBy: oneOf(ref.attachedBy ?? 'human', 'attachedBy', ['ai', 'human']),
    }
  }
  return { bookmarkId: id(input.bookmarkId, 'bookmarkId'), attach: list(input.attach, 'attach', 500, tag), detach: list(input.detach, 'detach', 500, tag) }
}

export const parseNewTag = (input: unknown) => ({ name: parseTagName(fields(input).name) })
export const parseTagUpdate = (input: unknown) => ({ ...parseTagId(input), name: optional(fields(input).name, parseTagName) })

export function parseTagQuery(value: unknown): TagQuery {
  const input = fields(value ?? {})
  const nameContains = optional(input.nameContains, given => text(given, 'nameContains', 1000))
  const sortBy = oneOf(input.sortBy ?? 'usage', 'sortBy', ['name', 'usage', 'relevance'])
  if (sortBy === 'relevance' && nameContains === undefined) throw new Error('Sorting by relevance needs nameContains.')
  return defined({
    nameContains,
    ids: optional(input.ids, given => list(given, 'ids', 1000, item => id(item, 'ids'))),
    attachedBy: optional(input.attachedBy, given => oneOf(given, 'attachedBy', ['ai', 'human', 'none'])),
    sortBy,
    page: number(fields(input.cursor ?? { page: 0 }).page, 'cursor', 0, 1_000_000),
    limit: optional(input.limit, given => number(given, 'limit', 1, 1000)),
  })
}

const listName = (value: unknown) => text(value, 'List name', LIST_NAME_MAX, 1)
const listDescription = (value: unknown) => nullable(value, given => text(given, 'Description', LIST_DESCRIPTION_MAX))
const listIcon = (value: unknown) => text(value, 'icon', 100)
/** What a smart list holds: filters only, since words are ranked, not matched. */
function listQuery(value: unknown): string {
  const query = text(value, 'query', 1000).trim()
  const { text: words, condition } = parseQuery(query)
  if (words) throw new Error(`Smart lists take filters only, such as is:fav or #tag. Not a filter: ${words.slice(0, 100)}`)
  if (!condition) throw new Error('Smart lists must have a query.')
  if (countFilters(condition) > FILTERS_MAX) throw new Error(`A smart list has at most ${FILTERS_MAX} filters.`)
  return query
}
const listParent = (value: unknown) => nullable(value, given => id(given, 'parentId'))

export function parseNewList(value: unknown): NewList {
  const input = fields(value)
  const smart = oneOf(input.type ?? 'manual', 'type', ['manual', 'smart']) === 'smart'
  if (!smart && input.query !== undefined) throw new Error('Manual lists cannot have a query.')
  return { query: smart ? listQuery(input.query ?? '') : null, name: listName(input.name), description: listDescription(input.description ?? null), icon: listIcon(input.icon), parentId: listParent(input.parentId ?? null) }
}

export function parseListUpdate(value: unknown): ListUpdate {
  const input = fields(value)
  // The app would share a public page we do not have (SPEC "Decisions").
  if (optional(input.public, given => flag(given, 'public'))) throw new Error('Public lists are not supported on this server.')
  return defined({
    query: optional(input.query, listQuery),
    listId: id(input.listId, 'listId'),
    name: optional(input.name, listName),
    description: optional(input.description, listDescription),
    icon: optional(input.icon, listIcon),
    parentId: optional(input.parentId, listParent),
  })
}

export const parseListDelete = (input: unknown) => ({ ...parseListId(input), deleteChildren: flag(fields(input).deleteChildren ?? false, 'deleteChildren') })
const listRole = (value: unknown) => oneOf(value, 'role', ['viewer', 'editor'])
export const parseNewCollaborator = (input: unknown): NewCollaborator => ({ ...parseListId(input), email: text(fields(input).email, 'email', 254, 1), role: listRole(fields(input).role) })
/** The user's id is text in the protocol, a number here; one that is not a number is nobody's. */
export const parseMember = (input: unknown): MemberChange => ({ ...parseListId(input), memberId: Number(id(fields(input).userId, 'userId')) || 0, role: null })
export const parseMemberRole = (input: unknown): MemberChange => ({ ...parseMember(input), role: listRole(fields(input).role) })
export const parseInvitationId = (input: unknown) => ({ invitationId: id(fields(input).invitationId, 'invitationId') })
export const parseListItem = (input: unknown) => ({ ...parseListId(input), ...parseBookmarkId(input) })

function timezone(value: unknown): string {
  const zone = text(value, 'timezone', 100, 1)
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }) } catch { throw new Error('timezone is not a known time zone.') }
  return zone
}

const SETTING_PARSERS: { [K in keyof UserSettings]: (value: unknown, name: string) => UserSettings[K] } = {
  bookmarkClickAction: (value, name) => oneOf(value, name, ['open_original_link', 'expand_bookmark_preview']),
  archiveDisplayBehaviour: (value, name) => oneOf(value, name, ['show', 'hide']),
  timezone,
  backupsEnabled: flag,
  backupsFrequency: (value, name) => oneOf(value, name, ['daily', 'weekly']),
  backupsRetentionDays: (value, name) => number(value, name, 1, 365),
  readerFontSize: (value, name) => nullable(value, given => number(given, name, 12, 24)),
  readerLineHeight: (value, name) => nullable(value, given => number(given, name, 1.2, 2.5, false)),
  readerFontFamily: (value, name) => nullable(value, given => oneOf(given, name, ['serif', 'sans', 'mono'])),
  autoTaggingEnabled: (value, name) => nullable(value, given => flag(given, name)),
  autoSummarizationEnabled: (value, name) => nullable(value, given => flag(given, name)),
  tagStyle: (value, name) => oneOf(value, name, TAG_STYLES),
  curatedTagIds: (value, name) => nullable(value, given => list(given, name, 1000, item => id(item, name))),
  inferredTagLang: (value, name) => nullable(value, given => text(given, name, 100)),
}

export function parseSettings(value: unknown): Partial<UserSettings> {
  const input = fields(value)
  return Object.fromEntries(Object.entries(SETTING_PARSERS).filter(([name]) => input[name] !== undefined).map(([name, parse]) => [name, parse(input[name], name)]))
}

const promptText = (value: unknown) => text(value, 'text', 500, 1)
const promptUse = (value: unknown) => oneOf(value, 'appliesTo', PROMPT_USES)
export const parsePromptId = (input: unknown) => ({ promptId: id(fields(input).promptId, 'promptId') })

export function parseNewPrompt(value: unknown): NewPrompt {
  const input = fields(value)
  return { text: promptText(input.text), appliesTo: promptUse(input.appliesTo) }
}

export function parsePromptUpdate(value: unknown): PromptUpdate {
  const input = fields(value)
  return defined({
    ...parsePromptId(value), text: optional(input.text, promptText), appliesTo: optional(input.appliesTo, promptUse),
    enabled: optional(input.enabled, given => flag(given, 'enabled')),
  })
}

/** Longer than the app cuts it (50). */
const ANCHOR_MAX = 200

export function parseReadingProgress(value: unknown): ReadingProgressUpdate {
  const input = fields(value)
  return {
    bookmarkId: id(input.bookmarkId, 'bookmarkId'),
    offset: number(input.readingProgressOffset, 'readingProgressOffset', 0, 1e9),
    anchor: nullable(input.readingProgressAnchor ?? null, given => text(given, 'readingProgressAnchor', ANCHOR_MAX)),
    percent: nullable(input.readingProgressPercent ?? null, given => number(given, 'readingProgressPercent', 0, 100)),
  }
}

const color = (value: unknown) => oneOf(value, 'color', COLORS)

export function parseNewHighlight(value: unknown): NewHighlight {
  const input = fields(value)
  const words = (name: 'text' | 'prefix' | 'suffix' | 'note', max: number) => nullable(input[name] ?? null, given => text(given, name, max))
  const startOffset = number(input.startOffset, 'startOffset', 0, 1e9)
  return {
    bookmarkId: id(input.bookmarkId, 'bookmarkId'), startOffset, endOffset: number(input.endOffset, 'endOffset', startOffset, 1e9), color: color(input.color ?? 'yellow'),
    text: words('text', TEXT_MAX), prefix: words('prefix', 1000), suffix: words('suffix', 1000), note: words('note', NOTE_MAX),
  }
}

export function parseHighlightUpdate(value: unknown): HighlightUpdate {
  const input = fields(value)
  return defined({ ...parseHighlightId(input), color: optional(input.color, color), note: optional(input.note, given => nullable(given, note => text(note, 'note', NOTE_MAX))) })
}

export function parseHighlightQuery(value: unknown): HighlightQuery {
  const input = fields(value ?? {})
  return defined({ color: optional(input.color, color), limit: number(input.limit ?? 20, 'limit', 1, 100), cursor: timeCursor(input.cursor) })
}

// ---- Our own web pages (JSON, so dates are text)

export const PAGE_SIZE = 30
/** A bookmark in the list of the web page. `text`: the beginning of a note, or what a link says about itself. */
export type BookmarkSummary = {
  id: string; type: Bookmark['content']['type']; title: string; text: string; url: string | null; assetId: string | null; pdf: boolean
  tags: string[]; archived: boolean; favourited: boolean; createdAt: string; status: Status | null
}
export type BookmarkSummaries = { bookmarks: BookmarkSummary[]; next: string | null }
/** One bookmark, with all of its text. */
export type BookmarkDetail = BookmarkSummary & { note: string | null }

const EXCERPT_MAX = 300

export function summaryOf({ content, ...bookmark }: Bookmark): BookmarkSummary {
  const shared = {
    id: bookmark.id, type: content.type, tags: bookmark.tags.map(tag => tag.name), archived: bookmark.archived, favourited: bookmark.favourited,
    createdAt: bookmark.createdAt.toISOString(), assetId: null, pdf: false, status: null,
  }
  const excerpt = (value: string | null) => (value ?? '').slice(0, EXCERPT_MAX)
  if (content.type === 'link') return { ...shared, title: bookmark.title || content.title || content.url, text: excerpt(content.description), url: content.url, status: content.crawlStatus }
  if (content.type === 'text') return { ...shared, title: bookmark.title ?? '', text: excerpt(content.text), url: content.sourceUrl }
  return { ...shared, title: bookmark.title || content.fileName || '', text: excerpt(bookmark.note), url: content.sourceUrl, assetId: content.assetId, pdf: content.assetType === 'pdf' }
}
export const detailOf = (bookmark: Bookmark): BookmarkDetail =>
  ({ ...summaryOf(bookmark), text: bookmark.content.type === 'text' ? bookmark.content.text : '', note: bookmark.note })

// ---- Import (import-file.ts reads the file in the browser; import.ts stores it)

export const IMPORT_BATCH = 100
/** Under the server's 512 KB for a request. */
export const IMPORT_BATCH_BYTES = 400 * 1024
export const IMPORT_LISTS_MAX = 1000
/**
 * Imported links are read one by one, this far apart (jobs.ts): 1920 a day. Storing one and reading one each write about
 * 20 rows (import.test.ts), and the free plan writes 100 000 a day, for everything.
 */
export const IMPORT_GAP_MS = 45_000
/** A larger file may use up that day's rows on its own. */
export const IMPORT_FREE_DAY = 3000

/** `ref` and `parentRef` are the numbers of the file's lists, as text. `list`: null when it cannot be stored. */
export type ImportedList = { ref: string; parentRef: string | null; name: string; list: Omit<NewList, 'parentId'> | null }
/** `ids`: our list for each of the file's. `skipped`: names of lists that could not be stored. */
export type ImportedLists = { ids: Record<string, string>; skipped: string[] }

export type ImportedBookmark = { bookmark: Exclude<NewBookmark, { type: 'asset' }>; tags: string[]; listIds: string[] }
export type ImportProblem = 'address' | 'content'
export type ImportResult = { added: number; existing: number; refused: { index: number; problem: ImportProblem }[] }

const listRef = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{1,4}$/.test(value)) throw new Error('ref must be a number as text.')
  return value
}

export function parseImportedLists(value: unknown): ImportedList[] {
  return list(fields(value).lists, 'lists', IMPORT_LISTS_MAX, item => {
    const input = fields(item)
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, LIST_NAME_MAX) : ''
    const attempt = (): ImportedList['list'] => {
      try {
        return {
          name: listName(name), icon: listIcon(input.icon || '📁'), query: nullable(input.query ?? null, listQuery),
          description: nullable(input.description ?? null, given => text(given, 'Description', 100_000).slice(0, LIST_DESCRIPTION_MAX)),
        }
      } catch { return null }
    }
    return { ref: listRef(input.ref), parentRef: nullable(input.parentRef ?? null, listRef), name, list: attempt() }
  })
}

/** What is wrong with one bookmark does not stop the others. A title or a tag that is too long is cut. */
export function parseImportedBookmarks(value: unknown): (ImportedBookmark | ImportProblem)[] {
  return list(fields(value).bookmarks, 'bookmarks', IMPORT_BATCH, item => {
    const input = fields(item)
    let address: string | null = null
    if (input.type === 'link') try { address = url(input.url) } catch { return 'address' }
    try {
      const title = nullable(input.title ?? null, given => text(given, 'title', 100_000).trim().slice(0, TITLE_MAX) || null)
      const shared = { ...common({ note: input.note, archived: input.archived, createdAt: input.createdAt }), title, source: 'import' as const }
      const tags = list(input.tags ?? [], 'tags', 500, tag => tagName(text(tag, 'tag', 100_000)).slice(0, TAG_MAX)).filter(tag => tag !== '')
      const listIds = list(input.listIds ?? [], 'listIds', IMPORT_LISTS_MAX, given => id(given, 'listId'))
      return {
        bookmark: address === null ? { ...shared, type: 'text', text: text(input.text, 'text', TEXT_MAX, 1), sourceUrl: null } : { ...shared, type: 'link', url: address },
        tags: [...new Set(tags)], listIds: [...new Set(listIds)],
      }
    } catch { return 'content' }
  })
}
