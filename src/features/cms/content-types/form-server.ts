// The type form in the Durable Object (SPEC §7.6): what a change would do in plain words, and one write that does it.
// A save is the existing dry run and activation of §1. It is refused when the summary it follows is out of date.
import { BUILTIN_TYPES } from '@/features/cms/builtin'
import { typeDeletion } from './remove'
import { quotedTitle } from '@/features/cms/entries/names'
import { converterFor, MIGRATION_LIMITS, type MigrationDocument, type Operation } from '@/features/cms/migrations/contract'
import { activatePrepared, fingerprint, prepare, questionPath, type Prepared } from '@/features/cms/migrations/server'
import { listBindings } from '@/features/cms/templates/server'
import type { Node } from '@/features/cms/templates/contract'
import type { RenderInput } from '@/features/cms/templates/server'
import { standardDetail, standardList } from '@/features/cms/templates/standard'
import { siteFrame } from '@/features/cms/site/server'
import type { EntryData } from '@/features/cms/entries/contract'
import { publicSettings } from '@/features/settings/read'
import { applyPages, pagesState, planPages, type PagePlan } from '@/features/cms/templates/type-pages'
import { activateContentType, activeDefinition, dryRunContentType, getContentType, listContentTypes } from './server'
import {
  LIMITS, allFields, fieldAt, fieldPath, isContainer, isShown, parentPath, parseDefinition, pathLabel, placeOf, publicData, rupiah, singularOf, valueAt,
  type ContentType, type Definition, type DefinitionConflict, type DefinitionError, type Field, isRelation,
} from './contract'
import { KINDS, pagesMark, type WantedPages, type PlanLine, type PlanRow, type TypeAnswers, type TypeInfo, type TypePlan, type TypeQuestion, type TypeSave, LISTED_ROWS, QUESTION_LIMIT } from './form'

const shippedFields = (id: string) => new Set(BUILTIN_TYPES.find(type => type.id === id)?.fields.map(field => field.name))

export function typeInfo(sql: SqlStorage, id: string): TypeInfo | null {
  const active = activeDefinition(sql, id)
  if (!active) return null
  const shipped = shippedFields(id)
  return {
    definition: active.definition, schemaVersion: active.schemaVersion,
    builtin: shipped.size > 0, locked: active.definition.fields.map(field => field.name).filter(name => shipped.has(name)),
    entries: entryCount(sql, id), filled: filledCounts(sql, id),
    large: entryCount(sql, id) > MIGRATION_LIMITS.entries || textLength(sql, id) > MIGRATION_LIMITS.textLength,
    pages: pagesState(sql, id, active.definition.label),
    deletion: typeDeletion(sql, active.definition),
  }
}

/** Characters of the stored values of a type's entries, or of some of them: their draft and published versions. */
const textLength = (sql: SqlStorage, type: string, ids?: number[]) => sql.exec<{ total: number | null }>(
  `SELECT sum(length(r.data)) AS total FROM cms_entries e
   JOIN cms_entry_revisions r ON r.entry_id = e.id AND (r.revision = e.revision OR r.revision = e.published_revision)
   WHERE e.type_id = ?1 ${ids ? 'AND e.id IN (SELECT value FROM json_each(?2))' : ''}`, type, ...(ids ? [JSON.stringify(ids)] : []),
).one().total ?? 0

/** Adds the names of the fields `value` holds something in: `varian`, `varian.harga`. */
function filledNames(value: unknown, prefix: string, into: Set<string>) {
  if (Array.isArray(value)) { for (const row of value) filledNames(row, prefix, into) }
  else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      if (inner === '' || inner === null) continue
      into.add(prefix + key)
      filledNames(inner, `${prefix}${key}.`, into)
    }
  }
}

/** Per field, sub-fields by path, the entries that hold a value in their draft or published version. */
function filledCounts(sql: SqlStorage, type: string): Record<string, number> {
  const entries = new Map<string, Set<number>>()
  // One revision at a time: a large type's values do not all sit in memory.
  for (const row of sql.exec<{ id: number; data: string }>(
    `SELECT e.id, r.data FROM cms_entries e
     JOIN cms_entry_revisions r ON r.entry_id = e.id AND (r.revision = e.revision OR r.revision = e.published_revision) WHERE e.type_id = ?`, type,
  )) {
    const names = new Set<string>()
    filledNames(JSON.parse(row.data), '', names)
    for (const name of names) entries.set(name, (entries.get(name) ?? new Set()).add(row.id))
  }
  return Object.fromEntries([...entries].map(([name, ids]) => [name, ids.size]))
}

const entryCount = (sql: SqlStorage, type: string) => sql.exec<{ total: number }>('SELECT count(*) AS total FROM cms_entries WHERE type_id = ?', type).one().total

const STALE = 'Jenis konten ini sudah diubah orang lain. Muat versi terbaru, lalu ulangi perubahan Anda.'
const MOVED = 'Isi atau jenis ini berubah sejak ringkasan dibuat. Periksa ringkasan yang baru, lalu simpan lagi.'
const UNASKED = 'Ada jawaban untuk isian yang tidak ditanyakan ringkasan. Muat ulang halaman ini, lalu coba lagi.'

/** A change the entries or templates must follow: the migration document it becomes, and its dry run. */
type Change = { document: MigrationDocument; prepared: Prepared }
type Checked = { plan: TypePlan; definition: Definition; pages: PagePlan; change?: Change } | { errors: DefinitionError[] } | { conflict: string }

/** What the form asks beyond a valid definition, in the owner's words. */
function formErrors(sql: SqlStorage, next: Definition, current: Definition | null): DefinitionError[] {
  const errors: DefinitionError[] = []
  const name = next.label.toLowerCase()
  const namesake = listContentTypes(sql).find(type => type.id !== next.id && type.label.toLowerCase() === name)
  if (namesake && current?.label.toLowerCase() !== name) errors.push({ path: 'label', message: `Sudah ada jenis konten bernama “${next.label}”.` })
  const unique = (fields: Field[], path: string) => {
    const labels = new Set<string>()
    fields.forEach((field, index) => {
      const label = field.label.toLowerCase()
      if (labels.has(label)) errors.push({ path: `${path}[${index}].label`, message: `Sudah ada isian bernama “${field.label}”.` })
      labels.add(label)
      if (isContainer(field)) unique(field.fields, `${path}[${index}].fields`)
    })
  }
  unique(next.fields, 'fields')
  if (current) errors.push(...builtinErrors(current, next))
  return errors
}

/** The shipped part of a built-in type stays: only labels, help texts, and the order of fields may change. */
function builtinErrors(current: Definition, next: Definition): DefinitionError[] {
  const shipped = shippedFields(current.id)
  if (!shipped.size) return []
  const errors: DefinitionError[] = []
  const fixed = (definition: Definition) => JSON.stringify([definition.label, definition.singular, definition.titleField, definition.hierarchical === true])
  if (fixed(current) !== fixed(next)) errors.push({ path: '$', message: 'Ini jenis bawaan: nama, sebutan, isian judul, dan susunan halamannya tetap.' })
  const rules = ({ label: _, help: __, ...rest }: Field) => JSON.stringify(Object.entries(rest).sort())
  for (const field of current.fields) {
    if (!shipped.has(field.name)) continue
    const now = next.fields.find(candidate => candidate.name === field.name)
    if (!now || rules(now) !== rules(field)) errors.push({ path: `fields.${field.name}`, message: `“${field.label}” adalah isian bawaan: tidak bisa dihapus, dan jenis serta aturannya tetap.` })
  }
  return errors
}

const conditionText = (definition: Definition, field: Field) => {
  const source = definition.fields.find(candidate => candidate.name === field.showIf!.field)!
  const value = field.showIf!.value
  return `“${field.label}” hanya tampil kalau “${source.label}” berisi “${value === true ? 'Ya' : value === false ? 'Tidak' : value}”.`
}

/** What changes, in plain words. `entries` is how many the type has. */
function describe(before: Definition, after: Definition, entries: number): PlanLine[] {
  const lines: string[] = []
  const word = singularOf(before)
  const next = new Map(after.fields.map(field => [field.name, field]))
  if (before.label !== after.label) lines.push(`Nama di menu berubah dari “${before.label}” menjadi “${after.label}”.`)
  if (singularOf(before) !== singularOf(after)) lines.push(`Tombol akan berbunyi “Tambah ${singularOf(after)}”.`)
  if (before.titleField !== after.titleField) lines.push(`Judul tiap ${word} sekarang diambil dari “${next.get(after.titleField)!.label}”.`)
  if ((before.hierarchical === true) !== (after.hierarchical === true)) {
    lines.push(after.hierarchical ? `Halaman ${word} bisa ditaruh di bawah halaman ${word} lain.` : `Halaman ${word} tidak lagi bisa bertingkat.`)
  }
  /** The lines of one level: the entry's fields, or those of a group or a row, named with what is around them. */
  const compare = (were: Field[], are: Field[], within: string) => {
    const old = new Map(were.map(field => [field.name, field]))
    const next = new Map(are.map(field => [field.name, field]))
    for (const field of were) if (!next.has(field.name)) lines.push(`Isian “${within}${field.label}” dihapus.`)
    for (const field of are) {
      const was = old.get(field.name)
      const label = `${within}${field.label}`
      if (!was) {
        lines.push(`Isian baru “${label}” (${KINDS[field.type].label.toLowerCase()}).${entries && !within && !field.required ? ` ${entries} ${word} yang sudah ada belum mengisinya.` : ''}`)
        continue
      }
      const differs = (key: string) => JSON.stringify((was as Record<string, unknown>)[key]) !== JSON.stringify((field as Record<string, unknown>)[key])
      if (was.label !== field.label) lines.push(`“${within}${was.label}” berganti nama menjadi “${field.label}”. Isinya tidak berpindah.`)
      if (was.type !== field.type) lines.push(`“${label}” berubah dari ${KINDS[was.type].label.toLowerCase()} menjadi ${KINDS[field.type].label.toLowerCase()}.`)
      if (!was.required && field.required) lines.push(`“${label}” menjadi wajib.`)
      if (was.required && !field.required) lines.push(`“${label}” tidak wajib lagi.`)
      if (!was.public && field.public) lines.push(`“${label}” mulai tampil di situs.`)
      if (was.public && !field.public) lines.push(`“${label}” tidak lagi tampil di situs. Isinya tetap tersimpan.`)
      if (differs('showIf')) lines.push(field.showIf ? conditionText(after, field) : `“${label}” selalu tampil.`)
      if (differs('help')) lines.push(`Petunjuk “${label}” diperbarui.`)
      if (was.type !== field.type) continue
      if (differs('format')) lines.push(field.type === 'integer' && field.format ? `“${label}” tampil sebagai rupiah.` : `“${label}” tampil sebagai angka biasa.`)
      if (differs('options')) lines.push(`Pilihan “${label}” diperbarui.`)
      if (['maxLength', 'min', 'max', 'default', 'target', 'onDelete'].some(differs)) lines.push(`Batas atau isi awal “${label}” diperbarui.`)
      if (isContainer(field) && isContainer(was)) {
        if (differs('singular') && field.type === 'repeater') lines.push(`Tombol di “${label}” akan berbunyi “Tambah ${(field.singular ?? field.label).toLowerCase()}”.`)
        compare(was.fields, field.fields, `${label} › `)
      }
    }
    const order = (fields: Field[], other: Map<string, Field>) => fields.map(field => field.name).filter(name => other.has(name)).join()
    if (order(were, next) !== order(are, old)) lines.push(within ? `Urutan isian di “${within.slice(0, -3)}” berubah.` : 'Urutan isian di formulir berubah.')
  }
  compare(before.fields, after.fields, '')
  return (lines.length ? lines : ['Tidak ada yang berubah.']).map(text => ({ text }))
}

/** The state a summary is made from: anything in it that changes makes the summary out of date. */
function tokenOf(sql: SqlStorage, { definition, schemaVersion, pages }: { definition: Definition; schemaVersion: number; pages: WantedPages | undefined }): string {
  const entries = sql.exec<{ id: number; revision: number; published_revision: number | null }>(
    'SELECT id, revision, published_revision FROM cms_entries WHERE type_id = ? ORDER BY id', definition.id,
  ).toArray()
  const templates = sql.exec<{ id: string; revision: number; published_revision: number | null }>(
    'SELECT id, revision, published_revision FROM cms_templates ORDER BY id',
  ).toArray()
  // The addresses, menus, and home page the summary speaks of.
  const site = sql.exec<{ value: string }>('SELECT value FROM cms_site ORDER BY key').toArray()
  return fingerprint([
    schemaVersion, JSON.stringify(definition),
    // The pages asked for, so a save cannot swap in others: left out, none, or an address.
    `p${pages === undefined ? '' : JSON.stringify(pages)}`,
    ...listBindings(sql).map(b => `b${b.pattern}:${b.template}`),
    ...site.map(row => row.value),
    ...entries.map(e => `e${e.id}:${e.revision}:${e.published_revision}`),
    ...templates.map(t => `t${t.id}:${t.revision}:${t.published_revision}`),
  ].join('|'))
}

export type Preview = { plan: TypePlan } | { errors: DefinitionError[] } | { conflict: string }

/** The summary of a save. Writes nothing. The writes it was made from stay in here: they can be many megabytes. */
export function previewType(sql: SqlStorage, save: TypeSave): Preview {
  const checked = planType(sql, save)
  return 'plan' in checked ? { plan: checked.plan } : checked
}

function planType(sql: SqlStorage, save: TypeSave): Checked {
  const parsed = dryRunContentType(sql, save.definition)
  if ('errors' in parsed) return parsed
  const { definition, dryRun } = parsed
  const active = activeDefinition(sql, definition.id)
  if ((active?.schemaVersion ?? 0) !== save.schemaVersion) return { conflict: STALE }
  const errors = formErrors(sql, definition, active?.definition ?? null)
  if (errors.length) return { errors }
  if (active && save.pages !== undefined && save.pagesWere !== undefined && save.pagesWere !== pagesMark(pagesState(sql, definition.id, active.definition.label))) {
    return { conflict: STALE }
  }

  const published = sql.exec<{ total: number }>('SELECT count(*) AS total FROM cms_entries WHERE type_id = ? AND published_revision IS NOT NULL', definition.id).one().total
  const pages = planPages(sql, active?.definition ?? null, definition, save.pages, published)
  if ('errors' in pages) return pages
  const token = tokenOf(sql, { definition, schemaVersion: save.schemaVersion, pages: save.pages })
  if (!active) {
    const lines = [{ text: `Jenis konten baru “${definition.label}” dengan ${definition.fields.length} isian.` }, ...pages.lines]
    return { definition, pages, plan: { token, isNew: true, lines, blocked: pages.blocked, questions: [], entries: 0 } }
  }
  const before = active.definition
  const entries = entryCount(sql, definition.id)
  const said = describe(before, definition, entries).filter(line => !pages.lines.length || line.text !== 'Tidak ada yang berubah.')
  const plan: TypePlan = { token, isNew: false, lines: [...said, ...pages.lines], blocked: [...pages.blocked], questions: [], entries }
  // Nothing stored has to change: the compatible activation of §1 is all it takes.
  if (!dryRun.conflicts.length) return { definition, pages, plan }

  plan.blocked.push(...impossible(sql, before, definition, dryRun.conflicts))
  if (plan.blocked.length) return { definition, pages, plan }

  const standards = Object.fromEntries(pages.standards.map(template => [template.id, template.layout]))
  const change = changeFor(sql, before, definition, save.schemaVersion, save.values ?? {}, standards)
  if (change.prepared.unasked) return { conflict: UNASKED }
  const word = singularOf(before)
  // Failures that no answer can fix.
  for (const failure of change.prepared.dryRun.failures) {
    if (failure.entry !== null && failure.field && fieldAt(definition, fieldPath(failure.field))) continue
    plan.blocked.push(failure.template ? stillShows(sql, failure.template) : `Perubahan ini belum bisa disimpan: ${failure.message}`)
  }
  plan.blocked = [...new Set(plan.blocked)]
  if (plan.blocked.length) return { definition, pages, plan }

  const questions = questionsOf(sql, definition, change.prepared)
  // Counted without the answers, so that answering some of them does not get past the limit.
  const all = Object.keys(save.values ?? {}).length
    ? questionsOf(sql, definition, changeFor(sql, before, definition, save.schemaVersion, {}, standards).prepared)
    : questions
  if (all.length > QUESTION_LIMIT) {
    plan.blocked.push(tooMany(definition, all, word))
    return { definition, pages, plan }
  }
  plan.questions = questions
  const detail = effects(sql, before, definition, change.prepared, plan.questions)
  const touched = new Set([...change.prepared.dryRun.entries.map(entry => entry.id), ...plan.questions.map(question => question.entry)])
  // A removed field that loses values is told with its entries, in place of the plain line.
  const named = new Set(detail.removed.map(name => `Isian “${pathLabel(before, name)}” dihapus.`))
  plan.lines = [
    ...plan.lines.filter(line => !named.has(line.text) && line.text !== 'Tidak ada yang berubah.'),
    ...detail.lines,
    ...(touched.size ? [{ text: `${touched.size} ${word} yang sudah ada ikut disesuaikan. Yang terbit tetap terbit.` }] : []),
  ]
  return { definition, pages, plan, change }
}

/** A page the advanced screens changed that still shows what this change takes away. */
function stillShows(sql: SqlStorage, template: string): string {
  const where = listBindings(sql).filter(binding => binding.template === template).map(binding => binding.pattern).join(', ')
  return `Tampilan ${where ? `halaman di ${where}` : `“${template}”`}, yang diubah di mode lanjutan, masih memakai isian yang berubah. Ubah tampilan itu dulu.`
}

/** What neither the form nor an answer can do. Found before the dry run, which reads every entry. */
function impossible(sql: SqlStorage, before: Definition, after: Definition, conflicts: DefinitionConflict[]): string[] {
  const word = singularOf(before)
  const blocked: string[] = []
  const nested = before.hierarchical && !after.hierarchical ? conflicts.find(conflict => !conflict.field && !conflict.templates) : undefined
  if (nested) blocked.push(`${nested.entries.length} ${word} masih berada di bawah halaman lain. Keluarkan dulu dari induknya.`)
  const filled = filledCounts(sql, before.id)
  for (const { field, name } of allFields(before.fields)) {
    const now = fieldAt(after, name)
    if (!now || now.type === field.type || converterFor(field.type, now.type) || !filled[name]) continue
    blocked.push(`“${pathLabel(before, name)}” tidak bisa diubah menjadi ${KINDS[now.type].label.toLowerCase()} karena sudah ada isinya. Hapus isian itu, lalu buat isian baru.`)
  }
  const affected = [...new Set(conflicts.flatMap(conflict => conflict.entries))]
  if (affected.length > MIGRATION_LIMITS.entries) {
    blocked.push(`Perubahan ini menyentuh ${affected.length.toLocaleString('id-ID')} ${word}, terlalu banyak untuk disimpan sekaligus (paling banyak ${MIGRATION_LIMITS.entries.toLocaleString('id-ID')}).`)
  } else if (textLength(sql, before.id, affected) > MIGRATION_LIMITS.textLength) {
    blocked.push(`Isi ${affected.length.toLocaleString('id-ID')} ${word} yang ikut berubah terlalu besar untuk disimpan sekaligus.`)
  }
  return blocked
}

/** The migration that does what the form changed (SPEC §1). */
function changeFor(
  sql: SqlStorage, before: Definition, after: Definition, schemaVersion: number, values: TypeAnswers, templates: Record<string, Node>,
): Change {
  const operations: Operation[] = []
  const required: Operation[] = []
  // A kind without a converter reaches here only while empty: planned as if the field always had the new kind.
  const compare = (were: Field[], are: Field[], within: string): Field[] => {
    const old = new Map(were.map(field => [field.name, field]))
    const next = new Map(are.map(field => [field.name, field]))
    for (const field of are) {
      const initial = 'default' in field ? field.default : undefined
      if (field.required && !old.get(field.name)?.required) required.push({ op: 'require', field: within + field.name, ...(initial !== undefined ? { default: initial } : {}) })
    }
    return were.map(field => {
      const name = within + field.name
      const now = next.get(field.name)
      if (!now) operations.push({ op: 'remove', field: name })
      else if (now.type !== field.type) {
        const convert = converterFor(field.type, now.type)
        if (convert) operations.push({ op: 'changeType', field: name, to: now.type, convert })
        else return now
      } else if (isContainer(field) && isContainer(now)) return { ...field, fields: compare(field.fields, now.fields, `${name}.`) }
      return field
    })
  }
  const planned = { ...before, fields: compare(before.fields, after.fields, '') }
  operations.push(...required)
  const document: MigrationDocument = { formatVersion: 1, type: after.id, baseSchemaVersion: schemaVersion, definition: after, operations, values, templates }
  return { document, prepared: prepare(sql, { id: 0, revision: 1 }, document, planned, true) }
}

const quote = (text: string) => `“${text.length > 80 ? `${text.slice(0, 79)}…` : text}”`

/** A stored value as the owner reads it. */
function shown(sql: SqlStorage, field: Field, value: unknown): string {
  if (Array.isArray(value)) return field.type === 'relations'
    ? value.length > 3 ? `${value.length} pilihan` : value.map(id => shown(sql, { ...field, type: 'relation' }, id)).join(', ')
    : `${value.length} gambar`
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  if (typeof value === 'number') {
    if (field.type === 'image') return 'gambar'
    if (!isRelation(field)) return field.type === 'integer' && field.format ? rupiah(value) : value.toLocaleString('id-ID')
    const target = activeDefinition(sql, field.target)
    return target ? quotedTitle(sql, target.definition.titleField, value) : 'pilihan lama'
  }
  return quote(String(value))
}

type EntryRow = { id: number; revision: number; published_revision: number | null; slug: string; draft: string; published: string | null }
const entryRow = (sql: SqlStorage, id: number) => sql.exec<EntryRow>(
  `SELECT e.id, e.revision, e.published_revision, d.slug, d.data AS draft, p.data AS published FROM cms_entries e
   JOIN cms_entry_revisions d ON d.entry_id = e.id AND d.revision = e.revision
   LEFT JOIN cms_entry_revisions p ON p.entry_id = e.id AND p.revision = e.published_revision WHERE e.id = ?`, id,
).one()

/** The entry, and the row or group the value is in: “Kopi Gayo, Varian 2”. */
const placed = (title: string, definition: Definition, path: string) => [title, placeOf(definition, path)].filter(Boolean).join(', ')

/** Why so many values cannot be asked for one by one, and what the owner can do instead. */
function tooMany(after: Definition, questions: TypeQuestion[], word: string): string {
  const count = (n: number) => n.toLocaleString('id-ID')
  const names = [...new Set(questions.map(question => `“${pathLabel(after, fieldPath(question.field))}”`))]
  const named = `isian ${names.slice(0, 3).join(', ')}${names.length > 3 ? ', dan lainnya' : ''}`
  const where = `di ${count(new Set(questions.map(question => question.entry)).size)} ${word}`
  if (questions.every(question => question.raw === '')) {
    return `${count(questions.length)} isian kosong ${where} harus diisi (${named}). Paling banyak ${QUESTION_LIMIT} yang bisa diisi sekaligus. Simpan dulu tanpa centang “Wajib diisi”, isi nilainya di tiap ${word}, lalu jadikan wajib.`
  }
  return `${count(questions.length)} nilai ${where} tidak bisa diubah otomatis (${named}). Paling banyak ${QUESTION_LIMIT} yang bisa dijawab sekaligus. Perbaiki dulu nilainya di tiap ${word}, lalu simpan lagi. Atau tambahkan isian baru dan biarkan isian lama apa adanya.`
}

/** The values the dry run could not carry over: one question per entry, version, and value. */
function questionsOf(sql: SqlStorage, after: Definition, prepared: Prepared): TypeQuestion[] {
  const rows = new Map<number, EntryRow>()
  const questions = new Map<string, TypeQuestion>()
  for (const failure of prepared.dryRun.failures) {
    const { entry, field: path, which } = failure
    if (entry === null || !path || !which) continue
    if (!rows.has(entry)) rows.set(entry, entryRow(sql, entry))
    const row = rows.get(entry)!
    const version = row.published_revision === row.revision ? 'both' : which
    const asked = questionPath(after, path)
    const key = `${entry} ${version} ${asked}`
    if (questions.has(key)) continue
    const stored = JSON.parse(which === 'published' ? row.published! : row.draft) as Record<string, unknown>
    const draft = JSON.parse(row.draft) as Record<string, unknown>
    const field = fieldAt(after, fieldPath(asked))!
    const raw = valueAt(stored, asked)
    const title = draft[after.titleField]
    questions.set(key, {
      entry, which: version, field: asked, title: placed(typeof title === 'string' && title ? title : row.slug, after, asked),
      raw: raw === undefined || raw === '' ? '' : typeof raw === 'string' ? quote(raw) : shown(sql, field, raw),
      problem: failure.message.replace(' Isi nilainya di values.', ''),
    })
  }
  return [...questions.values()]
}

/** What the change does to stored values, by entry title: what disappears, what is converted, what is filled in. */
function effects(sql: SqlStorage, before: Definition, after: Definition, prepared: Prepared, questions: TypeQuestion[]) {
  const word = singularOf(before)
  const asked = new Set(questions.map(question => `${question.entry} ${question.field}`))
  type Group = { rows: PlanRow[]; entries: Set<number> }
  const groups = { removed: new Map<string, Group>(), converted: new Map<string, Group>(), filled: new Map<string, Group>() }
  for (const entry of prepared.dryRun.entries) {
    for (const revision of entry.revisions) {
      for (const change of revision.changes) {
        const name = fieldPath(change.field)
        const was = fieldAt(before, name)
        const now = fieldAt(after, name)
        const empty = (value: unknown) => value === null || value === ''
        const kind = !now ? (empty(change.before) ? null : 'removed')
          : empty(change.before) ? (empty(change.after) ? null : 'filled')
            : empty(change.after) ? (asked.has(`${entry.id} ${change.field}`) ? null : 'removed') : 'converted'
        if (!kind) continue
        const group = groups[kind].get(name) ?? { rows: [], entries: new Set<number>() }
        group.entries.add(entry.id)
        group.rows.push({
          title: placed(entry.title, now ? after : before, change.field), from: empty(change.before) ? '' : shown(sql, was ?? now!, change.before),
          to: empty(change.after) ? '' : shown(sql, now ?? was!, change.after),
          ...(revision.which === 'both' ? {} : { which: revision.which }),
        })
        groups[kind].set(name, group)
      }
    }
  }
  const label = (name: string) => pathLabel(after, name) ?? pathLabel(before, name)!
  const kept = (name: string) => !!fieldAt(after, name)
  const lines: PlanLine[] = [
    ...[...groups.removed].map(([name, group]) => ({
      text: kept(name) ? `Isi “${label(name)}” dikosongkan pada ${group.entries.size} ${word}:` : `Isian “${label(name)}” dihapus. Isinya hilang dari ${group.entries.size} ${word}:`,
      rows: group.rows,
    })),
    ...[...groups.converted].map(([name, group]) => ({ text: `Diubah otomatis di “${label(name)}” (${group.entries.size} ${word}):`, rows: group.rows })),
    ...[...groups.filled].map(([name, group]) => ({ text: `“${label(name)}” diisi otomatis pada ${group.entries.size} ${word} yang belum mengisinya:`, rows: group.rows })),
  ]
  // Values in rows can be a hundred times the entries: list what a screen can hold.
  for (const line of lines) {
    const rows = line.rows!
    if (rows.length > LISTED_ROWS) { line.more = rows.length - LISTED_ROWS; line.rows = rows.slice(0, LISTED_ROWS) }
  }
  // A gone group or list is said once, not sub-field by sub-field.
  return { lines, removed: [...groups.removed.keys()].filter(name => !kept(name) && (!parentPath(name) || kept(parentPath(name)))) }
}

export type SaveResult = { type: ContentType; isNew: boolean } | { errors: DefinitionError[] } | { conflict: string } | { blocked: string } | { questions: TypeQuestion[] }

/** Does what the summary with `save.token` said, in this call (one transaction), or nothing. */
export function saveType(sql: SqlStorage, save: TypeSave, userId: number): SaveResult {
  const checked = planType(sql, save)
  if (!('plan' in checked)) return checked
  const { plan, definition, pages, change } = checked
  if (plan.token !== save.token) return { conflict: MOVED }
  if (plan.blocked.length) return { blocked: plan.blocked[0]! }
  if (plan.questions.length) return { questions: plan.questions }
  if (change) activatePrepared(sql, change.document, change.prepared, userId)
  else {
    const result = activateContentType(sql, definition, save.schemaVersion, userId)
    // The summary was made from this state, so nothing but a bug lands here: fail, and the transaction undoes everything.
    if (!('type' in result)) throw new Error(`type save: activation refused ${definition.id}`)
  }
  applyPages(sql, definition, pages, userId)
  return { type: getContentType(sql, definition.id)!, isNew: plan.isNew }
}

export type PageSample = { definition: unknown; view: 'list' | 'detail'; values: Record<string, unknown> }

/** The standard page of a type as the form now has it, drawn with what was typed in the form's preview. Writes nothing. */
export function samplePage(sql: SqlStorage, sample: PageSample): (RenderInput & { settings: Record<string, unknown> }) | { errors: DefinitionError[] } {
  const parsed = parseDefinition(sample.definition)
  if ('errors' in parsed) return parsed
  const { definition } = parsed
  // Private and hidden values never reach a visitor's page, so not its preview either.
  const given = publicData(definition, sample.values as EntryData) as Record<string, unknown>
  const titled = given[definition.titleField]
  const name = typeof titled === 'string' && titled ? titled : `Contoh ${singularOf(definition)}`
  const picture = (id: unknown) => ({ url: `/api/admin/media/${id}/file`, alt: name })
  /** What was typed, with samples where nothing was: one row for a list of rows. */
  const drawn = (fields: Field[], typed: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const field of fields) {
      if (!field.public) continue
      const value = typed[field.name] === '' ? undefined : typed[field.name]
      if (field.type === 'image') out[field.name] = typeof value === 'number' ? picture(value) : undefined
      else if (field.type === 'gallery') out[field.name] = Array.isArray(value) ? value.filter(id => typeof id === 'number').map(id => ({ image: picture(id) })) : undefined
      else if (field.type === 'group') out[field.name] = drawn(field.fields, (value ?? {}) as Record<string, unknown>)
      else if (field.type === 'repeater') out[field.name] = (Array.isArray(value) ? value as Record<string, unknown>[] : [{}]).slice(0, LIMITS.rows).map(row => drawn(field.fields, row))
      else if (field.type === 'relation') out[field.name] = { text: 'Contoh pilihan', url: '#' }
      else if (field.type === 'relations') out[field.name] = [{ entry: { text: 'Contoh pilihan', url: '#' } }]
      else if (field.type === 'link') out[field.name] = value ?? 'https://contoh.id'
      else if (field.type === 'email') out[field.name] = value ?? 'halo@contoh.id'
      else if (field.type === 'boolean') out[field.name] = value ?? true
      else if (field.type === 'integer') out[field.name] = value ?? 25_000
      else if (field.type === 'date') out[field.name] = value ?? '2026-01-31'
      else if (field.type === 'select') out[field.name] = value ?? field.options[0]
      else out[field.name] = value ?? (field.name === definition.titleField ? name : `Contoh ${field.label.toLowerCase()}.`)
    }
    return out
  }
  const shownFields = definition.fields.filter(field => isShown(field, sample.values as EntryData))
  const record: Record<string, unknown> = { url: '#', published_at: '2026-01-31', ...drawn(shownFields, given) }
  const list = sample.view === 'list'
  return {
    layout: list ? standardList(definition) : standardDetail(definition), view: sample.view, mode: 'preview', title: list ? definition.label : name,
    data: list ? { items: [record, record, record] } : { entry: { ...record, ancestors: [], children: [] }, related: {}, list: { url: '#' } },
    site: siteFrame(sql), settings: publicSettings(sql) as Record<string, unknown>,
  }
}
