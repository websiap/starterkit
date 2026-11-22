// The campaign's donation form (INVENTORY 3.1–3.11): the current version, its save with a new immutable version on
// every change, and the defaults a new campaign starts from. Runs inside the Durable Object. The configuration's
// allowlist lives in the contract (formConfigInput); this file owns the storage and the versioning.
import { adminActor } from './accounts'
import type { CampaignForm, DomainError } from './contract'
import { formConfigInput, formInput, formulaNames } from './contract'

const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Kampanye tidak ditemukan.', status: 404 }
import { DEFAULT_DONOR, DEFAULT_TEXTS, FORM_DEFAULTS, formulaOk, type FormSpec, type FormType } from './form-meta'

const CAMPAIGNS = 'donations_campaigns'

/** What is stored: the spec minus the type (the type is a column, so the CHECK and queries can use it directly). */
type StoredDoc = Omit<FormSpec, 'type'>

type FormRow = { form_type: FormType; form_config: string; form_version: number; form_since: number | null }

/** The campaign's current form. Creation seeds version 1, so only a legacy row without one answers null. */
export function formOf(sql: SqlStorage, id: number): CampaignForm | null {
  const row = sql.exec<FormRow>(`SELECT form_type, form_config, form_version, form_since FROM ${CAMPAIGNS} WHERE id = ?`, id).toArray()[0]
  if (!row) return null
  const doc = JSON.parse(row.form_config) as StoredDoc
  return { type: row.form_type, ...doc, version: row.form_version, since: row.form_since }
}

/** Seeds version 1 for a new campaign: the default configuration of the prototype's first variant. */
export function seedForm(sql: SqlStorage, campaignId: number, now: number) {
  const type: FormType = 'preset-card'
  const doc: StoredDoc = { config: FORM_DEFAULTS[type], donor: DEFAULT_DONOR, fields: [], formula: null, texts: DEFAULT_TEXTS }
  sql.exec(`UPDATE ${CAMPAIGNS} SET form_type = ?, form_config = ?, form_version = 1, form_since = ? WHERE id = ?`, type, JSON.stringify(doc), now, campaignId)
  sql.exec('INSERT INTO donations_form_versions (campaign_id, version, type, config, created_at) VALUES (?, 1, ?, ?, ?)', campaignId, type, JSON.stringify(doc), now)
}

/**
 * Saves the form: validates the whole payload against the allowlist, then writes a new immutable version when
 * anything changed (the prototype: "Mengganti jenis membuat versi baru. Donasi lama tetap memakai versinya." —
 * so a later donation can snapshot the exact form it was made under). An identical save is a no-op.
 */
export function saveForm(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, userId: number, id: number, value: unknown): CampaignForm | DomainError {
  const parsed = formInput(value)
  if (!parsed) return badInput('Input tidak valid.')
  const config = formConfigInput(parsed.type, parsed.config)
  if (!config) return badInput('Konfigurasi formulir tidak valid.')
  if (parsed.formula?.on) {
    const error = formulaOk(parsed.formula.expr, formulaNames(parsed.fields))
    if (error) return badInput(error)
  }
  if (parsed.donor.sapaan && !parsed.donor.sapaanOptions.trim()) return badInput('Tulis pilihan sapaan, atau matikan sapaan.')
  if (parsed.donor.anonim && !parsed.donor.anonimLabel.trim()) return badInput('Tulis label anonim, atau matikan pilihan anonim.')
  const doc: StoredDoc = { config, donor: parsed.donor, fields: parsed.fields, formula: parsed.formula, texts: parsed.texts }

  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>(`SELECT id FROM ${CAMPAIGNS} WHERE id = ?`, id).toArray()[0]) return missing
    const current = formOf(sql, id)
    const now = Date.now()
    if (current && sameDoc(current, doc)) return current
    const version = (current?.version ?? 0) + 1
    sql.exec(`UPDATE ${CAMPAIGNS} SET form_type = ?, form_config = ?, form_version = ?, form_since = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
      parsed.type, JSON.stringify(doc), version, now, now, userId, id)
    sql.exec('INSERT INTO donations_form_versions (campaign_id, version, type, config, created_at) VALUES (?, ?, ?, ?, ?)', id, version, parsed.type, JSON.stringify(doc), now)
    return { type: parsed.type, ...doc, version, since: now }
  })
}

/** Deep-equality on the stored document (the config arrives parsed from the row, so compare by JSON). */
const sameDoc = (current: CampaignForm, doc: StoredDoc) =>
  JSON.stringify({ config: current.config, donor: current.donor, fields: current.fields, formula: current.formula, texts: current.texts }) === JSON.stringify(doc)
