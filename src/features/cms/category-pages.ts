// The page of a category (SPEC §7.3), which `cms_0018_category_pages` adds to new and upgraded sites: the template
// `kategori-detail` at `/kategori/:slug`. It adds nothing where the owner has their own page for categories, the
// template's name or the address is taken, or the fields it shows were changed. Never edit this to change a database:
// the migration has already run. Ship a new migration instead.
import type { Node } from './templates/contract'

export const CATEGORY_PAGE_LAYOUT: Node = {
  type: 'section', props: { width: 'md' }, children: [
    { type: 'text', props: { text: 'KATEGORI', tone: 'accent', size: 'sm' } },
    { type: 'heading', props: { level: 1 }, bind: { text: 'entry.nama' } },
    { type: 'text', props: { tone: 'muted', size: 'lg' }, bind: { text: 'entry.deskripsi' }, when: 'entry.deskripsi' },
    {
      type: 'list', props: { limit: 24, gap: 'lg', order: 'newest' }, bind: { items: 'related.artikel.kategori' }, children: [
        { type: 'link', bind: { href: 'item.url' }, children: [
          { type: 'heading', props: { level: 3 }, bind: { text: 'item.judul' } },
          { type: 'text', props: { tone: 'muted' }, bind: { text: 'item.ringkasan' }, when: 'item.ringkasan' },
        ] },
      ],
    },
  ],
}

/** Whether the active definition of `type` has this public field. */
const field = (type: string, name: string, kind: string, extra = '') => `EXISTS (
  SELECT 1 FROM cms_types t JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version, json_each(r.definition, '$.fields') f
  WHERE t.id = '${type}' AND json_extract(f.value, '$.name') = '${name}' AND json_extract(f.value, '$.type') = '${kind}' AND json_extract(f.value, '$.public') = 1${extra})`

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const ADDED = "EXISTS (SELECT 1 FROM temp_category_page)"

export const CATEGORY_PAGES_SQL = [
  // One row when the page can be added: the statements below do nothing otherwise.
  `CREATE TABLE temp_category_page (ok INTEGER);`,
  `INSERT INTO temp_category_page SELECT 1 WHERE
    ${field('kategori', 'nama', 'text')} AND ${field('kategori', 'deskripsi', 'textarea')}
    AND ${field('artikel', 'judul', 'text')} AND ${field('artikel', 'ringkasan', 'textarea')}
    AND ${field('artikel', 'kategori', 'relation', " AND json_extract(f.value, '$.target') = 'kategori'")}
    AND NOT EXISTS (SELECT 1 FROM cms_templates WHERE id = 'kategori-detail')
    AND NOT EXISTS (SELECT 1 FROM cms_bindings b JOIN cms_templates t ON t.id = b.template_id
      WHERE b.pattern = '/kategori' OR b.pattern LIKE '/kategori/%' OR (t.type_id = 'kategori' AND t.view = 'detail'))
    AND NOT EXISTS (SELECT 1 FROM cms_bindings b JOIN cms_templates t ON t.id = b.template_id
      JOIN cms_entries e ON e.type_id = t.type_id
      WHERE b.pattern = '/*path' AND ((e.slug = 'kategori' AND e.parent_id IS NULL)
        OR (e.published_slug = 'kategori' AND e.published_parent_id IS NULL AND e.published_revision IS NOT NULL)));`,
  `INSERT INTO cms_templates (id, type_id, view, revision, published_revision, published_at, created_at, updated_at)
    SELECT 'kategori-detail', 'kategori', 'detail', 1, 1, ${NOW}, ${NOW}, ${NOW} WHERE ${ADDED};`,
  `INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at)
    SELECT 'kategori-detail', 1, '${JSON.stringify(CATEGORY_PAGE_LAYOUT).replaceAll("'", "''")}', 'save', NULL, ${NOW} WHERE ${ADDED};`,
  `INSERT INTO cms_bindings (pattern, template_id, created_by, created_at)
    SELECT '/kategori/:slug', 'kategori-detail', NULL, ${NOW} WHERE ${ADDED};`,
  `DROP TABLE temp_category_page;`,
].join('\n')
