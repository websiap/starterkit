// Markdown to HTML for the public site, the feed, the preview, and the editor preview (docs/blog/SPEC.md §2,
// "Markdown"). One module for all of them. Based on usecase/lms `markdown.ts`:
// - HTML is off, so raw HTML is escaped.
// - Links must be http, https, mailto, or relative.
// - Images only from the blog's own `/media/<id>`; any other image becomes a link.
// - Headings get ids (unique within the document) so a reader can link to a section.
// - Code blocks keep their language class (`language-…`); no highlighter.
// - `origin` (the feed) turns relative links and images into absolute ones.
import MarkdownIt from 'markdown-it'
import { slugify } from './contract'

export const MEDIA_PATH = /^\/media\/([1-9]\d{0,15})$/

type RenderEnv = { origin?: string; ids?: Map<string, number> }

const md = new MarkdownIt({ html: false, linkify: true, typographer: false })

const SCHEME = /^([a-z][a-z0-9+.-]*):/i
md.validateLink = (url: string) => {
  const scheme = SCHEME.exec(url.trim())?.[1]?.toLowerCase()
  return scheme === undefined || scheme === 'http' || scheme === 'https' || scheme === 'mailto'
}

const absolute = (url: string, env: RenderEnv) => (env.origin && url.startsWith('/') && !url.startsWith('//') ? env.origin + url : url)

md.renderer.rules.link_open = (tokens, index, options, raw, self) => {
  const env = (raw ?? {}) as RenderEnv
  const token = tokens[index]!
  const href = String(token.attrGet('href') ?? '')
  token.attrSet('href', absolute(href, env))
  if (/^https?:\/\//i.test(href)) token.attrSet('rel', 'noopener noreferrer')
  return self.renderToken(tokens, index, options)
}

md.renderer.rules.image = (tokens, index, options, raw, self) => {
  const env = (raw ?? {}) as RenderEnv
  const token = tokens[index]!
  const src = String(token.attrGet('src') ?? '')
  const alt = self.renderInlineAsText(token.children ?? [], options, env)
  const escape = md.utils.escapeHtml
  if (MEDIA_PATH.test(src)) {
    const title = token.attrGet('title')?.toString()
    return `<img src="${escape(absolute(src, env))}" alt="${escape(alt)}"${title ? ` title="${escape(title)}"` : ''} loading="lazy" decoding="async">`
  }
  // Not the blog's own image: a link to it, so a post never loads a file from another site.
  return `<a href="${escape(absolute(src, env))}" rel="noopener noreferrer">${escape(alt || src)}</a>`
}

md.renderer.rules.heading_open = (tokens, index, options, raw, self) => {
  const env = (raw ?? {}) as RenderEnv
  const token = tokens[index]!
  const text = tokens[index + 1]?.children?.filter((child) => child.type === 'text' || child.type === 'code_inline').map((child) => child.content).join('') ?? ''
  const base = slugify(text) || 'bagian'
  env.ids ??= new Map()
  const count = env.ids.get(base) ?? 0
  env.ids.set(base, count + 1)
  token.attrSet('id', count ? `${base}-${count + 1}` : base)
  return self.renderToken(tokens, index, options)
}

/** Renders Markdown to safe HTML. Pass `origin` to make relative links and images absolute (the feed). */
export function renderMarkdown(source: string, options: { origin?: string } = {}): string {
  return md.render(source, { origin: options.origin } satisfies RenderEnv)
}

/** Media ids that a body shows or links (`/media/<id>`), for the media uses (SPEC §1 "Media"). */
export function mediaIdsOf(source: string): number[] {
  const ids = new Set<number>()
  for (const match of source.matchAll(/\]\(\s*<?\/media\/([1-9]\d{0,15})(?=[\s)>])/g)) ids.add(Number(match[1]))
  return [...ids]
}
