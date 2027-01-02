// The standard pages of a content type (SPEC §7.6), written as ordinary templates: a list and a page per entry that
// show the public fields in form order. Pure. A built-in type keeps its shipped layout and gets blocks for the fields
// added to it.
import { BUILTIN_TEMPLATES, BUILTIN_TYPES } from '@/features/cms/builtin'
import { CATEGORY_PAGE_LAYOUT } from '@/features/cms/category-pages'
import { singularOf, type Definition, type Field } from '@/features/cms/content-types/contract'
import { TEMPLATE_LIMITS, type Node, type View } from './contract'

export const standardId = (type: string, view: View) => `${type.replaceAll('_', '-')}-${view === 'list' ? 'daftar' : 'detail'}`.slice(0, 55).replace(/-+$/, '')

/** The layouts the site shipped with, by template ID. */
const SHIPPED: Record<string, Node> = {
  ...Object.fromEntries(BUILTIN_TEMPLATES.map(template => [template.id, template.layout])),
  'kategori-detail': CATEGORY_PAGE_LAYOUT,
}

/**
 * One value on an entry's page, at `path` (`entry.…`, or `item.…` in a row); left out when there is none. `labelled`
 * puts the field's name above it; without, it is one node, for a page with much nested in it or nested deep.
 */
function block(field: Field, path: string, labelled = true, level = 1): Node | null {
  const label: Node = { type: 'text', props: { text: field.label, tone: 'muted', size: 'sm' } }
  switch (field.type) {
    case 'group': case 'repeater': {
      const rows = field.type === 'repeater'
      // Two containers deep, a field name above each value still fits in what a template may nest.
      const inside = field.fields.filter(inner => inner.public)
        .flatMap(inner => block(inner, `${rows ? 'item' : path}.${inner.name}`, labelled && level < 3, level + 1) ?? [])
      if (!inside.length) return null
      // Each row is a card and a group has a frame, so that one set of values is told apart from the next.
      return { type: 'stack', props: { gap: 'sm', ...(rows ? {} : { frame: true }) }, when: path, children: [label, ...(rows ? [{ type: 'list', props: { cards: true, gap: 'md' }, bind: { items: path }, children: inside }] : inside)] }
    }
    case 'gallery': {
      // A card is narrow: two pictures side by side there, three on the page itself.
      const pictures: Node = { type: 'list', props: { columns: path.startsWith('item.') ? 2 : 3, gap: 'sm' }, bind: { items: path }, when: path, children: [{ type: 'image', props: { ratio: '4:3', rounded: true }, bind: { image: 'item.image' } }] }
      return labelled ? { type: 'stack', props: { gap: 'sm' }, when: path, children: [label, { ...pictures, when: undefined }] } : pictures
    }
    case 'relations': {
      const chosen: Node = { type: 'list', props: { gap: 'sm' }, bind: { items: path }, when: path, children: [{ type: 'link', bind: { href: 'item.entry', text: 'item.entry' } }] }
      return labelled ? { type: 'stack', props: { gap: 'sm' }, when: path, children: [label, { ...chosen, when: undefined }] } : chosen
    }
    // The owner's name for the link is what a visitor presses, not the address.
    case 'link': return { type: 'link', props: { text: field.label, look: 'button' }, bind: { href: path }, when: path }
    case 'image': return { type: 'image', props: { ratio: path.startsWith('item.') ? '4:3' : '16:9', rounded: true }, bind: { image: path }, when: path }
    // Long text keeps its paragraphs in a markdown node.
    case 'textarea': case 'markdown': return { type: 'markdown', bind: { source: path }, when: path }
    // A badge shows only for "Ya".
    case 'boolean': return { type: 'badge', props: { text: field.label }, bind: { show: path }, when: path }
    default: {
      const value: Node = field.type === 'relation' || field.type === 'email' ? { type: 'link', ...(field.type === 'relation' ? { props: { tone: 'accent' } } : {}), bind: { href: path, text: path } }
        : { type: 'text', props: field.type === 'date' ? { format: 'date' } : field.type === 'integer' ? { format: field.format ?? 'number' } : {}, bind: { text: path } }
      return labelled ? { type: 'stack', props: { gap: 'sm' }, when: path, children: [label, value] } : { ...value, when: path }
    }
  }
}

const nodesIn = (node: Node): number => 1 + (node.children ?? []).reduce((sum, child) => sum + nodesIn(child), 0)

/**
 * The blocks of `fields` on an entry's page, in at most `room` nodes: a template has a node limit, and a page over it
 * could not be checked again. Field names are dropped first, then the fields that still do not fit.
 */
function blocks(fields: Field[], room: number): Node[] {
  const build = (labelled: boolean) => fields.flatMap(field => block(field, `entry.${field.name}`, labelled) ?? [])
  const labelled = build(true)
  if (labelled.reduce((sum, node) => sum + nodesIn(node), 0) <= room) return labelled
  let used = 0
  return build(false).filter(node => (used += nodesIn(node)) <= room)
}

const added = (definition: Definition) => {
  const shipped = new Set(BUILTIN_TYPES.find(type => type.id === definition.id)?.fields.map(field => field.name))
  return definition.fields.filter(field => field.public && !shipped.has(field.name))
}

/** The shipped “← Semua catatan” goes to `/`, which is not the list once a page is the home page: point it at the list. */
export const listBackLink = (layout: Node): Node => ({
  ...layout,
  children: layout.children?.map(child => child.type === 'link' && child.props?.href === '/' && child.props.text === '← Semua catatan'
    ? { type: 'link', props: { text: child.props.text }, bind: { href: 'list.url' } } : child),
})

export function standardDetail(definition: Definition): Node {
  const shipped = BUILTIN_TYPES.some(type => type.id === definition.id) ? SHIPPED[standardId(definition.id, 'detail')] : undefined
  if (shipped) {
    const more = blocks(added(definition), TEMPLATE_LIMITS.nodes - nodesIn(shipped))
    if (!more.length) return shipped
    // Above the related entries, when the page lists any.
    const children = [...shipped.children!]
    const list = children.findIndex(child => child.type === 'list' || child.children?.some(inner => inner.type === 'list'))
    children.splice(list < 0 ? children.length : list, 0, ...more)
    // A page that changes anyway gets the back link that goes to the list.
    return listBackLink({ ...shipped, children })
  }
  const title = definition.fields.find(field => field.name === definition.titleField)!
  const above: Node[] = [
    ...(definition.hierarchical ? [{ type: 'breadcrumb', bind: { items: 'entry.ancestors' } }] : []),
    ...(title.public ? [{ type: 'heading', props: { level: 1 }, bind: { text: `entry.${title.name}` } }] : []),
  ]
  const below: Node[] = [
    ...(definition.hierarchical ? [{
      type: 'stack', when: 'entry.children',
      children: [{ type: 'list', bind: { items: 'entry.children' }, children: [{ type: 'link', bind: { href: 'item.url', text: 'item.title' } }] }],
    }] : []),
    { type: 'link', props: { text: `← Semua ${singularOf(definition)}` }, bind: { href: 'list.url' } },
  ]
  const room = TEMPLATE_LIMITS.nodes - [...above, ...below].reduce((sum, node) => sum + nodesIn(node), 1)
  return { type: 'section', props: { width: 'md' }, children: [...above, ...blocks(definition.fields.filter(field => field.public && field.name !== title.name), room), ...below] }
}

export function standardList(definition: Definition): Node {
  const shipped = BUILTIN_TYPES.some(type => type.id === definition.id) ? SHIPPED[standardId(definition.id, 'list')] : undefined
  if (shipped) return shipped
  const fields = definition.fields.filter(field => field.public)
  // The first picture in form order, also one of a group or a gallery.
  const pictureOf = (level: Field[], prefix: string): string | undefined => level.filter(field => field.public).map(field =>
    field.type === 'image' ? `item.${prefix}${field.name}` : field.type === 'gallery' ? `item.${prefix}${field.name}.0.image`
      : field.type === 'group' ? pictureOf(field.fields, `${prefix}${field.name}.`) : undefined).find(path => path !== undefined)
  const image = pictureOf(definition.fields, '')
  const title = fields.find(field => field.name === definition.titleField)
  const summary = fields.find(field => field !== title && ['text', 'textarea', 'select', 'date', 'integer'].includes(field.type))
  const card: Node[] = [
    ...(image ? [{ type: 'image', props: { ratio: '4:3', rounded: true }, bind: { image } }] : []),
    ...(title ? [{ type: 'heading', props: { level: 3 }, bind: { text: `item.${title.name}` } }] : []),
    ...(summary ? [{
      type: 'text', props: { tone: 'muted', ...(summary.type === 'date' ? { format: 'date' } : summary.type === 'integer' ? { format: summary.format ?? 'number' } : {}) },
      bind: { text: `item.${summary.name}` }, when: `item.${summary.name}`,
    }] : []),
  ]
  return {
    type: 'section', props: { width: 'lg' }, children: [
      { type: 'heading', props: { level: 1, text: definition.label } },
      { type: 'list', props: { limit: 24, columns: 3, gap: 'lg', order: 'newest' }, bind: { items: 'items' }, children: [{ type: 'link', bind: { href: 'item.url' }, children: card }] },
    ],
  }
}
