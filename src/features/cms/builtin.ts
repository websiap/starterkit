// The built-in content types that replace the legacy posts, categories, and pages (SPEC §5), with their published
// templates and route bindings. Migration `cms_0008_builtin_types` seeds them once, so fresh and upgraded databases
// both start with them; afterwards an administrator changes them like any other type. Never edit these values to
// change a database: the migration has already run. Ship a new migration instead.
import { parseDefinition, type Definition } from './content-types/contract'
import type { TemplateDocument } from './templates/contract'

export const BUILTIN_TYPES: Definition[] = [
  {
    formatVersion: 1, id: 'kategori', label: 'Kategori', titleField: 'nama',
    fields: [
      { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 80 },
      { name: 'deskripsi', type: 'textarea', label: 'Deskripsi', public: true },
    ],
  },
  {
    formatVersion: 1, id: 'artikel', label: 'Artikel', titleField: 'judul',
    fields: [
      { name: 'judul', type: 'text', label: 'Judul', required: true, public: true },
      { name: 'ringkasan', type: 'textarea', label: 'Ringkasan', public: true, maxLength: 300 },
      { name: 'isi', type: 'markdown', label: 'Isi', required: true, public: true },
      { name: 'kategori', type: 'relation', label: 'Kategori', public: true, target: 'kategori', onDelete: 'clear' },
      { name: 'sampul', type: 'image', label: 'Gambar sampul', public: true },
    ],
  },
  {
    formatVersion: 1, id: 'halaman', label: 'Halaman', titleField: 'judul', hierarchical: true,
    fields: [
      { name: 'judul', type: 'text', label: 'Judul', required: true, public: true },
      { name: 'isi', type: 'markdown', label: 'Isi', required: true, public: true },
    ],
  },
] as Definition[]

export const BUILTIN_TEMPLATES: TemplateDocument[] = [
  {
    formatVersion: 1, id: 'artikel-daftar', source: { type: 'artikel', view: 'list' },
    layout: {
      type: 'section', props: { width: 'lg' }, children: [
        { type: 'text', props: { text: 'CATATAN & CERITA', tone: 'accent', size: 'sm' } },
        { type: 'heading', props: { level: 1, text: 'Ide yang tumbuh. Cerita yang tinggal.' } },
        { type: 'text', props: { text: 'Tempat sederhana untuk menyimpan pemikiran, berbagi pengalaman, dan menemukan perspektif baru.', tone: 'muted', size: 'lg' } },
        { type: 'heading', props: { level: 2, text: 'Catatan terbaru' } },
        {
          type: 'list', props: { limit: 24, columns: 2, gap: 'lg', order: 'newest' }, bind: { items: 'items' }, children: [
            { type: 'link', bind: { href: 'item.url' }, children: [
              { type: 'text', props: { tone: 'accent', size: 'sm' }, bind: { text: 'item.kategori' }, when: 'item.kategori' },
              { type: 'heading', props: { level: 3 }, bind: { text: 'item.judul' } },
              { type: 'text', props: { tone: 'muted' }, bind: { text: 'item.ringkasan' }, when: 'item.ringkasan' },
            ] },
          ],
        },
      ],
    },
  },
  {
    formatVersion: 1, id: 'artikel-detail', source: { type: 'artikel', view: 'detail' },
    layout: {
      type: 'section', props: { width: 'md' }, children: [
        { type: 'link', props: { href: '/', text: '← Semua catatan' } },
        { type: 'link', props: { tone: 'accent' }, bind: { href: 'entry.kategori', text: 'entry.kategori' }, when: 'entry.kategori' },
        { type: 'heading', props: { level: 1 }, bind: { text: 'entry.judul' } },
        { type: 'image', props: { ratio: '16:9', rounded: true }, bind: { image: 'entry.sampul' }, when: 'entry.sampul' },
        { type: 'markdown', bind: { source: 'entry.isi' } },
      ],
    },
  },
  {
    formatVersion: 1, id: 'halaman-detail', source: { type: 'halaman', view: 'detail' },
    layout: {
      type: 'section', props: { width: 'md' }, children: [
        { type: 'breadcrumb', bind: { items: 'entry.ancestors' } },
        { type: 'heading', props: { level: 1 }, bind: { text: 'entry.judul' } },
        { type: 'markdown', bind: { source: 'entry.isi' } },
        { type: 'stack', when: 'entry.children', children: [
          { type: 'heading', props: { level: 2, text: 'Di bagian ini' } },
          { type: 'list', bind: { items: 'entry.children' }, children: [{ type: 'link', bind: { href: 'item.url', text: 'item.title' } }] },
        ] },
      ],
    },
  },
] as TemplateDocument[]

export const BUILTIN_BINDINGS = [
  { pattern: '/', template: 'artikel-daftar' },
  { pattern: '/posts/:slug', template: 'artikel-detail' },
  { pattern: '/*path', template: 'halaman-detail' },
] as const

const text = (value: unknown) => `'${(typeof value === 'string' ? value : JSON.stringify(value)).replaceAll("'", "''")}'`
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

/** A definition as activation stores it (normalized key order). */
function normalized(type: Definition): Definition {
  const parsed = parseDefinition(type)
  if ('errors' in parsed) throw new Error(`Built-in type ${type.id}: ${parsed.errors.map(error => `${error.path} ${error.message}`).join('; ')}`)
  return parsed.definition
}

/** The seed statements: every type at schema version 1, every template published at revision 1. */
export function builtinSeedSql(): string {
  return [
    ...BUILTIN_TYPES.map(normalized).flatMap(type => [
      `INSERT INTO cms_types (id, schema_version, created_at, updated_at) VALUES (${text(type.id)}, 1, ${NOW}, ${NOW});`,
      `INSERT INTO cms_schema_revisions (type_id, version, definition, created_by, created_at) VALUES (${text(type.id)}, 1, ${text(type)}, NULL, ${NOW});`,
    ]),
    ...BUILTIN_TEMPLATES.flatMap(template => [
      `INSERT INTO cms_templates (id, type_id, view, revision, published_revision, published_at, created_at, updated_at) VALUES (${text(template.id)}, ${text(template.source.type)}, ${text(template.source.view)}, 1, 1, ${NOW}, ${NOW}, ${NOW});`,
      `INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES (${text(template.id)}, 1, ${text(template.layout)}, 'save', NULL, ${NOW});`,
    ]),
    ...BUILTIN_BINDINGS.map(binding => `INSERT INTO cms_bindings (pattern, template_id, created_by, created_at) VALUES (${text(binding.pattern)}, ${text(binding.template)}, NULL, ${NOW});`),
  ].join('\n')
}
