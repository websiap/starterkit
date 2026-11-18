// Rich text (card descriptions, comments): TipTap JSON, checked and rebuilt on the server so only known nodes, marks,
// and attributes are stored. Never HTML. Pure; the browser renders the same JSON with the same allowlist.

export type RichMark = { type: 'bold' | 'italic' | 'strike' | 'code' | 'underline' } | { type: 'link'; attrs: { href: string } }
export type RichNode = {
  type: string
  attrs?: Record<string, string | number | null>
  content?: RichNode[]
  text?: string
  marks?: RichMark[]
}
export type RichDoc = { type: 'doc'; content: RichNode[] }

/** The checked document (null when it holds no text), its plain text, and the people it mentions. */
export type RichText = { doc: RichDoc | null; text: string; mentions: number[] }

const BLOCKS = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'horizontalRule'])
const INLINE = new Set(['text', 'hardBreak', 'mention'])
const SIMPLE_MARKS = new Set(['bold', 'italic', 'strike', 'code', 'underline'])
const MAX_JSON = 200_000
const MAX_DEPTH = 12
const MAX_NODES = 5_000

const safeHref = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch { return null }
}

class Invalid extends Error {}

/** Checks `value` (a TipTap document) and returns it rebuilt; null when it is not a valid document or too long. */
export function parseRich(value: unknown, maxText: number): RichText | null {
  if (value === null || value === undefined || value === '') return { doc: null, text: '', mentions: [] }
  if (typeof value !== 'object' || (value as RichNode).type !== 'doc') return null
  if (JSON.stringify(value).length > MAX_JSON) return null
  let nodes = 0
  const mentions = new Set<number>()

  const marksOf = (raw: unknown): RichMark[] | undefined => {
    if (raw === undefined) return undefined
    if (!Array.isArray(raw) || raw.length > 6) throw new Invalid()
    const marks: RichMark[] = []
    for (const mark of raw as { type?: unknown; attrs?: { href?: unknown } }[]) {
      if (typeof mark?.type !== 'string') throw new Invalid()
      if (SIMPLE_MARKS.has(mark.type)) marks.push({ type: mark.type as 'bold' })
      else if (mark.type === 'link') {
        const href = safeHref(mark.attrs?.href)
        if (href) marks.push({ type: 'link', attrs: { href } })
      } else throw new Invalid()
    }
    return marks.length ? marks : undefined
  }

  const nodeOf = (raw: unknown, depth: number): RichNode => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH || !raw || typeof raw !== 'object') throw new Invalid()
    const node = raw as RichNode
    if (typeof node.type !== 'string' || !(BLOCKS.has(node.type) || INLINE.has(node.type))) throw new Invalid()
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || !node.text) throw new Invalid()
      const marks = marksOf(node.marks)
      return marks ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text }
    }
    if (node.type === 'hardBreak' || node.type === 'horizontalRule') return { type: node.type }
    if (node.type === 'mention') {
      const id = Number(node.attrs?.id)
      const label = node.attrs?.label
      if (!Number.isSafeInteger(id) || id <= 0 || typeof label !== 'string' || label.length > 80) throw new Invalid()
      mentions.add(id)
      return { type: 'mention', attrs: { id: String(id), label } }
    }
    const content = node.content === undefined ? [] : Array.isArray(node.content) ? node.content.map(child => nodeOf(child, depth + 1)) : null
    if (!content) throw new Invalid()
    const result: RichNode = { type: node.type }
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level)
      result.attrs = { level: [1, 2, 3].includes(level) ? level : 2 }
    } else if (node.type === 'orderedList') {
      const start = Number(node.attrs?.start ?? 1)
      result.attrs = { start: Number.isSafeInteger(start) && start > 0 && start < 100_000 ? start : 1 }
    }
    if (content.length) result.content = content
    return result
  }

  try {
    const content = Array.isArray((value as RichDoc).content) ? (value as RichDoc).content.map(child => nodeOf(child, 1)) : []
    const doc: RichDoc = { type: 'doc', content }
    const text = plainText(doc)
    if (text.length > maxText) return null
    return { doc: text.trim() || hasRule(doc) ? doc : null, text, mentions: [...mentions] }
  } catch (error) {
    if (error instanceof Invalid) return null
    throw error
  }
}

const hasRule = (doc: RichDoc) => JSON.stringify(doc).includes('"horizontalRule"')

/** The text of a document: blocks on their own lines, mentions as `@name`. */
export function plainText(doc: RichDoc | null): string {
  if (!doc) return ''
  const lines: string[] = []
  const inline = (node: RichNode): string => {
    if (node.type === 'text') return node.text ?? ''
    if (node.type === 'hardBreak') return '\n'
    if (node.type === 'mention') return `@${node.attrs?.label ?? ''}`
    return (node.content ?? []).map(inline).join('')
  }
  const block = (node: RichNode) => {
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') lines.push(inline(node))
    else (node.content ?? []).forEach(block)
  }
  doc.content.forEach(block)
  return lines.join('\n').trim()
}

/** A one-paragraph document from plain text (example cards, "Jadikan tugas"). */
export function richFromText(text: string): RichDoc | null {
  const paragraphs = text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
  if (!paragraphs.length) return null
  return {
    type: 'doc',
    content: paragraphs.map(part => ({
      type: 'paragraph',
      content: part.split('\n').flatMap((line, index): RichNode[] => index ? [{ type: 'hardBreak' }, ...(line ? [{ type: 'text', text: line }] : [])] : line ? [{ type: 'text', text: line }] : []),
    })),
  }
}
