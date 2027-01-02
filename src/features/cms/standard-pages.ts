// `cms_0020_standard_pages`: which templates Ruang wrote (SPEC §7.6), and the old addresses of type lists. The shipped
// templates count as Ruang's only while they are exactly as seeded: the upgrade changes no template. Never edit this to
// change a database: the migration has already run.
import { BUILTIN_TEMPLATES } from './builtin'
import { CATEGORY_PAGE_LAYOUT } from './category-pages'

const text = (value: string) => `'${value.replaceAll("'", "''")}'`

const shipped = [
  ...BUILTIN_TEMPLATES.map(template => [template.id, template.layout] as const),
  ['kategori-detail', CATEGORY_PAGE_LAYOUT] as const,
]

export const STANDARD_PAGES_SQL = [
  `CREATE TABLE cms_standard_templates (
    template_id TEXT PRIMARY KEY REFERENCES cms_templates(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision >= 1)
  ) WITHOUT ROWID;`,
  `CREATE TABLE cms_page_redirects (
    path TEXT PRIMARY KEY CHECK(length(path) <= 2000),
    type_id TEXT NOT NULL REFERENCES cms_types(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  ) WITHOUT ROWID;`,
  ...shipped.map(([id, layout]) => `INSERT INTO cms_standard_templates (template_id, revision)
    SELECT t.id, 1 FROM cms_templates t JOIN cms_template_revisions r ON r.template_id = t.id AND r.revision = 1
    WHERE t.id = ${text(id)} AND t.revision = 1 AND t.published_revision = 1 AND r.layout = ${text(JSON.stringify(layout))};`),
].join('\n')
