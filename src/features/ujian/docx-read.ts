// Turns a Word file into the text that import-text.ts reads: automatic numbers and letters are written out, pictures become
// `![](file:gambar-…)`, and an equation leaves a mark, because its layout cannot be read. Load it with import().
import { unzipSync } from 'fflate'
import { LOST_FORMULA, LOST_PICTURE } from './import-text'
import { all, child, nodesOf, parseXml, textIn, type Node } from './xml'

export type WordText = { text: string; pictures: Map<string, Blob> }
const NOT_WORD = 'Berkas ini bukan Word (.docx) yang bisa dibaca.', PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }
const value = (node: Node | undefined) => node?.attrs['w:val']

export function readWord(bytes: Uint8Array): WordText {
  let files: Record<string, Uint8Array>
  try {
    let size = 0
    files = unzipSync(bytes, { filter: entry => /^word\/(document|numbering|styles|_rels\/document\.xml)(\.xml|\.rels)$|^word\/media\//.test(entry.name) && (size += entry.originalSize) < 100 * 1024 * 1024 })
  } catch { throw new Error(NOT_WORD) }
  const xml = (path: string) => files[path] ? parseXml(new TextDecoder().decode(files[path])) : undefined, book = xml('word/document.xml'), body = child(child(book, 'w:document'), 'w:body')
  if (!body) throw new Error(NOT_WORD)
  const targets = new Map([...all(xml('word/_rels/document.xml.rels') ?? body, 'Relationship')].map(({ attrs }) => [attrs.Id ?? '', (attrs.Target ?? '').replace(/^\/?(word\/)?/, 'word/')] as const))
  const label = numbering(xml('word/numbering.xml'), xml('word/styles.xml')), pictures = new Map<string, Blob>(), names = new Map<string, string>()

  const picture = (id: string | undefined) => {
    const path = targets.get(id ?? '') ?? '', data = files[path], type = PICTURES[/\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? '']
    if (!data || !type) return LOST_PICTURE
    const name = names.get(path) ?? `gambar-${String(names.size + 1).padStart(3, '0')}`
    if (!names.has(path)) { names.set(path, name); pictures.set(name, new Blob([new Uint8Array(data)], { type })) }
    return `\n![](file:${name})\n`
  }
  function inline(node: Node): string {
    switch (node.name) {
      case 'w:t': return textIn(node)
      case 'w:tab': return '\t'
      case 'w:br': case 'w:cr': return '\n'
      case 'w:noBreakHyphen': return '-'
      case 'm:oMath': case 'm:oMathPara': case 'w:sym': return LOST_FORMULA
      case 'w:object': return [...all(node, 'o:OLEObject')].some(item => /equation|mathtype/i.test(item.attrs.ProgID ?? '')) ? LOST_FORMULA : [...all(node, 'v:imagedata')].map(item => picture(item.attrs['r:id'])).join('')
      case 'w:drawing': return [...all(node, 'a:blip')].map(item => picture(item.attrs['r:embed'])).join('') + boxes(node)
      case 'w:pict': return [...all(node, 'v:imagedata')].map(item => picture(item.attrs['r:id'])).join('') + boxes(node)
      // Two versions of the same thing, for new and old programs.
      case 'mc:AlternateContent': return nodesOf(child(node, 'mc:Choice') ?? child(node, 'mc:Fallback') ?? { name: '', attrs: {}, children: [] }).map(inline).join('')
      case 'w:del': case 'w:pPr': case 'w:rPr': case 'w:instrText': return ''
      case 'w:r': { const text = nodesOf(node).map(inline).join(''), raised = value(child(child(node, 'w:rPr'), 'w:vertAlign')); return raised === 'superscript' ? script(text, SUPER, '^') : raised === 'subscript' ? script(text, SUB, '_') : text }
      default: return nodesOf(node).map(inline).join('')
    }
  }
  const boxes = (node: Node) => [...all(node, 'w:txbxContent')].map(box => `\n${blocks(box).join('\n')}\n`).join('')
  const cell = (node: Node) => blocks(node).join(' ').replace(/\s+/g, ' ').replace(/\|/g, '/').trim()
  function blocks(node: Node): string[] {
    return nodesOf(node).flatMap(part => {
      if (part.name === 'w:p') { const text = inline(part), mark = text.trim() ? label(part) : ''; return [mark + (mark ? text.trimStart() : text)] }
      if (part.name === 'w:tbl') return ['', ...[...all(part, 'w:tr')].map(row => `| ${nodesOf(row).filter(item => item.name === 'w:tc').map(cell).join(' | ')} |`), '']
      return part.name === 'w:sdt' ? blocks(child(part, 'w:sdtContent') ?? part) : part.name === 'w:ins' ? blocks(part) : []
    })
  }
  return { text: blocks(body).join('\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(), pictures }
}

const SUPER = new Map([...'0123456789+-=()n'].map((char, i) => [char, '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ'[i]!])), SUB = new Map([...'0123456789+-=()'].map((char, i) => [char, '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'[i]!]))
/** x² stays x², never x2. What has no small letter of its own becomes a formula. */
const script = (text: string, small: Map<string, string>, sign: '^' | '_') => !text.trim() ? text : [...text].every(char => small.has(char)) ? [...text].map(char => small.get(char)).join('') : `$${sign}{${text.trim().replace(/[\\{}$]/g, '')}}$`

type Level = { start: number; format: string }
/** Word keeps "1." and "A." apart from the text. This counts along and gives what stands before a paragraph. */
function numbering(xml: Node | undefined, styles: Node | undefined): (paragraph: Node) => string {
  if (!xml) return () => ''
  const kinds = new Map([...all(xml, 'w:abstractNum')].map(kind => [kind.attrs['w:abstractNumId'] ?? '', new Map([...all(kind, 'w:lvl')].map((level): [number, Level] => [Number(level.attrs['w:ilvl']), { start: Number(value(child(level, 'w:start')) ?? 1), format: value(child(level, 'w:numFmt')) ?? 'decimal' }]))]))
  const lists = new Map([...all(xml, 'w:num')].map(list => [list.attrs['w:numId'] ?? '', { kind: value(child(list, 'w:abstractNumId')) ?? '', starts: new Map([...all(list, 'w:lvlOverride')].flatMap(over => { const start = value(child(over, 'w:startOverride')); return start === undefined ? [] : [[Number(over.attrs['w:ilvl']), Number(start)] as const] })) }]))
  const looks = new Map([...(styles ? all(styles, 'w:style') : [])].map(style => [style.attrs['w:styleId'] ?? '', style] as const)), counts = new Map<string, number[]>(), begun = new Set<string>()
  const listOf = (properties: Node | undefined, depth = 0): { id?: string; level: number } => {
    const own = child(properties, 'w:numPr'), look = looks.get(value(child(properties, 'w:pStyle')) ?? ''), base = look && depth < 10 ? listOf(child(look, 'w:pPr'), depth + 1) : undefined, parent = look && !base?.id && depth < 10 ? looks.get(value(child(look, 'w:basedOn')) ?? '') : undefined
    const inherited = base?.id ? base : parent ? listOf(child(parent, 'w:pPr'), depth + 1) : undefined
    return own ? { id: value(child(own, 'w:numId')) ?? inherited?.id, level: Number(value(child(own, 'w:ilvl')) ?? inherited?.level ?? 0) } : inherited ?? { level: 0 }
  }
  return paragraph => {
    const { id, level } = listOf(child(paragraph, 'w:pPr')), list = id ? lists.get(id) : undefined, kind = list && kinds.get(list.kind ?? ''), at = kind?.get(level)
    if (!list || !kind || !at) return ''
    // Lists of one kind count on together; one with its own start begins there the first time it appears.
    const count = counts.get(list.kind) ?? []
    counts.set(list.kind, count)
    if (!begun.has(`${id} ${level}`)) { begun.add(`${id} ${level}`); if (list.starts.has(level)) count[level] = list.starts.get(level)! - 1 }
    count[level] = (count[level] ?? at.start - 1) + 1
    count.length = level + 1 // deeper levels begin again
    if (/letter/i.test(at.format)) return `${String.fromCharCode((at.format.startsWith('upper') ? 65 : 97) + (count[level] - 1) % 26)}. `
    // A numbered list inside a question must not look like the next question.
    return at.format === 'bullet' || at.format === 'none' ? '- ' : level === 0 ? `${count[level]}. ` : `(${count[level]}) `
  }
}
