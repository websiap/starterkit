// Reads the bookmarks another program wrote to a file: a browser's (Netscape HTML) or a Karakeep server's (JSON). Pure:
// the import page runs it in the browser, so the server never sees the file itself (docs/keepit/SPEC.md, "Import").
import { IMPORT_BATCH, IMPORT_BATCH_BYTES } from './contract'
import { decodeEntities } from './entities'

export type FileList = { ref: string; parentRef: string | null; name: string; icon?: string; description?: string; query?: string }
/** `lists`: refs of the file's lists. `createdAt`: ISO text. */
export type FileBookmark = {
  type: 'link' | 'text'; url?: string; text?: string; title: string; note?: string; tags: string[]; archived: boolean; createdAt?: string; lists: string[]
}
/** `files`: images and PDFs, of which the file holds no more than that they exist. */
export type ImportFile = { lists: FileList[]; bookmarks: FileBookmark[]; files: number }

/** Seconds; some programs write milliseconds or microseconds. */
function dateOf(value: unknown): string | undefined {
  const time = Number(value)
  if (!(time > 0)) return undefined
  const date = new Date(time > 1e14 ? time / 1000 : time > 1e11 ? time : time * 1000)
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() > 9999 ? undefined : date.toISOString()
}

/** One bookmark per address: with the tags and lists of all, and the earliest date. */
function merged(bookmarks: FileBookmark[]): FileBookmark[] {
  const byUrl = new Map<string, FileBookmark>()
  return bookmarks.filter(bookmark => {
    if (bookmark.url === undefined) return true
    const key = URL.canParse(bookmark.url) ? new URL(bookmark.url).href : bookmark.url
    const first = byUrl.get(key)
    if (!first) {
      byUrl.set(key, bookmark)
      return true
    }
    first.title ||= bookmark.title
    first.tags = [...new Set([...first.tags, ...bookmark.tags])]
    first.lists = [...new Set([...first.lists, ...bookmark.lists])]
    if (bookmark.note && bookmark.note !== first.note) first.note = first.note ? `${first.note}\n\n${bookmark.note}` : bookmark.note
    if (bookmark.createdAt && (!first.createdAt || bookmark.createdAt < first.createdAt)) first.createdAt = bookmark.createdAt
    first.archived &&= bookmark.archived
    return false
  })
}

/** Folders are lists. The format closes few of its tags, so it is read tag by tag, not as a document. */
function readNetscape(html: string): ImportFile {
  const lists: FileList[] = []
  const bookmarks: FileBookmark[] = []
  const folders: (string | null)[] = []
  let folder: string | null = null
  const tokens = [...html.matchAll(/<(\/?)(dl|dt|dd|h3|a)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi)]
  tokens.forEach((token, index) => {
    const [whole, closing, name, attributes] = token as unknown as [string, string, string, string]
    const tag = closing + name.toLowerCase()
    const inside = () => decodeEntities(html.slice(token.index + whole.length, tokens[index + 1]?.index).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
    const attribute = (wanted: string) => {
      for (const [, key, double, single, bare] of attributes.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g)) {
        if (key!.toLowerCase() === wanted) return decodeEntities(double ?? single ?? bare ?? '')
      }
      return undefined
    }
    const here = folders.at(-1) ?? null
    if (tag === 'h3') {
      folder = String(lists.length)
      lists.push({ ref: folder, parentRef: here, name: inside() || 'Tanpa nama' })
    } else if (tag === 'dl') {
      folders.push(folder ?? here)
      folder = null
    } else if (tag === '/dl') {
      folders.pop()
      folder = null
    } else if (tag === 'a') {
      const url = attribute('href')?.trim()
      if (!url) return
      bookmarks.push({
        type: 'link', url, title: inside(), tags: (attribute('tags') ?? '').split(',').map(part => part.trim()).filter(Boolean), archived: false,
        createdAt: dateOf(attribute('add_date')), lists: here === null ? [] : [here],
      })
    } else if (tag === 'dd') {
      // About the bookmark before it. A folder may have one too, which has no use here.
      const before = tokens[index - 1]?.[0].toLowerCase()
      const last = bookmarks.at(-1)
      if (before === '</a>' && last) last.note = inside() || undefined
    }
  })
  return { lists, bookmarks: merged(bookmarks), files: 0 }
}

type Fields = Record<string, unknown>
const objects = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is Fields => typeof item === 'object' && item !== null) : [])
const words = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

function readKarakeep(data: Fields): ImportFile {
  const refs = new Map<string, string>()
  const given = objects(data.lists)
  given.forEach((list, index) => { if (typeof list.id === 'string') refs.set(list.id, String(index)) })
  const refOf = (id: unknown) => (typeof id === 'string' ? refs.get(id) : undefined)
  let files = 0
  const bookmarks = objects(data.bookmarks).flatMap((item): FileBookmark[] => {
    const content = (item.content ?? {}) as Fields
    const shared = {
      title: words(item.title) ?? '', note: words(item.note), archived: item.archived === true, createdAt: dateOf(item.createdAt),
      tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string') : [],
      lists: Array.isArray(item.lists) ? item.lists.map(refOf).filter(ref => ref !== undefined) : [],
    }
    if (content.type === 'link' && typeof content.url === 'string') return [{ ...shared, type: 'link', url: content.url }]
    if (content.type === 'text' && typeof content.text === 'string') return [{ ...shared, type: 'text', text: content.text }]
    files++
    return []
  })
  return {
    lists: given.map((list, index) => ({
      ref: String(index), parentRef: refOf(list.parentId) ?? null, name: words(list.name) ?? 'Tanpa nama', icon: words(list.icon), description: words(list.description),
      query: list.type === 'smart' ? words(list.query) ?? '' : undefined,
    })),
    bookmarks: merged(bookmarks), files,
  }
}

/** Throws an Error with a message for the user when the file is neither kind. */
export function readImportFile(text: string): ImportFile {
  const start = text.replace(/^\uFEFF/, '').trimStart()
  if (start.startsWith('{')) {
    let data: unknown
    try { data = JSON.parse(start) } catch { throw new Error('Berkas JSON ini rusak atau terpotong.') }
    if (Array.isArray((data as Fields).bookmarks)) return readKarakeep(data as Fields)
  } else if (/<!doctype netscape-bookmark-file/i.test(start.slice(0, 1000)) || /<dl[\s>]/i.test(start)) return readNetscape(start)
  throw new Error('Berkas ini bukan ekspor bookmark browser (HTML) atau Karakeep (JSON).')
}

/** The bookmarks in pieces a request can carry; one that is too large for any is left out, by its place. */
export function batchesOf(bookmarks: object[]): { batches: { index: number; body: object }[][]; tooLarge: number[] } {
  const batches: { index: number; body: object }[][] = []
  const tooLarge: number[] = []
  let size = Infinity
  bookmarks.forEach((body, index) => {
    const bytes = new TextEncoder().encode(JSON.stringify(body)).length + 1
    if (bytes > IMPORT_BATCH_BYTES) { tooLarge.push(index); return }
    if (size + bytes > IMPORT_BATCH_BYTES || batches.at(-1)!.length === IMPORT_BATCH) {
      batches.push([])
      size = 0
    }
    batches.at(-1)!.push({ index, body })
    size += bytes
  })
  return { batches, tooLarge }
}
