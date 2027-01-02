// The one Markdown renderer: public pages, previews, and the visual editor, which reads with its tokens and checks its
// own writing against its HTML. No raw HTML; links pass the URL rule of templates. Pure.
import MarkdownIt from 'markdown-it'
import { safeUrl } from '@/features/cms/templates/contract'

export const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false })
// Images come through image fields only; a Markdown image could load any outside URL.
markdown.disable('image')
markdown.validateLink = (url: string) => safeUrl(url)

/** Markdown to HTML without raw HTML: markdown-it escapes tags. */
export const renderMarkdown = (source: string) => markdown.render(source)

const SPACE = /[ \t\r\n]+/g
const AROUND_BLOCKS = /[ \t\r\n]*(<\/?(?:p|ul|ol|li|h[1-6]|blockquote|table|thead|tbody|tr|th|td|hr|br)\b[^>]*>)[ \t\r\n]*/g
/** The HTML without the whitespace a browser does not show (kept inside `<pre>`). */
const collapsed = (html: string) => html.split(/(<pre>[\s\S]*?<\/pre>)/)
  .map((part, index) => index % 2 ? part : part.replace(SPACE, ' ').replace(AROUND_BLOCKS, '$1')).join('').trim()

const INLINE = /^<\/?(a|strong|em|s|code)\b/
/** What a reader sees: the blocks, and each run of text with the inline tags around it, in whatever order they nest. */
function shown(source: string): string {
  const around: { name: string; tag: string }[] = []
  const out: string[] = []
  let styles = ''
  for (const part of collapsed(renderMarkdown(source)).match(/<[^>]*>|[^<]+/g) ?? []) {
    const name = INLINE.exec(part)?.[1]
    if (name) {
      if (part.startsWith('</')) around.splice(around.findLastIndex(open => open.name === name), 1)
      else around.push({ name, tag: part })
      continue
    }
    if (part.startsWith('<')) { out.push(part); styles = ''; continue }
    const now = [...new Set(around.map(open => open.tag))].sort().join('')
    if (now === styles && out.length && out.at(-1)!.includes('\u0000')) out[out.length - 1] += part
    else out.push(`${now}\u0000${part}`)
    styles = now
  }
  return out.join('\n')
}

export const sameRendering = (a: string, b: string) => shown(a) === shown(b)
