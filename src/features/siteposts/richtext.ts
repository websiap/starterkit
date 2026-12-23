// The text of an article as the editor's (TipTap's) JSON: checked and rebuilt here against a fixed list, never stored as HTML.
// Copied from alurkerja's richtext.ts (tests from ruangtim's), with headings 2 to 4, no underline, and a check of what may stand
// inside what. Never imports TipTap or ProseMirror, so the Worker stays small. Shared by client and server.

export type RichMark = { type: 'bold' | 'italic' | 'strike' | 'code' } | { type: 'link'; attrs: { href: string } }
export type RichNode = { type: string; attrs?: Record<string, number>; content?: RichNode[]; text?: string; marks?: RichMark[] }
export type RichDoc = { type: 'doc'; content: RichNode[] }

const TEXT_BLOCKS = ['paragraph', 'heading', 'codeBlock']
const BLOCKS = [...TEXT_BLOCKS, 'bulletList', 'orderedList', 'blockquote', 'horizontalRule']
/** What may stand directly inside each node. */
const INSIDE: Record<string, readonly string[]> = {
  doc: BLOCKS, blockquote: BLOCKS, listItem: BLOCKS, bulletList: ['listItem'], orderedList: ['listItem'],
  paragraph: ['text', 'hardBreak'], heading: ['text', 'hardBreak'], codeBlock: ['text'], horizontalRule: [], hardBreak: [],
}
const SIMPLE_MARKS = ['bold', 'italic', 'strike', 'code'] as const
/** Far above what 40,000 bytes of blocks need. */
const MAX_JSON = 300_000
const MAX_DEPTH = 12
const MAX_NODES = 8_000

/** A web or mail address a link may have, normalised; null for anything else. Square brackets are encoded: WordPress reads shortcodes in attributes too. */
export function safeHref(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value.trim())
    if (url.protocol === 'mailto:' ? !url.pathname : !['http:', 'https:'].includes(url.protocol)) return null
    const href = url.href.replace(/[[\]"'<>\s]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
    return href.length <= 2000 ? href : null
  } catch {
    return null
  }
}

class InvalidRichDoc extends Error {}

/** Checks and rebuilds a document: only listed nodes, marks, and attributes are in the result. Null when it holds anything else. */
export function parseRichDoc(value: unknown): RichDoc | null {
  if (!value || typeof value !== 'object' || (value as RichNode).type !== 'doc' || JSON.stringify(value).length > MAX_JSON) return null
  let nodes = 0

  const parseMarks = (raw: unknown): RichMark[] => {
    if (raw === undefined) return []
    if (!Array.isArray(raw) || raw.length > 6) throw new InvalidRichDoc()
    return raw.map((item: { type?: unknown; attrs?: { href?: unknown } } | null) => {
      const simple = SIMPLE_MARKS.find(type => type === item?.type)
      if (simple) return { type: simple }
      const href = item?.type === 'link' ? safeHref(item.attrs?.href) : null
      if (!href) throw new InvalidRichDoc()
      return { type: 'link', attrs: { href } }
    })
  }
  const parseContent = (raw: unknown, parent: string, depth: number): RichNode[] => {
    if (raw === undefined) return []
    if (!Array.isArray(raw) || depth > MAX_DEPTH) throw new InvalidRichDoc()
    return raw.map(node => parseNode(node, parent, depth)).filter(node => node.text !== '')
  }
  const parseNode = (raw: unknown, parent: string, depth: number): RichNode => {
    const node = raw as RichNode | null
    if (++nodes > MAX_NODES || !node || typeof node !== 'object' || !INSIDE[parent].includes(node.type)) throw new InvalidRichDoc()
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || !node.text) throw new InvalidRichDoc()
      const marks = parent === 'codeBlock' ? [] : parseMarks(node.marks)
      // Control characters have no place in HTML; a line break is one only in a code block.
      const text = node.text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '').toWellFormed()
      return { type: 'text', text: parent === 'codeBlock' ? text : text.replace(/[\n\t]/g, ' '), ...(marks.length ? { marks } : {}) }
    }
    const content = parseContent(node.content, node.type, depth + 1)
    const out: RichNode = { type: node.type }
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level)
      out.attrs = { level: [2, 3, 4].includes(level) ? level : 2 }
    } else if (node.type === 'orderedList') {
      const start = Number(node.attrs?.start ?? 1)
      out.attrs = { start: Number.isSafeInteger(start) && start > 0 && start < 100_000 ? start : 1 }
    }
    if (content.length) out.content = content
    return out
  }

  try {
    return { type: 'doc', content: parseContent((value as RichDoc).content, 'doc', 1) }
  } catch (error) {
    if (error instanceof InvalidRichDoc) return null
    throw error
  }
}

/** The words of a document, one line per block. */
export function plainTextOfRich(doc: RichDoc): string {
  const lines: string[] = []
  const inline = (node: RichNode): string => node.type === 'text' ? node.text ?? '' : node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(inline).join('')
  const block = (node: RichNode) => { if (TEXT_BLOCKS.includes(node.type)) lines.push(inline(node)); else (node.content ?? []).forEach(block) }
  doc.content.forEach(block)
  return lines.join('\n').trim()
}
