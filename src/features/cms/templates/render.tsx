// Renders a checked layout with the data the Durable Object supplied (RenderInput). It reads nothing itself: list data
// arrives in one bounded query. JSX escapes every text value; URLs are checked again here; Markdown has no raw HTML.
import { isAddress } from '@/features/mail/contract'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { renderMarkdown } from '@/features/cms/markdown/render'
import type { Pager } from './server'
import { CATALOG, TEMPLATE_LIMITS, isRowList, safeUrl, type Node } from './contract'
import { LIMITS, rupiah } from '@/features/cms/content-types/contract'

type Context = Record<string, unknown>

const get = (context: Context, path: string): unknown =>
  path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), context)
const present = (value: unknown) => !(value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0))
const textOf = (value: unknown): string => {
  if (value && typeof value === 'object') return String((value as { text?: unknown; title?: unknown }).text ?? (value as { title?: unknown }).title ?? '')
  return value === undefined || value === null ? '' : String(value)
}
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
function formatted(value: unknown, format: unknown): string {
  if (format === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-')
    return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`
  }
  if (typeof value === 'number') return format === 'rupiah' ? rupiah(value) : value.toLocaleString('id-ID')
  return textOf(value)
}
const urlOf = (value: unknown): string | null => {
  const url = value && typeof value === 'object' ? (value as { url?: unknown }).url : value
  return safeUrl(url) ? url : null
}

/** Links to the pages around this one of a long list (SPEC §7.3). */
function PagerNav({ pager }: { pager: Pager }) {
  const href = (page: number) => page === 1 ? pager.path : `${pager.path}?halaman=${page}`
  return <nav class="cms-pager" aria-label="Halaman daftar">
    {pager.page > 1 && <a rel="prev" href={href(pager.page - 1)}>← Sebelumnya</a>}
    <span>Halaman {pager.page}</span>
    {pager.next && <a rel="next" href={href(pager.page + 1)}>Berikutnya →</a>}
  </nav>
}

/** Renders one node. A node outside the catalog renders nothing. */
export function RenderNode({ node, context, imageUrl, pager }: { node: Node; context: Context; imageUrl?: (id: number) => string; pager?: Pager }): JSX.Element | null {
  if (!node || !Object.hasOwn(CATALOG, node.type)) return null
  if (node.when && !present(get(context, node.when))) return null
  const props = node.props ?? {}
  const bind = node.bind ?? {}
  const children = (scope: Context = context) => (node.children ?? []).map(child => <RenderNode node={child} context={scope} imageUrl={imageUrl} pager={pager} />)
  switch (node.type) {
    case 'section': return <section class={`cms-section width-${props.width ?? 'md'}`}>{children()}</section>
    case 'stack': return <div class={`cms-stack gap-${props.gap ?? 'md'}${props.frame ? ' cms-frame' : ''}`}>{children()}</div>
    case 'grid': return <div class={`cms-grid cols-${props.columns ?? 2} gap-${props.gap ?? 'md'}`}>{children()}</div>
    case 'heading': {
      const text = bind.text ? textOf(get(context, bind.text)) : String(props.text ?? '')
      if (!text) return null
      const level = Number(props.level ?? 2)
      return level === 1 ? <h1 class="cms-heading level-1">{text}</h1> : level === 3 ? <h3 class="cms-heading level-3">{text}</h3> : <h2 class="cms-heading level-2">{text}</h2>
    }
    case 'text': {
      const text = bind.text ? formatted(get(context, bind.text), props.format) : String(props.text ?? '')
      return text ? <p class={`cms-text tone-${props.tone ?? 'default'} size-${props.size ?? 'md'}`}>{text}</p> : null
    }
    case 'image': {
      const image = bind.image ? get(context, bind.image) as { url?: unknown; alt?: unknown } | undefined : undefined
      const ratio = String(props.ratio ?? '4:3').replace(':', '-')
      const url = urlOf(image)
      if (!url) return <div class={`cms-image empty ratio-${ratio}${props.rounded ? ' rounded' : ''}`}>Tanpa gambar</div>
      return <img class={`cms-image ratio-${ratio}${props.rounded ? ' rounded' : ''}`} src={url} alt={textOf(image?.alt)} loading="lazy" />
    }
    case 'link': {
      const bound = bind.href ? get(context, bind.href) : props.href
      // Only an email field gives a bare address: every other link target starts with a scheme or “/”.
      const href = urlOf(bound) ?? (isAddress(bound) ? `mailto:${encodeURIComponent(bound).replace('%40', '@')}` : null)
      const text = bind.text ? textOf(get(context, bind.text)) : String(props.text ?? '')
      const inner = node.children?.length ? children() : text
      if (!node.children?.length && !text) return null
      const look = props.look === 'button' ? 'cms-button cms-link-button' : `cms-link${node.children?.length ? ' block' : ''} tone-${props.tone ?? 'default'}`
      return href ? <a class={look} href={href}>{inner}</a> : <span class="cms-link">{inner}</span>
    }
    case 'markdown': {
      const source = get(context, bind.source ?? '')
      return typeof source === 'string' && source ? <div class="cms-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(source, imageUrl) }} /> : null
    }
    case 'list': {
      const all = get(context, bind.items ?? '')
      // The rows of an entry are all there unless the node says otherwise; a list of entries has a page size.
      const most = props.limit === undefined && isRowList(bind.items ?? '') ? LIMITS.rows : Math.min(Number(props.limit ?? 12), TEMPLATE_LIMITS.listItems)
      const items = Array.isArray(all) ? all.slice(0, most) : []
      if (!items.length) return <p class="cms-text tone-muted">Belum ada isi.</p>
      // Cards sit side by side as far as there is room for them, whatever the columns say.
      const layout = props.cards ? 'cms-cards' : props.columns ? `cms-grid cols-${props.columns}` : 'cms-stack'
      const list = <div class={`cms-list ${layout} gap-${props.gap ?? 'md'}`}>
        {items.map(item => <div class={props.cards ? 'cms-item cms-card' : 'cms-item'}>{children({ ...context, item })}</div>)}
      </div>
      return pager && pager.source === bind.items && pager.size === Number(props.limit ?? 12) ? <>{list}<PagerNav pager={pager} /></> : list
    }
    case 'badge': {
      if (bind.show && !get(context, bind.show)) return null
      return props.text ? <span class={`cms-badge tone-${props.tone ?? 'default'}`}>{String(props.text)}</span> : null
    }
    case 'button': {
      const href = urlOf(props.href)
      return href && props.text ? <a class="cms-button" href={href}>{String(props.text)}</a> : null
    }
    case 'breadcrumb': {
      const items = get(context, bind.items ?? '')
      if (!Array.isArray(items) || !items.length) return null
      return <nav class="cms-breadcrumb" aria-label="Breadcrumb"><ol>
        {items.slice(0, TEMPLATE_LIMITS.listItems).map(item => {
          const href = urlOf(item)
          return <li>{href ? <a href={href}>{textOf(item)}</a> : <span>{textOf(item)}</span>}</li>
        })}
      </ol></nav>
    }
  }
  return null
}
