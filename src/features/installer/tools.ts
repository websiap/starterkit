import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import {
  parseTagInput,
  parseTagList,
  parseTagUpdateInput,
  TAG_LIMITS,
  TAG_SLUG,
  USECASE,
  type AdminTag,
  type AppSettings,
  type Installation,
  type TagInput,
  type TagUpdateInput,
} from './contract'
import { APP_ICONS, type AppIconKey } from './icons'

// MCP tools of the installer plugin: members read their own recorded installations; admins list saved apps and manage
// catalog tags and app tag assignments. Operations that verify against R2 or Cloudflare stay in the browser/API.

export const consent: ToolConsent = {
  read: 'Membaca daftar pemasangan Anda (atau tag dan pengaturan aplikasi untuk admin).',
  write: 'Mengelola tag dan pengelompokan aplikasi di katalog.',
}

const iconKeys = Object.keys(APP_ICONS) as AppIconKey[]
const nullableString = { type: ['string', 'null'] } as const

const tagProperties = {
  slug: { type: 'string' },
  name: { type: 'string' },
  icon: { type: 'string', enum: iconKeys },
  sort: { type: 'integer' },
  pinned: { type: 'boolean' },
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
  updated_at: { type: 'string' },
} as const

const appSchema: ToolSchema = {
  type: 'object',
  properties: appProperties,
  required: Object.keys(appProperties),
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

const emptyInput: ToolSchema = { type: 'object', properties: {}, additionalProperties: false }

const slugSchema = {
  type: 'string',
  minLength: 1,
  maxLength: TAG_LIMITS.slug,
  description: 'Tag slug (lowercase letters, digits, hyphens).',
} as const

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
