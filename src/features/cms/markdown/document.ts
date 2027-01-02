// The two directions between stored Markdown and the visual editor's document (SPEC §7.2). Reading takes the tokens of
// the public renderer; writing is our own. A text opens visually only when writing it back would show the same
// (`visualDocument`), and it is stored again only after an edit (`editedMarkdown`). Browser code and tests.
import { markdown, mediaIdOf, sameRendering } from './render'
import { schema } from './schema'

export type Mark = { type: string; attrs?: Record<string, unknown> }
export type Doc = { type: string; attrs?: Record<string, unknown>; content?: Doc[]; text?: string; marks?: Mark[] }
type Token = ReturnType<typeof markdown.parse>[number]

// ---------------------------------------------------------------- reading

class Unsupported extends Error {}

const MARK_OF: Record<string, string> = { strong_open: 'bold', strong_close: 'bold', em_open: 'italic', em_close: 'italic', s_open: 'strike', s_close: 'strike' }
const key = (mark: Mark) => mark.type === 'link' ? `link ${markdown.normalizeLink(String(mark.attrs?.href))} ${mark.attrs?.title ?? ''}` : mark.type
const signature = (marks: Mark[] = []) => marks.map(key).sort().join('\n')

function inlineNodes(tokens: Token[]): Doc[] {
  const nodes: Doc[] = []
  const open: Mark[] = []
  const withMarks = (marks: Mark[]) => marks.length ? { marks: [...new Map(marks.map(mark => [mark.type, mark])).values()] } : {}
  const text = (value: string, extra: Mark[] = []) => {
    if (!value) return
    const { marks } = withMarks([...open, ...extra])
    const last = nodes.at(-1)
    if (last?.type === 'text' && signature(last.marks) === signature(marks)) last.text += value
    else nodes.push({ type: 'text', text: value, ...(marks ? { marks } : {}) })
  }
  const close = (type: string) => open.splice(open.findLastIndex(mark => mark.type === type), 1)
  for (const token of tokens) {
    switch (token.type) {
      case 'text': case 'text_special': text(token.content); break
      case 'softbreak': text(' '); break
      case 'hardbreak': nodes.push({ type: 'hardBreak', ...withMarks(open) }); break
      case 'code_inline': text(token.content, [{ type: 'code' }]); break
      case 'image': {
        const alt = markdown.renderer.renderInlineAsText(token.children ?? [], markdown.options, {})
        nodes.push({ type: 'image', attrs: { src: token.attrGet('src'), alt, title: token.attrGet('title') }, ...withMarks(open) })
        break
      }
      case 'strong_open': case 'em_open': case 's_open': open.push({ type: MARK_OF[token.type]! }); break
      case 'strong_close': case 'em_close': case 's_close': close(MARK_OF[token.type]!); break
      case 'link_open': open.push({ type: 'link', attrs: { href: token.attrGet('href'), title: token.attrGet('title') } }); break
      case 'link_close': close('link'); break
      default: throw new Unsupported(token.type)
    }
  }
  return nodes
}

const emptyParagraph = (): Doc => ({ type: 'paragraph', content: [] })

function documentOf(tokens: Token[]): Doc {
  const root: Doc = { type: 'doc', content: [] }
  const stack: Doc[] = [root]
  const add = (node: Doc) => { stack.at(-1)!.content!.push(node); return node }
  const open = (type: string, attrs?: Record<string, unknown>) => { stack.push(add({ type, ...(attrs ? { attrs } : {}), content: [] })) }
  for (const token of tokens) {
    switch (token.type) {
      case 'paragraph_open':
        // markdown-it hides the paragraphs of a tight list.
        if (!token.hidden && stack.at(-1)!.type === 'listItem') stack.at(-2)!.attrs!.tight = false
        open('paragraph')
        break
      case 'heading_open': open('heading', { level: Number(token.tag.slice(1)) }); break
      case 'inline': stack.at(-1)!.content!.push(...inlineNodes(token.children ?? [])); break
      case 'bullet_list_open': open('bulletList', { tight: true }); break
      case 'ordered_list_open': open('orderedList', { start: Number(token.attrGet('start') ?? 1), tight: true }); break
      case 'list_item_open': open('listItem'); break
      case 'list_item_close': {
        // The editor needs a paragraph first: an empty item, or one that only holds a sublist, gets an empty one.
        const item = stack.pop()!
        if (!item.content!.length || item.content![0]!.type === 'bulletList' || item.content![0]!.type === 'orderedList') item.content!.unshift(emptyParagraph())
        break
      }
      case 'blockquote_open': open('blockquote'); break
      case 'blockquote_close': {
        const quote = stack.pop()!
        if (!quote.content!.length) quote.content!.push(emptyParagraph())
        break
      }
      case 'table_open': open('table'); break
      case 'tr_open': open('tableRow'); break
      case 'th_open': case 'td_open':
        open(token.type === 'th_open' ? 'tableHeader' : 'tableCell', { align: /text-align:(\w+)/.exec(String(token.attrGet('style') ?? ''))?.[1] ?? null })
        open('paragraph')
        break
      case 'th_close': case 'td_close': stack.pop(); stack.pop(); break
      case 'code_block': case 'fence': {
        const code = token.content.replace(/\n$/, '')
        add({ type: 'codeBlock', attrs: { language: token.info.trim() || null }, content: code ? [{ type: 'text', text: code }] : [] })
        break
      }
      case 'hr': add({ type: 'horizontalRule' }); break
      case 'thead_open': case 'thead_close': case 'tbody_open': case 'tbody_close': break
      case 'paragraph_close': case 'heading_close': case 'bullet_list_close': case 'ordered_list_close': case 'table_close': case 'tr_close': stack.pop(); break
      default: throw new Unsupported(token.type)
    }
  }
  if (!root.content!.length) root.content!.push(emptyParagraph())
  return root
}

type Env = NonNullable<Parameters<typeof markdown.parse>[1]>

function read(source: string, env: Env): Doc | null {
  try { return documentOf(markdown.parse(source, env)) }
  catch (error) { if (error instanceof Unsupported) return null; throw error }
}

/** The document of a Markdown text, or null when it holds a construct the editor has no node for. */
export const toDocument = (source: string): Doc | null => read(source, {})

// ---------------------------------------------------------------- writing inline text

/** One character, a hard break (`char` null), or an image (`char` empty), with its marks: what the writer works on. */
type Unit = { char: string | null; marks: Mark[]; image?: Record<string, unknown> }
const EMPHASIS = ['bold', 'italic', 'strike']
const STYLES: Record<string, string>[] = [{ bold: '**', italic: '*' }, { bold: '**', italic: '_' }, { bold: '__', italic: '*' }]
const isSpace = (unit: Unit | undefined) => !!unit && unit.char !== null && /\s/.test(unit.char) && !unit.marks.some(mark => mark.type === 'code')
const has = (marks: Mark[], mark: Mark) => marks.some(other => key(other) === key(mark))

/** The characters of a block's content as Markdown can hold them: no edge whitespace, in the block or in an emphasis. */
function unitsOf(nodes: Doc[], oneLine: boolean): Unit[] {
  const units: Unit[] = nodes.flatMap((node): Unit[] => {
    const marks = node.marks ?? []
    if (node.type === 'hardBreak') return [{ char: oneLine ? ' ' : null, marks }]
    if (node.type === 'image') return [{ char: '', marks, image: node.attrs ?? {} }]
    return [...(node.text ?? '').replace(/[\r\n]+/g, ' ')].map(char => ({ char, marks }))
  })
  // A line's own edges.
  const lines: Unit[] = []
  for (const unit of units) {
    if (unit.char === null) { while (isSpace(lines.at(-1))) lines.pop(); if (!lines.length || lines.at(-1)!.char === null) continue }
    else if (isSpace(unit) && (!lines.length || lines.at(-1)!.char === null)) continue
    lines.push(unit)
  }
  while (isSpace(lines.at(-1)) || (lines.length && lines.at(-1)!.char === null)) lines.pop()
  // An emphasis cannot start or end with whitespace.
  for (const type of EMPHASIS) {
    const marked = (unit: Unit | undefined) => !!unit?.marks.some(mark => mark.type === type)
    const unmark = (unit: Unit) => { unit.marks = unit.marks.filter(mark => mark.type !== type) }
    for (let i = 0; i < lines.length; i += 1) {
      if (!marked(lines[i])) continue
      let end = i
      while (marked(lines[end + 1])) end += 1
      let start = i
      i = end
      while (start <= end && (isSpace(lines[start]) || lines[start]!.char === null)) lines[start] = { ...lines[start]! }, unmark(lines[start++]!)
      while (end >= start && (isSpace(lines[end]) || lines[end]!.char === null)) lines[end] = { ...lines[end]! }, unmark(lines[end--]!)
    }
  }
  return lines
}

const ALNUM = /[\p{L}\p{N}]/u
/** Characters of typed text that Markdown would read as syntax inside a line. */
function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<&~]/g, (char, index: number) => {
    const before = text[index - 1] ?? ''
    const after = text[index + 1] ?? ''
    if (char === '_' && ALNUM.test(before) && ALNUM.test(after)) return char
    if (char === '<' && !/[A-Za-z!/?]/.test(after)) return char
    if (char === '&' && !/^&(#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z\d]{0,31});/.test(text.slice(index))) return char
    if (char === '~' && before && after && before !== '~' && after !== '~') return char
    return `\\${char}`
  })
}

/** What only counts as syntax where a line starts: headings, quotes, lists, rules, and table rows. */
const escapeLineStart = (line: string) => line
  .replace(/^(#{1,6})(?=\s|$)/, '\\$1')
  .replace(/^([>=|]|:(?=-)|-(?=\s|$|-)|\+(?=\s|$))/, '\\$1')
  .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2')

function codeSpan(code: string) {
  const runs = new Set((code.match(/`+/g) ?? []).map(run => run.length))
  let size = 1
  while (runs.has(size)) size += 1
  const pad = code.startsWith('`') || code.endsWith('`') || (code.startsWith(' ') && code.endsWith(' ') && code.trim()) ? ' ' : ''
  return `${'`'.repeat(size)}${pad}${code}${pad}${'`'.repeat(size)}`
}

const titleOf = (title: unknown) => title ? ` "${String(title).replace(/[\\"]/g, '\\$&')}"` : ''
const writeImage = (image: Record<string, unknown>) => `![${escapeText(String(image.alt ?? '').replace(/[\r\n]+/g, ' '))}](${String(image.src ?? '')}${titleOf(image.title)})`

function linkTarget(mark: Mark) {
  const href = String(mark.attrs?.href ?? '')
  const title = titleOf(mark.attrs?.title)
  return `${/[\s()<>]/.test(href) ? `<${href.replace(/</g, '%3C').replace(/>/g, '%3E')}>` : href}${title}`
}

function emit(units: Unit[], style: Record<string, string>): string {
  const open: Mark[] = []
  let out = ''
  let plain = ''
  let code = ''
  let lineStart = true
  const flush = () => {
    if (code) { out += codeSpan(code); code = ''; lineStart = false }
    if (plain) { out += lineStart ? escapeLineStart(escapeText(plain)) : escapeText(plain); plain = ''; lineStart = false }
  }
  const delimiter = (mark: Mark, closing: boolean) => mark.type === 'link' ? closing ? `](${linkTarget(mark)})` : '[' : mark.type === 'strike' ? '~~' : style[mark.type]!
  /** How far a mark goes from here: the one that lasts longest is opened first, so it closes last. */
  const reach = (from: number, mark: Mark) => { let i = from; while (i < units.length && has(units[i]!.marks, mark)) i += 1; return i }

  units.forEach((unit, index) => {
    const wanted = unit.marks.filter(mark => mark.type !== 'code')
    const inCode = unit.marks.some(mark => mark.type === 'code')
    let keep = 0
    while (keep < open.length && has(wanted, open[keep]!)) keep += 1
    const opening = wanted.filter(mark => !has(open.slice(0, keep), mark))
      .sort((a, b) => reach(index, b) - reach(index, a) || Number(b.type === 'link') - Number(a.type === 'link'))
    // A hard break opens nothing: it only closes what ends before it.
    const changes = open.length > keep || (unit.char !== null && opening.length > 0)
    if (changes || unit.char === null || unit.image || (inCode ? !!plain : !!code)) flush()
    while (open.length > keep) out += delimiter(open.pop()!, true)
    if (unit.char === null) { out += '\\\n'; lineStart = true; return }
    for (const mark of opening) {
      // "!" right before a link to a media address would turn it into an image.
      if (mark.type === 'link' && mediaIdOf(mark.attrs?.href) && out.endsWith('!') && !out.endsWith('\\!')) out = `${out.slice(0, -1)}\\!`
      out += delimiter(mark, false); open.push(mark); lineStart = false
    }
    if (unit.image) { out += writeImage(unit.image); lineStart = false }
    else if (inCode) code += unit.char
    else plain += unit.char
  })
  flush()
  while (open.length) out += delimiter(open.pop()!, true)
  return out
}

const meaning = (units: Unit[]) => JSON.stringify(units.map(unit => [unit.image ? writeImage(unit.image) : unit.char, /^\s$/.test(unit.char ?? '') ? '' : signature(unit.marks)]))

/**
 * A block's text. Markdown cannot express every mix of punctuation and emphasis (`a**"b"**`), so the result is read
 * back: other delimiters are tried, and in the last resort the emphasis is dropped. The words never change.
 */
function writeInline(nodes: Doc[], oneLine = false): string {
  const units = unitsOf(nodes, oneLine)
  if (!units.length) return ''
  if (units.some(unit => unit.marks.length)) {
    const expected = meaning(units)
    for (const style of STYLES) {
      const out = emit(units, style)
      const back = inlineNodes(markdown.parseInline(out, {})[0]?.children ?? [])
      if (meaning(unitsOf(back, oneLine)) === expected) return out
    }
    return emit(units.map(unit => ({ ...unit, marks: unit.marks.filter(mark => !EMPHASIS.includes(mark.type)) })), STYLES[0]!)
  }
  return emit(units, STYLES[0]!)
}

// ---------------------------------------------------------------- writing blocks

const isList = (node: Doc) => node.type === 'bulletList' || node.type === 'orderedList'
const ALIGN: Record<string, string> = { left: ':---', center: ':---:', right: '---:' }

function writeList(list: Doc, alternate: boolean): string {
  const items = list.content ?? []
  // A second paragraph, a quote, or a list that does not start at 1 would run into the text above without a blank line.
  const tight = list.attrs?.tight !== false && items.every(item => (item.content ?? []).slice(1)
    .every(child => child.type === 'codeBlock' || child.type === 'bulletList' || (child.type === 'orderedList' && (child.attrs?.start ?? 1) === 1)))
  const between = tight ? '\n' : '\n\n'
  return items.map((item, index) => {
    const marker = list.type === 'bulletList' ? (alternate ? '*' : '-') : `${Number(list.attrs?.start ?? 1) + index}${alternate ? ')' : '.'}`
    const [first, ...rest] = item.content ?? []
    const head = first ? writeBlock(first, false) : ''
    const tail = writeBlocks(rest, between)
    // An item whose own line is empty keeps its marker alone, with what it holds below.
    const body = head ? [head, tail].filter(Boolean).join(between) : tail ? `\n${tail}` : ''
    const indent = ' '.repeat(marker.length + 1)
    return body.split('\n').map((line, i) => i === 0 ? (line ? `${marker} ${line}` : marker) : line ? indent + line : '').join('\n')
  }).join(between)
}

function writeTable(table: Doc): string {
  const rows = (table.content ?? []).map(row => (row.content ?? []).map(cell => ({
    text: (cell.content ?? []).map(part => writeInline(part.content ?? [], true)).filter(Boolean).join(' ').replace(/\|/g, '\\|'),
    align: cell.attrs?.align as string | null | undefined,
  })))
  if (!rows.length) return ''
  // markdown-it drops cells beyond the header's count: the header takes the widest row's.
  const columns = Math.max(...rows.map(row => row.length))
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const cellsOf = (row: (typeof rows)[number]) => Array.from({ length: columns }, (_, i) => row[i]?.text ?? '')
  const rule = Array.from({ length: columns }, (_, i) => ALIGN[rows[0]![i]?.align ?? ''] ?? '---')
  return [line(cellsOf(rows[0]!)), line(rule), ...rows.slice(1).map(row => line(cellsOf(row)))].join('\n')
}

function writeBlock(node: Doc, alternate: boolean): string {
  switch (node.type) {
    case 'paragraph': return writeInline(node.content ?? [])
    case 'heading': {
      // A trailing "#" would be read as the heading's closing sequence.
      const text = writeInline(node.content ?? [], true).replace(/(^|\s)#(#*)$/, '$1\\#$2')
      return text ? `${'#'.repeat(Number(node.attrs?.level ?? 2))} ${text}` : ''
    }
    case 'blockquote': return writeBlocks(node.content ?? [], '\n\n').split('\n').map(line => line ? `> ${line}` : '>').join('\n')
    case 'codeBlock': {
      const code = (node.content ?? []).map(part => part.text ?? '').join('')
      const language = String(node.attrs?.language ?? '')
      const char = language.includes('`') ? '~' : '`'
      const longest = Math.max(0, ...(code.match(new RegExp(`${char}+`, 'g')) ?? []).map(run => run.length))
      const fence = char.repeat(Math.max(3, longest + 1))
      return [`${fence}${language}`, ...(code ? [code] : []), fence].join('\n')
    }
    case 'horizontalRule': return '___'
    case 'bulletList': case 'orderedList': return writeList(node, alternate)
    case 'table': return writeTable(node)
    default: return writeInline(node.content ?? [])
  }
}

/** Blocks with `between` them. Empty ones are left out: Markdown has no empty paragraph. */
function writeBlocks(nodes: Doc[], between: string): string {
  const out: string[] = []
  let last = ''
  let alternate = false
  for (const node of nodes) {
    // Two lists in a row would be read as one: the second takes the other marker.
    const other: boolean = isList(node) && node.type === last && !alternate
    const written = writeBlock(node, other)
    if (!written) continue
    alternate = other
    last = node.type
    out.push(written)
  }
  return out.join(between)
}

export const toMarkdown = (doc: Doc): string => writeBlocks(doc.content ?? [], '\n\n')

// ---------------------------------------------------------------- the editor's contract

/**
 * The document the editor may open, or null when the text must stay plain: it holds something the editor cannot,
 * or writing it back would show it differently. Reference definitions stay plain: an unused one would be lost.
 */
export function visualDocument(source: string): Doc | null {
  const env: Env = {}
  const parsed = read(source, env)
  if (!parsed || Object.keys(env.references ?? {}).length) return null
  let doc: Doc
  try {
    const node = schema.nodeFromJSON(parsed)
    node.check()
    doc = node.toJSON() as Doc
  } catch { return null }
  return sameRendering(toMarkdown(doc), source) ? doc : null
}

/** What to store for `current`: the stored text itself while the editor holds what it opened. */
export function editedMarkdown(source: string, opened: Doc, current: Doc): string {
  const written = toMarkdown(current)
  return written === toMarkdown(opened) ? source : written
}
