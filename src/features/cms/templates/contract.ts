// Public templates (docs/cms/SPEC.md §3): a JSON document with a layout tree drawn from a fixed node catalog. Bindings
// are typed paths into data the server supplies; nothing in a template runs as code. Pure: the Durable Object, the
// renderer, the admin, and the MCP tools share it.
import { LIMITS as TYPE_LIMITS, TYPE_ID, type Definition, type Field, type FieldType } from '@/features/cms/content-types/contract'

export const TEMPLATE_LIMITS = { fileBytes: TYPE_LIMITS.fileBytes, nodes: 200, depth: 8, listItems: 48, textLength: 500 } as const
export const TEMPLATE_ID = /^[a-z][a-z0-9-]{0,59}$/
export type View = 'list' | 'detail'

export type Node = {
  type: string
  props?: Record<string, string | number | boolean>
  bind?: Record<string, string>
  when?: string
  children?: Node[]
}
export type TemplateDocument = { formatVersion: 1; id: string; source: { type: string; view: View }; layout: Node }
export type TemplateError = { path: string; message: string }

/** Named values a layout prop may take. The renderer maps each to a fixed class: no raw CSS reaches the page. */
export const GAPS = ['sm', 'md', 'lg'] as const
export const WIDTHS = ['sm', 'md', 'lg'] as const
export const RATIOS = ['1:1', '4:3', '16:9'] as const
export const TONES = ['default', 'muted', 'accent'] as const
export const SIZES = ['sm', 'md', 'lg'] as const
const COLUMNS = ['1', '2', '3', '4'] as const

/** What a binding path holds. `url` is a safe path; `list` is a bounded list of records. */
export type Kind = FieldType | 'url' | 'list' | 'title'
type PropRule = readonly string[] | 'text' | 'url' | 'boolean' | 'limit'
type NodeSpec = { props: Record<string, PropRule>; bind?: Record<string, readonly Kind[]>; children?: boolean; scope?: boolean }

const TEXTY: readonly Kind[] = ['text', 'textarea', 'integer', 'select', 'date', 'relation', 'title']
export const CATALOG: Record<string, NodeSpec> = {
  section: { props: { width: WIDTHS }, children: true },
  stack: { props: { gap: GAPS }, children: true },
  grid: { props: { columns: COLUMNS, gap: GAPS }, children: true },
  heading: { props: { level: ['1', '2', '3'], text: 'text' }, bind: { text: TEXTY } },
  text: { props: { tone: TONES, size: SIZES, text: 'text', format: ['date', 'number', 'rupiah'] }, bind: { text: TEXTY } },
  image: { props: { ratio: RATIOS, rounded: 'boolean' }, bind: { image: ['image'] } },
  link: { props: { text: 'text', href: 'url', tone: ['default', 'accent'] }, bind: { href: ['url', 'relation'], text: TEXTY }, children: true },
  markdown: { props: {}, bind: { source: ['markdown', 'textarea', 'text'] } },
  list: { props: { limit: 'limit', columns: COLUMNS, gap: GAPS, order: ['newest', 'oldest', 'title'] }, bind: { items: ['list'] }, children: true, scope: true },
  badge: { props: { text: 'text', tone: ['default', 'muted', 'accent'] }, bind: { show: ['boolean'] } },
  button: { props: { text: 'text', href: 'url' } },
  breadcrumb: { props: {}, bind: { items: ['list'] } },
}
const NODE_KEYS = ['type', 'props', 'bind', 'when', 'children']

/** A link target a template may use: https, mailto, tel, or a site path. Never javascript:, data:, or `//host`. */
export const safeUrl = (url: unknown): url is string =>
  typeof url === 'string' && url.length <= 2000 && (/^(https?:\/\/|mailto:|tel:)/i.test(url) || /^\/(?!\/)[^\s\\]*$/.test(url))

/**
 * A relation seen from its target (SPEC §7.3): the entries of `type` whose public field `field` points to one entry,
 * bound in that entry's detail template as the list `related.<type>.<field>`.
 */
export type Archive = { source: string; type: string; field: string; definition: Definition }
export const archivesOf = (target: string, definitions: Definition[]): Archive[] => definitions.flatMap(definition => definition.fields
  .filter(field => field.type === 'relation' && field.public && field.target === target)
  .map(field => ({ source: `related.${definition.id}.${field.name}`, type: definition.id, field: field.name, definition })))

/**
 * What is bound under one prefix: values by path, and what each list path gives its items. `hidden` are the private
 * fields, by path, so that a refusal can say why.
 */
export type Scope = { paths: Record<string, Kind>; lists: Record<string, Scope>; hidden: Set<string> }

/** The public fields of a type, a group, or a row. A gallery is a list, and its first picture can be bound alone. */
function scopeOf(fields: Field[], base: Record<string, Kind> = {}): Scope {
  const scope: Scope = { paths: { ...base }, lists: {}, hidden: new Set() }
  const add = (level: Field[], prefix: string) => {
    for (const field of level) {
      const name = prefix + field.name
      if (!field.public) { scope.hidden.add(name); continue }
      if (field.type === 'group') { scope.paths[name] = 'group'; add(field.fields, `${name}.`) }
      else if (field.type === 'repeater') { scope.paths[name] = 'list'; scope.lists[name] = scopeOf(field.fields) }
      else if (field.type === 'gallery') {
        scope.paths[name] = 'list'; scope.paths[`${name}.0.image`] = 'image'
        scope.lists[name] = { paths: { image: 'image' }, lists: {}, hidden: new Set() }
      } else scope.paths[name] = field.type
    }
  }
  add(fields, '')
  return scope
}

const itemScope = (definition: Definition) => scopeOf(definition.fields, { url: 'url', published_at: 'date' })

/**
 * The paths a template of `view` can bind for a type, with their kinds; `item.*` paths per list source. `definitions`
 * are the active ones: those that point to the type give its relation archives.
 */
export function bindable(definition: Definition, view: View, definitions: Definition[] = []): Scope {
  const fields = itemScope(definition)
  if (view === 'list') return { paths: { items: 'list' }, lists: { items: fields }, hidden: fields.hidden }
  const entry = <T,>(found: Record<string, T>) => Object.fromEntries(Object.entries(found).map(([name, value]) => [`entry.${name}`, value]))
  const paths: Record<string, Kind> = entry(fields.paths)
  const lists: Record<string, Scope> = entry(fields.lists)
  // Where the type's list is; `/` while it is the home page or the type has no list.
  paths['list.url'] = 'url'
  if (definition.hierarchical) {
    const crumb: Scope = { paths: { title: 'title', url: 'url' }, lists: {}, hidden: new Set() }
    paths['entry.ancestors'] = 'list'; paths['entry.children'] = 'list'
    lists['entry.ancestors'] = crumb; lists['entry.children'] = crumb
  }
  for (const archive of archivesOf(definition.id, definitions)) {
    paths[archive.source] = 'list'
    lists[archive.source] = itemScope(archive.definition)
  }
  return { paths, lists, hidden: fields.hidden }
}

/** A list of the rows an entry holds, which shows all of them unless the node sets a limit. */
export const isRowList = (source: string) => source.startsWith('item.') || (source.startsWith('entry.') && source !== 'entry.ancestors' && source !== 'entry.children')

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Checks the document's envelope. The layout is checked against a definition by `checkLayout`. */
export function parseTemplateDocument(value: unknown): { document: TemplateDocument } | { errors: TemplateError[] } {
  const errors: TemplateError[] = []
  const fail = (path: string, message: string) => { errors.push({ path, message }) }
  if (!isObject(value)) return { errors: [{ path: '$', message: 'Isi berkas harus objek JSON.' }] }
  for (const key of Object.keys(value)) if (!['formatVersion', 'id', 'source', 'layout'].includes(key)) fail(key, `Kunci “${key}” tidak dikenal.`)
  if (value.formatVersion !== 1) fail('formatVersion', 'formatVersion harus 1.')
  if (typeof value.id !== 'string' || !TEMPLATE_ID.test(value.id)) fail('id', 'ID template harus huruf kecil, angka, atau tanda hubung, diawali huruf, paling panjang 60 karakter.')
  const source = value.source
  if (!isObject(source) || Object.keys(source).some(key => key !== 'type' && key !== 'view')) fail('source', 'source berisi type dan view saja.')
  else {
    if (typeof source.type !== 'string' || !TYPE_ID.test(source.type)) fail('source.type', 'source.type harus ID tipe konten.')
    if (source.view !== 'list' && source.view !== 'detail') fail('source.view', 'source.view harus list atau detail.')
  }
  if (!isObject(value.layout)) fail('layout', 'Layout harus satu node dengan “type”.')
  if (errors.length) return { errors }
  if (new TextEncoder().encode(JSON.stringify(value)).length > TEMPLATE_LIMITS.fileBytes) return { errors: [{ path: '$', message: 'Template melebihi 64 KB.' }] }
  const { id, layout } = value as { id: string; layout: Node }
  const { type, view } = source as { type: string; view: View }
  return { document: { formatVersion: 1, id, source: { type, view }, layout } }
}

export type ListOrder = 'newest' | 'oldest' | 'title'

/**
 * How the list nodes that show `source` want it: the largest `limit`, which is also the size of a page, and the order of
 * the first one. Null when no node shows it.
 */
export function listSettings(layout: Node, source: string): { limit: number; order: ListOrder } | null {
  let found: { limit: number; order: ListOrder } | null = null
  const walk = (node: Node) => {
    if (node.type === 'list' && node.bind?.items === source) {
      const limit = Math.min(Number(node.props?.limit ?? 12), TEMPLATE_LIMITS.listItems)
      found = { limit: Math.max(limit, found?.limit ?? 0), order: found?.order ?? (node.props?.order as ListOrder | undefined) ?? 'newest' }
    }
    node.children?.forEach(walk)
  }
  walk(layout)
  return found
}

/** The relation archives a layout shows, in the order of the layout. */
export function relatedSources(layout: Node): string[] {
  const sources = new Set<string>()
  const walk = (node: Node) => {
    if (node.type === 'list' && node.bind?.items?.startsWith('related.')) sources.add(node.bind.items)
    node.children?.forEach(walk)
  }
  walk(layout)
  return [...sources]
}

/** Checks a layout against the node catalog and the type's public fields. Errors are in Indonesian, with a path. */
export function checkLayout(layout: unknown, definition: Definition, view: View, definitions: Definition[] = []): TemplateError[] {
  const errors: TemplateError[] = []
  const fail = (path: string, message: string) => { errors.push({ path, message }) }
  const top = bindable(definition, view, definitions)
  let count = 0

  const walk = (node: unknown, path: string, depth: number, scope: Scope | null) => {
    count += 1
    if (count === TEMPLATE_LIMITS.nodes + 1) fail(path, `Template paling banyak ${TEMPLATE_LIMITS.nodes} node.`)
    if (count > TEMPLATE_LIMITS.nodes) return
    if (depth > TEMPLATE_LIMITS.depth) { fail(path, `Kedalaman paling banyak ${TEMPLATE_LIMITS.depth} tingkat.`); return }
    if (!isObject(node)) { fail(path, 'Node harus objek.'); return }
    const spec = typeof node.type === 'string' ? CATALOG[node.type] : undefined
    if (!spec || !Object.hasOwn(CATALOG, node.type as string)) { fail(`${path}.type`, `Node “${String(node.type)}” tidak dikenal. Pilihan: ${Object.keys(CATALOG).join(', ')}.`); return }
    const type = node.type as string
    for (const key of Object.keys(node)) if (!NODE_KEYS.includes(key)) fail(`${path}.${key}`, `Kunci “${key}” tidak dikenal. HTML, skrip, dan gaya mentah tidak didukung.`)

    const kindOf = (target: string): Kind | undefined => {
      const [found, name] = target.startsWith('item.') ? [scope?.paths, target.slice(5)] : [top.paths, target]
      return found && Object.hasOwn(found, name) ? found[name] : undefined
    }
    const explain = (target: string, at: string) => {
      if (target.startsWith('item.') && !scope) return fail(at, `“${target}” hanya bisa dipakai di dalam list.`)
      const name = target.startsWith('related.') ? '' : target.slice(target.indexOf('.') + 1)
      const field = [...(target.startsWith('item.') ? scope! : top).hidden].find(hidden => name === hidden || name.startsWith(`${hidden}.`))
      if (field) return fail(at, `Field “${field}” privat. Jadikan public: true di definisi tipe kalau memang boleh tampil.`)
      fail(at, `“${target}” tidak ada di data ${view === 'list' ? 'daftar' : 'detail'} ${definition.label}.`)
    }

    if (node.props !== undefined && !isObject(node.props)) fail(`${path}.props`, 'props harus objek.')
    for (const [key, value] of Object.entries(isObject(node.props) ? node.props : {})) {
      const rule = Object.hasOwn(spec.props, key) ? spec.props[key] : undefined
      const at = `${path}.props.${key}`
      if (!rule) fail(at, `${type} tidak menerima prop “${key}”.`)
      else if (rule === 'text') { if (typeof value !== 'string' || value.length > TEMPLATE_LIMITS.textLength) fail(at, `${key} harus teks paling panjang ${TEMPLATE_LIMITS.textLength} karakter.`) }
      else if (rule === 'boolean') { if (typeof value !== 'boolean') fail(at, `${key} harus true atau false.`) }
      else if (rule === 'url') { if (!safeUrl(value)) fail(at, `URL “${String(value)}” ditolak. Pakai https:, mailto:, tel:, atau path yang diawali “/”.`) }
      else if (rule === 'limit') { if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > TEMPLATE_LIMITS.listItems) fail(at, `limit antara 1 dan ${TEMPLATE_LIMITS.listItems}.`) }
      else if (!(typeof value === 'string' || typeof value === 'number') || !rule.includes(String(value))) fail(at, `${key} harus salah satu: ${rule.join(', ')}.`)
    }

    if (node.bind !== undefined && !isObject(node.bind)) fail(`${path}.bind`, 'bind harus objek.')
    let listSource: Scope | null = null
    for (const [key, target] of Object.entries(isObject(node.bind) ? node.bind : {})) {
      const accepted = spec.bind && Object.hasOwn(spec.bind, key) ? spec.bind[key] : undefined
      const at = `${path}.bind.${key}`
      if (!accepted) { fail(at, `${type} tidak punya binding “${key}”.`); continue }
      if (typeof target !== 'string') { fail(at, 'Binding harus path teks, misalnya “entry.judul”. Ekspresi tidak didukung.'); continue }
      const kind = kindOf(target)
      if (!kind) { explain(target, at); continue }
      if (!accepted.includes(kind)) { fail(at, `“${target}” bertipe ${kind}, sedangkan ${type}.${key} butuh ${accepted.join('/')}.`); continue }
      if (kind === 'list') listSource = (target.startsWith('item.') ? scope!.lists[target.slice(5)] : top.lists[target]) ?? null
    }
    if (node.when !== undefined && (typeof node.when !== 'string' || !kindOf(node.when))) fail(`${path}.when`, 'when harus path yang ada, misalnya “entry.foto”.')
    if ((type === 'list' || type === 'breadcrumb') && !(isObject(node.bind) && typeof node.bind.items === 'string')) fail(`${path}.bind`, `${type} butuh binding “items”.`)

    if (node.children !== undefined) {
      if (!spec.children) fail(`${path}.children`, `${type} tidak punya anak.`)
      else if (!Array.isArray(node.children)) fail(`${path}.children`, 'children harus daftar.')
      else node.children.forEach((child, index) => walk(child, `${path}.children[${index}]`, depth + 1, spec.scope ? listSource : scope))
    }
  }
  walk(layout, 'layout', 1, null)
  return errors
}

/** Route binding patterns (SPEC §5): `/`, static segments, then `:slug` or `*path` last. */
export const PATTERN = /^\/(?:(?:[a-z0-9-]+\/)*(?:[a-z0-9-]+|:slug|\*path))?$/
/** The first path segment of a binding pattern when it is a fixed word (`posts` of `/posts/:slug`), else null. */
export const firstSegment = (pattern: string) => {
  const segment = pattern.split('/')[1] ?? ''
  return /^[a-z0-9-]+$/.test(segment) ? segment : null
}
export type Binding = { id: number; pattern: string; template: string; type: string; view: View; createdAt: string; createdBy: string | null }

/** Template list rows and the full template with history, as the admin API returns them. */
export type TemplateStatus = 'draft' | 'published' | 'changed'
export type TemplateSummary = { id: string; type: string; view: View; status: TemplateStatus; revision: number; publishedRevision: number | null; updatedAt: string }
export type TemplateRevision = { revision: number; layout: Node; action: 'save' | 'restore' | 'migrate'; createdAt: string; createdBy: string | null }
export type Template = TemplateSummary & {
  publishedAt: string | null
  draft: TemplateRevision
  published: TemplateRevision | null
  history: Omit<TemplateRevision, 'layout'>[]
}
