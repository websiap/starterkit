// The pages of one content type, as the type form sees and changes them (SPEC §7.6). Runs inside the Durable Object.
// Ruang remembers the templates it wrote (`cms_standard_templates`): while their draft and published layouts are still
// those, saving the type remakes them. A template the advanced screens changed is the admin's and is never remade.
import { BUILTIN_IDS, type PagesState, type PlanLine } from '@/features/cms/content-types/form'
import { isContainer, singularOf, type Definition, type DefinitionError, type Field } from '@/features/cms/content-types/contract'
import { keepOldTypeAddresses } from '@/features/cms/site/redirects'
import { removeListFromMenus, storedHome, typeInMenus } from '@/features/cms/site/server'
import type { Node, View } from './contract'
import { createBinding, listBindings, patternProblem } from './server'
import { standardDetail, standardId, standardList } from './standard'

const ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ADDRESS_MAX = 60

type Owned = { id: string; view: View; revision: number; layout: string }

/** The templates of a type that are still as Ruang wrote them. */
export const standards = (sql: SqlStorage, type: string) => sql.exec<Owned>(
  `SELECT t.id, t.view, t.revision, r.layout FROM cms_standard_templates s JOIN cms_templates t ON t.id = s.template_id
   JOIN cms_template_revisions r ON r.template_id = t.id AND r.revision = t.revision
   WHERE t.type_id = ? AND t.revision = s.revision AND t.published_revision = s.revision ORDER BY t.id`, type,
).toArray()

const boundTo = (sql: SqlStorage, type: string) => listBindings(sql).filter(binding => binding.type === type)

export function pagesState(sql: SqlStorage, type: string, label: string): PagesState {
  const bound = boundTo(sql, type)
  const builtin = BUILTIN_IDS.includes(type)
  const own = new Set(standards(sql, type).map(template => template.id))
  const custom = bound.some(binding => !own.has(binding.template))
  if (!bound.length) return { on: false, address: suggestedAddress(label), editable: !builtin, custom: false }
  const list = bound.filter(binding => binding.view === 'list')
  const detail = bound.filter(binding => binding.view === 'detail')
  const address = /^\/([a-z0-9-]+)$/.exec(list[0]?.pattern ?? '')?.[1]
  const shaped = list.length === 1 && detail.length === 1 && !!address && [`/${address}/:slug`, `/${address}/*path`].includes(detail[0]!.pattern)
  const shown = (detail[0] ?? list[0])!.pattern
  return { on: true, address: address ?? shown.split('/')[1]!.replace(/^[:*].*/, ''), editable: !builtin && shaped, custom }
}

export const suggestedAddress = (label: string) => label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, ADDRESS_MAX)

/** What saving does to the pages of a type. */
export type PagePlan = {
  lines: PlanLine[]
  blocked: string[]
  /** Layouts of the templates Ruang still owns, as the new definition wants them. */
  standards: { id: string; layout: Node }[]
  create: string | null
  remove: boolean
  move: { from: string; to: string; nested: boolean } | null
}

const nothing = (): PagePlan => ({ lines: [], blocked: [], standards: [], create: null, remove: false, move: null })

/** The fields visitors see, sub-fields by path. */
const publicPaths = (fields: Field[], prefix = ''): string[] => fields.filter(field => field.public)
  .flatMap(field => [prefix + field.name, ...(isContainer(field) ? publicPaths(field.fields, `${prefix}${field.name}.`) : [])])

/** `wanted`: an address to have pages there, null to have none, undefined to leave them as they are. */
export function planPages(
  sql: SqlStorage, before: Definition | null, after: Definition, wanted: { address: string } | null | undefined, published: number,
): PagePlan | { errors: DefinitionError[] } {
  const plan = nothing()
  const word = singularOf(after)
  const state = pagesState(sql, after.id, after.label)
  plan.standards = standards(sql, after.id).map(template => ({ id: template.id, layout: template.view === 'list' ? standardList(after) : standardDetail(after) }))
  const changed = standards(sql, after.id).some(template => template.layout !== JSON.stringify(plan.standards.find(next => next.id === template.id)!.layout))
  const nested = after.hierarchical === true
  const wants = !state.editable || wanted === undefined ? state.on : wanted !== null
  const address = state.editable && wanted ? wanted.address.trim() : state.address

  if (wants && state.editable && (!state.on || address !== state.address)) {
    const fail = (message: string) => ({ errors: [{ path: 'address', message }] })
    if (!ADDRESS.test(address) || address.length > ADDRESS_MAX) return fail(`Alamat hanya huruf kecil, angka, dan tanda hubung, paling panjang ${ADDRESS_MAX} karakter.`)
    for (const pattern of [`/${address}`, `/${address}/${nested ? '*path' : ':slug'}`]) {
      const problem = patternProblem(sql, pattern, after.id)
      if (problem) return fail(problem)
    }
  }

  if (wants && !state.on) {
    plan.create = address
    plan.lines.push({ text: `Situs mendapat halaman daftar di /${address} dan satu halaman untuk tiap ${word} yang terbit.` })
  } else if (!wants && state.on) {
    plan.remove = true
    const home = storedHome(sql)
    const isHome = home && (home.kind === 'list' ? home.type === after.id
      : sql.exec('SELECT 1 FROM cms_entries WHERE id = ? AND type_id = ?', home.id, after.id).toArray().length > 0)
    if (isHome) plan.blocked.push('Halaman beranda sekarang menampilkan jenis ini. Pilih beranda lain dulu.')
    plan.lines.push({ text: `Halaman daftar di /${state.address} dan halaman tiap ${word} tidak lagi ada di situs. Isinya tetap tersimpan.` })
    if (typeInMenus(sql, after.id)) plan.lines.push({ text: 'Tautan di menu ke daftar ini ikut dihapus.' })
  } else if (wants) {
    const wasNested = before?.hierarchical === true
    if (state.editable && (address !== state.address || nested !== wasNested)) plan.move = { from: state.address, to: address, nested }
    if (plan.move && address !== state.address) {
      plan.lines.push({ text: `Alamat halaman berubah dari /${state.address} ke /${address}. Alamat lama (daftar dan ${published} ${word} yang terbit) diarahkan ke yang baru.` })
    }
    if (changed) plan.lines.push({ text: 'Halaman di situs ikut menyesuaikan.' })
    const had = new Set(before ? publicPaths(before.fields) : [])
    const grew = publicPaths(after.fields).some(name => !had.has(name))
    if (before && grew && state.custom) {
      const own = new Set(plan.standards.map(template => template.id))
      const theirs = boundTo(sql, after.id).filter(binding => !own.has(binding.template)).map(binding => binding.pattern)
      plan.lines.push({ text: `Tampilan halaman di ${theirs.join(', ')} sudah diubah di mode lanjutan, jadi isian baru tidak ikut tampil di sana.` })
    }
  }
  return plan
}

const now = () => new Date().toISOString()

/** Publishes `layout` as the template's newest revision, unless it already is, and marks it as Ruang's. */
function writeStandard(sql: SqlStorage, id: string, layout: Node, userId: number) {
  const row = sql.exec<{ revision: number; published_revision: number | null; layout: string }>(
    `SELECT t.revision, t.published_revision, r.layout FROM cms_templates t JOIN cms_template_revisions r ON r.template_id = t.id AND r.revision = t.revision WHERE t.id = ?`, id,
  ).one()
  let revision = row.revision
  if (row.layout !== JSON.stringify(layout) || row.published_revision !== revision) {
    const time = now()
    sql.exec('INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, ++revision, JSON.stringify(layout), 'save', userId, time)
    sql.exec('UPDATE cms_templates SET revision = ?, published_revision = ?, published_at = ?, updated_at = ? WHERE id = ?', revision, revision, time, time, id)
  }
  sql.exec('UPDATE cms_standard_templates SET revision = ? WHERE template_id = ?', revision, id)
}

function createStandard(sql: SqlStorage, definition: Definition, view: View, userId: number): string {
  const base = standardId(definition.id, view)
  let id = base
  for (let n = 2; sql.exec('SELECT 1 FROM cms_templates WHERE id = ?', id).toArray().length; n++) id = `${base}-${n}`
  const time = now()
  sql.exec('INSERT INTO cms_templates (id, type_id, view, revision, published_revision, published_at, created_at, updated_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)', id, definition.id, view, time, time, time)
  const layout = view === 'list' ? standardList(definition) : standardDetail(definition)
  sql.exec('INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES (?, 1, ?, ?, ?, ?)', id, JSON.stringify(layout), 'save', userId, time)
  sql.exec('INSERT INTO cms_standard_templates (template_id, revision) VALUES (?, 1)', id)
  return id
}

const bind = (sql: SqlStorage, pattern: string, template: string, userId: number) => {
  const result = createBinding(sql, pattern, template, userId)
  // The summary checked the address: only a bug lands here, and the transaction undoes everything.
  if ('error' in result) throw new Error(`type pages: ${pattern} refused: ${result.error}`)
}

/** Does what `planPages` said, after the new definition is active. */
export function applyPages(sql: SqlStorage, definition: Definition, plan: PagePlan, userId: number) {
  if (plan.remove) {
    const own = standards(sql, definition.id)
    sql.exec('DELETE FROM cms_bindings WHERE template_id IN (SELECT id FROM cms_templates WHERE type_id = ?)', definition.id)
    // The migration may have added a revision: these were Ruang's when the summary was made.
    for (const id of new Set([...own.map(template => template.id), ...plan.standards.map(template => template.id)])) {
      sql.exec('DELETE FROM cms_templates WHERE id = ?', id)
    }
    removeListFromMenus(sql, definition.id)
    return
  }
  for (const template of plan.standards) writeStandard(sql, template.id, template.layout, userId)
  if (plan.create !== null) {
    bind(sql, `/${plan.create}`, createStandard(sql, definition, 'list', userId), userId)
    bind(sql, `/${plan.create}/${definition.hierarchical ? '*path' : ':slug'}`, createStandard(sql, definition, 'detail', userId), userId)
    sql.exec('DELETE FROM cms_page_redirects WHERE path = ?', `/${plan.create}`)
  }
  const move = plan.move
  if (move) {
    keepOldTypeAddresses(sql, definition.id, { from: `/${move.from}`, to: `/${move.to}` }, () => {
      for (const binding of boundTo(sql, definition.id)) {
        const pattern = binding.view === 'list' ? `/${move.to}` : `/${move.to}/${move.nested ? '*path' : ':slug'}`
        sql.exec('UPDATE cms_bindings SET pattern = ? WHERE id = ?', pattern, binding.id)
      }
    })
  }
}
