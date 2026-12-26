// Shared by client and server: no React, Hono, or database imports.

export type SettingOption = { value: string; label: string }

export type SettingSection = {
  id: string
  title: string
  description?: string
  /** Sections sort by `order`, then by `id`. Starter sections use multiples of 100. */
  order: number
  /**
   * A boolean setting of this section that turns its feature on. While it is off (an unsaved edit counts), the
   * settings page shows only that setting, so a feature nobody uses stays one line.
   */
  toggle?: string
}

type Common = {
  section: string
  /** Indonesian UI label. */
  label: string
  description?: string
  /** Not shown in the admin form; code reads and may write it (`putSetting`). Hidden by a project's override instead, it is fixed at its default. */
  hidden?: boolean
}

/** Extra rule after the built-in checks. Returns an Indonesian error message, or null when the value is fine. */
type Validate<V> = { validate?: (value: V) => string | null }
/** Readable without logging in. Off by default. */
type Visibility = { public?: boolean }

export type TextSetting = Common & Visibility & Validate<string> & {
  type: 'text'
  default: string
  required?: boolean
  /** Default 200. */
  maxLength?: number
  pattern?: RegExp
}

export type TextareaSetting = Common & Visibility & Validate<string> & {
  type: 'textarea'
  default: string
  required?: boolean
  /** Default 10,000. */
  maxLength?: number
}

export type NumberSetting = Common & Visibility & Validate<number> & {
  type: 'number'
  default: number
  min?: number
  max?: number
  /** Only a hint for the input element. */
  step?: number
  integer?: boolean
}

export type BooleanSetting = Common & Visibility & Validate<boolean> & {
  type: 'boolean'
  default: boolean
}

export type SelectSetting = Common & Visibility & Validate<string> & {
  type: 'select'
  default: string
  options: SettingOption[]
}

export type MultiselectSetting = Common & Visibility & Validate<string[]> & {
  type: 'multiselect'
  default: string[]
  options: SettingOption[]
  min?: number
  max?: number
}

export type TimeSetting = Common & Visibility & Validate<string> & {
  type: 'time'
  /** `HH:MM`, 24-hour. */
  default: string
  min?: string
  max?: string
}

/** Never public and never returned by any route: only server code can read it (`getSecret`). */
export type SecretSetting = Common & Validate<string> & {
  type: 'secret'
  /** Name of an environment variable. When it is set, it wins and the form is locked. */
  env?: string
  /** Default 4,096. */
  maxLength?: number
  /**
   * Settings this secret belongs to (the SMTP host and user of a password). When a save changes the value of one of
   * them and does not set the secret too, the saved secret is deleted, so it never goes to a server it was not meant for.
   */
  clearOn?: SettingKey[]
  public?: never
  default?: never
}

export type SettingDefinition =
  | TextSetting | TextareaSetting | NumberSetting | BooleanSetting
  | SelectSetting | MultiselectSetting | TimeSetting | SecretSetting

export type SettingType = SettingDefinition['type']

/** The value type of a definition. Secrets are strings, but only server code ever holds one. */
export type SettingValue<D extends SettingDefinition> =
  D extends { type: 'number' } ? number
  : D extends { type: 'boolean' } ? boolean
  : D extends { type: 'multiselect' } ? string[]
  : string

/** Keys look like `<feature>.<name>` (`auth.publicSignup`). */
export type SettingKey = `${string}.${string}`

export type SettingsDeclaration = {
  sections: SettingSection[]
  settings: Record<SettingKey, SettingDefinition>
}

/** Identity function; it only exists so the literal types of the declaration are kept. */
export function defineSettings<const T extends SettingsDeclaration>(declaration: T): T {
  return declaration
}

/**
 * Key → value type of every registered setting. Each `features/<name>/settings.ts` adds its own
 * keys with module augmentation, so `getSetting` knows the type of each key:
 *
 *   declare module '@/features/settings/define' {
 *     interface SettingValues extends ValuesOf<typeof declaration> {}
 *   }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SettingValues {}

export type ValuesOf<T extends SettingsDeclaration> = {
  [K in keyof T['settings']]: T['settings'][K] extends SettingDefinition ? SettingValue<T['settings'][K]> : never
}
