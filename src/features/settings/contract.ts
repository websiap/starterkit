// Shared by client and server: no React, Hono, or database imports.
import type { SettingDefinition, SettingValues } from './define'
import { t } from '@/locale'

export const SETTING_LIMITS = { text: 200, textarea: 10_000, secret: 4_096 } as const

export type SettingCheck = { ok: true; value: unknown } | { ok: false; error: string }

const pass = (value: unknown): SettingCheck => ({ ok: true, value })
const fail = (error: string): SettingCheck => ({ ok: false, error })

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function checkString(value: unknown, { required, maxLength, pattern }: { required: boolean; maxLength: number; pattern?: RegExp }): SettingCheck {
  if (typeof value !== 'string') return fail(t('Nilai harus berupa teks.'))
  const text = value.trim()
  if (required && !text) return fail(t('Wajib diisi.'))
  if (text.length > maxLength) return fail(t('Maksimal {maxLength} karakter.', { maxLength }))
  if (pattern && text && !pattern.test(text)) return fail(t('Format tidak sesuai.'))
  return pass(text)
}

function checkBuiltIn(definition: SettingDefinition, value: unknown): SettingCheck {
  switch (definition.type) {
    case 'text':
      return checkString(value, { required: !!definition.required, maxLength: definition.maxLength ?? SETTING_LIMITS.text, pattern: definition.pattern })
    case 'textarea':
      return checkString(value, { required: !!definition.required, maxLength: definition.maxLength ?? SETTING_LIMITS.textarea })
    case 'secret':
      return checkString(value, { required: true, maxLength: definition.maxLength ?? SETTING_LIMITS.secret })
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return fail(t('Nilai harus berupa angka.'))
      if (definition.integer && !Number.isInteger(value)) return fail(t('Nilai harus berupa bilangan bulat.'))
      if (definition.min !== undefined && value < definition.min) return fail(t('Minimal {min}.', { min: definition.min }))
      if (definition.max !== undefined && value > definition.max) return fail(t('Maksimal {max}.', { max: definition.max }))
      return pass(value)
    }
    case 'boolean':
      return typeof value === 'boolean' ? pass(value) : fail(t('Nilai harus berupa ya atau tidak.'))
    case 'select':
      return typeof value === 'string' && definition.options.some(option => option.value === value) ? pass(value) : fail(t('Pilihan tidak valid.'))
    case 'multiselect': {
      if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) return fail(t('Pilihan tidak valid.'))
      if (value.some(item => !definition.options.some(option => option.value === item))) return fail(t('Pilihan tidak valid.'))
      if (new Set(value).size !== value.length) return fail(t('Pilihan tidak boleh berulang.'))
      if (definition.min !== undefined && value.length < definition.min) return fail(t('Pilih minimal {min}.', { min: definition.min }))
      if (definition.max !== undefined && value.length > definition.max) return fail(t('Pilih maksimal {max}.', { max: definition.max }))
      return pass(value)
    }
    case 'time': {
      if (typeof value !== 'string' || !TIME.test(value)) return fail(t('Gunakan format JJ:MM (24 jam).'))
      // Zero-padded HH:MM strings compare correctly as text.
      if (definition.min !== undefined && value < definition.min) return fail(t('Paling awal {min}.', { min: definition.min }))
      if (definition.max !== undefined && value > definition.max) return fail(t('Paling lambat {max}.', { max: definition.max }))
      return pass(value)
    }
  }
}

/**
 * Validates an untrusted value against its definition: the built-in checks for the type first,
 * then the optional `validate` hook on the normalized value. Returns the normalized value
 * (strings are trimmed) or an Indonesian error message.
 */
export function validateSetting(definition: SettingDefinition, value: unknown): SettingCheck {
  const checked = checkBuiltIn(definition, value)
  if (!checked.ok || !definition.validate) return checked
  const message = (definition.validate as (value: unknown) => string | null)(checked.value)
  return message === null ? checked : fail(message)
}

/** Values of the `public: true` settings that exist, as the server embeds them in pages. A key can be absent. */
export type PublicSettings = Partial<SettingValues>

export type SettingsError = { error: string; status: number }

/** Current state of one setting as the admin form sees it. Never holds a secret value. */
export type SettingState = {
  value: unknown
  /** True when the value comes from the declaration's default (no valid stored row). */
  isDefault: boolean
  updated_at: string | null
  /** Username of the last editor. Null when unknown, deleted, or never saved. */
  updated_by: string | null
}

/** A secret as the admin form sees it. It never carries the value. */
export type SecretState = {
  secret: true
  configured: boolean
  /** `env` when the environment variable wins (form locked), `db` when saved here. */
  source: 'env' | 'db' | null
  updated_at: string | null
  updated_by: string | null
  /** True when SETTINGS_KEY is missing or malformed, so this secret can neither be read nor saved. */
  unavailable: boolean
}

export type SettingsMap = Record<string, SettingState | SecretState>
export type AdminSettingsResult = { settings: SettingsMap } | SettingsError
/** `errors` is keyed by setting key. Nothing was saved when it is present. */
export type SaveSettingsResult = { settings: SettingsMap } | { errors: Record<string, string>; status: 422 } | SettingsError
