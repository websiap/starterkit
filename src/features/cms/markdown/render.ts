// The one Markdown renderer: public pages, previews, and the visual editor, which reads with its tokens and checks its
// own writing against its HTML. No raw HTML; links pass the URL rule of templates; the only images are those of the
// media library, `![alt](/media/ID)`. Pure.
import MarkdownIt from 'markdown-it'
import { safeUrl } from '@/features/cms/templates/contract'

export const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false })
markdown.validateLink = (url: string) => safeUrl(url)

/** The media ID of an image source the renderer shows, or null. */
export const mediaIdOf = (src: unknown): number | null => {
  const found = /^\/media\/([1-9]\d{0,15})$/.exec(String(src ?? ''))
  return found ? Number(found[1]) : null
}

// An outside image URL could load anything, so `![a](url)` stays a "!" and a link, as it always rendered.
const LIBRARY_IMAGE = /!\[(?:\\.|[^\\[\]])*\]\(\s*(<?)\/media\/[1-9]\d{0,15}\1(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?\s*\)/y
const parseImage = markdown.inline.ruler.__rules__.find(rule => rule.name === 'image')!.fn
markdown.inline.ruler.at('image', (state, silent) => {
  LIBRARY_IMAGE.lastIndex = state.pos
  return LIBRARY_IMAGE.test(state.src) && parseImage(state, silent)
})

type ImageEnv = { imageUrl?: (id: number) => string }
markdown.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index]!
  const imageUrl = (env as ImageEnv | undefined)?.imageUrl
  if (imageUrl) token.attrSet('src', imageUrl(mediaIdOf(token.attrGet('src'))!))
  token.attrSet('alt', self.renderInlineAsText(token.children ?? [], options, env))
  token.attrSet('loading', 'lazy')
  return self.renderToken(tokens, index, options)
}

/** Markdown to HTML without raw HTML: markdown-it escapes tags. `imageUrl` replaces the public address of images. */
export const renderMarkdown = (source: string, imageUrl?: ImageEnv['imageUrl']) => markdown.render(source, { imageUrl } as ImageEnv as Parameters<typeof markdown.render>[1])

type Token = ReturnType<typeof markdown.parse>[number]
/** The media IDs of the images a text shows. */
export function textImages(source: string): number[] {
  if (!source.includes('/media/')) return []
  const found = new Set<number>()
  const walk = (tokens: Token[]) => {
    for (const token of tokens) {
      const id = token.type === 'image' ? mediaIdOf(token.attrGet('src')) : null
      if (id) found.add(id)
      if (token.children) walk(token.children)
    }
  }
  walk(markdown.parse(source, {}))
  return [...found]
}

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
    const now = [...new Set(around.map(open => open.tag))].sort().join('')
    // An image is content of its own: it keeps the styles around it (a link, mostly), and text never joins it.
    if (part.startsWith('<img')) { out.push(`${now}${part}`); styles = ''; continue }
    if (part.startsWith('<')) { out.push(part); styles = ''; continue }
    if (now === styles && out.length && out.at(-1)!.includes('\u0000')) out[out.length - 1] += part
    else out.push(`${now}\u0000${part}`)
    styles = now
  }
  return out.join('\n')
}

export const sameRendering = (a: string, b: string) => shown(a) === shown(b)
