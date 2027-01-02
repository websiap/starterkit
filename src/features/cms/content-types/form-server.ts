// The type form in the Durable Object (SPEC §7.6): what a change would do in plain words, and one write that does it.
// A save is the existing dry run and activation of §1. It is refused when the summary it follows is out of date.
import { BUILTIN_TYPES } from '@/features/cms/builtin'
import { fingerprint } from '@/features/cms/migrations/server'
import { activateContentType, activeDefinition, dryRunContentType, getContentType, listContentTypes } from './server'
import { singularOf, type ContentType, type Definition, type DefinitionError, type Field } from './contract'
import { KINDS, type PlanLine, type TypeInfo, type TypePlan, type TypeSave } from './form'

const shippedFields = (id: string) => new Set(BUILTIN_TYPES.find(type => type.id === id)?.fields.map(field => field.name))

export function typeInfo(sql: SqlStorage, id: string): TypeInfo | null {
  const active = activeDefinition(sql, id)
  if (!active) return null
  const shipped = shippedFields(id)
  const filled = sql.exec<{ field: string; entries: number }>(
    `SELECT j.key AS field, count(DISTINCT e.id) AS entries FROM cms_entries e
     JOIN cms_entry_revisions r ON r.entry_id = e.id AND (r.revision = e.revision OR r.revision = e.published_revision), json_each(r.data) j
     WHERE e.type_id = ? GROUP BY j.key`, id,
  ).toArray()
  return {
    definition: active.definition, schemaVersion: active.schemaVersion,
    builtin: shipped.size > 0, locked: active.definition.fields.map(field => field.name).filter(name => shipped.has(name)),
    entries: entryCount(sql, id), filled: Object.fromEntries(filled.map(row => [row.field, row.entries])),
  }
}

const entryCount = (sql: SqlStorage, type: string) => sql.exec<{ total: number }>('SELECT count(*) AS total FROM cms_entries WHERE type_id = ?', type).one().total

const STALE = 'Jenis konten ini sudah diubah orang lain. Muat versi terbaru, lalu ulangi perubahan Anda.'
const MOVED = 'Isi atau jenis ini berubah sejak ringkasan dibuat. Periksa ringkasan yang baru, lalu simpan lagi.'

type Checked = { plan: TypePlan; definition: Definition } | { errors: DefinitionError[] } | { conflict: string }

/** What the form asks beyond a valid definition, in the owner's words. */
function formErrors(sql: SqlStorage, next: Definition, current: Definition | null): DefinitionError[] {
  const errors: DefinitionError[] = []
  const name = next.label.toLowerCase()
  const namesake = listContentTypes(sql).find(type => type.id !== next.id && type.label.toLowerCase() === name)
  if (namesake && current?.label.toLowerCase() !== name) errors.push({ path: 'label', message: `Sudah ada jenis konten bernama “${next.label}”.` })
  const labels = new Set<string>()
  next.fields.forEach((field, index) => {
    const label = field.label.toLowerCase()
    if (labels.has(label)) errors.push({ path: `fields[${index}].label`, message: `Sudah ada isian bernama “${field.label}”.` })
    labels.add(label)
  })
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
  const old = new Map(before.fields.map(field => [field.name, field]))
  const next = new Map(after.fields.map(field => [field.name, field]))
  if (before.label !== after.label) lines.push(`Nama di menu berubah dari “${before.label}” menjadi “${after.label}”.`)
  if (singularOf(before) !== singularOf(after)) lines.push(`Tombol akan berbunyi “Tambah ${singularOf(after)}”.`)
  if (before.titleField !== after.titleField) lines.push(`Judul tiap ${word} sekarang diambil dari “${next.get(after.titleField)!.label}”.`)
  if ((before.hierarchical === true) !== (after.hierarchical === true)) {
    lines.push(after.hierarchical ? `Halaman ${word} bisa ditaruh di bawah halaman ${word} lain.` : `Halaman ${word} tidak lagi bisa bertingkat.`)
  }
  for (const field of before.fields) if (!next.has(field.name)) lines.push(`Isian “${field.label}” dihapus.`)
  for (const field of after.fields) {
    const was = old.get(field.name)
    if (!was) {
      lines.push(`Isian baru “${field.label}” (${KINDS[field.type].label.toLowerCase()}).${entries && !field.required ? ` ${entries} ${word} yang sudah ada belum mengisinya.` : ''}`)
      continue
    }
    const differs = (key: string) => JSON.stringify((was as Record<string, unknown>)[key]) !== JSON.stringify((field as Record<string, unknown>)[key])
    if (was.label !== field.label) lines.push(`“${was.label}” berganti nama menjadi “${field.label}”. Isinya tidak berpindah.`)
    if (was.type !== field.type) lines.push(`“${field.label}” berubah dari ${KINDS[was.type].label.toLowerCase()} menjadi ${KINDS[field.type].label.toLowerCase()}.`)
    if (!was.required && field.required) lines.push(`“${field.label}” menjadi wajib.`)
    if (was.required && !field.required) lines.push(`“${field.label}” tidak wajib lagi.`)
    if (!was.public && field.public) lines.push(`“${field.label}” mulai tampil di situs.`)
    if (was.public && !field.public) lines.push(`“${field.label}” tidak lagi tampil di situs. Isinya tetap tersimpan.`)
    if (differs('showIf')) lines.push(field.showIf ? conditionText(after, field) : `“${field.label}” selalu tampil.`)
    if (differs('help')) lines.push(`Petunjuk “${field.label}” diperbarui.`)
    if (was.type !== field.type) continue
    if (differs('format')) lines.push(field.type === 'integer' && field.format ? `“${field.label}” tampil sebagai rupiah.` : `“${field.label}” tampil sebagai angka biasa.`)
    if (differs('options')) lines.push(`Pilihan “${field.label}” diperbarui.`)
    if (['maxLength', 'min', 'max', 'default', 'target', 'onDelete'].some(differs)) lines.push(`Batas atau isi awal “${field.label}” diperbarui.`)
  }
  const order = (from: Definition, other: Map<string, Field>) => from.fields.map(field => field.name).filter(name => other.has(name)).join()
  if (order(before, next) !== order(after, old)) lines.push('Urutan isian di formulir berubah.')
  return (lines.length ? lines : ['Tidak ada yang berubah.']).map(text => ({ text }))
}

/** The state a summary is made from: anything in it that changes makes the summary out of date. */
function tokenOf(sql: SqlStorage, definition: Definition, schemaVersion: number): string {
  const entries = sql.exec<{ id: number; revision: number; published_revision: number | null }>(
    'SELECT id, revision, published_revision FROM cms_entries WHERE type_id = ? ORDER BY id', definition.id,
  ).toArray()
  const templates = sql.exec<{ id: string; revision: number; published_revision: number | null }>(
    'SELECT id, revision, published_revision FROM cms_templates ORDER BY id',
  ).toArray()
  return fingerprint([
    schemaVersion, JSON.stringify(definition),
    ...entries.map(e => `e${e.id}:${e.revision}:${e.published_revision}`),
    ...templates.map(t => `t${t.id}:${t.revision}:${t.published_revision}`),
  ].join('|'))
}

/** The summary of a save. Writes nothing. */
export function planType(sql: SqlStorage, save: TypeSave): Checked {
  const parsed = dryRunContentType(sql, save.definition)
  if ('errors' in parsed) return parsed
  const { definition, dryRun } = parsed
  const active = activeDefinition(sql, definition.id)
  if ((active?.schemaVersion ?? 0) !== save.schemaVersion) return { conflict: STALE }
  const errors = formErrors(sql, definition, active?.definition ?? null)
  if (errors.length) return { errors }

  const token = tokenOf(sql, definition, save.schemaVersion)
  if (!active) {
    const lines = [{ text: `Jenis konten baru “${definition.label}” dengan ${definition.fields.length} isian.` }]
    return { definition, plan: { token, isNew: true, lines, blocked: [], entries: 0 } }
  }
  const entries = entryCount(sql, definition.id)
  const blocked = dryRun.conflicts.map(conflict => {
    if (conflict.templates) return 'Halaman situs jenis ini masih memakai isian yang berubah.'
    if (!conflict.field) return `${conflict.entries.length} ${singularOf(active.definition)} masih berada di bawah halaman lain. Keluarkan dulu dari induknya.`
    const field = definition.fields.find(field => field.name === conflict.field) ?? active.definition.fields.find(field => field.name === conflict.field)
    return `Isian “${field?.label ?? conflict.field}” belum bisa diubah begitu: ${conflict.entries.length} ${singularOf(active.definition)} yang sudah ada tidak cocok.`
  })
  return { definition, plan: { token, isNew: false, lines: describe(active.definition, definition, entries), blocked, entries } }
}

export type SaveResult = { type: ContentType; isNew: boolean } | { errors: DefinitionError[] } | { conflict: string } | { blocked: string }

/** Does what the summary with `save.token` said, in this call (one transaction), or nothing. */
export function saveType(sql: SqlStorage, save: TypeSave, userId: number): SaveResult {
  const checked = planType(sql, save)
  if (!('plan' in checked)) return checked
  const { plan, definition } = checked
  if (plan.token !== save.token) return { conflict: MOVED }
  if (plan.blocked.length) return { blocked: plan.blocked[0]! }
  const result = activateContentType(sql, definition, save.schemaVersion, userId)
  // The summary was made from this state, so nothing but a bug lands here: fail, and the transaction undoes everything.
  if (!('type' in result)) throw new Error(`type save: activation refused ${definition.id}`)
  return { type: getContentType(sql, definition.id)!, isNew: plan.isNew }
}
