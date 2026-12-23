// An article's text as WordPress blocks (SPEC section 15): paragraph, heading, list, quote, code, and separator, written the way
// the block editor writes them, so it opens them as its own. The connector accepts only these forms (includes/articles.php,
// `jagawp_check_blocks`); both sides are held to wordpress/jagawp-connector/tests/vectors.json. Shared by client and server.
import type { RichDoc, RichMark, RichNode } from './richtext'

/** Text for HTML. A square bracket is stored as its entity, so what looks like a shortcode shows as text and never runs. */
const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\[/g, '&#091;')
const TAGS = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const
/** Outermost first: one link stays one link when part of it is bold. */
const ORDER = ['link', 'bold', 'italic', 'strike', 'code']

function inline(nodes: readonly RichNode[]): string {
  let html = ''
  let open: { tag: string; start: string }[] = []
  const closeTo = (count: number) => { while (open.length > count) html += `</${open.pop()!.tag}>` }
  for (const node of nodes) {
    const marks = [...node.marks ?? []].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).map((mark: RichMark) => mark.type === 'link'
      ? { tag: 'a', start: `<a href="${mark.attrs.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">` } : { tag: TAGS[mark.type], start: `<${TAGS[mark.type]}>` })
    const shared = marks.findIndex((mark, i) => open[i]?.start !== mark.start)
    closeTo(shared < 0 ? marks.length : shared)
    for (const mark of marks.slice(open.length)) { html += mark.start; open = [...open, mark] }
    html += node.type === 'hardBreak' ? '<br>' : escapeText(node.text ?? '')
  }
  closeTo(0)
  return html
}

const wrap = (name: string, html: string, attrs?: Record<string, unknown>) => `<!-- wp:${name} ${attrs ? `${JSON.stringify(attrs)} ` : ''}-->\n${html}\n<!-- /wp:${name} -->`
const join = (blocks: string[]) => blocks.join('\n\n')
const isList = (node: RichNode) => node.type === 'bulletList' || node.type === 'orderedList'

/** The text of blocks that WordPress's list item cannot hold as blocks: their lines, one under the other. */
const lines = (node: RichNode): string[] => node.type === 'horizontalRule' ? [] : node.content?.some(child => child.type !== 'text' && child.type !== 'hardBreak')
  ? node.content.flatMap(lines) : [inline(node.content ?? [])].filter(Boolean)

/** One item: its text, then its lists. Text after a list starts another item, since WordPress keeps the text of one together. */
function listItems(item: RichNode): string[] {
  const items: { text: string[]; lists: string[] }[] = [{ text: [], lists: [] }]
  for (const child of item.content ?? []) {
    if (isList(child)) items.at(-1)!.lists.push(list(child))
    else {
      const found = lines(child)
      if (found.length && items.at(-1)!.lists.length) items.push({ text: [], lists: [] })
      items.at(-1)!.text.push(...found)
    }
  }
  return items.map(({ text, lists }) => wrap('list-item', `<li>${text.join('<br>')}${join(lists)}</li>`))
}

function list(node: RichNode): string {
  const items = join((node.content ?? []).flatMap(listItems))
  if (node.type === 'bulletList') return wrap('list', `<ul class="wp-block-list">${items}</ul>`)
  const start = Number(node.attrs?.start ?? 1)
  return start === 1 ? wrap('list', `<ol class="wp-block-list">${items}</ol>`, { ordered: true })
    : wrap('list', `<ol start="${start}" class="wp-block-list">${items}</ol>`, { ordered: true, start })
}

/** The block of one node; '' for one with nothing in it. */
function block(node: RichNode): string {
  const content = node.content ?? []
  switch (node.type) {
    case 'paragraph': return content.length ? wrap('paragraph', `<p>${inline(content)}</p>`) : ''
    case 'heading': {
      const level = Number(node.attrs?.level ?? 2)
      return content.length ? wrap('heading', `<h${level} class="wp-block-heading">${inline(content)}</h${level}>`, level === 2 ? undefined : { level }) : ''
    }
    case 'bulletList': case 'orderedList': return content.length ? list(node) : ''
    case 'blockquote': {
      const inner = join(content.map(block).filter(Boolean))
      return inner && wrap('quote', `<blockquote class="wp-block-quote">${inner}</blockquote>`)
    }
    // An address alone on a line would become an embed: the block editor breaks it the same way.
    case 'codeBlock': return content.length ? wrap('code', `<pre class="wp-block-code"><code>${escapeText(content.map(child => child.text ?? '').join(''))
      .replace(/^(\s*https?:)\/\/([^\s<>"]+\s*)$/gm, '$1&#047;&#047;$2')}</code></pre>`) : ''
    case 'horizontalRule': return wrap('separator', '<hr class="wp-block-separator has-alpha-channel-opacity"/>')
    default: return ''
  }
}

/** The document as the content of a WordPress post; '' when it holds nothing. */
export const blocksOf = (doc: RichDoc) => join(doc.content.map(block).filter(Boolean))
export const byteLength = (text: string) => new TextEncoder().encode(text).length
