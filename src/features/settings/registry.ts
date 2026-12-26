// Collects every `features/<name>/settings.ts` and the optional `src/project/settings.overrides.ts`.
// Pure code: the Durable Object and the admin bundle both import it.
import { PROJECT } from '@/app.config'
import { validateSetting } from './contract'
import type { SettingDefinition, SettingKey, SettingSection, SettingsDeclaration } from './define'

/** What a downstream project may change on a setting declared elsewhere. */
export type SettingOverride = {
  default?: string | number | boolean | string[]
  label?: string
  description?: string
  /** Takes it off the settings page and fixes it at its default: a saved value is ignored (`Registry.fixed`). */
  hidden?: boolean
}
export type SettingOverrides = Record<string, SettingOverride>

export type RegisteredSection = SettingSection & { keys: SettingKey[] }
export type Registry = {
  /** Sorted by `order`, then `id`. Each lists its setting keys in declaration order. */
  sections: RegisteredSection[]
  settings: Record<SettingKey, SettingDefinition>
  /**
   * Settings the project hides in its overrides: always at their default, whatever the database holds. A value saved
   * before, or brought by a restored backup, would otherwise rule with no admin able to see or change it. Not the ones
   * whose own declaration says `hidden` (a plugin writes those), nor a disabled plugin's.
   */
  fixed: ReadonlySet<string>
}

const KEY = /^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/
const SECTION_ID = /^[a-z][a-z0-9-]*$/
const OVERRIDABLE = ['default', 'label', 'description', 'hidden'] as const

function checkDefault(key: string, definition: SettingDefinition) {
  if (definition.type === 'secret') return
  const result = validateSetting(definition, definition.default)
  if (!result.ok) throw new Error(`Default of "${key}" is invalid: ${result.error}`)
}

/**
 * Merges declaration files into one registry and checks them. Throws on a bad or duplicate key,
 * a duplicate or malformed section, an unknown section, a secret that is public or has a default,
 * a default that fails the setting's own validation, and any invalid override.
 * `modules` maps a file path to its module, so error messages can name the files.
 * Settings of a `disabled` plugin stay readable (with their defaults) but are always hidden: the admin page does not
 * list them and saving them is refused, whatever the overrides say.
 */
export function buildRegistry(modules: Record<string, { default: SettingsDeclaration }>, overrides: SettingOverrides = {}, disabled: readonly string[] = []): Registry {
  const sections = new Map<string, RegisteredSection & { file: string }>()
  const settings: Record<string, SettingDefinition> = {}
  const files = new Map<string, string>()

  for (const [file, { default: declaration }] of Object.entries(modules)) {
    for (const section of declaration.sections) {
      if (!SECTION_ID.test(section.id)) throw new Error(`Invalid section id "${section.id}" in ${file}. Use lowercase letters, digits and dashes.`)
      const existing = sections.get(section.id)
      if (existing) throw new Error(`Duplicate section "${section.id}" in ${existing.file} and ${file}.`)
      sections.set(section.id, { ...section, keys: [], file })
    }
  }

  for (const [file, { default: declaration }] of Object.entries(modules)) {
    for (const [key, definition] of Object.entries(declaration.settings)) {
      if (!KEY.test(key)) throw new Error(`Invalid setting key "${key}" in ${file}. Use <feature>.<name> in camelCase.`)
      const existing = files.get(key)
      if (existing) throw new Error(`Duplicate setting key "${key}" in ${existing} and ${file}.`)
      const section = sections.get(definition.section)
      if (!section) throw new Error(`Setting "${key}" in ${file} uses unknown section "${definition.section}".`)
      if (definition.type === 'secret') {
        if (definition.public) throw new Error(`Secret "${key}" in ${file} cannot be public.`)
        if (definition.default !== undefined) throw new Error(`Secret "${key}" in ${file} cannot have a default.`)
      }
      checkDefault(key, definition)
      files.set(key, file)
      settings[key] = definition
      section.keys.push(key as SettingKey)
    }
  }

  const fixed = new Set<string>()
  for (const [key, override] of Object.entries(overrides)) {
    const definition = settings[key]
    if (!definition) throw new Error(`Override for unknown setting "${key}".`)
    for (const field of Object.keys(override)) {
      if (!(OVERRIDABLE as readonly string[]).includes(field)) {
        throw new Error(`Override of "${key}" may only change ${OVERRIDABLE.join(', ')}, not "${field}".`)
      }
    }
    if (definition.type === 'secret' && 'default' in override) throw new Error(`Override of "${key}": a secret has no default.`)
    const merged = { ...definition, ...override } as SettingDefinition
    checkDefault(key, merged)
    settings[key] = merged
    if (override.hidden && !definition.hidden) fixed.add(key)
  }

  const off = new Set(disabled)
  for (const [key, file] of files) {
    const plugin = /\/features\/([^/]+)\/settings\.ts$/.exec(file)?.[1]
    if (plugin && off.has(plugin)) settings[key] = { ...settings[key]!, hidden: true }
  }

  for (const [key, definition] of Object.entries(settings)) {
    if (definition.type !== 'secret') continue
    for (const other of definition.clearOn ?? []) {
      if (!settings[other] || other === key || settings[other]!.type === 'secret') {
        throw new Error(`Secret "${key}" in ${files.get(key)}: clearOn "${other}" must be another non-secret setting.`)
      }
    }
  }

  for (const section of sections.values()) {
    if (section.toggle === undefined) continue
    const toggle = settings[section.toggle]
    if (!toggle || toggle.section !== section.id || toggle.type !== 'boolean') {
      throw new Error(`Section "${section.id}" in ${section.file}: toggle "${section.toggle}" must be a boolean setting of that section.`)
    }
  }

  const sorted = [...sections.values()]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ file: _file, ...section }) => section)
  return { sections: sorted, settings, fixed }
}

const modules = import.meta.glob<{ default: SettingsDeclaration }>('/src/features/*/settings.ts', { eager: true })
const overrideModules = import.meta.glob<{ default: SettingOverrides }>('/src/project/settings.overrides.ts', { eager: true })
// The file's old place. Refused rather than ignored, so a project's overrides never silently stop applying.
if (Object.keys(import.meta.glob('/src/settings.overrides.ts')).length) {
  throw new Error('Move src/settings.overrides.ts to src/project/settings.overrides.ts.')
}

/** The registry of this build. Built once at import; a bad declaration throws here, at startup. */
export const registry = buildRegistry(modules, Object.values(overrideModules)[0]?.default, PROJECT.disabled)
