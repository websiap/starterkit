// Campaigns and their categories (docs/donations/DESIGN.md §3, INVENTORY 2.1–2.12). Runs inside the Durable Object.
//
// Campaigns are internal (SPEC): an administrator creates, edits, clones and publishes them; CS members work inside an
// assigned campaign (phase 2's later slice) but do not publish. Lifecycle (`status`) and visibility (`listed`) are
// separate columns: `unlisted` is a published campaign that only its own link reaches. Money (`target`) is stored as
// INTEGER in the campaign's currency and bound as a decimal string (money.ts).
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { adminActor } from './accounts'
import { updatesOf } from './content'
import { mediaPath } from './files'
import { formOf, seedForm } from './forms'
import {
  campaignPath, categoryName, slugify,
  type CampaignAction, type CampaignDetail, type CampaignDistribution, type CampaignTracking, type CampaignInput, type CampaignRow, type CampaignStatus, type Category, type CategoryInput,
  CTA_MODES, PROOF_POSITIONS, PROOF_STYLES,
  type DomainError, type PageOptionsInput, type PublicCampaign, type PublicCampaignCard, type UniqueCodeMode, type UniqueCodeSetting,
} from './contract'
import type { FormType } from './form-meta'
import { formatAmount, fromSqlMoney, parseAmount } from './money'
import { dateIn, timezoneOf } from './region'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const conflict = (error: string): DomainError => ({ error, status: 409 })
const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Kampanye tidak ditemukan.', status: 404 }
const categoryMissing: DomainError = { error: 'Kategori tidak ditemukan.', status: 404 }

// ---- Categories

/** Every category in display order, with how many campaigns use it. */
export function listCategories(sql: SqlStorage, userId: number): Category[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return categoriesOf(sql)
}

const categoriesOf = (sql: SqlStorage): Category[] => sql.exec<{ id: number; name: string; slug: string; private: number; position: number; campaigns: number }>(
  `SELECT id, name, slug, private, position, (SELECT count(*) FROM donations_campaigns WHERE category_id = donations_categories.id) AS campaigns
   FROM donations_categories ORDER BY position, id`).toArray()
  .map(row => ({ id: row.id, name: row.name, slug: row.slug, private: row.private === 1, position: row.position, campaigns: row.campaigns }))

type CategoryRow = { id: number; name: string; slug: string; private: number; position: number }

const categoryAt = (sql: SqlStorage, id: number) =>
  sql.exec<CategoryRow>('SELECT id, name, slug, private, position FROM donations_categories WHERE id = ?', id).toArray()[0]

/** Whether a slug is already a campaign's address or another campaign's old one: both share the public `/k/<slug>`
 *  space. An address of the campaign itself (`exceptId`) is free: restoring it removes its alias instead. */
const slugTaken = (sql: SqlStorage, slug: string, exceptId = 0) =>
  sql.exec(`SELECT 1 FROM donations_campaigns WHERE slug = ? AND id <> ?
    UNION ALL SELECT 1 FROM donations_campaign_slugs WHERE slug = ? AND campaign_id <> ?`, slug, exceptId, slug, exceptId).toArray().length > 0

const freeCategorySlug = (sql: SqlStorage, base: string, exceptId = 0) => {
  const root = base || 'kategori'
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? root : `${root.slice(0, 56)}-${n}`
    const taken = sql.exec('SELECT 1 FROM donations_categories WHERE slug = ? AND id <> ?', slug, exceptId).toArray().length > 0
    if (!taken) return slug
  }
  throw new Error('no free category slug')
}

const freeCampaignSlug = (sql: SqlStorage, base: string) => {
  const root = base || 'kampanye'
  for (let n = 1; n < 1000; n++) {
    const slug = n === 1 ? root : `${root.slice(0, 56)}-${n}`
    if (!slugTaken(sql, slug)) return slug
  }
  throw new Error('no free campaign slug')
}

/** Adds a category at the end of the display order. */
export function createCategory(storage: Storage, userId: number, value: unknown): Category[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const name = categoryName(value)
    if (!name) return badInput('Isi nama kategori (maks. 60 karakter).')
    if (sql.exec('SELECT 1 FROM donations_categories WHERE name = ?', name).toArray().length) return conflict(`Kategori ${name} sudah ada.`)
    const now = Date.now()
    const position = sql.exec<{ next: number }>('SELECT coalesce(max(position), -1) + 1 AS next FROM donations_categories').one().next
    sql.exec('INSERT INTO donations_categories (name, slug, private, position, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)',
      name, freeCategorySlug(sql, slugify(name)), position, now, now)
    return categoriesOf(sql)
  })
}

/**
 * Renames a category (its URL slug follows the name), makes it private or public, or moves it one place in the display
 * order. A campaign keeps its category: renaming does not touch its campaigns.
 */
export function updateCategory(storage: Storage, userId: number, id: number, patch: CategoryInput): Category[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const row = categoryAt(sql, id)
    if (!row) return categoryMissing
    const now = Date.now()
    if (patch.name !== undefined && patch.name !== row.name) {
      if (sql.exec('SELECT 1 FROM donations_categories WHERE name = ? AND id <> ?', patch.name, id).toArray().length) return conflict(`Kategori ${patch.name} sudah ada.`)
      const slug = slugify(patch.name) === row.slug ? row.slug : freeCategorySlug(sql, slugify(patch.name), id)
      sql.exec('UPDATE donations_categories SET name = ?, slug = ?, updated_at = ? WHERE id = ?', patch.name, slug, now, id)
    }
    if (patch.private !== undefined) sql.exec('UPDATE donations_categories SET private = ?, updated_at = ? WHERE id = ?', patch.private ? 1 : 0, now, id)
    if (patch.move) moveCategory(sql, id, patch.move, now)
    return categoriesOf(sql)
  })
}

/** Swaps a category with its neighbour and renumbers the whole order, so positions never drift or tie. */
function moveCategory(sql: SqlStorage, id: number, direction: 'up' | 'down', now: number) {
  const order = sql.exec<{ id: number }>('SELECT id FROM donations_categories ORDER BY position, id').toArray().map(row => row.id)
  const from = order.indexOf(id)
  const to = direction === 'up' ? from - 1 : from + 1
  if (from < 0 || to < 0 || to >= order.length) return
  order.splice(to, 0, ...order.splice(from, 1))
  order.forEach((categoryId, index) => sql.exec('UPDATE donations_categories SET position = ?, updated_at = ? WHERE id = ?', index, now, categoryId))
}

/**
 * Deletes a category. The last one stays (a campaign always needs a category), and one still in use is deleted only
 * after its campaigns move to another category (INVENTORY 2.8, user decision 2026-11-22). Campaigns keep their
 * history: only the category link changes.
 */
export function deleteCategory(storage: Storage, userId: number, id: number, moveTo: number | null): Category[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!categoryAt(sql, id)) return categoryMissing
    if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM donations_categories').one().n <= 1) return conflict('Minimal harus ada satu kategori.')
    const used = sql.exec<{ n: number }>('SELECT count(*) AS n FROM donations_campaigns WHERE category_id = ?', id).one().n
    if (used) {
      if (moveTo === null) return conflict(`${used} kampanye masih memakai kategori ini. Pindahkan dulu ke kategori lain.`)
      if (moveTo === id || !categoryAt(sql, moveTo)) return badInput('Pilih kategori tujuan yang lain.')
      sql.exec('UPDATE donations_campaigns SET category_id = ?, updated_at = ? WHERE category_id = ?', moveTo, Date.now(), id)
    }
    sql.exec('DELETE FROM donations_categories WHERE id = ?', id)
    renumberCategories(sql, Date.now())
    return categoriesOf(sql)
  })
}

/** Rewrites the display order as 0, 1, 2… after a deletion, so positions never leave gaps. */
function renumberCategories(sql: SqlStorage, now: number) {
  sql.exec('SELECT id FROM donations_categories ORDER BY position, id').toArray()
    .forEach((row, index) => sql.exec('UPDATE donations_categories SET position = ?, updated_at = ? WHERE id = ?', index, now, row.id))
}

// ---- Campaigns

const CAMPAIGNS = `(
  SELECT donations_campaigns.*, CAST(donations_campaigns.target AS TEXT) AS target_text,
    donations_categories.name AS category_name, donations_categories.slug AS category_slug,
    donations_categories.private AS category_private, donations_categories.position AS category_position
  FROM donations_campaigns JOIN donations_categories ON donations_categories.id = donations_campaigns.category_id
) AS campaigns`

type CampaignRowSql = {
  id: number; slug: string; title: string; category_id: number; category_name: string; category_private: number
  status: CampaignStatus; listed: number; currency: 'IDR' | 'MYR'; target_text: string | null; deadline: string | null; updated_at: number
}

const toRow = (row: CampaignRowSql): CampaignRow => ({
  id: row.id, slug: row.slug, title: row.title, categoryId: row.category_id, category: row.category_name,
  categoryPrivate: row.category_private === 1, status: row.status, listed: row.listed === 1, currency: row.currency,
  target: row.target_text === null ? null : formatAmount(fromSqlMoney(row.target_text)!, row.currency), deadline: row.deadline,
  updatedAt: row.updated_at,
})

const ROW_COLUMNS = 'campaigns.id, campaigns.slug, campaigns.title, campaigns.category_id, campaigns.category_name, campaigns.category_private, campaigns.status, campaigns.listed, campaigns.currency, campaigns.target_text, campaigns.deadline, campaigns.updated_at'

/** The administrator's campaign list; the category facet uses the categories that exist now. */
export function listCampaigns(sql: SqlStorage, userId: number, search: string): ListPage<CampaignRow> | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  const categories = sql.exec<{ id: number }>('SELECT id FROM donations_categories ORDER BY position, id').toArray()
  const spec: ListSpec = {
    search: 'title',
    sort: { title: 'title COLLATE NOCASE', status: 'status', deadline: 'deadline', updated_at: 'updated_at' },
    defaultSort: '-updated_at',
    facets: {
      status: { column: 'status', values: { draft: 'draft', review: 'review', published: 'published', archived: 'archived' } },
      category: { column: 'category_id', values: Object.fromEntries(categories.map(row => [String(row.id), row.id])) },
    },
  }
  const page = listPage<CampaignRowSql>(sql, CAMPAIGNS, ROW_COLUMNS, spec, parseListQuery(new URLSearchParams(search), spec))
  return { total: page.total, items: page.items.map(toRow) }
}

/** The distribution columns, as stored: nulls follow the institution-wide defaults (phase 8 item 3). */
type DistributionSql = { proof_enabled: number | null; proof_text: string; proof_position: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right' | null; cta_mode: 'fixed' | 'inline' | 'popup' | null; cta_external_label: string; cta_external_url: string; tracking_enabled: number | null; meta_pixel_id: string; tiktok_pixel_id: string; gtm_id: string }

const toTracking = (row: DistributionSql): CampaignTracking => ({
  enabled: row.tracking_enabled === null ? null : row.tracking_enabled === 1,
  metaPixelId: row.meta_pixel_id,
  tiktokPixelId: row.tiktok_pixel_id,
  gtmId: row.gtm_id,
})

const toDistribution = (row: DistributionSql): CampaignDistribution => ({
  proofEnabled: row.proof_enabled === null ? null : row.proof_enabled === 1,
  proofText: row.proof_text,
  proofPosition: row.proof_position,
  ctaMode: row.cta_mode,
  externalLabel: row.cta_external_label,
  externalUrl: row.cta_external_url,
})

const DETAIL_COLUMNS = `${ROW_COLUMNS}, campaigns.location, campaigns.location_url, campaigns.story, campaigns.menu_type, campaigns.readmore, campaigns.form_type, campaigns.created_at, campaigns.published_at, campaigns.archived_at, campaigns.unique_code_mode, campaigns.unique_code_fixed, campaigns.unique_code_min, campaigns.unique_code_max,
  campaigns.proof_enabled, campaigns.proof_text, campaigns.proof_position, campaigns.cta_mode,
  campaigns.cta_external_label, campaigns.cta_external_url,
  campaigns.tracking_enabled, campaigns.meta_pixel_id, campaigns.tiktok_pixel_id, campaigns.gtm_id`

/** The stored unique-code columns as the setting the editor edits (nulls folded into the mode's defaults). */
const toUniqueCode = (row: { unique_code_mode: UniqueCodeMode; unique_code_fixed: number | null; unique_code_min: number | null; unique_code_max: number | null }): UniqueCodeSetting =>
  row.unique_code_mode === 'fixed' && row.unique_code_fixed !== null ? { mode: 'fixed', fixed: row.unique_code_fixed, min: null, max: null }
  : row.unique_code_mode === 'random' ? { mode: 'random', fixed: null, min: row.unique_code_min ?? 1, max: row.unique_code_max ?? 999 }
  : { mode: 'off', fixed: null, min: null, max: null }

const toDetail = (row: CampaignRowSql & DistributionSql & { location: string; location_url: string; story: string; menu_type: 'tab' | 'list' | null; readmore: number | null; form_type: FormType | null; created_at: number; published_at: number | null; archived_at: number | null; cover_key: string | null; unique_code_mode: UniqueCodeMode; unique_code_fixed: number | null; unique_code_min: number | null; unique_code_max: number | null }): CampaignDetail => ({
  ...toRow(row), location: row.location, locationUrl: row.location_url, shortPath: campaignPath(row.slug), story: row.story,
  menuType: row.menu_type, readmore: row.readmore === null ? null : row.readmore === 1,
  formType: row.form_type,
  uniqueCode: toUniqueCode(row),
  distribution: toDistribution(row),
  tracking: toTracking(row),
  cover: row.cover_key === null ? null : mediaPath(row.cover_key),
  createdAt: row.created_at, publishedAt: row.published_at, archivedAt: row.archived_at,
})

const detailOf = (sql: SqlStorage, id: number): CampaignDetail | null =>
  sql.exec<CampaignRowSql & DistributionSql & { location: string; location_url: string; story: string; menu_type: 'tab' | 'list' | null; readmore: number | null; form_type: FormType | null; created_at: number; published_at: number | null; archived_at: number | null; cover_key: string | null; unique_code_mode: UniqueCodeMode; unique_code_fixed: number | null; unique_code_min: number | null; unique_code_max: number | null }>(
    `SELECT ${DETAIL_COLUMNS}, cover.object_key AS cover_key FROM ${CAMPAIGNS}
     LEFT JOIN donations_assets AS cover ON cover.id = campaigns.cover_asset_id
     WHERE campaigns.id = ?`, id).toArray().map(toDetail)[0] ?? null

export function campaignDetail(sql: SqlStorage, userId: number, id: number): CampaignDetail | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return detailOf(sql, id) ?? missing
}

type CreateInput = { title: string; categoryId: number; currency: 'IDR' | 'MYR'; copyFrom: number | null }

/**
 * Creates a draft campaign, optionally copying another one's basics (`copyFrom`, INVENTORY 2.3). Donations and payment
 * history are never copied: they only exist per campaign from phase 3 on. Null input means a malformed request.
 */
export function createCampaign(storage: Storage, userId: number, value: unknown): CampaignDetail | DomainError {
  const input = createInput(value)
  if (!input) return badInput('Input tidak valid.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!categoryAt(sql, input.categoryId)) return categoryMissing
    const source = input.copyFrom === null ? null : detailOf(sql, input.copyFrom)
    if (input.copyFrom !== null && !source) return missing
    const now = Date.now()
    const slug = freeCampaignSlug(sql, slugify(input.title))
    const id = sql.exec<{ id: number }>(`INSERT INTO donations_campaigns
        (slug, title, category_id, currency, target, deadline, location, location_url, story, listed, created_at, created_by, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      slug, input.title, input.categoryId, input.currency,
      source ? source.target : null, source ? source.deadline : null, source?.location ?? '', source?.locationUrl ?? '',
      source ? source.story : '', source && !source.listed ? 0 : 1, now, userId, now, userId).one().id
    // The copy shares the original's cover object by reference; replacing either cover claims it only once both stop
    // using it.
    if (source) sql.exec('UPDATE donations_campaigns SET cover_asset_id = (SELECT cover_asset_id FROM donations_campaigns WHERE id = ?) WHERE id = ?', input.copyFrom, id)
    // Every campaign starts with version 1 of the form: the prototype's first variant at its default configuration.
    seedForm(sql, id, now)
    return detailOf(sql, id)!
  })
}

function createInput(value: unknown): CreateInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const categoryId = input.categoryId
  const copyFrom = input.copyFrom
  if (!title || title.length > 160) return null
  if (typeof categoryId !== 'number' || !Number.isSafeInteger(categoryId) || categoryId <= 0) return null
  if (input.currency !== 'IDR' && input.currency !== 'MYR') return null
  const copy = copyFrom === undefined || copyFrom === null ? null : copyFrom
  if (copy !== null && (typeof copy !== 'number' || !Number.isSafeInteger(copy) || copy <= 0)) return null
  return { title, categoryId, currency: input.currency, copyFrom: copy }
}

/**
 * Saves the campaign's basics. The address (slug) may change: the old one stays an alias of the campaign, so a link
 * shared before the rename still opens it (an address of this campaign may be restored). The lifecycle is not changed
 * here: `campaignAction` does that.
 */
export function saveCampaign(storage: Storage, userId: number, id: number, input: CampaignInput): CampaignDetail | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const current = sql.exec<{ slug: string }>('SELECT slug FROM donations_campaigns WHERE id = ?', id).toArray()[0]
    if (!current) return missing
    if (!categoryAt(sql, input.categoryId)) return categoryMissing
    const units = input.target === null ? null : parseAmount(input.target, input.currency)
    if (input.target !== null && units === null) return badInput('Nominal target tidak valid.')
    const now = Date.now()
    if (input.slug !== current.slug) {
      if (slugTaken(sql, input.slug, id)) return conflict('Alamat itu sudah dipakai kampanye lain, atau masih mengarah ke kampanye lain.')
      // An address of this campaign that was replaced earlier becomes its current one again, so it is no longer an alias.
      sql.exec('DELETE FROM donations_campaign_slugs WHERE slug = ? AND campaign_id = ?', input.slug, id)
      sql.exec('INSERT INTO donations_campaign_slugs (slug, campaign_id, created_at) VALUES (?, ?, ?) ON CONFLICT(slug) DO UPDATE SET campaign_id = excluded.campaign_id', current.slug, id, now)
    }
    sql.exec(`UPDATE donations_campaigns SET slug = ?, title = ?, category_id = ?, currency = ?, target = ?, deadline = ?, location = ?,
        location_url = ?, listed = ?, unique_code_mode = ?, unique_code_fixed = ?, unique_code_min = ?, unique_code_max = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
      input.slug, input.title, input.categoryId, input.currency, units === null ? null : units.toString(), input.deadline,
      input.location, input.locationUrl, input.listed ? 1 : 0,
      input.uniqueCode.mode, input.uniqueCode.fixed, input.uniqueCode.min, input.uniqueCode.max, now, userId, id)
    return detailOf(sql, id)!
  })
}

/** What each lifecycle action moves from and to. */
const TRANSITIONS: Record<Exclude<CampaignAction, 'delete'>, { from: CampaignStatus[]; to: CampaignStatus }> = {
  submit: { from: ['draft'], to: 'review' },
  publish: { from: ['draft', 'review'], to: 'published' },
  return: { from: ['review'], to: 'draft' },
  archive: { from: ['published'], to: 'archived' },
  reopen: { from: ['archived'], to: 'draft' },
}

/**
 * Moves a campaign through its lifecycle (draft → review → published → archived). Publishing stamps the time; the
 * public page opens from then on.
 */
export function campaignAction(storage: Storage, userId: number, id: number, action: Exclude<CampaignAction, 'delete'>): CampaignDetail | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const row = sql.exec<{ status: CampaignStatus }>('SELECT status FROM donations_campaigns WHERE id = ?', id).toArray()[0]
    if (!row) return missing
    const transition = TRANSITIONS[action]
    if (!transition.from.includes(row.status)) return conflict('Status kampanye sudah berubah. Muat ulang halaman.')
    const now = Date.now()
    if (action === 'publish') sql.exec("UPDATE donations_campaigns SET status = 'published', published_at = ?, archived_at = NULL, updated_at = ?, updated_by = ? WHERE id = ?", now, now, userId, id)
    else if (action === 'archive') sql.exec("UPDATE donations_campaigns SET status = 'archived', archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?", now, now, userId, id)
    else sql.exec('UPDATE donations_campaigns SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?', transition.to, now, userId, id)
    return detailOf(sql, id)!
  })
}

/** Deletes a campaign that was never published (INVENTORY 2.4): once published, it is archived instead. */
export function deleteCampaign(storage: Storage, userId: number, id: number): { deleted: true } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const row = sql.exec<{ status: CampaignStatus }>('SELECT status FROM donations_campaigns WHERE id = ?', id).toArray()[0]
    if (!row) return missing
    if (row.status !== 'draft') return conflict('Kampanye yang sudah terbit diarsipkan, tidak dihapus.')
    sql.exec('DELETE FROM donations_campaigns WHERE id = ?', id)
    return { deleted: true }
  })
}

/**
 * Saves the campaign's page options (INVENTORY 2.25): how its public page arranges its sections, and whether a long
 * story is cut with a "Baca selengkapnya" expander. The input is a fixed allowlist (contract.ts); null follows the
 * institution-wide defaults, so clearing an override is the same call as setting one.
 */
export function savePageOptions(storage: Storage, userId: number, id: number, input: PageOptionsInput | null): CampaignDetail | DomainError {
  if (!input) return badInput('Input tidak valid.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', id).toArray()[0]) return missing
    sql.exec('UPDATE donations_campaigns SET menu_type = ?, readmore = ?, updated_at = ?, updated_by = ? WHERE id = ?',
      input.menuType, input.readmore === null ? null : input.readmore ? 1 : 0, Date.now(), userId, id)
    return detailOf(sql, id)!
  })
}

/**
 * Saves the campaign's distribution choices (INVENTORY 2.18, 2.24; PLAN phase 8 item 3): its social proof (on/off, the
 * text and where the card sits) and its call-to-action (the follow bar, in the page, a popup form, plus the generic
 * external button). The payload is the whole allowlisted shape from contract.ts, so a missing key is a client bug; the
 * external link is cleaned again here, and a campaign can never store script or markup.
 */
export function saveDistribution(storage: Storage, userId: number, id: number, input: CampaignDistribution | null): CampaignDetail | DomainError {
  if (!input) return badInput('Input tidak valid.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', id).toArray()[0]) return missing
    sql.exec(
      `UPDATE donations_campaigns SET proof_enabled = ?, proof_text = ?, proof_position = ?, cta_mode = ?,
         cta_external_label = ?, cta_external_url = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
      input.proofEnabled === null ? null : input.proofEnabled ? 1 : 0, input.proofText, input.proofPosition,
      input.ctaMode, input.externalLabel, input.externalUrl, Date.now(), userId, id)
    return detailOf(sql, id)!
  })
}

/**
 * Saves the campaign's tracking override (INVENTORY 2.17; PLAN phase 8 item 4): the tri-state switch and the three ids.
 * A campaign can choose an id, never a script: each value has one shape, and tracking.ts re-validates it when a page
 * reads it, so a stored typo reaches no tag.
 */
export function saveTracking(storage: Storage, userId: number, id: number, input: CampaignTracking | null): CampaignDetail | DomainError {
  if (!input) return badInput('Input tidak valid.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', id).toArray()[0]) return missing
    sql.exec(
      `UPDATE donations_campaigns SET tracking_enabled = ?, meta_pixel_id = ?, tiktok_pixel_id = ?, gtm_id = ?,
         updated_at = ?, updated_by = ? WHERE id = ?`,
      input.enabled === null ? null : input.enabled ? 1 : 0, input.metaPixelId, input.tiktokPixelId, input.gtmId,
      Date.now(), userId, id)
    return detailOf(sql, id)!
  })
}

// ---- The public page

/**
 * Every card of the public listing (the prototype's `pub-beranda.html`): published, listed, in a public category —
 * private categories and unlisted campaigns never appear, and neither does one past its deadline (it no longer takes
 * donations; its link still opens and says so). Newest first. The page filters and paginates this in
 * memory; the listing definitions with their own limits and orders arrive with the embeds (phase 8).
 */
export function publicList(sql: SqlStorage): PublicCampaignCard[] {
  return sql.exec<{ slug: string; title: string; category_name: string; category_slug: string; category_position: number; currency: 'IDR' | 'MYR'; target_text: string | null; deadline: string | null; cover_key: string | null; form_type: FormType | null; collected: string | null; donors: number }>(
    `SELECT campaigns.slug, campaigns.title, campaigns.category_name, campaigns.category_slug, campaigns.category_position, campaigns.currency,
       campaigns.target_text, campaigns.deadline, cover.object_key AS cover_key, campaigns.form_type,
       (SELECT sum(payable) FROM donations_donations WHERE campaign_id = campaigns.id AND status = 'paid') AS collected,
       (SELECT count(*) FROM donations_donations WHERE campaign_id = campaigns.id AND status = 'paid') AS donors
     FROM ${CAMPAIGNS}
     LEFT JOIN donations_assets AS cover ON cover.id = campaigns.cover_asset_id
     WHERE campaigns.status = 'published' AND campaigns.listed = 1 AND campaigns.category_private = 0
       AND (campaigns.deadline IS NULL OR campaigns.deadline >= ?)
     ORDER BY campaigns.published_at DESC, campaigns.id DESC`, dateIn(Date.now(), timezoneOf(sql))).toArray().map(row => ({
      slug: row.slug, title: row.title, category: row.category_name, categorySlug: row.category_slug,
      categoryPosition: row.category_position,
      currency: row.currency, target: row.target_text === null ? null : formatAmount(fromSqlMoney(row.target_text)!, row.currency),
      deadline: row.deadline, cover: row.cover_key === null ? null : mediaPath(row.cover_key), formType: row.form_type,
      collected: row.collected === null ? null : formatAmount(fromSqlMoney(row.collected)!, row.currency), donors: row.donors,
    }))
}

/**
 * The campaign behind a public short link, or null. A published campaign is public whether or not it is listed and
 * however private its category is (only listings and embeds hide those; the link itself works). An archived campaign
 * keeps its page with its status. A draft or a campaign in review is not public: its preview needs an authorized
 * session, which arrives with the workspace (phase 2's next slice).
 */
export function publicCampaign(sql: SqlStorage, slug: string): PublicCampaign | null {
  const row = sql.exec<DistributionSql & { id: number; slug: string; title: string; status: CampaignStatus; currency: 'IDR' | 'MYR'; target_text: string | null; deadline: string | null; location: string; location_url: string; story: string; menu_type: 'tab' | 'list' | null; readmore: number | null; category_name: string; cover_key: string | null; collected: string | null; donors: number }>(
    `SELECT donations_campaigns.id, donations_campaigns.slug, donations_campaigns.title, donations_campaigns.status, donations_campaigns.currency,
       CAST(donations_campaigns.target AS TEXT) AS target_text, donations_campaigns.deadline, donations_campaigns.location,
       donations_campaigns.location_url, donations_campaigns.story, donations_campaigns.menu_type, donations_campaigns.readmore,
       donations_campaigns.proof_enabled, donations_campaigns.proof_text, donations_campaigns.proof_position,
       donations_campaigns.cta_mode, donations_campaigns.cta_external_label, donations_campaigns.cta_external_url,
       donations_categories.name AS category_name, cover.object_key AS cover_key,
       (SELECT sum(payable) FROM donations_donations WHERE campaign_id = donations_campaigns.id AND status = 'paid') AS collected,
       (SELECT count(*) FROM donations_donations WHERE campaign_id = donations_campaigns.id AND status = 'paid') AS donors
     FROM donations_campaigns JOIN donations_categories ON donations_categories.id = donations_campaigns.category_id
     LEFT JOIN donations_assets AS cover ON cover.id = donations_campaigns.cover_asset_id
     WHERE (donations_campaigns.slug = ? OR donations_campaigns.id IN (SELECT campaign_id FROM donations_campaign_slugs WHERE slug = ?))
       AND donations_campaigns.status IN ('published', 'archived')
     LIMIT 1`, slug, slug).toArray()[0]
  if (!row) return null
  // The effective page options (INVENTORY 2.25): the campaign's override, else the institution-wide default.
  const menuType = row.menu_type ?? (getSetting(sql, 'donations.campaignMenuType') === 'list' ? 'list' : 'tab')
  const readmore = row.readmore === null ? getSetting(sql, 'donations.campaignReadmore') !== false : row.readmore === 1
  // The institution-wide proof defaults, then the campaign's own choice (INVENTORY 2.18). A text of its own wins; the
  // delay and the interval are institution-wide, so a page cannot be turned into a flicker by one campaign.
  const proofDelay = Number(getSetting(sql, 'donations.proofDelay'))
  const proofInterval = Number(getSetting(sql, 'donations.proofInterval'))
  const proofStyle = PROOF_STYLES.find(style => style.value === getSetting(sql, 'donations.proofStyle'))?.value ?? 'toast'
  const proof = {
    enabled: row.proof_enabled === null ? getSetting(sql, 'donations.proofEnabled') === true : row.proof_enabled === 1,
    text: row.proof_text || String(getSetting(sql, 'donations.proofText') ?? ''),
    position: row.proof_position ?? PROOF_POSITIONS.find(position => position.value === getSetting(sql, 'donations.proofPosition'))?.value ?? 'bottom-left',
    style: proofStyle,
    delay: Number.isFinite(proofDelay) ? Math.min(Math.max(Math.round(proofDelay), 3), 120) : 12,
    interval: Number.isFinite(proofInterval) ? Math.min(Math.max(Math.round(proofInterval), 5), 300) : 20,
  }
  const ctaMode = row.cta_mode ?? CTA_MODES.find(mode => mode.value === getSetting(sql, 'donations.ctaMode'))?.value ?? 'fixed'
  return {
    id: row.id,
    slug: row.slug, title: row.title, category: row.category_name, status: row.status === 'archived' ? 'archived' : 'published',
    currency: row.currency, target: row.target_text === null ? null : formatAmount(fromSqlMoney(row.target_text)!, row.currency),
    deadline: row.deadline, location: row.location, locationUrl: row.location_url, shortPath: campaignPath(row.slug),
    story: row.story, menuType, readmore, ended: row.deadline !== null && row.deadline < dateIn(Date.now(), timezoneOf(sql)), cover: row.cover_key === null ? null : mediaPath(row.cover_key),
    updates: updatesOf(sql, row.id).map(({ id, title, shownAt, body }) => ({ id, title, shownAt, body })),
    form: formOf(sql, row.id),
    collected: row.collected === null ? null : formatAmount(fromSqlMoney(row.collected)!, row.currency),
    donors: row.donors,
    progress: row.target_text === null || row.collected === null ? null
      : Math.min(100, Math.round(Number(fromSqlMoney(row.collected)! * 1000n / fromSqlMoney(row.target_text)!) / 10)),
    banks: sql.exec<{ id: number; label: string; number: string; holder: string }>(
      'SELECT id, label, number, holder FROM donations_payment_accounts WHERE active = 1 ORDER BY id').toArray(),
    proof,
    cta: {
      mode: ctaMode,
      external: row.cta_external_url && row.cta_external_label ? { label: row.cta_external_label, url: row.cta_external_url } : null,
    },
  }
}
