// What the pages show of the brand, from the public settings. Pure (no React, Hono, or database imports): the
// renderer, the SPA, and a project's own documents read it. Without the plugin (disabled) the keys are absent and
// everything is null, so callers show what they showed before.
import { PROJECT } from '@/app.config'
import type { PublicSettings } from '@/features/settings/contract'
import { siteTitle } from '@/features/site/title'

export type Brand = {
  /** The logo for the light theme and the dark one (the light one when no dark logo was uploaded). */
  logo: { light: string; dark: string } | null
  /** `logo`: the sidebar shows the logo alone; `logo-name`: the logo and the site's name. */
  display: 'logo' | 'logo-name'
  icon: { favicon: string; apple: string; icon192: string; icon512: string; maskable: string } | null
  /** The name under the icon on a phone. */
  shortName: string
}

const url = (name: string, version: number) => `/brand/${name}?v=${version}`

// A disabled plugin's public settings are still sent (hidden, with their saved values), but its files are not served.
const ON = !PROJECT.disabled?.includes('brand')

export function brandOf(settings: PublicSettings | undefined): Brand {
  const logo = ON ? settings?.['brand.logoVersion'] ?? 0 : 0
  const dark = ON ? settings?.['brand.logoDarkVersion'] ?? 0 : 0
  const icon = ON ? settings?.['brand.iconVersion'] ?? 0 : 0
  return {
    logo: logo ? { light: url('logo', logo), dark: dark ? url('logo-dark', dark) : url('logo', logo) } : null,
    display: settings?.['brand.logoDisplay'] === 'logo' ? 'logo' : 'logo-name',
    icon: icon ? {
      favicon: url('favicon-32', icon),
      apple: url('apple-touch-icon', icon),
      icon192: url('icon-192', icon),
      icon512: url('icon-512', icon),
      maskable: url('icon-maskable', icon),
    } : null,
    shortName: settings?.['brand.shortName'] || siteTitle(settings),
  }
}

/** The starter's theme colors, for the manifest and the `theme-color` meta tags (src/ui/style.css `--background`). */
export const THEME_COLORS = { light: '#fafbf9', dark: '#121513' } as const
