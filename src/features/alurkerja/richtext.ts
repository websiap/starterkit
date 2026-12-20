// Pure-TypeScript TipTap JSON allowlist validator and plain-text extractor.
// Never imports TipTap or ProseMirror so the Cloudflare Worker bundle stays small and never stores raw HTML.

export type RichMark =
  | { type: 'bold' | 'italic' | 'strike' | 'code' | 'underline' }
  | { type: 'link'; attrs: { href: string } }

export type RichNode = {
  type: string
  attrs?: Record<string, string | number | null>
  content?: RichNode[]
  text?: string
  marks?: RichMark[]
}

export type RichDoc = { type: 'doc'; content: RichNode[] }

const BLOCKS = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
])
const INLINE = new Set(['text', 'hardBreak'])
const SIMPLE_MARKS = new Set(['bold', 'italic', 'strike', 'code', 'underline'])
const MAX_JSON = 150_000
const MAX_DEPTH = 12
const MAX_NODES = 4_000

function safeHref(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

class InvalidRichDoc extends Error {}

/** Validates and rebuilds a TipTap JSON document against the strict allowlist. Returns null if invalid. */
export function parseRichDoc(value: unknown, maxText = 50_000): RichDoc | null {
  if (value === null || value === undefined || value === '') return { type: 'doc', content: [] }
  if (typeof value === 'string') {
    if (value.length > maxText) return null
    return richFromText(value)
  }
  if (typeof value !== 'object' || (value as RichNode).type !== 'doc') return null
  if (JSON.stringify(value).length > MAX_JSON) return null

  let nodeCount = 0

  const parseMarks = (raw: unknown): RichMark[] | undefined => {
    if (raw === undefined) return undefined
    if (!Array.isArray(raw) || raw.length > 6) throw new InvalidRichDoc()
    const marks: RichMark[] = []
    for (const item of raw as Array<{ type?: unknown; attrs?: { href?: unknown } }>) {
      if (typeof item?.type !== 'string') throw new InvalidRichDoc()
      if (SIMPLE_MARKS.has(item.type)) {
        marks.push({ type: item.type as 'bold' | 'italic' | 'strike' | 'code' | 'underline' })
      } else if (item.type === 'link') {
        const href = safeHref(item.attrs?.href)
        if (!href) throw new InvalidRichDoc()
        marks.push({ type: 'link', attrs: { href } })
      } else {
        throw new InvalidRichDoc()
      }
    }
    return marks.length ? marks : undefined
  }

  const parseNode = (raw: unknown, depth: number): RichNode => {
    if (++nodeCount > MAX_NODES || depth > MAX_DEPTH || !raw || typeof raw !== 'object') {
      throw new InvalidRichDoc()
    }
    const node = raw as RichNode
    if (typeof node.type !== 'string' || !(BLOCKS.has(node.type) || INLINE.has(node.type))) {
      throw new InvalidRichDoc()
    }
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || !node.text) throw new InvalidRichDoc()
      const marks = parseMarks(node.marks)
      return marks ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text }
    }
    if (node.type === 'hardBreak' || node.type === 'horizontalRule') {
      return { type: node.type }
    }
    const content = node.content === undefined
      ? []
      : Array.isArray(node.content)
        ? node.content.map((child) => parseNode(child, depth + 1))
        : null
    if (!content) throw new InvalidRichDoc()
    const out: RichNode = { type: node.type }
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level)
      out.attrs = { level: [1, 2, 3].includes(level) ? level : 2 }
    } else if (node.type === 'orderedList') {
      const start = Number(node.attrs?.start ?? 1)
      out.attrs = { start: Number.isSafeInteger(start) && start > 0 && start < 100_000 ? start : 1 }
    }
    if (content.length) out.content = content
    return out
  }

  try {
    const rawContent = (value as RichDoc).content
    const content = rawContent === undefined
      ? []
      : Array.isArray(rawContent)
        ? rawContent.map((child) => parseNode(child, 1))
        : null
    if (!content) return null
    const doc: RichDoc = { type: 'doc', content }
    if (plainTextOfRich(doc).length > maxText) return null
    return doc
  } catch (err) {
    if (err instanceof InvalidRichDoc) return null
    throw err
  }
}

export function plainTextOfRich(doc: RichDoc | null | undefined): string {
  if (!doc) return ''
  const lines: string[] = []
  const inline = (node: RichNode): string => {
    if (node.type === 'text') return node.text ?? ''
    if (node.type === 'hardBreak') return '\n'
    return (node.content ?? []).map(inline).join('')
  }
  const block = (node: RichNode) => {
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
      lines.push(inline(node))
    } else {
      (node.content ?? []).forEach(block)
    }
  }
  doc.content.forEach(block)
  return lines.join('\n').trim()
}

export function richFromText(text: string): RichDoc {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (!paragraphs.length) return { type: 'doc', content: [] }
  return {
    type: 'doc',
    content: paragraphs.map((part) => ({
      type: 'paragraph',
      content: part
        .split('\n')
        .flatMap((line, index): RichNode[] =>
          index
            ? [{ type: 'hardBreak' }, ...(line ? [{ type: 'text', text: line }] : [])]
            : line
              ? [{ type: 'text', text: line }]
              : [],
        ),
    })),
  }
}
