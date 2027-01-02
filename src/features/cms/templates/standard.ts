// The standard pages of a content type (SPEC §7.6), written as ordinary templates: a list and a page per entry that
// show the public fields in form order. Pure. A built-in type keeps its shipped layout and gets blocks for the fields
// added to it.
import { BUILTIN_TEMPLATES, BUILTIN_TYPES } from '@/features/cms/builtin'
import { CATEGORY_PAGE_LAYOUT } from '@/features/cms/category-pages'
import { singularOf, type Definition, type Field } from '@/features/cms/content-types/contract'
import type { Node, View } from './contract'

export const standardId = (type: string, view: View) => `${type.replaceAll('_', '-')}-${view === 'list' ? 'daftar' : 'detail'}`.slice(0, 55).replace(/-+$/, '')

/** The layouts the site shipped with, by template ID. */
const SHIPPED: Record<string, Node> = {
  ...Object.fromEntries(BUILTIN_TEMPLATES.map(template => [template.id, template.layout])),
  'kategori-detail': CATEGORY_PAGE_LAYOUT,
}

/** One field on an entry's page; left out when the entry has no value. Nested fields come in step 10.4. */
function block(field: Field): Node | null {
  const path = `entry.${field.name}`
  switch (field.type) {
    case 'group': case 'repeater': case 'gallery': return null
    case 'image': return { type: 'image', props: { ratio: '16:9', rounded: true }, bind: { image: path }, when: path }
    // Long text keeps its paragraphs in a markdown node.
    case 'textarea': case 'markdown': return { type: 'markdown', bind: { source: path }, when: path }
    // A badge shows only for "Ya".
    case 'boolean': return { type: 'badge', props: { text: field.label }, bind: { show: path }, when: path }
    default: return {
      type: 'stack', props: { gap: 'sm' }, when: path, children: [
        { type: 'text', props: { text: field.label, tone: 'muted', size: 'sm' } },
        field.type === 'relation' ? { type: 'link', props: { tone: 'accent' }, bind: { href: path, text: path } }
          : { type: 'text', props: field.type === 'date' ? { format: 'date' } : field.type === 'integer' ? { format: field.format ?? 'number' } : {}, bind: { text: path } },
      ],
    }
  }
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
    const blocks = added(definition).flatMap(field => block(field) ?? [])
    if (!blocks.length) return shipped
    // Above the related entries, when the page lists any.
    const children = [...shipped.children!]
    const list = children.findIndex(child => child.type === 'list' || child.children?.some(inner => inner.type === 'list'))
    children.splice(list < 0 ? children.length : list, 0, ...blocks)
    // A page that changes anyway gets the back link that goes to the list.
    return listBackLink({ ...shipped, children })
  }
  const title = definition.fields.find(field => field.name === definition.titleField)!
  return {
    type: 'section', props: { width: 'md' }, children: [
      ...(definition.hierarchical ? [{ type: 'breadcrumb', bind: { items: 'entry.ancestors' } }] : []),
      ...(title.public ? [{ type: 'heading', props: { level: 1 }, bind: { text: `entry.${title.name}` } }] : []),
      ...definition.fields.filter(field => field.public && field.name !== title.name).flatMap(field => block(field) ?? []),
      ...(definition.hierarchical ? [{
        type: 'stack', when: 'entry.children',
        children: [{ type: 'list', bind: { items: 'entry.children' }, children: [{ type: 'link', bind: { href: 'item.url', text: 'item.title' } }] }],
      }] : []),
      { type: 'link', props: { text: `← Semua ${singularOf(definition)}` }, bind: { href: 'list.url' } },
    ],
  }
}

export function standardList(definition: Definition): Node {
  const shipped = BUILTIN_TYPES.some(type => type.id === definition.id) ? SHIPPED[standardId(definition.id, 'list')] : undefined
  if (shipped) return shipped
  const fields = definition.fields.filter(field => field.public)
  const image = fields.find(field => field.type === 'image')
  const title = fields.find(field => field.name === definition.titleField)
  const summary = fields.find(field => field !== title && ['text', 'textarea', 'select', 'date', 'integer'].includes(field.type))
  const card: Node[] = [
    ...(image ? [{ type: 'image', props: { ratio: '4:3', rounded: true }, bind: { image: `item.${image.name}` } }] : []),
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
