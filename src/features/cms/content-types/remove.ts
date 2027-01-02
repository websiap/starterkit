// Deleting a content type (SPEC §7.6): with its pages, migrations, and definition history in one write, or refused with
// every reason named. Media files stay. Runs inside the Durable Object.
import { BUILTIN_IDS, type TypeDeletion } from './form'
import { allFields, singularOf, type Definition, isRelation } from './contract'
import { activeDefinition, activeDefinitions } from './server'
import { storedHome, typeInMenus } from '@/features/cms/site/server'
import { listBindings } from '@/features/cms/templates/server'
import { standards } from '@/features/cms/templates/type-pages'

export function typeDeletion(sql: SqlStorage, definition: Definition): TypeDeletion {
  const { id } = definition
  if (BUILTIN_IDS.includes(id)) return { blocked: ['Jenis bawaan tidak bisa dihapus.'], removes: [] }
  const word = singularOf(definition)
  const blocked: string[] = []

  const entries = sql.exec<{ total: number }>('SELECT count(*) AS total FROM cms_entries WHERE type_id = ?', id).one().total
  if (entries) blocked.push(`Masih ada ${entries.toLocaleString('id-ID')} ${word}. Hapus dulu isinya.`)
  if (typeInMenus(sql, id)) blocked.push('Menu di situs masih menautkan daftarnya. Hapus tautan itu di layar Menu.')
  const bindings = listBindings(sql)
  const home = storedHome(sql)
  // Without a saved home page, a list at `/` is the home page.
  const isHome = home ? home.kind === 'list' && home.type === id : bindings.some(binding => binding.pattern === '/' && binding.type === id)
  if (isHome) blocked.push('Halaman beranda menampilkan daftarnya. Pilih beranda lain dulu.')
  for (const other of activeDefinitions(sql)) {
    const field = other.id !== id && [...allFields(other.fields)].map(found => found.field).find(field => isRelation(field) && field.target === id)
    if (field) blocked.push(`Jenis “${other.label}” masih mengambil pilihan dari sini (isian “${field.label}”). Hapus isian itu dulu.`)
  }

  // Pages of other types that list these entries under theirs.
  const listing = sql.exec<{ id: string }>(
    `SELECT DISTINCT t.id FROM cms_templates t JOIN cms_template_revisions r ON r.template_id = t.id AND r.revision IN (t.revision, t.published_revision)
     WHERE t.type_id <> ?1 AND r.layout LIKE '%"related.' || ?1 || '.%'`, id,
  ).toArray().map(row => row.id)
  for (const template of listing) {
    const where = bindings.filter(binding => binding.template === template).map(binding => binding.pattern).join(', ')
    blocked.push(`Tampilan ${where ? `halaman di ${where}` : `“${template}”`} masih menampilkan daftar ${word}. Ubah tampilan itu dulu.`)
  }

  const own = bindings.filter(binding => binding.type === id)
  const ruang = new Set(standards(sql, id).map(template => template.id))
  const changed = own.filter(binding => !ruang.has(binding.template)).map(binding => binding.pattern)
  if (changed.length) blocked.push(`Tampilan halaman di ${changed.join(', ')} sudah diubah di mode lanjutan dan masih dipakai. Lepas alamatnya dulu di layar Template.`)

  const list = own.find(binding => binding.view === 'list')?.pattern
  const removes = !own.length ? []
    : [list ? `Halaman daftar di ${list} dan halaman tiap ${word}.` : `Halaman di ${own.map(binding => binding.pattern).join(', ')}.`]
  // Designs made in advanced mode that no address shows would otherwise go without a word.
  const unused = sql.exec<{ id: string }>('SELECT id FROM cms_templates WHERE type_id = ?', id).toArray()
    .filter(row => !ruang.has(row.id) && !own.some(binding => binding.template === row.id))
  if (unused.length) removes.push(`Tampilan buatan mode lanjutan yang tidak dipakai: ${unused.map(row => row.id).join(', ')}.`)
  return { blocked, removes }
}

export function deleteType(sql: SqlStorage, id: string): { deleted: true } | { blocked: string[] } | null {
  const active = activeDefinition(sql, id)
  if (!active) return null
  const { blocked } = typeDeletion(sql, active.definition)
  if (blocked.length) return { blocked }
  sql.exec('DELETE FROM cms_bindings WHERE template_id IN (SELECT id FROM cms_templates WHERE type_id = ?)', id)
  sql.exec('DELETE FROM cms_templates WHERE type_id = ?', id)
  sql.exec('DELETE FROM cms_migrations WHERE type_id = ?', id)
  // Its definition history and the old addresses of its list go with it.
  sql.exec('DELETE FROM cms_types WHERE id = ?', id)
  return { deleted: true }
}
