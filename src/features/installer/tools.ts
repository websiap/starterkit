import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import {
  APP_LIMITS,
  EMPTY_PAGE,
  parseAppInput,
  parseTagInput,
  parseTagList,
  parseTagUpdateInput,
  SENT_WHEN,
  TAG_LIMITS,
  TAG_SLUG,
  USECASE,
  VERSION,
  type AdminApp,
  type AdminInstallation,
  type AdminTag,
  type AppInput,
  type AppSettings,
  type Installation,
  type InstallationsSummary,
  type TagInput,
  type TagUpdateInput,
} from './contract'
import { APP_ICONS, DEFAULT_ICON, isAppIcon, type AppIconKey } from './icons'
import { listAdminApps, removeAdminScreenshot, saveAdminApp, saveAdminNotes } from './releases'

// MCP tools of the installer plugin: members read their own recorded installations; admins list installations,
// inspect/configure releases in R2, manage release notes/screenshots, and manage catalog tags.

export const consent: ToolConsent = {
  read: 'Membaca daftar pemasangan Anda (atau rilis, pemasangan pengguna, dan tag untuk admin).',
  write: 'Mengelola rilis, catatan rilis, dan tag aplikasi di katalog.',
}

const iconKeys = Object.keys(APP_ICONS) as AppIconKey[]
const nullableString = { type: ['string', 'null'] } as const

const tagProperties = {
  slug: { type: 'string' },
  name: { type: 'string' },
  icon: { type: 'string', enum: iconKeys },
  sort: { type: 'integer' },
  pinned: { type: 'boolean' },
  technical: { type: 'boolean' },
  created_at: { type: 'string' },
  updated_at: { type: 'string' },
  appCount: { type: 'integer' },
} as const

const tagSchema: ToolSchema = {
  type: 'object',
  properties: tagProperties,
  required: Object.keys(tagProperties),
  additionalProperties: false,
}

const appProperties = {
  usecase: { type: 'string' },
  visible: { type: 'boolean' },
  offered_version: nullableString,
  follow_latest: { type: 'boolean' },
  title: nullableString,
  description: nullableString,
  sort: { type: 'integer' },
  featured: { type: 'boolean' },
  icon: { type: 'string', enum: iconKeys },
  tags: { type: 'array', items: { type: 'string' } },
  screenshot_key: nullableString,
  page: {
    type: 'object',
    properties: {
      summary: nullableString,
      tagline: nullableString,
      audience: { type: 'array', items: { type: 'string' } },
      features: { type: 'array', items: { type: 'string' } },
      demo_url: nullableString,
      data_sent: {
        type: 'array',
        items: {
          type: 'object',
          properties: { service: { type: 'string' }, what: { type: 'string' }, when: { type: 'string', enum: Object.keys(SENT_WHEN) } },
          required: ['service', 'what', 'when'],
          additionalProperties: false,
        },
      },
      data_sent_version: nullableString,
    },
    required: Object.keys(EMPTY_PAGE),
    additionalProperties: false,
  },
  screenshots: {
    type: 'array',
    items: {
      type: 'object',
      properties: { id: { type: 'integer' }, key: { type: 'string' }, caption: { type: 'string' }, kind: { type: 'string', enum: ['hp', 'laptop'] }, sort: { type: 'integer' } },
      required: ['id', 'key', 'caption', 'kind', 'sort'],
      additionalProperties: false,
    },
  },
  updated_at: { type: 'string' },
} as const

const appSchema: ToolSchema = {
  type: 'object',
  properties: appProperties,
  required: Object.keys(appProperties),
  additionalProperties: false,
}

const releaseSchema: ToolSchema = {
  type: 'object',
  properties: {
    format: { type: 'integer' },
    usecase: { type: 'string' },
    version: { type: 'string' },
    commit: { type: 'string' },
    title: nullableString,
    description: nullableString,
    workerName: { type: 'string' },
    migrations: { type: 'array', items: { type: 'string' } },
    secrets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          generate: nullableString,
          prompt: { type: 'boolean' },
          min: { type: 'integer' },
          help: { type: 'string' },
        },
        required: ['name', 'generate', 'prompt', 'min', 'help'],
        additionalProperties: false,
      },
    },
    r2Buckets: {
      type: 'array',
      items: {
        type: 'object',
        properties: { binding: { type: 'string' }, bucketName: { type: 'string' } },
        required: ['binding', 'bucketName'],
        additionalProperties: false,
      },
    },
    durableObjects: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, class_name: { type: 'string' } },
        required: ['name', 'class_name'],
        additionalProperties: false,
      },
    },
    vectorize: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          binding: { type: 'string' },
          dimensions: { type: 'integer' },
          metric: { type: 'string', enum: ['cosine', 'euclidean', 'dot-product'] },
          metadataIndexes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                propertyName: { type: 'string' },
                indexType: { type: 'string', enum: ['string', 'number', 'boolean'] },
              },
              required: ['propertyName', 'indexType'],
              additionalProperties: false,
            },
          },
        },
        required: ['binding', 'dimensions', 'metric', 'metadataIndexes'],
        additionalProperties: false,
      },
    },
    worker: {
      type: 'object',
      properties: { gzipBytes: { type: 'integer' }, freePlan: { type: 'boolean' } },
      required: ['gzipBytes', 'freePlan'],
      additionalProperties: false,
    },
    notes: { ...nullableString, description: 'The notes that came with this release.' },
  },
  required: ['format', 'usecase', 'version', 'commit', 'title', 'description', 'workerName', 'migrations', 'secrets', 'r2Buckets', 'durableObjects', 'worker'],
  additionalProperties: false,
}

const adminAppSchema: ToolSchema = {
  type: 'object',
  properties: {
    usecase: { type: 'string' },
    versions: { type: 'array', items: { type: 'string' } },
    latest: releaseSchema,
    latestCompleteVersion: nullableString,
    settings: { anyOf: [appSchema, { type: 'null' }] },
    notes: { type: 'object', additionalProperties: { type: 'string' }, description: 'Notes an admin wrote, by version. They win over packageNotes.' },
    packageNotes: { type: 'object', additionalProperties: { type: 'string' }, description: 'Notes that came with the releases, by version, shown where notes has no text.' },
  },
  required: ['usecase', 'versions', 'latest', 'latestCompleteVersion', 'settings', 'notes', 'packageNotes'],
  additionalProperties: false,
}

const installationProperties = {
  id: { type: 'integer' },
  account_id: { type: 'string' },
  account_name: { type: 'string' },
  worker_name: { type: 'string' },
  usecase: { type: 'string' },
  version: { type: 'string' },
  host: { type: 'string' },
  custom_domain: nullableString,
  created_at: { type: 'string' },
  updated_at: { type: 'string' },
} as const

const installationSchema: ToolSchema = {
  type: 'object',
  properties: installationProperties,
  required: Object.keys(installationProperties),
  additionalProperties: false,
}

const adminInstallationSchema: ToolSchema = {
  type: 'object',
  properties: { ...installationProperties, username: { type: 'string' } },
  required: [...Object.keys(installationProperties), 'username'],
  additionalProperties: false,
}

const emptyInput: ToolSchema = { type: 'object', properties: {}, additionalProperties: false }

const slugSchema = {
  type: 'string',
  minLength: 1,
  maxLength: TAG_LIMITS.slug,
  description: 'Tag slug (lowercase letters, digits, hyphens).',
} as const

type ReleasePatch = { usecase: string } & Partial<AppInput>

function parseReleasePatch(args: unknown): ReleasePatch | null {
  const { usecase, visible, offered_version, follow_latest, title, description, sort, featured, icon, tags } = args as Record<string, unknown>
  if (typeof usecase !== 'string' || !USECASE.test(usecase) || usecase.length > 63) return null
  const patch: ReleasePatch = { usecase }
  if (visible !== undefined) {
    if (typeof visible !== 'boolean') return null
    patch.visible = visible
  }
  if (offered_version !== undefined) {
    if (offered_version !== null && (typeof offered_version !== 'string' || offered_version.length > 32 || !VERSION.test(offered_version))) return null
    patch.offered_version = offered_version
  }
  if (follow_latest !== undefined) {
    if (typeof follow_latest !== 'boolean') return null
    patch.follow_latest = follow_latest
  }
  if (title !== undefined) {
    if (title !== null && typeof title !== 'string') return null
    const clean = title === null ? null : title.trim() || null
    if ((clean?.length ?? 0) > APP_LIMITS.title) return null
    patch.title = clean
  }
  if (description !== undefined) {
    if (description !== null && typeof description !== 'string') return null
    const clean = description === null ? null : description.trim() || null
    if ((clean?.length ?? 0) > APP_LIMITS.description) return null
    patch.description = clean
  }
  if (sort !== undefined) {
    if (typeof sort !== 'number' || !Number.isInteger(sort) || Math.abs(sort) > 10_000) return null
    patch.sort = sort
  }
  if (featured !== undefined) {
    if (typeof featured !== 'boolean') return null
    patch.featured = featured
  }
  if (icon !== undefined) {
    if (!isAppIcon(icon)) return null
    patch.icon = icon
  }
  if (tags !== undefined) {
    const cleanTags = parseTagList(tags)
    if (!cleanTags) return null
    patch.tags = cleanTags
  }
  return patch
}

const MISSING_ENV = () => toolError('internal', 'Binding RELEASES tidak tersedia.')

export default {
  'installer.listInstallations': defineTool<Record<string, never>, { installations: Installation[] }>({
    description: 'List the signed-in member’s recorded Cloudflare app installations.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: emptyInput,
    outputSchema: {
      type: 'object',
      properties: { installations: { type: 'array', items: installationSchema } },
      required: ['installations'],
      additionalProperties: false,
    },
    parse: () => ({}),
    run: async (db, user) => ({ data: { installations: await db.installerListInstallations(user.id) } }),
  }),

  'installer.listAdminInstallations': defineTool<{ limit: number }, { installations: AdminInstallation[]; summary: InstallationsSummary }>({
    description: 'List members’ installations (newest first) and counts per usecase and version. Admin only.',
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Maximum installation rows to return (default 200).' } },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        installations: { type: 'array', items: adminInstallationSchema },
        summary: {
          type: 'array',
          items: {
            type: 'object',
            properties: { usecase: { type: 'string' }, version: { type: 'string' }, count: { type: 'integer' } },
            required: ['usecase', 'version', 'count'],
            additionalProperties: false,
          },
        },
      },
      required: ['installations', 'summary'],
      additionalProperties: false,
    },
    parse: args => {
      const { limit = 200 } = args as Record<string, unknown>
      return typeof limit === 'number' && Number.isInteger(limit) && limit >= 1 && limit <= 500 ? { limit } : null
    },
    run: async (db, _user, { limit }) => ({ data: await db.installerAllInstallations(limit) }),
  }),

  'installer.listReleases': defineTool<Record<string, never>, { apps: AdminApp[] }>({
    description: 'List every release usecase in the R2 bucket with its versions, latest complete version, admin settings, and release notes: those an admin wrote (notes) and those that came with the release (packageNotes). A version shows the first, else the second; only a version in neither has no notes. Admin only.',
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: emptyInput,
    outputSchema: {
      type: 'object',
      properties: { apps: { type: 'array', items: adminAppSchema } },
      required: ['apps'],
      additionalProperties: false,
    },
    parse: () => ({}),
    run: async (db, _user, _args, env) => {
      if (!env?.RELEASES) return MISSING_ENV()
      return { data: { apps: await listAdminApps(env.RELEASES, db) } }
    },
  }),

  'installer.saveRelease': defineTool<ReleasePatch, { app: AppSettings }>({
    description: 'Configure and publish/hide a release (visibility, offered_version or follow_latest, title, description, sort, featured, icon, tags). Omitted fields keep existing saved values. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        usecase: { type: 'string', minLength: 1, maxLength: 63, description: 'Usecase key of the release.' },
        visible: { type: 'boolean', description: 'Show on the landing page and member catalog.' },
        offered_version: { type: ['string', 'null'], maxLength: 32, description: 'Version to offer in manual mode (null when follow_latest=true or hidden).' },
        follow_latest: { type: 'boolean', description: 'Automatically offer the newest complete release in R2.' },
        title: { type: ['string', 'null'], maxLength: APP_LIMITS.title, description: 'Custom display title; null uses the release title.' },
        description: { type: ['string', 'null'], maxLength: APP_LIMITS.description, description: 'Custom description; null uses the release description.' },
        sort: { type: 'integer', minimum: -10_000, maximum: 10_000, description: 'Catalog sort order (smaller first).' },
        featured: { type: 'boolean', description: 'Show first and highlight ("Unggulan").' },
        icon: { type: 'string', enum: iconKeys, description: 'Icon key from APP_ICONS.' },
        tags: { type: 'array', maxItems: TAG_LIMITS.maxPerApp, items: slugSchema, description: 'Ordered tag slugs (must already exist).' },
      },
      required: ['usecase'],
      additionalProperties: false,
    },
    outputSchema: { type: 'object', properties: { app: appSchema }, required: ['app'], additionalProperties: false },
    parse: parseReleasePatch,
    run: async (db, _user, patch, env) => {
      if (!env?.RELEASES) return MISSING_ENV()
      const current = await db.installerGetApp(patch.usecase)
      const merged = parseAppInput({
        visible: patch.visible ?? current?.visible ?? false,
        offered_version: patch.offered_version !== undefined ? patch.offered_version : current?.offered_version ?? null,
        follow_latest: patch.follow_latest ?? current?.follow_latest ?? false,
        title: patch.title !== undefined ? patch.title : current?.title ?? null,
        description: patch.description !== undefined ? patch.description : current?.description ?? null,
        sort: patch.sort ?? current?.sort ?? 0,
        featured: patch.featured ?? current?.featured ?? false,
        icon: patch.icon ?? current?.icon ?? DEFAULT_ICON,
        tags: patch.tags ?? current?.tags ?? [],
      })
      if (!merged) return toolError('invalid_input', 'Aplikasi yang ditampilkan butuh versi yang ditawarkan atau ikuti rilis terbaru.')
      const saved = await saveAdminApp(env.RELEASES, db, patch.usecase, merged)
      return 'error' in saved ? toolError('invalid_input', saved.error) : { data: { app: saved.app } }
    },
  }),

  'installer.saveReleaseNotes': defineTool<{ usecase: string; version: string; notes: string }, { saved: true }>({
    description: 'Set or clear release notes for one version in the R2 bucket (an empty string removes the text an admin wrote, and the notes that came with the release show again). Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        usecase: { type: 'string', minLength: 1, maxLength: 63 },
        version: { type: 'string', minLength: 5, maxLength: 32 },
        notes: { type: 'string', maxLength: APP_LIMITS.notes, description: 'Release notes text; empty string deletes notes.' },
      },
      required: ['usecase', 'version', 'notes'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { saved: { type: 'boolean', enum: [true] } },
      required: ['saved'],
      additionalProperties: false,
    },
    parse: args => {
      const { usecase, version, notes } = args as Record<string, unknown>
      if (typeof usecase !== 'string' || !USECASE.test(usecase) || usecase.length > 63) return null
      if (typeof version !== 'string' || !VERSION.test(version) || version.length > 32) return null
      if (typeof notes !== 'string' || notes.trim().length > APP_LIMITS.notes) return null
      return { usecase, version, notes: notes.trim() }
    },
    run: async (db, _user, { usecase, version, notes }, env) => {
      if (!env?.RELEASES) return MISSING_ENV()
      const saved = await saveAdminNotes(env.RELEASES, db, usecase, version, notes)
      return 'error' in saved ? toolError('not_found', saved.error) : { data: saved }
    },
  }),

  'installer.removeReleaseScreenshot': defineTool<{ usecase: string }, { removed: true }>({
    description: 'Remove an app’s uploaded screenshot from the catalog and R2 bucket. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: true, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { usecase: { type: 'string', minLength: 1, maxLength: 63 } },
      required: ['usecase'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { removed: { type: 'boolean', enum: [true] } },
      required: ['removed'],
      additionalProperties: false,
    },
    parse: args => {
      const { usecase } = args as Record<string, unknown>
      return typeof usecase === 'string' && USECASE.test(usecase) && usecase.length <= 63 ? { usecase } : null
    },
    run: async (db, _user, { usecase }, env) => {
      if (!env?.RELEASES) return MISSING_ENV()
      await removeAdminScreenshot(env.RELEASES, db, usecase)
      return { data: { removed: true } }
    },
  }),

  'installer.listTags': defineTool<Record<string, never>, { tags: AdminTag[] }>({
    description: 'List every catalog tag ordered by sort and name, with how many apps use each tag. Admin only.',
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: emptyInput,
    outputSchema: {
      type: 'object',
      properties: { tags: { type: 'array', items: tagSchema } },
      required: ['tags'],
      additionalProperties: false,
    },
    parse: () => ({}),
    run: async db => ({ data: { tags: await db.installerListTags() } }),
  }),

  'installer.createTag': defineTool<TagInput, { tag: AdminTag }>({
    description: 'Create a catalog tag. Set pinned=true to show it as a filter button on the landing page and catalog. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: false },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: TAG_LIMITS.name, description: 'Display name of the tag.' },
        slug: { type: 'string', minLength: 1, maxLength: TAG_LIMITS.slug, description: 'Optional URL slug; derived from name when omitted.' },
        icon: { type: 'string', enum: iconKeys, description: 'Icon key; defaults to "tag".' },
        sort: { type: 'integer', minimum: -10_000, maximum: 10_000, description: 'Sort order (smaller first); defaults to 0.' },
        pinned: { type: 'boolean', description: 'Show as a primary filter chip ("Tampilkan sebagai filter"); defaults to false.' },
        technical: { type: 'boolean', description: 'Its apps are for technical people: the landing page lists them last, folded; defaults to false.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    outputSchema: { type: 'object', properties: { tag: tagSchema }, required: ['tag'], additionalProperties: false },
    parse: args => {
      const parsed = parseTagInput(args)
      return 'error' in parsed ? null : parsed.data
    },
    run: async (db, _user, args) => {
      const result = await db.installerCreateTag(args)
      return 'error' in result ? toolError('conflict', result.error) : { data: { tag: result.tag } }
    },
  }),

  'installer.updateTag': defineTool<{ slug: string; input: TagUpdateInput }, { tag: AdminTag }>({
    description: 'Update a tag’s display name, icon, sort order, or pinned filter status. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        slug: slugSchema,
        name: { type: 'string', minLength: 1, maxLength: TAG_LIMITS.name },
        icon: { type: 'string', enum: iconKeys },
        sort: { type: 'integer', minimum: -10_000, maximum: 10_000 },
        pinned: { type: 'boolean' },
        technical: { type: 'boolean', description: 'Its apps are for technical people; left out keeps the saved value.' },
      },
      required: ['slug', 'name', 'icon', 'sort', 'pinned'],
      additionalProperties: false,
    },
    outputSchema: { type: 'object', properties: { tag: tagSchema }, required: ['tag'], additionalProperties: false },
    parse: args => {
      const { slug, ...rest } = args as Record<string, unknown>
      if (typeof slug !== 'string' || !TAG_SLUG.test(slug)) return null
      const parsed = parseTagUpdateInput(rest)
      return 'error' in parsed ? null : { slug, input: parsed.data }
    },
    run: async (db, _user, { slug, input }) => {
      const tag = await db.installerUpdateTag(slug, input)
      return tag ? { data: { tag } } : toolError('not_found', 'Tag tidak ditemukan.')
    },
  }),

  'installer.deleteTag': defineTool<{ slug: string }, { deleted: true }>({
    description: 'Delete a tag and detach it from every app. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: true, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: { slug: slugSchema },
      required: ['slug'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { deleted: { type: 'boolean', enum: [true] } },
      required: ['deleted'],
      additionalProperties: false,
    },
    parse: args => {
      const { slug } = args as Record<string, unknown>
      return typeof slug === 'string' && TAG_SLUG.test(slug) ? { slug } : null
    },
    run: async (db, _user, { slug }) => (await db.installerDeleteTag(slug))
      ? { data: { deleted: true } }
      : toolError('not_found', 'Tag tidak ditemukan.'),
  }),

  'installer.listApps': defineTool<Record<string, never>, { apps: AppSettings[] }>({
    description: 'List every saved app configuration (visibility, offered version, title, icon, sort, featured, and tags). Admin only.',
    kind: 'read',
    access: 'admin',
    hints: { idempotent: true },
    inputSchema: emptyInput,
    outputSchema: {
      type: 'object',
      properties: { apps: { type: 'array', items: appSchema } },
      required: ['apps'],
      additionalProperties: false,
    },
    parse: () => ({}),
    run: async db => ({ data: { apps: await db.installerListApps() } }),
  }),

  'installer.setAppTags': defineTool<{ usecase: string; tags: string[] }, { app: AppSettings }>({
    description: 'Replace the tag list (up to 10 existing tag slugs) on an already-saved app configuration. Admin only.',
    kind: 'write',
    access: 'admin',
    hints: { destructive: false, idempotent: true },
    inputSchema: {
      type: 'object',
      properties: {
        usecase: { type: 'string', minLength: 1, maxLength: 63, description: 'Usecase key of an already-saved app.' },
        tags: { type: 'array', maxItems: TAG_LIMITS.maxPerApp, items: slugSchema, description: 'Ordered tag slugs (must already exist).' },
      },
      required: ['usecase', 'tags'],
      additionalProperties: false,
    },
    outputSchema: { type: 'object', properties: { app: appSchema }, required: ['app'], additionalProperties: false },
    parse: args => {
      const { usecase, tags } = args as Record<string, unknown>
      if (typeof usecase !== 'string' || !USECASE.test(usecase) || usecase.length > 63) return null
      const cleanTags = parseTagList(tags)
      return cleanTags ? { usecase, tags: cleanTags } : null
    },
    run: async (db, _user, { usecase, tags }) => {
      const current = await db.installerGetApp(usecase)
      if (!current) return toolError('not_found', 'Pengaturan aplikasi belum ada. Simpan rilis di admin terlebih dahulu.')
      const saved = await db.installerSaveApp(usecase, {
        visible: current.visible,
        offered_version: current.offered_version,
        follow_latest: current.follow_latest,
        title: current.title,
        description: current.description,
        sort: current.sort,
        featured: current.featured,
        icon: current.icon,
        tags,
      })
      return 'error' in saved ? toolError('invalid_input', saved.error) : { data: { app: saved.app } }
    },
  }),
}
